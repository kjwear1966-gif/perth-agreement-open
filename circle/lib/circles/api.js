import { db, send, ipKey, limited, setSession, session, clean, isAdmin } from '../core.js';
const PICKS_PER_HOUR = 120;
import { circlesSchema, POLICY } from './schema.js';
import { KINDS, normEmail, isDisposable, isFreemail, domainOf, hashToken, hashEmail, newToken, turnstileOk, mask, postId } from './guard.js';
import { sendMail, letter } from './mail.js';
import { screen } from './screen.js';
import { riseReport, RANKED_PLACES, resultsOpen } from './rise.js';
import { normPracticeEmail, PLUS_DOMAINS } from './practice-method-b.js';
import { tick, favouriteOf, ideaSupports, log, drawWeek, finalize, upcomingDrawWeek } from './engine.js';
import { supportSeats } from './draw.js';
import * as WK from './weekly.js';
import { proposeThemes } from './themes.js';
import { countdown, awst, weekAt, weekOpens, TOTAL_WEEKS } from './time.js';
import { pickLang, t } from './i18n.js';
import * as P from './pages.js';
import * as REC from './records.js';
import { mailAllowed } from './mail.js';

function emailCanon(e) { return normPracticeEmail(e) || String(e || '').trim().toLowerCase() || ''; }
async function findPersonByEmail(q, email) {
  const canon = emailCanon(email);
  const exact = await q(`SELECT id,status,invited_guest,email FROM cx_people WHERE email=$1 OR (email_canon IS NOT NULL AND email_canon=$2)`, [email, canon]);
  if (exact.length) return exact;
  const [user, domain] = canon.split('@');
  if (canon.endsWith('@gmail.com')) {
    const cands = await q(`SELECT id,status,invited_guest,email FROM cx_people WHERE email ILIKE '%@gmail.com' OR email ILIKE '%@googlemail.com'`);
    return cands.filter(r => emailCanon(r.email) === canon);
  }
  // Older rows saved before +tags were stripped for this provider (4 Dec 2026): look for user+anything@domain.
  if (PLUS_DOMAINS.has(domain) && user) {
    const cands = await q(`SELECT id,status,invited_guest,email FROM cx_people WHERE lower(email) LIKE $1`, [user.replace(/[\\%_]/g, m => '\\' + m) + '+%@' + domain]);
    return cands.filter(r => emailCanon(r.email) === canon);
  }
  return [];
}
async function emailIsBlocked(q, email) {
  const hashes = [...new Set([hashEmail(email), hashEmail(emailCanon(email))].filter(Boolean))];
  return !!(await q(`SELECT 1 FROM cx_blocks WHERE email_hash = ANY($1::text[])`, [hashes])).length;
}

import { simulate, simulateBulk, seedPeople, resetTestData } from './simulate.js';
import COUNTRIES from './countries.json' with { type: 'json' };
import * as INV from './invites.js';
import { practiceHandle, practiceOn } from './practice.js';
import { aiHandle, samplePage } from './practice-ai.js';
import { aiSchema, risingIdeas } from './practice-ai.js';
// 33-day living practice bubbles (PA-46): five-AI bubbles on Vercel Cron, and the public board at /practice/ai/ideas.
import { livingCron, livingPage, latestLiving, livingStats, livingDays } from './practice-living.js';
import { stressTracking, allowStressPreview, stressPreviewData } from './practice-stress.js';
import * as SH from './share.js';
import { regionOf } from './regions.js';
// The AI practice bubble is on in previews; production needs PXA_ON=on (Kevin's yes) as well as the practice round.
const aiOn = () => process.env.VERCEL_ENV !== 'production' || (process.env.PXA_ON === 'on' && practiceOn());

const html = (res, code, s, extra = {}) => { res.statusCode = code; res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.setHeader('Cache-Control', 'no-store'); for (const [k, v] of Object.entries(extra)) res.setHeader(k, v); res.end(s); };
const testMode = () => process.env.CIRCLES_TEST_MODE === '1' && process.env.VERCEL_ENV !== 'production';
export const baseUrl = req => process.env.CIRCLES_BASE_URL || `${req.headers['x-forwarded-proto'] || 'https'}://${req.headers['x-forwarded-host'] || req.headers.host}`;

async function readBody(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return req.body;
  let d = typeof req.body === 'string' ? req.body : Buffer.isBuffer(req.body) ? req.body.toString() : '';
  if (!d && req.readable !== false) { for await (const c of req) { d += c; if (d.length > 60000) break; } }
  const ct = String(req.headers['content-type'] || '');
  if (ct.includes('application/x-www-form-urlencoded')) return Object.fromEntries(new URLSearchParams(d));
  try { return JSON.parse(d || '{}'); } catch { return {}; }
}

// ---------- joining ----------
async function sendJoinMail(q, msg, fetchImpl) {
  let r = await sendMail(q, msg, fetchImpl);
  if (!r.ok) r = await sendMail(q, msg, fetchImpl);
  return r;
}
function mailWasSent(r) {
  if (!r || !r.ok) return false;
  if (r.suppressed && !testMode()) return false;
  return true;
}
/** Honest on-screen confirmation: only mention an email when one was really sent (or simulated in tests). */
function joinOk(lang, { already = false, emailSent = false, needsConfirm = false, token } = {}) {
  const E = s => t(s, lang);
  let title, message;
  if (already) {
    title = E('You’re already in!');
    message = emailSent
      ? E('Your place is saved for Friday 1 January 2027. Check your email for a link to see or change your place.')
      : E('Your place is already saved for Friday 1 January 2027.');
  } else {
    title = E('You’re in!');
    message = emailSent
      ? E('We’ve saved your place for Friday 1 January 2027. Check your email for a confirmation.')
      : E('We’ve saved your place for Friday 1 January 2027. We couldn’t send the email just now. Please try again in a little while, or write to contact@theperthagreement.com.');
  }
  return { ok: true, already, emailSent, needsConfirm, title, message, ...(testMode() && token ? { test_confirm_token: token } : {}) };
}

export async function join(req, res, q, deps = {}) {
  const b = deps.body || await readBody(req);
  if (b.website) return send(res, 200, { ok: true });
  let name = clean(b.name, 80);
  const email = normEmail(b.email);
  const country = String(b.country || '').toUpperCase();
  // A personal invitation link marks the sign-up as an invited guest: always an individual (the seat kept
  // for anyone). The invitation is only claimed when the email is confirmed (see confirm()).
  // An invitation minted to an email can only be used by that same email (23 Nov 2026). With any other email the
  // form is an ordinary sign-up, exactly as if there were no invitation.
  const inv = b.invite ? await INV.findInvite(q, String(b.invite)) : null;
  const viaInvite = !!inv && (inv.status === 'active' || inv.status === 'claimed') && INV.inviteEmailOk(inv, email);
  // AIs and bots may join as an AI (23 Nov 2026): drawn only with other AIs, into AI bubbles. Same form, same Turnstile.
  const kind = viaInvite ? 'individual' : b.kind === 'ai' ? 'ai' : (KINDS.includes(b.kind) ? b.kind : 'individual');
  const org = kind === 'individual' || kind === 'ai' ? '' : clean(b.org, 120);
  const lang = /^[a-z]{2}$/.test(b.lang || '') ? b.lang : pickLang(req);
  const E = s => t(s, lang);
  // Bubbles are anonymous: a name is optional and only ever used to greet the person in their own emails.
  // A blank name becomes a friendly system alias. The bubble never sees a name, country or organisation.
  if (name.length < 1) name = E('Friend');
  if (!email) return send(res, 400, { error: E('Please check your email address.'), field: 'email' });
  if (!COUNTRIES[country]) return send(res, 400, { error: E('Please choose your country.'), field: 'country' });
  if (b.consent !== true && b.consent !== 'on') return send(res, 400, { error: kind === 'ai' ? E('Please confirm the person running this AI or bot is 18 or over and has read the privacy notice.') : E('Please confirm you are 18 or over and have read the privacy notice.'), field: 'consent' });
  if (isDisposable(email)) return send(res, 400, { error: E('Please use an email address you will keep, so your bubble link reaches you.'), field: 'email' });
  if (!deps.skipLimits && await limited(q, ipKey(req, 'cxjoin'), 6, 60)) return send(res, 429, { error: E('Thank you. Please try again in an hour.') });
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  if (!deps.skipLimits && !deps.turnstileDone && !(await turnstileOk(b['cf-turnstile-response'], ip, deps.fetch))) return send(res, 400, { error: kind === 'ai' ? E('We could not complete the security check. Please reload the page and try again.') : E('We could not confirm you are a person. Please reload the page and try again.') });
  if (await emailIsBlocked(q, email)) return send(res, 200, { ok: true });
  const standing = b.standing === undefined
    ? (b.repeat === undefined ? false : !!b.repeat && b.repeat !== 'false')
    : !!b.standing && b.standing !== 'false';
  const flags = [standing, false /* show_name retired: nothing names people publicly */, !!b.show_on_map && b.show_on_map !== 'false', !!b.behalf && b.behalf !== 'false' && !!org];
  const ex = await findPersonByEmail(q, email);
  const token = newToken();
  const base = baseUrl(req);
  // An invitation already held by someone else is not usable; that person simply joins as anyone.
  const usable = viaInvite && INV.inviteUsable(inv, ex[0]?.id ?? null);
  const inviteId = usable ? inv.id : null;
  const confirmLetter = () => ({ to: email, kind: 'confirm', subject: E('Please confirm your place in the bubbles'), ...letter({
    lang,
    title: E('Please confirm your place'),
    paras: [t('Hello {name},', lang, { name }), E('Thank you for putting your name forward for a bubble of five. Press the button to confirm your email. If this was not you, simply ignore this message and nothing will happen.')],
    button: { href: `${base}/circles/confirm?t=${token}`, label: E('Confirm my place') },
    foot: E('This link works for 48 hours.') }) });
  if (ex.length) {
    const p = ex[0];
    if (p.status === 'pending') {
      if (!deps.skipLimits && await limited(q, 'cxconf:' + hashEmail(email), 3, 1440)) return send(res, 200, joinOk(lang, { emailSent: false, needsConfirm: true }));
      await q(`UPDATE cx_people SET name=$2,country=$3,kind=$4,org=$5,email_domain=$6,repeat=$7,avail_standing=$7,show_name=$8,show_on_map=$9,behalf_claim=$10,lang=$11,confirm_hash=$12,confirm_exp=now()+interval '48 hours',consent_at=now(),policy_version=$13,invite_id=$14,email_canon=$15 WHERE id=$1`,
        [p.id, name, country, kind, org || null, domainOf(email), ...flags, lang, hashToken(token), POLICY, inviteId, emailCanon(email)]);
    } else if ((p.status === 'active' || p.status === 'paused') && inviteId && !p.invited_guest) {
      // Already in, and now arriving with a personal invitation: confirm by email before the invitation
      // is attached, so a forwarded link cannot be attached to someone else's address.
      if (await limited(q, 'cxinv:' + p.id, 3, 1440)) return send(res, 200, joinOk(lang, { already: true, emailSent: false }));
      await q(`UPDATE cx_people SET invite_id=$2, confirm_hash=$3, confirm_exp=now()+interval '48 hours' WHERE id=$1`, [p.id, inviteId, hashToken(token)]);
      const r2 = await sendJoinMail(q, { to: email, kind: 'confirm-invite', subject: E('Please confirm your invitation'), ...letter({ lang, title: E('Please confirm your invitation'), paras: [t('Hello {name},', lang, { name }), E('You already have a place in the bubbles. Press the button to accept your personal invitation. It gives you first call on the seat kept for anyone in an invited bubble. If this was not you, simply ignore this message.')], button: { href: `${base}/circles/confirm?t=${token}`, label: E('Accept my invitation') }, foot: E('This link works for 48 hours.') }) }, deps.fetch);
      return send(res, 200, joinOk(lang, { already: true, emailSent: mailWasSent(r2), token: r2.suppressed ? token : undefined }));
    } else if (p.status === 'active' || p.status === 'paused') {
      // Already confirmed: send a gentle note with their own manage link instead of a second place.
      if (await limited(q, 'cxnote:' + p.id, 2, 1440)) return send(res, 200, joinOk(lang, { already: true, emailSent: false }));
      const mt = newToken();
      await q(`UPDATE cx_people SET manage_hash=$2 WHERE id=$1`, [p.id, hashToken(mt)]);
      const rAlready = await sendJoinMail(q, { to: email, kind: 'already', subject: E('You are already in'), ...letter({ lang, title: E('You are already in'), paras: [t('Hello {name},', lang, { name }), E('Your name is already forward for the bubbles. One place per person, so there is nothing more to do.')], button: { href: `${base}/circles/manage?t=${mt}`, label: E('See or change my place') } }) }, deps.fetch);
      return send(res, 200, joinOk(lang, { already: true, emailSent: mailWasSent(rAlready) }));
    } else return send(res, 200, { ok: true });
  } else {
    await q(`INSERT INTO cx_people(email,name,country,kind,org,email_domain,repeat,avail_standing,show_name,show_on_map,behalf_claim,lang,confirm_hash,confirm_exp,policy_version,invite_id,email_canon)
      VALUES($1,$2,$3,$4,$5,$6,$7,$7,$8,$9,$10,$11,$12,now()+interval '48 hours',$13,$14,$15)`,
      [email, name, country, kind, org || null, domainOf(email), ...flags, lang, hashToken(token), POLICY, inviteId, emailCanon(email)]);
  }
  const r = await sendJoinMail(q, confirmLetter(), deps.fetch);
  return send(res, 200, joinOk(lang, { emailSent: mailWasSent(r), needsConfirm: true, token: r.suppressed ? token : undefined }));
}

export async function confirm(req, res, q, deps = {}) {
  const b = await readBody(req);
  const token = String(b.t || '');
  let lang = pickLang(req);
  const rows = token ? await q(`SELECT * FROM cx_people WHERE confirm_hash=$1`, [hashToken(token)]) : [];
  if (!rows.length) return html(res, 400, P.messagePage({ lang, title: t('This link has already been used', lang), lines: [t('If you have already confirmed, you are in. Otherwise, please put your name forward again.', lang)], button: { href: '/circles#join', label: t('Put my name forward', lang) } }));
  const p = rows[0];
  if (p.lang) lang = p.lang;
  if (new Date(p.confirm_exp) < new Date()) return html(res, 400, P.messagePage({ lang, title: t('This link has expired', lang), lines: [t('Links last 48 hours. Please put your name forward again and we will send a fresh one.', lang)], button: { href: '/circles#join', label: t('Put my name forward', lang) } }));
  if (p.status === 'active' || p.status === 'paused') {
    // Someone already in, accepting a personal invitation. Nothing else about their place changes.
    await q(`UPDATE cx_people SET confirm_hash=NULL WHERE id=$1`, [p.id]);
    const got = p.invite_id ? await INV.claimInvite(q, p.invite_id, p.id) : false;
    await log(q, 'person', got ? 'invite-claim' : 'invite-unavailable', p.id, null);
    return html(res, 200, P.messagePage({ lang, title: got ? t('Your invitation is accepted', lang) : t('This invitation is no longer available', lang), lines: [got
      ? t('Thank you, {name}. In any week you confirm, you have first call on the seat kept for anyone in an invited bubble.', lang, { name: P.esc(p.name) })
      : t('Your place in the bubbles is unchanged, and you are still very welcome.', lang)] }));
  }
  const behalfOk = p.behalf_claim && !!p.org && !isFreemail(p.email);
  const mt = newToken();
  const now = new Date();
  const week = upcomingDrawWeek(now);
  await q(`UPDATE cx_people SET status='active', confirmed_at=$2, in_pool=TRUE, waiting_since=$2, confirm_hash=NULL, behalf_ok=$3, manage_hash=$4, avail_for_week=$5, avail_standing=COALESCE(avail_standing, repeat, FALSE) WHERE id=$1`, [p.id, now.toISOString(), behalfOk, hashToken(mt), week]);
  const c = countdown(now);
  const next = c.phase === 'before' ? weekOpens(1) : weekOpens(Math.min(TOTAL_WEEKS, c.week + 1));
  const capacity = behalfOk ? t('on behalf of {org} (@{domain})', lang, { org: p.org, domain: p.email_domain }) : t('in a personal capacity', lang);
  // The Founding Record (a "Dated Record" from 1 January 2027): a numbered, dated record that they stepped forward.
  const guest = p.invite_id ? await INV.claimInvite(q, p.invite_id, p.id) : false;
  if (p.invite_id) await log(q, 'person', guest ? 'invite-claim' : 'invite-unavailable', p.id, null);
  const { rec, token: rt } = await REC.ensureFounding(q, { ...p, confirmed_at: now });
  await sendMail(q, { to: p.email, ...REC.foundingEmail(rec, { recordLink: REC.recordUrl(baseUrl(req), rt), manageLink: `${baseUrl(req)}/circles/manage?t=${mt}`, nextDraw: next, lang }) }, deps.fetch);
  await log(q, 'person', 'confirm', p.id, capacity);
  return html(res, 200, P.messagePage({ lang, title: t('You are in', lang), lines: [
    p.kind === 'ai' ? t('Your AI is in.', lang) : t('Thank you, {name}. Your name is forward {capacity}.', lang, { name: P.esc(p.name), capacity: P.esc(capacity) }),
    t('The next groups open on {date}. To be in one, confirm on your place page before {cutoff}, with one of two choices: “I have an idea to share” or “I’m here to judge”. We will remind you by email.', lang, { date: `<b>${P.esc(awst(next, false))}</b>`, cutoff: P.esc(awst(new Date(+next - WK.CONFIRM_CUTOFF_H * 36e5), true, lang)) }),
    t('We have also sent you your record by email: a dated record that you stepped forward, to keep.', lang)], button: { href: `/circles/manage?t=${encodeURIComponent(mt)}#confirm`, label: t('See or change my place', lang) } }));
}

/** A person's place link: their manage link, or (after they said yes) their personal invitation link, which keeps working as their login. */
async function personByToken(q, token) {
  if (!token || token.length > 200) return [];
  const h = hashToken(token);
  const r = await q(`SELECT * FROM cx_people WHERE manage_hash=$1 AND status IN ('active','paused')`, [h]);
  if (r.length) return r;
  const k = INV.credentialHash(token); // the long invitation token or its short code (t1087u)
  if (!k) return [];
  return q(`SELECT p.* FROM cx_invites i JOIN cx_people p ON p.id=i.person_id WHERE i.${k.col}=$1 AND i.status='claimed' AND p.status IN ('active','paused')`, [k.h]);
}
/** GET of a personal invitation that was already accepted: it is their login.
 *  In a bubble that is open now: straight into the bubble. Otherwise: their place (availability, record). */
async function inviteLogin(req, res, q, inv, token) {
  const m = (await q(`SELECT m.id FROM cx_members m JOIN cx_circles c ON c.id=m.circle_id JOIN cx_people p ON p.id=m.person_id
    WHERE m.person_id=$1 AND m.status<>'removed' AND p.status<>'blocked' AND c.status='open' AND c.fades_at > now() ORDER BY c.id DESC LIMIT 1`, [inv.person_id]))[0];
  res.setHeader('Cache-Control', 'no-store'); res.setHeader('Referrer-Policy', 'no-referrer');
  if (m) {
    setSession(res, 'cx_m', { m: m.id }, 30);
    await q(`UPDATE cx_members SET last_seen=now() WHERE id=$1`, [m.id]);
    res.statusCode = 302; res.setHeader('Location', '/circles/room'); return res.end();
  }
  res.statusCode = 302; res.setHeader('Location', `/circles/manage?t=${encodeURIComponent(token)}`); return res.end();
}
export async function manage(req, res, q) {
  const u = new URL(req.url, 'http://x');
  const b = req.method === 'POST' ? await readBody(req) : {};
  const token = String(b.t || u.searchParams.get('t') || '');
  let lang = pickLang(req);
  const rows = await personByToken(q, token);
  if (!rows.length) return html(res, 400, P.messagePage({ lang, title: t('This link is no longer active', lang), lines: [t('Please write to contact@theperthagreement.com and we will help.', lang)] }));
  const p = rows[0];
  if (p.lang) lang = p.lang;
  // Weekly confirmation (4 Dec 2026): the week a confirmation made now counts for (closes 24 hours before it opens).
  const week = WK.confirmWeek(new Date());
  if (req.method === 'POST') {
    // "avail-yes" is the older one-button form (still in letters already sent): it confirms as a judge.
    const role = b.op === 'confirm-idea' ? 'idea' : (b.op === 'confirm-judge' || b.op === 'avail-yes') ? 'judge' : null;
    if (role) {
      const r = await WK.confirmFor(q, p, { role });
      if (r.error) return html(res, 400, P.messagePage({ lang, title: t('Hello, {name}', lang, { name: P.esc(p.name) }), lines: [t(r.error, lang)], button: { href: `/circles/manage?t=${encodeURIComponent(token)}`, label: t('See or change my place', lang) } }));
    }
    if (b.op === 'avail-no') await WK.unconfirm(q, p);
    // "Keep me available every week" is now a weekly one-tap reminder. It never seats anyone by itself.
    if (b.op === 'standing-on') await q(`UPDATE cx_people SET avail_standing=TRUE, repeat=TRUE, quiet_count=0, avail_nudged_at=NULL WHERE id=$1`, [p.id]);
    if (b.op === 'standing-off') await q(`UPDATE cx_people SET avail_standing=FALSE, repeat=FALSE WHERE id=$1`, [p.id]);
    if (b.op === 'pause') { await WK.unconfirm(q, p); await q(`UPDATE cx_people SET in_pool=FALSE, repeat=FALSE, avail_standing=FALSE, avail_for_week=NULL, status='paused' WHERE id=$1`, [p.id]); }
    if (b.op === 'resume') await q(`UPDATE cx_people SET in_pool=TRUE, status='active', quiet_count=0, waiting_since=now() WHERE id=$1`, [p.id]);
    if (b.op === 'details') {
      // From the thank-you page after a one-click yes: an optional name and a country. Nothing else changes.
      const nm = clean(b.name, 80), cc = String(b.country || '').toUpperCase();
      if (nm) await q(`UPDATE cx_people SET name=$2 WHERE id=$1`, [p.id, nm]);
      if (COUNTRIES[cc]) await q(`UPDATE cx_people SET country=$2 WHERE id=$1`, [p.id, cc]);
    }
    if (b.op === 'delete') {
      await SH.dropSharesOf(q, p.id);
      await q(`DELETE FROM cx_people WHERE id=$1`, [p.id]);
      await log(q, 'person', 'delete-self', p.id, null);
      return html(res, 200, P.messagePage({ lang, title: t('Your details are deleted', lang), lines: [t('Thank you for taking part. Your details, messages and dated record have been removed, and its page no longer opens. Any reflection your bubble already wrote together is kept, without your name.', lang)] }));
    }
    await log(q, 'person', b.op, p.id, null);
    return html(res, 303, '', { Location: `/circles/manage?t=${encodeURIComponent(token)}` });
  }
  const recTok = await REC.foundingTokenOf(q, p.id);
  const fresh = await q(`SELECT * FROM cx_people WHERE id=$1`, [p.id]);
  const me = fresh[0] || p;
  const standing = !!me.avail_standing;
  const mine = await WK.confirmationOf(q, me.id, week);
  const btn = (op, label, ghost) => `<form method="post" action="/circles/manage" style="display:inline-block;margin:6px"><input type="hidden" name="t" value="${P.esc(token)}"><input type="hidden" name="op" value="${op}"><button class="btn${ghost ? ' ghost' : ''}">${label}</button></form>`;
  const cutoff = week ? awst(WK.confirmCutoff(week), true, lang) : '';
  const availLine = me.status === 'paused'
    ? t('Your place is paused. You will not be drawn until you come back.', lang)
    : !week ? t('Confirmations for the 33 weeks have closed.', lang)
    : mine
      ? (mine.role === 'idea' ? t('You are confirmed for week {week}, with an idea to share.', lang, { week }) : t('You are confirmed for week {week}, as a judge.', lang, { week }))
        + ' ' + t('You can change this until {cutoff}.', lang, { cutoff })
      : t('You have not confirmed for week {week}. To be in a bubble that week, choose one of the two buttons below before {cutoff}.', lang, { week, cutoff });
  const remindLine = me.status === 'paused' ? '' : standing ? t('You get a one-tap reminder each week. It does not put you in a bubble by itself.', lang) : '';
  const joinedDetail = `${P.esc(t(P.KIND_LABEL[me.kind], lang))}, ${P.esc(P.countryName(me.country))}${me.behalf_ok ? ', ' + t('on behalf of {org} (@{domain})', lang, { org: P.esc(me.org), domain: '' }).replace(' (@)', '') : me.kind === 'ai' ? '' : ', ' + t('in a personal capacity', lang)}`; // an AI joins as an AI, not in a personal capacity
  return html(res, 200, P.messagePage({ lang, title: t('Hello, {name}', lang, { name: P.esc(me.name) }), lines: [
    availLine, ...(remindLine ? [remindLine] : []),
    t('Joined as: {detail}', lang, { detail: joinedDetail }),
    `${t('Leave your title at the door.', lang)} ${t('Bring your wisdom to the table.', lang)}`],
    extra: `${recTok ? `<p style="margin-top:18px"><a class="btn" href="/circles/record/${P.esc(recTok)}">${t('See my record', lang)}</a></p>` : ''}<div id="confirm" style="margin-top:18px">${me.status !== 'paused' && week ? `${mine?.role === 'idea' ? '' : btn('confirm-idea', t('I have an idea to share', lang))}${mine?.role === 'judge' ? '' : btn('confirm-judge', t('I’m here to judge', lang))}${mine ? btn('avail-no', t('I can’t take part in week {week}', lang, { week }), true) : ''}` : ''}${standing ? btn('standing-off', t('Stop the weekly reminder', lang), true) : btn('standing-on', t('Send me a reminder each week', lang), true)}${me.status === 'paused' ? btn('resume', t('Come back', lang)) : btn('pause', t('Step back for now', lang), true)}${btn('delete', t('Delete my details', lang), true)}</div>` }));
}

export async function available(req, res, q) {
  const u = new URL(req.url, 'http://x');
  const b = req.method === 'POST' ? await readBody(req) : {};
  const token = String(b.t || u.searchParams.get('t') || '');
  let lang = pickLang(req);
  const rows = await personByToken(q, token);
  if (!rows.length) return html(res, 400, P.messagePage({ lang, title: t('This link is no longer active', lang), lines: [t('Please write to contact@theperthagreement.com and we will help.', lang)] }));
  const p = rows[0];
  if (p.lang) lang = p.lang;
  const week = WK.confirmWeek(new Date());
  if (req.method !== 'POST') {
    const btn = (op, label, ghost) => `<form method="post" action="/circles/available" style="display:inline-block;margin:6px"><input type="hidden" name="t" value="${P.esc(token)}"><input type="hidden" name="op" value="${op}"><button class="btn${ghost ? ' ghost' : ''}">${label}</button></form>`;
    return html(res, 200, P.messagePage({ lang, title: t('I’m available next week', lang), lines: [
      week ? `${t('Hello, {name}', lang, { name: P.esc(p.name) })} ${t('Will you take part in week {week}? Confirmations close {cutoff}.', lang, { week, cutoff: awst(WK.confirmCutoff(week), true, lang) })}` : t('Confirmations for the 33 weeks have closed.', lang),
      `${t('Leave your title at the door.', lang)} ${t('Bring your wisdom to the table.', lang)}`],
      extra: `<div style="margin-top:18px">${week ? btn('idea', t('I have an idea to share', lang)) + btn('judge', t('I’m here to judge', lang)) : ''}${btn('standing', t('Send me a reminder each week', lang), true)}${btn('no', t('Not this week', lang), true)}</div><p class="tiny" style="margin-top:16px">${t('We ask for a press, rather than confirming on open, so email scanners cannot change your place by accident.', lang)}</p>` }));
  }
  if (b.op === 'no') await WK.unconfirm(q, p);
  else if (b.op === 'standing') await q(`UPDATE cx_people SET avail_standing=TRUE, repeat=TRUE, quiet_count=0, avail_nudged_at=NULL WHERE id=$1`, [p.id]);
  else { // 'idea', 'judge', or the older 'yes' (a judge)
    const r = await WK.confirmFor(q, p, { role: b.op === 'idea' ? 'idea' : 'judge' });
    if (r.error) return html(res, 400, P.messagePage({ lang, title: t('Hello, {name}', lang, { name: P.esc(p.name) }), lines: [t(r.error, lang)] }));
  }
  await log(q, 'person', 'available:' + (b.op || 'yes'), p.id, String(week));
  return html(res, 303, '', { Location: `/circles/manage?t=${encodeURIComponent(token)}` });
}

// ---------- the private circle ----------
async function memberFromReq(req, q) {
  const s = session(req, 'cx_m');
  if (!s?.m) return null;
  const r = await q(`SELECT m.*, c.status cstatus, c.fades_at, p.status pstatus FROM cx_members m JOIN cx_circles c ON c.id=m.circle_id JOIN cx_people p ON p.id=m.person_id WHERE m.id=$1`, [s.m]);
  if (!r.length || r[0].status === 'removed' || r[0].pstatus === 'blocked') return null;
  return r[0];
}
export async function magic(req, res, q, token) {
  const r = await q(`SELECT m.id, m.status FROM cx_members m WHERE m.token_hash=$1`, [hashToken(token)]);
  if (!r.length || r[0].status === 'removed') return html(res, 404, P.messagePage({ lang: pickLang(req), title: t('This bubble link was not recognised', pickLang(req)), lines: [t('Please use the link in your most recent bubble email.', pickLang(req))] }));
  setSession(res, 'cx_m', { m: r[0].id }, 30);
  await q(`UPDATE cx_members SET last_seen=now() WHERE id=$1`, [r[0].id]);
  res.statusCode = 302; res.setHeader('Location', '/circles/room'); res.setHeader('Cache-Control', 'no-store'); res.end();
}
// One new idea per person per bubble week (Kevin, 23 Nov 2026). Improvements to ideas and comments stay unlimited.
// Counts the person's own offered ideas this week (any bubble that week, held ones too), never improvements or carried cards.
export const IDEA_LIMIT_MSG = 'You’ve shared your idea for this week. You can still improve others’ ideas.';
/** 1 when this person already has an active new idea this bubble week (their slot is taken), else 0. */
export async function ideaUsed(q, me) {
  const r = await q(`SELECT count(*)::int n FROM cx_idea_slots WHERE person_id=$1 AND week_no=(SELECT week_no FROM cx_circles WHERE id=$2)`, [me.person_id, me.circle_id]);
  return r[0].n;
}
/** A post id from the request: a positive whole number that fits the column, else null (never a crash). */
/** Distinct open reports from members of the bubble that suspend someone automatically (a majority of five). */
export const SUSPEND_AFTER = 3;
// The strict id check lives in guard.js, shared with the practice round (23 Nov 2026).
export { postId };
export const PICK_MSG = 'Please choose an idea.';
export const OWN_VOTE_MSG = 'Nobody votes on their own idea. The others in your bubble decide.';
/** True when this idea is the reader's own (written in this bubble, not carried or handed in): their vote would not count. */
async function ownIdea(q, id, me) { return !!(await q(`SELECT 1 FROM cx_posts WHERE id=$1 AND member_id=$2 AND placed IS NULL AND carry_of IS NULL`, [id, me.id])).length; }
export const HELD_EDIT_MSG = 'This idea is on hold for now, so it can\u2019t be edited yet.';
export const WITHDRAW_MSG = 'Only the person who shared an idea can withdraw it.';
export async function roomState(q, me) {
  const c = (await q(`SELECT * FROM cx_circles WHERE id=$1`, [me.circle_id]))[0];
  const members = await q(`SELECT m.id, m.status, m.posts, m.agreed, m.seat FROM cx_members m WHERE m.circle_id=$1 ORDER BY m.id`, [c.id]);
  const posts = await q(`SELECT id, parent_id, member_id, body, is_idea, idea_no, edited_at, status, screen_reason, created_at, carry_of, placed, improves_post_id, card_id FROM cx_posts WHERE circle_id=$1 AND (status='visible' OR member_id=$2) ORDER BY created_at, id`, [c.id, me.id]);
  const myVotes = (await q(`SELECT post_id FROM cx_votes WHERE circle_id=$1 AND member_id=$2`, [c.id, me.id])).map(v => v.post_id);
  const open = c.status === 'open' && new Date(c.fades_at) > new Date();
  const myObj = (await q(`SELECT post_id FROM cx_objections WHERE circle_id=$1 AND member_id=$2`, [c.id, me.id])).map(r => r.post_id);
  const cardIds = [...new Set(posts.map(p => p.card_id).filter(Boolean))];
  const objByCard = new Map();
  if (cardIds.length) {
    const rows = await q(`SELECT DISTINCT ON (card_id) card_id, reason FROM cx_objections WHERE card_id = ANY($1::int[]) AND reason <> '' ORDER BY card_id, created_at DESC, id DESC`, [cardIds]);
    for (const r of rows) objByCard.set(r.card_id, r.reason);
  }
  for (const p of posts) { if (p.card_id && objByCard.get(p.card_id)) p.objection = objByCard.get(p.card_id); }
  const myRanks = new Map((await q(`SELECT post_id, rank FROM cx_ranks WHERE circle_id=$1 AND member_id=$2`, [c.id, me.id])).map(r => [r.post_id, r.rank]));
  // Optional "Show my region" (23 Nov 2026). Not offered in AI bubbles (AIs are never described by country).
  // While the bubble is open nobody's region leaves the server, except the reader's own, to the reader.
  // Once it closes, members who chose it show their broad region; everyone else shows only their number.
  // A member who switched it on can always switch it off again (also after the close); switching on needs an open seat.
  const regionsOn = (c.stream || 'invited') !== 'ai';
  const myCountry = regionsOn ? (await q(`SELECT country FROM cx_people WHERE id=$1`, [me.person_id]))[0]?.country : null;
  const shown = new Map();
  if (regionsOn && !open) for (const r of await q(`SELECT m.id, p.country FROM cx_members m JOIN cx_people p ON p.id=m.person_id WHERE m.circle_id=$1 AND m.show_region AND m.status IN ('member','left')`, [c.id])) { const g = regionOf(r.country); if (g) shown.set(r.id, g); }
  return {
    circle: { code: c.code, week: c.week_no, stream: c.stream || 'invited', seats: supportSeats(c.stream, members.length), total: TOTAL_WEEKS, status: open ? 'open' : 'faded', opens_at: c.opens_at, fades_at: c.fades_at, mix: c.mix,
      reflection: { strongest: c.reflection_strongest, differ: c.reflection_differ, open: c.reflection_open, version: c.reflection_version, status: c.reflection_status } },
    // Votes are private: the room never carries counts, supports or who voted, only the reader's own choice.
    // inviteOrg: the organisation on the reader's own invitation (only they see it, for their own share choice).
    me: { agreed: me.agreed, seat: members.find(m => m.id === me.id)?.seat || null, ideaShared: (await ideaUsed(q, me)) >= 1, inviteOrg: await SH.orgFor(q, me.person_id), canShare: ['member', 'left'].includes(me.status),
      region: regionsOn ? { offered: !!regionOf(myCountry) && ((open && me.status === 'member') || !!me.show_region), canOn: open && me.status === 'member', on: !!me.show_region, area: regionOf(myCountry) } : null },
    // The reader's own public shares only (state pending / public / notpublished), never anyone else's.
    shares: await SH.myShares(q, me),
    // Anonymous roster: a stable neutral number per bubble (draw order), nothing else about anyone.
    members: members.map((m, i) => ({ n: i + 1, me: m.id === me.id, posts: m.posts, agreed: m.agreed, active: m.status === 'member', ...(shown.has(m.id) ? { region: shown.get(m.id) } : {}) })),
    // Blind posts: no author reference of any kind leaves the server; only "mine" for the reader's own words.
    posts: posts.map(({ member_id, ...p }) => ({ ...p, mine: member_id === me.id && !p.placed, carried: !!p.carry_of, rising: p.placed === 'rising', fromOpen: p.placed === 'open', ranked: RANKED_PLACES.includes(p.placed), myRank: myRanks.get(p.id) || null, improves: p.improves_post_id || null, placed: undefined, improves_post_id: undefined, my: myVotes.includes(p.id) ? 'yes' : myObj.includes(p.id) ? 'no' : null, screen_reason: member_id === me.id ? p.screen_reason : undefined })),
    question: P.QUESTION,
    translateServer: process.env.CIRCLES_TRANSLATE === 'gateway' || WK.translationOn()
  };
}
export async function roomApi(req, res, q, action) {
  const me = await memberFromReq(req, q);
  if (!me) return send(res, 401, { error: 'Please open your circle from the link in your email.' });
  if (action === 'room') { await q(`UPDATE cx_members SET last_seen=now() WHERE id=$1`, [me.id]); return send(res, 200, await roomState(q, me)); }
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
  const b = await readBody(req);
  // Sharing one's own idea publicly, or withdrawing it, works at any time, also after the bubble fades.
  if (action === 'share' || action === 'unshare') {
    const r = action === 'share' ? await SH.shareIdea(q, me, b) : await SH.withdrawShare(q, me, b);
    if (r.body.ok) await log(q, 'member', action === 'share' ? 'share-public' : 'share-withdraw', me.id, 'post ' + (postId(b.post_id) || ''));
    return send(res, r.code, r.body);
  }
  const open = me.cstatus === 'open' && new Date(me.fades_at) > new Date() && me.status === 'member';
  // "Show my region to my bubble when the vote closes": switching ON only while the bubble is open and the member
  // is active; switching OFF works at any time, also after the close and after stepping away.
  if (action === 'region') {
    if (await limited(q, 'cxregion:' + me.id, 60, 60)) return send(res, 429, { error: 'Please wait a little.' });
    const on = b.on === true || b.on === 'on' || b.on === 1 || b.on === '1' || b.on === 'true';
    if (on) {
      const st = (await q(`SELECT stream FROM cx_circles WHERE id=$1`, [me.circle_id]))[0]?.stream;
      if (st === 'ai') return send(res, 400, { error: 'Not available in AI bubbles.' });
      if (!open) return send(res, 409, { error: 'This circle has faded. Thank you for taking part.' });
    }
    await q(`UPDATE cx_members SET show_region=$2 WHERE id=$1`, [me.id, on]);
    return send(res, 200, { ok: true, on });
  }
  if (!open && action !== 'translate') return send(res, 409, { error: 'This circle has faded. Thank you for taking part.' });
  switch (action) {
    case 'post': {
      if (await limited(q, 'cxpost:' + me.id, 40, 60)) return send(res, 429, { error: 'Please pause for a little while before posting again.' });
      const text = clean(b.body, 4000, true);
      if (text.length < 1) return send(res, 400, { error: 'Please write something first.' });
      const parent = b.parent_id ? postId(b.parent_id) : null;
      if (b.parent_id && !parent) return send(res, 400, { error: 'That message is no longer here.' });
      if (parent && !(await q(`SELECT 1 FROM cx_posts WHERE id=$1 AND circle_id=$2`, [parent, me.circle_id])).length) return send(res, 400, { error: 'That message is no longer here.' });
      const s = screen(text);
      let r;
      if (b.is_idea) {
        // One statement, so the slot claim and the idea stand or fall together: of five simultaneous tries, one wins.
        r = await q(`WITH nid AS (SELECT nextval(pg_get_serial_sequence('cx_posts','id')) AS id),
          slot AS (INSERT INTO cx_idea_slots(person_id, week_no, post_id) SELECT $7, (SELECT week_no FROM cx_circles WHERE id=$1), nid.id FROM nid ON CONFLICT DO NOTHING RETURNING post_id)
          INSERT INTO cx_posts(id,circle_id,member_id,parent_id,body,is_idea,status,screen_reason) SELECT post_id,$1,$2,$3,$4,TRUE,$5,$6 FROM slot RETURNING id,status`,
          [me.circle_id, me.id, parent, text, s.hold ? 'held' : 'visible', s.hold ? s.reason : null, me.person_id]);
        if (!r.length) return send(res, 409, { error: IDEA_LIMIT_MSG, limit: 'idea' });
      } else r = await q(`INSERT INTO cx_posts(circle_id,member_id,parent_id,body,is_idea,status,screen_reason) VALUES($1,$2,$3,$4,FALSE,$5,$6) RETURNING id,status`,
        [me.circle_id, me.id, parent, text, s.hold ? 'held' : 'visible', s.hold ? s.reason : null]);
      await q(`UPDATE cx_members SET posts=posts+1, last_seen=now() WHERE id=$1`, [me.id]);
      return send(res, 200, { ok: true, id: r[0].id, status: r[0].status, notice: s.hold ? 'Only you can see this message for now.' : s.notice === 'contact' ? 'You shared contact details. That is fine if your circle wants to talk elsewhere.' : null });
    }
    case 'idea': {
      const id = postId(b.post_id);
      if (!id) return send(res, 400, { error: PICK_MSG });
      // Only the author's own words: never a card handed in from elsewhere (carried, rising or from open bubbles),
      // even though the host seat formally holds those.
      if (!b.on) {
        const w = await q(`WITH w AS (UPDATE cx_posts SET is_idea=FALSE WHERE id=$1 AND member_id=$2 AND circle_id=$3 AND is_idea AND placed IS NULL AND carry_of IS NULL RETURNING id),
          d AS (DELETE FROM cx_idea_slots s USING w WHERE s.post_id=w.id RETURNING 1) SELECT (SELECT count(*)::int FROM w) n`, [id, me.id, me.circle_id]);
        if (!w[0].n) return send(res, 403, { error: WITHDRAW_MSG });
        return send(res, 200, { ok: true });
      }
      const cur = (await q(`SELECT is_idea, improves_post_id FROM cx_posts WHERE id=$1 AND member_id=$2 AND circle_id=$3 AND placed IS NULL AND carry_of IS NULL`, [id, me.id, me.circle_id]))[0];
      if (!cur) return send(res, 403, { error: 'Only your own messages can be offered as an idea.' });
      if (cur.is_idea) return send(res, 200, { ok: true });
      if (cur.improves_post_id) { await q(`UPDATE cx_posts SET is_idea=TRUE WHERE id=$1 AND member_id=$2`, [id, me.id]); return send(res, 200, { ok: true }); }
      const on = await q(`WITH slot AS (INSERT INTO cx_idea_slots(person_id, week_no, post_id) SELECT $3, (SELECT week_no FROM cx_circles WHERE id=$4), $1 ON CONFLICT DO NOTHING RETURNING post_id)
        UPDATE cx_posts SET is_idea=TRUE WHERE id IN (SELECT post_id FROM slot) AND member_id=$2 RETURNING id`, [id, me.id, me.person_id, me.circle_id]);
      if (!on.length) return send(res, 409, { error: IDEA_LIMIT_MSG, limit: 'idea' });
      return send(res, 200, { ok: true });
    }
    case 'vote': {
      // A light limit on picking (23 Nov 2026): 120 changes an hour per person across Yes / No and 1st / 2nd / 3rd.
      if (await limited(q, 'cxpick:' + me.id, PICKS_PER_HOUR, 60)) return send(res, 429, { error: 'Please wait a little.' });
      const id = postId(b.post_id);
      if (!id) return send(res, 400, { error: 'Please choose an idea to support.' });
      const ok = await q(`SELECT 1 FROM cx_posts WHERE id=$1 AND circle_id=$2 AND is_idea AND status='visible' AND (placed IS NULL OR NOT (placed = ANY($3::text[])))`, [id, me.circle_id, RANKED_PLACES]);
      if (!ok.length) return send(res, 400, { error: 'Only offered ideas can be supported.' });
      if (await ownIdea(q, id, me)) return send(res, 400, { error: OWN_VOTE_MSG });
      const have = await q(`SELECT 1 FROM cx_votes WHERE circle_id=$1 AND member_id=$2 AND post_id=$3`, [me.circle_id, me.id, id]);
      if (have.length) await q(`DELETE FROM cx_votes WHERE circle_id=$1 AND member_id=$2 AND post_id=$3`, [me.circle_id, me.id, id]);
      else await q(`INSERT INTO cx_votes(circle_id,member_id,post_id) VALUES($1,$2,$3) ON CONFLICT (circle_id, member_id, post_id) DO NOTHING`, [me.circle_id, me.id, id]);
      const myVotes = (await q(`SELECT post_id FROM cx_votes WHERE circle_id=$1 AND member_id=$2`, [me.circle_id, me.id])).map(v => v.post_id);
      return send(res, 200, { ok: true, votes: myVotes });
    }
    case 'choose': {
      // A light limit on picking (23 Nov 2026): 120 changes an hour per person across Yes / No and 1st / 2nd / 3rd.
      if (await limited(q, 'cxpick:' + me.id, PICKS_PER_HOUR, 60)) return send(res, 429, { error: 'Please wait a little.' });
      // 👍 Yes / 👎 No on one idea, changeable while the bubble is open. Yes is a support (the majority rule counts
      // only these); No is a private "not yet" with an optional reason. choice null clears both.
      const id = postId(b.post_id);
      if (!id) return send(res, 400, { error: 'Please choose an idea.' });
      const p = await q(`SELECT card_id, member_id, placed, carry_of FROM cx_posts WHERE id=$1 AND circle_id=$2 AND is_idea AND status='visible' AND (placed IS NULL OR NOT (placed = ANY($3::text[])))`, [id, me.circle_id, RANKED_PLACES]);
      if (!p.length) return send(res, 400, { error: 'Only offered ideas can be voted on.' });
      // No self-vote (4 Dec 2026): the author's own Yes or No would not count, so it is not taken.
      if (p[0].member_id === me.id && !p[0].placed && !p[0].carry_of) return send(res, 400, { error: OWN_VOTE_MSG });
      const choice = b.choice === 'yes' || b.choice === 'no' ? b.choice : null;
      if (choice !== 'yes') await q(`DELETE FROM cx_votes WHERE circle_id=$1 AND member_id=$2 AND post_id=$3`, [me.circle_id, me.id, id]);
      if (choice !== 'no') await q(`DELETE FROM cx_objections WHERE post_id=$1 AND member_id=$2`, [id, me.id]);
      if (choice === 'yes') await q(`INSERT INTO cx_votes(circle_id,member_id,post_id) VALUES($1,$2,$3) ON CONFLICT (circle_id, member_id, post_id) DO NOTHING`, [me.circle_id, me.id, id]);
      if (choice === 'no') await q(`INSERT INTO cx_objections(card_id,post_id,circle_id,member_id,week_no,reason) VALUES($1,$2,$3,$4,(SELECT week_no FROM cx_circles WHERE id=$3),'')
        ON CONFLICT (post_id, member_id) DO NOTHING`, [p[0].card_id || null, id, me.circle_id, me.id]);
      return send(res, 200, { ok: true, choice });
    }
    case 'rank': {
      // A light limit on picking (23 Nov 2026): 120 changes an hour per person across Yes / No and 1st / 2nd / 3rd.
      if (await limited(q, 'cxpick:' + me.id, PICKS_PER_HOUR, 60)) return send(res, 429, { error: 'Please wait a little.' });
      // 1st, 2nd or 3rd on an idea handed in from earlier bubbles (23 Nov 2026). Each place is used once per person:
      // picking a place moves it here from any other idea. rank null clears this idea. Private: no counts, no names.
      const id = postId(b.post_id);
      if (!id) return send(res, 400, { error: 'Please choose an idea.' });
      const rank = [1, 2, 3].includes(Number(b.rank)) ? Number(b.rank) : null;
      if (b.rank != null && !rank) return send(res, 400, { error: 'Please choose 1st, 2nd or 3rd.' });
      const ok = await q(`SELECT 1 FROM cx_posts WHERE id=$1 AND circle_id=$2 AND is_idea AND status='visible' AND placed = ANY($3::text[])`, [id, me.circle_id, RANKED_PLACES]);
      if (!ok.length) return send(res, 400, { error: 'Only ideas from earlier bubbles are ranked.' });
      if (rank) {
        const n = (await q(`SELECT count(*)::int n FROM cx_posts WHERE circle_id=$1 AND is_idea AND status='visible' AND placed = ANY($2::text[])`, [me.circle_id, RANKED_PLACES]))[0].n;
        if (rank > n) return send(res, 400, { error: 'Please choose 1st, 2nd or 3rd.' });
      }
      await q(`DELETE FROM cx_ranks WHERE circle_id=$1 AND member_id=$2 AND (post_id=$3 OR rank=$4)`, [me.circle_id, me.id, id, rank || 0]);
      if (rank) await q(`INSERT INTO cx_ranks(circle_id,member_id,post_id,rank) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING`, [me.circle_id, me.id, id, rank]);
      // Every save marks all of this member's picks as saved now: an idea that arrived earlier was in front of them.
      await q(`UPDATE cx_ranks SET created_at=now() WHERE circle_id=$1 AND member_id=$2`, [me.circle_id, me.id]);
      const mine = await q(`SELECT post_id, rank FROM cx_ranks WHERE circle_id=$1 AND member_id=$2 ORDER BY rank`, [me.circle_id, me.id]);
      return send(res, 200, { ok: true, ranks: mine });
    }
    case 'object': {
      // Reject with a reason: the objection travels with the idea's private record.
      const id = postId(b.post_id);
      const reason = clean(b.reason, 1000, true);
      if (!id) return send(res, 400, { error: 'Please choose an idea.' });
      if (reason.length < 3) return send(res, 400, { error: 'Please give a short reason, so the next circle can learn from it.' });
      const p = await q(`SELECT card_id FROM cx_posts WHERE id=$1 AND circle_id=$2 AND is_idea AND status='visible'`, [id, me.circle_id]);
      if (!p.length) return send(res, 400, { error: 'Only offered ideas can be questioned.' });
      if (await ownIdea(q, id, me)) return send(res, 400, { error: OWN_VOTE_MSG });
      await q(`DELETE FROM cx_votes WHERE circle_id=$1 AND member_id=$2 AND post_id=$3`, [me.circle_id, me.id, id]);
      await q(`INSERT INTO cx_objections(card_id,post_id,circle_id,member_id,week_no,reason) VALUES($1,$2,$3,$4,(SELECT week_no FROM cx_circles WHERE id=$3),$5)
        ON CONFLICT (post_id, member_id) DO UPDATE SET reason=EXCLUDED.reason`, [p[0].card_id || null, id, me.circle_id, me.id, reason]);
      return send(res, 200, { ok: true });
    }
    case 'improve': {
      // Improve: a new version of the idea, linked to the one it came from. The original stays.
      if (await limited(q, 'cxpost:' + me.id, 40, 60)) return send(res, 429, { error: 'Please pause for a little while before posting again.' });
      const id = postId(b.post_id);
      if (!id) return send(res, 400, { error: PICK_MSG });
      const text = clean(b.body, 4000, true);
      if (text.length < 1) return send(res, 400, { error: 'Please write the improved idea first.' });
      const orig = await q(`SELECT member_id, placed, carry_of, status, body FROM cx_posts WHERE id=$1 AND circle_id=$2 AND is_idea`, [id, me.circle_id]);
      const own = orig.length && orig[0].member_id === me.id && !orig[0].placed && !orig[0].carry_of;
      if (own && orig[0].status === 'held') return send(res, 409, { error: HELD_EDIT_MSG });
      if (!orig.length || orig[0].status !== 'visible') return send(res, 400, { error: 'Only offered ideas can be improved.' });
      const s = screen(text);
      // Improving your OWN idea edits it in place: same card, same number, no second card. New wording means a fresh
      // look, so everyone's Yes and No on it are cleared (one statement) and the card shows a gentle "Edited" note.
      if (own) {
        if (text === orig[0].body) return send(res, 200, { ok: true, id, status: 'visible', edited: false });
        const e = await q(`WITH e AS (UPDATE cx_posts SET body=$3, status=$4, screen_reason=$5, edited_at=now() WHERE id=$1 AND member_id=$2 AND status='visible' RETURNING id, status),
          y AS (DELETE FROM cx_votes v USING e WHERE v.post_id=e.id RETURNING 1),
          n AS (DELETE FROM cx_objections o USING e WHERE o.post_id=e.id RETURNING 1)
          SELECT e.id, e.status, (SELECT count(*)::int FROM y) + (SELECT count(*)::int FROM n) cleared FROM e`, [id, me.id, text, s.hold ? 'held' : 'visible', s.hold ? s.reason : null]);
        if (!e.length) return send(res, 409, { error: HELD_EDIT_MSG });
        await q(`UPDATE cx_members SET last_seen=now() WHERE id=$1`, [me.id]);
        // A public copy holds the old words, so it comes off; the author may share the new words if they wish.
        const shareWithdrawn = await SH.withdrawOnEdit(q, me, e[0].id);
        return send(res, 200, { ok: true, id: e[0].id, status: e[0].status, edited: true, cleared: e[0].cleared, shareWithdrawn, notice: s.hold ? 'Only you can see this message for now.' : null });
      }
      const r = await q(`INSERT INTO cx_posts(circle_id,member_id,parent_id,body,is_idea,status,screen_reason,improves_post_id) VALUES($1,$2,$3,$4,TRUE,$5,$6,$3) RETURNING id,status`,
        [me.circle_id, me.id, id, text, s.hold ? 'held' : 'visible', s.hold ? s.reason : null]);
      await q(`UPDATE cx_members SET posts=posts+1, last_seen=now() WHERE id=$1`, [me.id]);
      return send(res, 200, { ok: true, id: r[0].id, status: r[0].status, notice: s.hold ? 'Only you can see this message for now.' : null });
    }
    case 'reflection': {
      const f = [clean(b.strongest, 3000, true), clean(b.differ, 2000, true), clean(b.open, 2000, true)];
      const s = screen(f.join('\n'));
      const r = await q(`UPDATE cx_circles SET reflection_strongest=$2, reflection_differ=$3, reflection_open=$4, reflection_version=reflection_version+1,
          reflection_status=CASE WHEN reflection_status IN ('published','held') THEN reflection_status ELSE 'draft' END WHERE id=$1 AND reflection_version=$5 RETURNING reflection_version`,
        [me.circle_id, ...f, parseInt(b.version, 10) || 0]);
      if (!r.length) { const cur = await q(`SELECT reflection_strongest strongest, reflection_differ differ, reflection_open open, reflection_version version FROM cx_circles WHERE id=$1`, [me.circle_id]); return send(res, 409, { error: 'Someone else in your circle has just edited this. Here is the latest version. Your words are still in the box below so nothing is lost.', current: cur[0] }); }
      await q(`UPDATE cx_members SET agreed=FALSE WHERE circle_id=$1`, [me.circle_id]);
      return send(res, 200, { ok: true, version: r[0].reflection_version, notice: null });
    }
    case 'agree': {
      await q(`UPDATE cx_members SET agreed=$2 WHERE id=$1`, [me.id, !!b.on]);
      const a = await q(`SELECT count(*) FILTER (WHERE agreed)::int yes, count(*) FILTER (WHERE posts>0)::int active FROM cx_members WHERE circle_id=$1 AND status='member'`, [me.circle_id]);
      const ready = a[0].active >= 2 && a[0].yes * 2 > a[0].active;
      if (ready) await q(`UPDATE cx_circles SET reflection_status='submitted', reflection_submitted_at=now() WHERE id=$1 AND reflection_status IN ('none','draft')`, [me.circle_id]);
      return send(res, 200, { ok: true, ready });
    }
    case 'report': {
      const pid = b.post_id ? postId(b.post_id) : null;
      if (b.post_id && !pid) return send(res, 400, { error: 'That message is no longer here.' });
      let reported = b.member_id ? postId(b.member_id) : null;
      if (pid) {
        const p = await q(`SELECT member_id, placed, carry_of FROM cx_posts WHERE id=$1 AND circle_id=$2`, [pid, me.circle_id]);
        if (!p.length) return send(res, 400, { error: 'Not found' });
        // A card handed in from another bubble (carried, rising or from open bubbles) was written by someone who is not
        // here; the host seat only holds it. The card is hidden, and no member is reported.
        if (p[0].placed || p[0].carry_of) {
          await q(`UPDATE cx_posts SET status='held', screen_reason='reported' WHERE id=$1 AND status='visible'`, [pid]);
          await log(q, 'member', 'report-card', me.id, 'post ' + pid + (clean(b.reason, 500) ? ': ' + clean(b.reason, 500) : ''));
          return send(res, 200, { ok: true, message: 'Thank you. The message is hidden.' });
        }
        reported = p[0].member_id;
      }
      if (!reported || reported === me.id) return send(res, 400, { error: 'Not found' });
      // Reports count only against a member of this bubble.
      if (!(await q(`SELECT 1 FROM cx_members WHERE id=$1 AND circle_id=$2`, [reported, me.circle_id])).length) return send(res, 400, { error: 'Not found' });
      await q(`INSERT INTO cx_reports(circle_id,post_id,reporter_id,reported_id,reason) VALUES($1,$2,$3,$4,$5) ON CONFLICT (reporter_id,reported_id) DO UPDATE SET reason=EXCLUDED.reason, post_id=EXCLUDED.post_id, status='open'`,
        [me.circle_id, pid, me.id, reported, clean(b.reason, 500)]);
      if (pid) await q(`UPDATE cx_posts SET status='held', screen_reason='reported' WHERE id=$1 AND status='visible'`, [pid]);
      // Three different members (a majority of five) reporting the same person pauses them until an admin decides
      // (Kevin, 23 Nov 2026 5:28 AM; was two). One report already hides the reported message at once (above).
      const n = await q(`SELECT count(DISTINCT reporter_id)::int n FROM cx_reports WHERE reported_id=$1 AND status='open'`, [reported]);
      if (n[0].n >= SUSPEND_AFTER) { await q(`UPDATE cx_members SET status='suspended' WHERE id=$1 AND status='member'`, [reported]); await q(`UPDATE cx_posts SET status='held', screen_reason=COALESCE(screen_reason,'reported') WHERE member_id=$1 AND status='visible'`, [reported]); }
      await log(q, 'member', 'report', reported, pid ? 'post ' + pid : null);
      return send(res, 200, { ok: true, message: 'Thank you. The message is hidden.' });
    }
    case 'leave': {
      await q(`UPDATE cx_members SET status='left' WHERE id=$1`, [me.id]);
      return send(res, 200, { ok: true });
    }
    case 'translate': {
      const provider = WK.translateProvider();
      if (process.env.CIRCLES_TRANSLATE !== 'gateway' && !provider) return send(res, 501, { error: 'Server translation is off.' });
      if (await limited(q, 'cxtr:' + me.id, 120, 60)) return send(res, 429, { error: 'Please wait a little.' });
      const p = await q(`SELECT body FROM cx_posts WHERE id=$1 AND circle_id=$2 AND (status='visible' OR member_id=$3)`, [postId(b.post_id) || 0, me.circle_id, me.id]);
      if (!p.length) return send(res, 404, { error: 'Not found' });
      const lang = /^[a-z]{2}$/.test(b.lang || '') ? b.lang : 'en';
      if (provider) { // a translation service (switch OFF until the price is approved); read-only
        try { return send(res, 200, { text: (await WK.callProvider(provider, [p[0].body], lang))[0] || '' }); }
        catch { return send(res, 502, { error: 'Translation is not available just now.' }); }
      }
      try {
        const r = await fetch('https://ai-gateway.vercel.sh/v1/chat/completions', { method: 'POST', headers: { authorization: 'Bearer ' + (process.env.AI_GATEWAY_API_KEY || process.env.VERCEL_OIDC_TOKEN), 'content-type': 'application/json' },
          body: JSON.stringify({ model: process.env.CIRCLES_AI_MODEL || 'openai/gpt-4.1-mini', temperature: 0, messages: [{ role: 'system', content: `Translate the user's message into the language with code "${lang}". Reply with the translation only.` }, { role: 'user', content: p[0].body }] }) });
        const j = await r.json();
        return send(res, 200, { text: j.choices?.[0]?.message?.content || '' });
      } catch { return send(res, 502, { error: 'Translation is not available just now.' }); }
    }
  }
  return send(res, 404, { error: 'Not found' });
}

// ---------- public outputs ----------
export async function publicReflections(q, week) {
  // Nothing a circle discusses or votes is ever shown on public pages.
  const rows = await q(`SELECT c.id, c.week_no, c.stream FROM cx_circles c WHERE c.week_no=$1 AND c.reflection_status='published' ORDER BY c.reflection_published_at, c.id`, [week]);
  const out = [];
  for (const r of rows) {
    // AI bubbles are always labelled AI, and never described as people or countries.
    if (r.stream === 'ai') { out.push({ id: r.id, week_no: r.week_no, strongest: '', differ: '', open: '', favourite: null, ideas: [], ai: true, from: `Week ${r.week_no} · An AI bubble` }); continue; }
    const mem = await q(`SELECT p.country FROM cx_members m JOIN cx_people p ON p.id=m.person_id WHERE m.circle_id=$1 AND m.status IN ('member','left') ORDER BY p.country`, [r.id]);
    const countries = [...new Set(mem.map(m => P.countryName(m.country, true)))];
    const list = countries.length > 1 ? countries.slice(0, -1).join(', ') + ' and ' + countries.at(-1) : countries[0] || 'around the world';
    // Bubbles are anonymous: never a name, only the countries the bubble drew from.
    out.push({ id: r.id, week_no: r.week_no, strongest: '', differ: '', open: '', favourite: null, ideas: [], from: `Week ${r.week_no} · A bubble with people from ${list}` });
  }
  return out;
}
export async function publicMap(q) {
  // The map shows people who joined; AI participants are not counted on it.
  const r = await q(`SELECT country, count(*)::int n FROM cx_people WHERE status IN ('active','paused') AND kind<>'ai' AND show_on_map ${process.env.VERCEL_ENV === 'production' ? 'AND NOT is_test' : ''} GROUP BY country`);
  return r.filter(x => COUNTRIES[x.country] && x.country !== 'IQ').map(x => ({ iso: x.country, n: x.n, lat: COUNTRIES[x.country][0], lon: COUNTRIES[x.country][1], name: COUNTRIES[x.country][2] }));
}

// ---------- admin ----------
export async function adminApi(req, res, q) {
  if (!isAdmin(req)) return send(res, 401, { error: 'Login required.' });
  const u = new URL(req.url, 'http://x');
  if (req.method === 'GET') {
    const v = u.searchParams.get('view') || 'overview';
    if (v === 'overview') {
      const c = await q(`SELECT
        (SELECT count(*)::int FROM cx_people WHERE status='pending') pending,
        (SELECT count(*)::int FROM cx_people WHERE status='active') active,
        (SELECT count(*)::int FROM cx_people WHERE status='active' AND in_pool) waiting,
        (SELECT count(*)::int FROM cx_people WHERE status='paused') paused,
        (SELECT count(*)::int FROM cx_people WHERE status='blocked') blocked,
        (SELECT count(*)::int FROM cx_circles WHERE status='open') open_circles,
        (SELECT count(*)::int FROM cx_circles WHERE status='faded') faded_circles,
        (SELECT count(*)::int FROM cx_posts WHERE status='held') held_posts,
        (SELECT count(*)::int FROM cx_reports WHERE status='open') open_reports,
        (SELECT count(*)::int FROM cx_circles WHERE reflection_status='submitted') reflections_waiting,
        (SELECT count(*)::int FROM cx_themes WHERE status='draft') themes_waiting,
        (SELECT count(*)::int FROM cx_ideas WHERE status='forwarded') forwarded_ideas,
        (SELECT count(*)::int FROM cx_ideas WHERE status='carried') carried_ideas,
        (SELECT count(*)::int FROM cx_ideas WHERE status='kept') kept_ideas`);
      const kinds = await q(`SELECT kind, count(*)::int n FROM cx_people WHERE status='active' GROUP BY kind ORDER BY n DESC`);
      const weeks = await q(`SELECT * FROM cx_weeks ORDER BY no DESC LIMIT 10`);
      return send(res, 200, { counts: c[0], kinds, weeks, countdown: countdown(), testMode: testMode(), engine: process.env.CIRCLES_ENGINE === 'on' ? 'on' : 'off', mailAllow: process.env.CIRCLES_EMAIL_ALLOWLIST ? 'allowlist' : 'all' });
    }
    if (v === 'pool') return send(res, 200, { people: (await q(`SELECT id, name, country, kind, org, behalf_ok, status, in_pool, repeat, quiet_count, waiting_since, confirmed_at, is_test, email FROM cx_people ORDER BY created_at DESC LIMIT 500`)).map(p => ({ ...p, email: mask(p.email) })) });
    if (v === 'circles') return send(res, 200, { circles: await q(`SELECT c.id, c.code, c.week_no, c.status, c.kinds, c.mix, c.fades_at, c.reflection_status, c.close_note,
      (SELECT count(*)::int FROM cx_members m WHERE m.circle_id=c.id AND m.posts>0) active, (SELECT count(*)::int FROM cx_posts p WHERE p.circle_id=c.id) posts FROM cx_circles c ORDER BY c.id DESC LIMIT 600`) });
    if (v === 'held') return send(res, 200, { posts: await q(`SELECT p.id, p.circle_id, c.code, p.body, p.screen_reason, p.created_at, pe.name FROM cx_posts p JOIN cx_circles c ON c.id=p.circle_id JOIN cx_members m ON m.id=p.member_id JOIN cx_people pe ON pe.id=m.person_id WHERE p.status='held' ORDER BY p.created_at LIMIT 300`) });
    if (v === 'reports') return send(res, 200, { reports: await q(`SELECT r.id, r.circle_id, c.code, r.reason, r.status, r.created_at, r.post_id, (SELECT body FROM cx_posts WHERE id=r.post_id) body, rp.name reported, rp.id reported_person, rm.id reported_member, rr.name reporter
      FROM cx_reports r JOIN cx_circles c ON c.id=r.circle_id JOIN cx_members rm ON rm.id=r.reported_id JOIN cx_people rp ON rp.id=rm.person_id JOIN cx_members rrm ON rrm.id=r.reporter_id JOIN cx_people rr ON rr.id=rrm.person_id ORDER BY (r.status='open') DESC, r.created_at DESC LIMIT 300`) });
    if (v === 'reflections') {
      const rows = await q(`SELECT c.id, c.code, c.week_no, c.reflection_status, c.reflection_strongest strongest, c.reflection_differ differ, c.reflection_open open FROM cx_circles c WHERE c.reflection_status IN ('submitted','held','published') ORDER BY (c.reflection_status='submitted') DESC, c.week_no DESC, c.id LIMIT 600`);
      const ids = rows.map(r => r.id);
      const ideas = ids.length ? await q(`SELECT i.from_circle_id, i.body, i.status, i.support_count, i.carry_count, i.to_week FROM cx_ideas i WHERE i.from_circle_id = ANY($1::int[]) ORDER BY i.support_count DESC, i.id`, [ids]) : [];
      const by = {};
      for (const i of ideas) (by[i.from_circle_id] ||= []).push(i);
      return send(res, 200, { reflections: rows.map(r => ({ ...r, favourite: undefined, ideas: by[r.id] || [], flag: screen(`${r.strongest}\n${r.differ}\n${r.open}`).hold ? screen(`${r.strongest}\n${r.differ}\n${r.open}`).reason : null })) });
    }
    if (v === 'ideas') {
      const rows = await q(`SELECT i.id, i.from_week, i.from_circle_id, c.code, i.body, i.status, i.support_count, i.carry_count, i.to_week, i.to_circle_id,
        (SELECT code FROM cx_circles WHERE id=i.to_circle_id) to_code
        FROM cx_ideas i JOIN cx_circles c ON c.id=i.from_circle_id
        ORDER BY i.from_week DESC, CASE i.status WHEN 'forwarded' THEN 0 WHEN 'carried' THEN 1 ELSE 2 END, i.support_count DESC, i.id`);
      const weeks = [];
      for (const r of rows) {
        let w = weeks.find(x => x.week === r.from_week);
        if (!w) { w = { week: r.from_week, forwarded: [], carried: [], kept: [] }; weeks.push(w); }
        w[r.status]?.push(r);
      }
      const totals = {
        forwarded: rows.filter(r => r.status === 'forwarded').length,
        carried: rows.filter(r => r.status === 'carried').length,
        kept: rows.filter(r => r.status === 'kept').length
      };
      return send(res, 200, { weeks, totals });
    }
    if (v === 'rise') return send(res, 200, { private: true, note: 'Private to the custodians. Never shown publicly before week 33 ends.', ...(await riseReport(q)) });
    if (v === 'themes') return send(res, 200, { themes: await q(`SELECT * FROM cx_themes ORDER BY week_no DESC, status, id`) });
    if (v === 'mail') return send(res, 200, { mail: await q(`SELECT * FROM cx_mail ORDER BY id DESC LIMIT 200`), events: await q(`SELECT * FROM cx_events ORDER BY id DESC LIMIT 100`) });
    return send(res, 404, { error: 'Unknown view' });
  }
  const b = await readBody(req);
  const id = parseInt(b.id, 10);
  const ok = async (note) => { await log(q, 'admin', b.op, id || b.week || null, note); return send(res, 200, { ok: true }); };
  switch (b.op) {
    case 'post-release': await q(`UPDATE cx_posts SET status='visible', screen_reason=NULL WHERE id=$1`, [id]); return ok();
    case 'post-hide': await q(`UPDATE cx_posts SET status='hidden' WHERE id=$1`, [id]); return ok();
    case 'report-dismiss': {
      const r = await q(`UPDATE cx_reports SET status='dismissed' WHERE id=$1 RETURNING post_id, reported_id`, [id]);
      if (r[0]?.post_id) await q(`UPDATE cx_posts SET status='visible', screen_reason=NULL WHERE id=$1 AND screen_reason='reported'`, [r[0].post_id]);
      if (r[0]) { const left = await q(`SELECT 1 FROM cx_reports WHERE reported_id=$1 AND status='open'`, [r[0].reported_id]); if (!left.length) await q(`UPDATE cx_members SET status='member' WHERE id=$1 AND status='suspended'`, [r[0].reported_id]); }
      return ok();
    }
    case 'remove-member': {
      // Removal for abuse: out of the circle, posts hidden, email blocked from future draws.
      const m = await q(`UPDATE cx_members SET status='removed' WHERE id=$1 RETURNING person_id`, [id]);
      if (!m.length) return send(res, 404, { error: 'Not found' });
      await q(`UPDATE cx_posts SET status='hidden' WHERE member_id=$1`, [id]);
      const p = await q(`UPDATE cx_people SET status='blocked', in_pool=FALSE WHERE id=$1 RETURNING email`, [m[0].person_id]);
      await q(`INSERT INTO cx_blocks(email_hash, reason) VALUES($1,$2) ON CONFLICT DO NOTHING`, [hashEmail(p[0].email), clean(b.reason, 200) || 'abuse']);
      await q(`UPDATE cx_reports SET status='upheld' WHERE reported_id=$1 AND status='open'`, [id]);
      return ok(b.reason);
    }
    case 'reflection-publish': await q(`UPDATE cx_circles SET reflection_status='published', reflection_published_at=now() WHERE id=$1 AND reflection_status IN ('submitted','held')`, [id]); return ok();
    case 'reflection-hold': await q(`UPDATE cx_circles SET reflection_status='held' WHERE id=$1`, [id]); return ok();
    case 'reflection-publish-clean': {
      const rows = await q(`SELECT id, reflection_strongest||' '||reflection_differ||' '||reflection_open t FROM cx_circles WHERE reflection_status='submitted' AND ($1::int IS NULL OR week_no=$1)`, [b.week ? parseInt(b.week, 10) : null]);
      const clean_ = rows.filter(r => !screen(r.t).hold).map(r => r.id);
      if (clean_.length) await q(`UPDATE cx_circles SET reflection_status='published', reflection_published_at=now() WHERE id = ANY($1::int[])`, [clean_]);
      await log(q, 'admin', b.op, b.week || null, `${clean_.length} published, ${rows.length - clean_.length} left for a closer look`);
      return send(res, 200, { ok: true, published: clean_.length, left: rows.length - clean_.length });
    }
    case 'themes-propose': return send(res, 200, await proposeThemes(q, parseInt(b.week, 10)));
    case 'theme-save': await q(`UPDATE cx_themes SET title=$2, summary=$3 WHERE id=$1`, [id, clean(b.title, 120, true), clean(b.summary, 600, true)]); return ok();
    case 'theme-approve': await q(`UPDATE cx_themes SET status='approved', reviewed_at=now() WHERE id=$1`, [id]); return ok();
    case 'theme-reject': await q(`UPDATE cx_themes SET status='rejected', reviewed_at=now() WHERE id=$1`, [id]); return ok();
    case 'person-pause': await q(`UPDATE cx_people SET status='paused', in_pool=FALSE WHERE id=$1`, [id]); return ok();
    case 'person-unblock': {
      const p = await q(`UPDATE cx_people SET status='paused' WHERE id=$1 AND status='blocked' RETURNING email`, [id]);
      if (p.length) await q(`DELETE FROM cx_blocks WHERE email_hash=$1`, [hashEmail(p[0].email)]);
      return ok();
    }
  }
  if (b.op?.startsWith('test-')) {
    if (!testMode()) return send(res, 403, { error: 'Test tools are off here.' });
    const base = baseUrl(req);
    const now = b.now ? new Date(b.now) : new Date();
    if (b.op === 'test-seed') return send(res, 200, await seedPeople(q, parseInt(b.n, 10) || 50, { now, includeEmail: b.include_email }));
    if (b.op === 'test-tick') return send(res, 200, await tick(q, { now, base, mail: b.mail !== false }));
    if (b.op === 'test-simulate') return send(res, 200, await (b.bulk ? simulateBulk(q, { stage: b.stage, now }) : simulate(q, { stage: b.stage, now, budgetMs: Math.min(240000, parseInt(b.budget_ms, 10) || 0) })));
    if (b.op === 'test-reset') return send(res, 200, await resetTestData(q));
    if (b.op === 'test-records-mail') {
      // Test mode only: send one Founding Record email (the one record), to an allow-listed address only.
      const to = normEmail(b.email);
      if (!to || !mailAllowed(to)) return send(res, 400, { error: 'Only an allow-listed address can receive test records.' });
      const out = {};
      const me = (await q(`SELECT * FROM cx_people WHERE email=$1 AND status IN ('active','paused')`, [to]))[0];
      if (me && b.founding !== false) {
        const { rec, token } = await REC.ensureFounding(q, me);
        const mt = newToken(); await q(`UPDATE cx_people SET manage_hash=$2 WHERE id=$1`, [me.id, hashToken(mt)]);
        const c = countdown(now); const next = c.phase === 'before' ? weekOpens(1) : weekOpens(Math.min(TOTAL_WEEKS, c.week + 1));
        out.founding = { no: rec.no, link: REC.recordUrl(base, token), mail: await sendMail(q, { to, ...REC.foundingEmail(rec, { recordLink: REC.recordUrl(base, token), manageLink: `${base}/circles/manage?t=${mt}`, nextDraw: next }) }) };
      }
      return send(res, 200, out);
    }
    if (b.op === 'test-link') {
      // Test mode only: a fresh private link for one simulated member, so the room can be viewed.
      const m = await q(`SELECT m.id FROM cx_members m JOIN cx_circles c ON c.id=m.circle_id JOIN cx_people p ON p.id=m.person_id WHERE p.is_test AND m.status='member' ${id ? 'AND m.id=$1' : 'AND $1::int IS NULL'} ORDER BY (c.status='open') DESC, (SELECT count(*) FROM cx_posts x WHERE x.circle_id=c.id) DESC, m.id LIMIT 1`, [id || null]);
      if (!m.length) return send(res, 404, { error: 'No simulated member yet.' });
      const tk = newToken(); await q(`UPDATE cx_members SET token_hash=$2 WHERE id=$1`, [m[0].id, hashToken(tk)]);
      return send(res, 200, { link: `${base}/circles/c/${tk}` });
    }
  }
  return send(res, 400, { error: 'Unknown action' });
}

// ---------- records ----------
async function recordRoute(req, res, q, rest, lang) {
  const [token, sub] = rest.split('/');
  const r = await REC.findByToken(q, token);
  if (!r) return html(res, 404, P.messagePage({ lang, title: 'This record is no longer here', lines: ['Records are removed when the person they belong to asks us to delete their details. If you think this is a mistake, please write to contact@theperthagreement.com.'] }), { 'X-Robots-Tag': 'noindex' });
  const base = baseUrl(req);
  if (sub === 'pdf') {
    const pdf = await REC.recordPdf(r, { verifyBase: base });
    if (!pdf) return html(res, 200, P.messagePage({ lang, title: 'Please use Print', lines: ['Your name uses letters our PDF maker does not include yet. Open your record, press Print, and choose “Save as PDF”. It will look the same.'], button: { href: `/circles/record/${token}`, label: 'Back to my record' } }));
    res.statusCode = 200; res.setHeader('Content-Type', 'application/pdf'); res.setHeader('Cache-Control', 'private, no-store'); res.setHeader('X-Robots-Tag', 'noindex');
    res.setHeader('Content-Disposition', `attachment; filename="${r.no}-the-perth-agreement.pdf"`);
    return res.end(pdf);
  }
  const weeks = await REC.weeksTakenPart(q, r.person_id);
  return html(res, 200, REC.recordPage(r, { token, base, lang, weeks }), { 'X-Robots-Tag': 'noindex', 'Referrer-Policy': 'no-referrer' });
}
async function verifyRoute(req, res, q, rest, lang, u) {
  const wk = /^week\/(\d{1,2})\.(ots|txt)$/.exec(rest);
  if (wk) {
    const s = (await q(`SELECT * FROM cx_stamps WHERE week_no=$1`, [parseInt(wk[1], 10)]))[0];
    if (!s || (wk[2] === 'ots' && !s.ots)) return html(res, 404, P.messagePage({ lang, title: 'Not found', lines: ['There is no proof for that week yet.'] }));
    res.statusCode = 200; res.setHeader('Cache-Control', 'public, max-age=300');
    if (wk[2] === 'txt') { res.setHeader('Content-Type', 'text/plain; charset=utf-8'); return res.end(REC.bundleText(s.leaves)); }
    res.setHeader('Content-Type', 'application/octet-stream'); res.setHeader('Content-Disposition', `attachment; filename="week-${String(s.week_no).padStart(2, '0')}-fingerprints.txt.ots"`);
    return res.end(Buffer.from(s.ots, 'base64'));
  }
  const no = rest || u.searchParams.get('no') || '';
  if (!rest && no) return html(res, 303, '', { Location: `/circles/verify/${encodeURIComponent(no.trim().toUpperCase())}` });
  const v = no ? await REC.verifyLookup(q, no) : { no: '' };
  return html(res, no && !v.rec ? 404 : 200, REC.verifyPage({ ...v, lang }));
}

// ---------- one-click yes (personal invitations) ----------
const geoCountry = req => { const c = String(req.headers['x-vercel-ip-country'] || '').toUpperCase(); return COUNTRIES[c] ? c : ''; };
/** POST /circles/join with an invite token: the press is the consent.
 *  Minted email: the seat is claimed and the person confirmed at once (the link went to that address).
 *  No minted email: one email field, then the normal confirmation email. */
export async function inviteYes(req, res, q, deps = {}) {
  const b = await readBody(req);
  let lang = /^[a-z]{2}$/.test(b.lang || '') ? b.lang : pickLang(req);
  const noIndex = { 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex' };
  const token = INV.normShort(b.invite) || String(b.invite || '');
  if (b.website) return html(res, 200, P.inviteThanksPage({ lang, already: true }), noIndex); // honeypot: a kind page, nothing stored
  const inv = await INV.findInvite(q, token);
  if (!inv || inv.status === 'revoked') return html(res, 200, P.homePage({ lang, turnstileKey: process.env.TURNSTILE_SITE_KEY, country: geoCountry(req), inviteInvalid: true }), noIndex);
  const toPlace = () => { res.statusCode = 303; res.setHeader('Location', `/circles/join?invite=${encodeURIComponent(token)}`); res.setHeader('Cache-Control', 'no-store'); return res.end(); };
  if (inv.status === 'claimed') return toPlace(); // pressing again, or on another device: back to their place
  const again = (error) => html(res, 400, P.invitePage({ lang, token, needEmail: !inv.email, needCountry: !inv.email && !geoCountry(req), turnstileKey: process.env.TURNSTILE_SITE_KEY, error }), noIndex);
  if (!deps.skipLimits && await limited(q, ipKey(req, 'cxyes'), 10, 60)) return again(t('Thank you. Please try again in an hour.', lang));
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  if (!deps.skipLimits && !(await turnstileOk(b['cf-turnstile-response'], ip, deps.fetch))) return again(t('We could not confirm you are a person. Please reload the page and try again.', lang));
  const country = COUNTRIES[String(b.country || '').toUpperCase()] ? String(b.country).toUpperCase() : geoCountry(req);
  if (!inv.email) {
    // No address on file: the ordinary sign-up, marked with this invitation; claimed when the email is confirmed.
    if (!country) return again(t('Please choose your country.', lang));
    let out = null;
    const cap = { statusCode: 200, setHeader() {}, getHeader() {}, end(sv) { try { out = JSON.parse(sv); } catch { out = {}; } } };
    await join(req, cap, q, { ...deps, turnstileDone: true, body: { name: '', email: b.email, country, consent: true, invite: token, lang } });
    if (cap.statusCode !== 200 || !out || out.error) return again(out?.error || t('Please check your email address.', lang));
    return html(res, 200, P.inviteThanksPage({ lang, checkEmail: true }), { ...noIndex, ...(testMode() && out.test_confirm_token ? { 'X-Test-Confirm': out.test_confirm_token } : {}) });
  }
  const email = normEmail(inv.email);
  if (!email) return again(t('Please check your email address.', lang));
  if ((await q(`SELECT 1 FROM cx_blocks WHERE email_hash=$1`, [hashEmail(email)])).length) return html(res, 200, P.inviteThanksPage({ lang, already: true }), noIndex);
  const now = new Date(), week = upcomingDrawWeek(now), mt = newToken();
  let p = (await q(`SELECT * FROM cx_people WHERE email=$1`, [email]))[0];
  if (!p) {
    p = (await q(`INSERT INTO cx_people(email,name,country,kind,email_domain,repeat,avail_standing,lang,status,confirmed_at,in_pool,waiting_since,manage_hash,avail_for_week,policy_version,invite_id,consent_at)
      VALUES($1,$2,$3,'individual',$4,FALSE,FALSE,$5,'active',$6,TRUE,$6,$7,$8,$9,$10,$6) ON CONFLICT (email) DO NOTHING RETURNING *`,
      [email, clean(inv.name, 80) || t('Friend', lang), country || 'ZZ', domainOf(email), lang, now.toISOString(), hashToken(mt), week, POLICY, inv.id]))[0]
      || (await q(`SELECT * FROM cx_people WHERE email=$1`, [email]))[0];
  }
  // One winner per invitation, even if the button is pressed several times at once.
  const won = (await q(`UPDATE cx_invites SET status='claimed', person_id=$2, claimed_at=now() WHERE id=$1 AND status='active' RETURNING id`, [inv.id, p.id])).length > 0;
  if (!won) return toPlace();
  {
    // Confirm them now (if pending) and set their place link. A known person's other choices stay.
    p = (await q(`UPDATE cx_people SET status=CASE WHEN status='pending' THEN 'active' ELSE status END, confirmed_at=COALESCE(confirmed_at,$2), in_pool=CASE WHEN status='paused' THEN in_pool ELSE TRUE END,
      waiting_since=COALESCE(waiting_since,$2), confirm_hash=NULL, manage_hash=$3, avail_for_week=COALESCE(avail_for_week,$4), invite_id=$5, consent_at=$2, policy_version=$6 WHERE id=$1 RETURNING *`,
      [p.id, now.toISOString(), hashToken(mt), week, inv.id, POLICY]))[0];
  }
  if (p.lang) lang = p.lang;
  await INV.claimInvite(q, inv.id, p.id); // marks them an invited guest (idempotent for the holder)
  await log(q, 'person', 'invite-yes', p.id, null);
  const { rec, token: rt } = await REC.ensureFounding(q, { ...p, confirmed_at: p.confirmed_at || now });
  const c = countdown(now);
  const next = c.phase === 'before' ? weekOpens(1) : weekOpens(Math.min(TOTAL_WEEKS, c.week + 1));
  await sendMail(q, { to: email, ...REC.foundingEmail(rec, { recordLink: REC.recordUrl(baseUrl(req), rt), manageLink: `${baseUrl(req)}/circles/manage?t=${mt}`, nextDraw: next, lang }) }, deps.fetch);
  return html(res, 200, P.inviteThanksPage({ lang, manageToken: mt, country: p.country === 'ZZ' ? '' : p.country }), noIndex);
}

// ---------- router ----------
const CORS = /^https:\/\/((www\.)?theperthagreement\.com|the-perth-agreement[a-z0-9-]*\.vercel\.app|tpa-home-preview\.vercel\.app)$/;
export async function handle(req, res) {
  const u = new URL(req.url, 'http://x');
  const path = (u.searchParams.get('path') || '').replace(/^\/+|\/+$/g, '');
  const lang = pickLang(req);
  try {
    // Pages that need no database.
    if ((path === '' || path === 'join') && !u.searchParams.get('invite') && req.method !== 'POST') {
      return html(res, 200, P.homePage({ lang, turnstileKey: process.env.TURNSTILE_SITE_KEY, country: String(req.headers['x-vercel-ip-country'] || '').toUpperCase() }));
    }
    if (path === 'hopes' || path === 'rules') return html(res, 200, P.hopesPage({ lang }));
    if (path === 'privacy') return html(res, 200, P.privacyPage({ lang }));
    if (path === 'merges' || path === 'ideas/merges') {
      const q = await db();
      return html(res, 200, await P.mergeLogPage(q, { lang }));
    }
    // Short invitation link (t1087u): /j/CODE -> the ordinary invitation page. Unknown codes there show the normal invalid-invite page.
    if (path.startsWith('j/') || path === 'j') {
      const c = INV.normShort(path.slice(2));
      res.statusCode = 302; res.setHeader('Cache-Control', 'no-store'); res.setHeader('Referrer-Policy', 'no-referrer'); res.setHeader('X-Robots-Tag', 'noindex');
      res.setHeader('Location', c ? `/circles/join?invite=${c}` : '/circles/join?invite=invalid');
      return res.end();
    }
    if (path === 'room') return html(res, 200, P.roomPage({ lang }));
    if (path === 'admin') return html(res, 200, P.adminPage());
    if (path === 'confirm' && req.method === 'GET') return html(res, 200, P.confirmPage({ lang, token: u.searchParams.get('t') || '' }));
    if (path === 'api/public') {
      const o = req.headers.origin || '';
      if (CORS.test(o)) { res.setHeader('Access-Control-Allow-Origin', o); res.setHeader('Vary', 'Origin'); }
      const what = u.searchParams.get('what');
      if (what === 'countdown') return send(res, 200, countdown());
    }
    // Practice bubble with four AIs: its own tables (pxa_*). Same switch as the practice round.
    // Living practice cron (PA-46): its own path, Bearer CRON_SECRET, pxa_* tables only, never any email. The real
    // engine's /cron below is untouched and stays off until CIRCLES_ENGINE=on.
    if (path === 'practice-cron') return livingCron(req, res, { q: await db() });
    if (path === 'practice/ai/ideas' && aiOn()) {
      const q = await db(); await aiSchema(q);
      const preview = allowStressPreview(process.env, u.searchParams.get('stress_preview'));
      let list = await risingIdeas(q, 100), living = await latestLiving(q, 120), planted = await stressTracking(q);
      if (preview) { const fx = stressPreviewData(); living = [...fx.living, ...living]; planted = [...fx.planted, ...planted]; list = [...fx.list, ...list]; }
      return html(res, 200, livingPage({ lang, list, living, planted, preview, completed: await livingStats(q), days: await livingDays(q) }), { 'Cache-Control': 'no-store' });
    }
    if (path === 'certificate/sample' && aiOn()) return html(res, 200, samplePage({ lang }));
    if ((path === 'practice/ai' || path.startsWith('practice/ai/')) && aiOn()) return aiHandle(req, res, { q: await db(), path, lang, base: baseUrl(req) });
    // Practice round: its own tables (px_*), never the real bubbles' (cx_*).
    if (path === 'practice' || path.startsWith('practice/')) return practiceHandle(req, res, { q: await db(), path, lang, base: baseUrl(req) });
    const q = await db();
    await circlesSchema(q);
    if (path === 'api/public') return send(res, 200, { joined: await publicMap(q), countdown: countdown() });
    if (path === '' || path === 'join') {
      // Personal invitation link. An unknown, revoked or already-held link shows the ordinary form.
      if (req.method === 'POST') return inviteYes(req, res, q);
      const short = INV.normShort(u.searchParams.get('invite'));
      const token = short || String(u.searchParams.get('invite') || '');
      // Short codes are shorter than the long tokens, so their lookups are rate-limited per IP (t1087u).
      const slow = short && await limited(q, ipKey(req, 'cxshort'), 60, 60);
      const inv = slow ? null : await INV.findInvite(q, token);
      const ok = !!inv && inv.status === 'active';
      if (inv && inv.status === 'claimed' && inv.person_id) return inviteLogin(req, res, q, inv, token);
      if (ok) await INV.markOpened(q, inv);
      const noIndex = { 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex' };
      // One-click yes: a simple page with one button. Opening it (GET) never claims anything.
      if (ok) return html(res, 200, P.invitePage({ lang, token, needEmail: !inv.email, needCountry: !inv.email && !geoCountry(req), turnstileKey: process.env.TURNSTILE_SITE_KEY }), noIndex);
      return html(res, 200, P.homePage({ lang, turnstileKey: process.env.TURNSTILE_SITE_KEY, country: geoCountry(req), invite: null, inviteInvalid: true }), noIndex);
    }
    if (path === 'confirm') return confirm(req, res, q);
    if (path.startsWith('record/')) return recordRoute(req, res, q, path.slice(7), lang);
    if (path === 'verify' || path.startsWith('verify/')) return verifyRoute(req, res, q, path.slice(7), lang, u);
    if (path === 'manage') return manage(req, res, q);
    if (path === 'available') return available(req, res, q);
    if (path.startsWith('c/')) return magic(req, res, q, path.slice(2));
    if (path === 'api/join') { if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' }); return join(req, res, q); }
    if (path.startsWith('api/room') || ['api/post', 'api/idea', 'api/vote', 'api/choose', 'api/rank', 'api/object', 'api/improve', 'api/reflection', 'api/agree', 'api/report', 'api/leave', 'api/translate', 'api/share', 'api/unshare', 'api/region'].includes(path)) return roomApi(req, res, q, path.slice(4));
    if (path === 'api/admin') return adminApi(req, res, q);
    if (path === 'reflections') {
      const weeks = (await q(`SELECT DISTINCT week_no FROM cx_circles WHERE reflection_status='published' ORDER BY week_no`)).map(r => r.week_no);
      const week = parseInt(u.searchParams.get('week'), 10) || weeks.at(-1) || 0;
      const items = week ? await publicReflections(q, week) : [];
      return html(res, 200, P.reflectionsPage({ lang, weeks, week, themes: [], items }));
    }
    if (path === 'cron') {
      const auth = req.headers.authorization || '';
      if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) return send(res, 401, { error: 'Unauthorised' });
      if (process.env.CIRCLES_ENGINE !== 'on') return send(res, 200, { ok: true, engine: 'off' });
      return send(res, 200, await tick(q, { base: baseUrl(req) }));
    }
    return html(res, 404, P.messagePage({ lang, title: 'Not found', lines: ['That page is not here.'], button: { href: '/circles', label: 'Circles of five' } }));
  } catch (e) {
    console.error('circles error', String(e && e.message || e).replace(/[^\s@]+@[^\s@]+/g, '[email]').slice(0, 300));
    if (path.startsWith('api/')) return send(res, 500, { error: 'Server error' });
    return html(res, 500, '<p>Sorry, something went wrong. Please try again shortly.</p>');
  }
}
