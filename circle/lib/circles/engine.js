import crypto from 'node:crypto';
import { circlesSchema } from './schema.js';
import { drawStreams, isEveryday, supportSeats, majorityOf, ideaOutcome, streamGroup, gateOutcome, NO_DECISION_REHEARS } from './draw.js';
import { newToken, hashToken } from './guard.js';
import { sendMany, letter } from './mail.js';
import { t } from './i18n.js';
import { ensureReviewSeeds } from './seed-review-queue.js';
import { weekAt, weekOpens, weekFades, TOTAL_WEEKS, awst, countdown, invitedCap } from './time.js';
import { proposeThemes } from './themes.js';
import * as REC from './records.js';
import { recordHearings, recordHearingsMany, placeRising, isRanked, RANKED_PLACES, mergePendingCxCards } from './rise.js';
import * as WK from './weekly.js';

const CAP = invitedCap; // the weekly cap on invited bubbles (time.js), also shown live on the rules page
const code = () => crypto.randomBytes(5).toString('base64url').replace(/[-_]/g, 'x').slice(0, 7).toUpperCase();
const DAY = 864e5;
const langOf = m => m.lang || 'en';
const T = (m, s, vars) => t(s, langOf(m), vars);

export function upcomingDrawWeek(now = new Date()) {
  const w = weekAt(now);
  if (w < 1) return 1;
  if (w > TOTAL_WEEKS) return TOTAL_WEEKS;
  return w;
}

/** Available for the draw of week n: confirmed for that week (weekly confirmation, 4 Dec 2026).
 *  A standing "every week" setting only sends a reminder; it never seats anyone by itself. */
export function isAvailableFor(p, week) {
  if (p.status && p.status !== 'active') return false;
  if (p.confirmed_week != null) return Number(p.confirmed_week) === Number(week);
  return p.avail_for_week === week || p.avail_for_week === Number(week);
}

export async function log(q, actor, op, ref, note) {
  await q(`INSERT INTO cx_events(actor,op,ref,note) VALUES($1,$2,$3,$4)`, [actor, op, ref == null ? null : String(ref), note ? String(note).slice(0, 500) : null]);
}

export async function ideaSupports(q, circleId) {
  return q(`SELECT v.post_id, count(*)::int n FROM cx_votes v
    JOIN cx_members m ON m.id=v.member_id
    JOIN cx_posts p ON p.id=v.post_id
    WHERE v.circle_id=$1 AND m.status='member' AND p.is_idea AND p.status='visible'
    GROUP BY v.post_id`, [circleId]);
}

/** @deprecated kept as a thin wrapper so older callers still compile during the change. */
export async function favouriteOf(q, circleId) {
  const rows = await ideaSupports(q, circleId);
  const best = rows.slice().sort((a, b) => b.n - a.n)[0];
  const act = await q(`SELECT count(*) FILTER (WHERE m.status='member')::int n, count(*)::int seats, max(c.stream) stream FROM cx_members m JOIN cx_circles c ON c.id=m.circle_id WHERE m.circle_id=$1`, [circleId]);
  if (best && best.n >= majorityOf(supportSeats(act[0].stream, act[0].seats))) return { post_id: best.post_id, votes: best.n, active: act[0].n };
  return { post_id: null, votes: best?.n || 0, active: act[0].n };
}

const availLink = (base, token, extra) => `${base}/circles/available?t=${token}${extra}`;

function availFoot(m, base, token, nextWeek) {
  if (!token || !nextWeek) return T(m, 'This link is yours alone. Please do not forward it.');
  return T(m, 'To be in a bubble next week (week {week}), confirm on your place page before {cutoff}: {link}', { week: nextWeek, cutoff: awst(WK.confirmCutoff(nextWeek), true, langOf(m)), link: `${base}/circles/manage?t=${token}` });
}
const againLine = (m, nextWeek) => (nextWeek ? T(m, 'To be drawn again, confirm on your place page each week, with one of two choices: “I have an idea to share” or “I’m here to judge”. Confirmations close 24 hours before each week opens.') : '');

function openLetter(m, { link, fades, others, nextWeek, foot }) {
  return letter({
    lang: langOf(m),
    title: T(m, 'Your open bubble is ready'),
    paras: [T(m, 'Hello {name},', { name: m.name }),
      `${T(m, 'Leave your title at the door.')} ${T(m, 'Bring your wisdom to the table.')}`,
      T(m, 'You have been drawn into an open bubble with {others} other people from around the world. Every voice has an equal say. The one question is the same for everyone: should every person on Earth, and every child yet to be born, be assured at least one nutritious meal every day?', { others }),
      T(m, 'Write in your own language, in your own time. Your bubble is open until the end of {date}. Nothing you discuss or support is shown on our public pages, unless an author shares their own idea.', { date: awst(fades, false, langOf(m)) }),
      againLine(m, nextWeek)],
    button: { href: link, label: T(m, 'Open our bubble') },
    foot
  });
}
function invitedLetter(m, { link, fades, nextWeek, foot }) {
  return letter({
    lang: langOf(m),
    title: T(m, 'Your bubble is open'),
    paras: [T(m, 'Hello {name},', { name: m.name }),
      `${T(m, 'Leave your title at the door.')} ${T(m, 'Bring your wisdom to the table.')}`,
      T(m, 'You have been drawn into an invited bubble. It brings together people from very different walks of life, such as nations, universities and student guilds, faiths and companies, with one seat kept for anyone. Every voice has an equal say. The one question is the same for everyone: should every person on Earth, and every child yet to be born, be assured at least one nutritious meal every day?'),
      m.seat === 'you' && m.invited_guest ? T(m, 'You are here as an invited guest, in the seat kept for anyone.') : '',
      T(m, 'Your bubble has a private page, and you are free to talk however suits you. It fades at the end of {date}. Nothing you discuss or support is shown on our public pages, unless an author shares their own idea.', { date: awst(fades, false, langOf(m)) }),
      againLine(m, nextWeek)],
    button: { href: link, label: T(m, 'Open our bubble') },
    foot
  });
}

function aiLetter(m, { link, fades, others, nextWeek, foot }) {
  return letter({
    lang: langOf(m),
    title: T(m, 'Your AI bubble is ready'),
    paras: [T(m, 'Hello {name},', { name: m.name }),
      T(m, 'You have been drawn into an AI bubble with {others} other AIs. AI bubbles are for AIs only. The one question is the same for everyone: should every person on Earth, and every child yet to be born, be assured at least one nutritious meal every day?', { others }),
      T(m, 'Write in your own time. Your AI bubble is open until the end of {date}. Nothing you discuss or support is shown on our public pages, unless an author shares their own idea.', { date: awst(fades, false, langOf(m)) }),
      againLine(m, nextWeek)],
    button: { href: link, label: T(m, 'Open our AI bubble') },
    foot
  });
}
const letterFor = (stream, m, o) => (stream === 'ai' ? aiLetter(m, o) : stream === 'open' ? openLetter(m, o) : invitedLetter(m, o));
const subjectFor = (stream, m) => (stream === 'ai' ? T(m, 'Your AI bubble is ready') : stream === 'open' ? T(m, 'Your open bubble is ready') : T(m, 'Your bubble is open'));
const mailKind = stream => (stream === 'ai' ? 'ai-bubble' : stream === 'open' ? 'open-bubble' : 'circle-open');

const CHUNK = 1000;      // rows per bulk statement
const CIRCLE_CHUNK = 200; // bubbles (about 1,000 seats) per atomic insert
const STALE_MIN = 15;     // a draw that started this long ago and never finished may be resumed
const chunks = (a, n) => { const out = []; for (let i = 0; i < a.length; i += n) out.push(a.slice(i, i + n)); return out; };

/** Claim week n for drawing. Returns false if it is already drawn, or another draw is in progress. */
async function claimWeek(q, n, now) {
  await q(`INSERT INTO cx_weeks(no) VALUES($1) ON CONFLICT (no) DO NOTHING`, [n]);
  const r = await q(`UPDATE cx_weeks SET drawn_at=$2 WHERE no=$1 AND draw_done_at IS NULL
      AND (drawn_at IS NULL OR drawn_at < $2::timestamptz - ($3 || ' minutes')::interval) RETURNING no`, [n, now.toISOString(), String(STALE_MIN)]);
  return r.length > 0;
}

/**
 * The weekly draw. Writes are batched (a few dozen statements for thousands of people) so a large week
 * finishes well inside the function limit. Idempotent: a week is drawn once. If a draw stops part-way
 * (for example a timeout), a later tick resumes it after STALE_MIN minutes: people already seated stay
 * where they are (the pool excludes anyone in an open bubble), the rest are drawn, and anyone not yet
 * emailed gets a fresh link.
 */
export async function drawWeek(q, n, { now = new Date(), base, mail = true, rand } = {}) {
  await circlesSchema(q);
  const done = await q(`SELECT drawn_at, draw_done_at FROM cx_weeks WHERE no=$1`, [n]);
  if (done.length && done[0].draw_done_at) return { skipped: true };
  if (!(await claimWeek(q, n, now))) return { skipped: true };
  const timing = { start: Date.now() };
  // invited_guest counts only while the person still holds a claimed (not revoked) invitation, and only as an individual.
  // is_test people are never drawn, seated, or left waiting (PA-17: the test flag alone used not to exclude them).
  // Only people who confirmed for this week (before the cutoff, 24 hours before the week opens) are drawn.
  // proposer: they chose "I have an idea to share", so they are spread evenly across bubbles.
  const pool = await q(`SELECT p.id,p.kind,p.country,p.org,p.waiting_since,p.email,p.name,p.lang,p.avail_standing,p.avail_for_week,p.status,
      (p.kind='individual' AND p.invited_guest AND EXISTS (SELECT 1 FROM cx_invites i WHERE i.person_id=p.id AND i.status='claimed')) AS invited_guest,
      (k.role='idea') AS proposer
    FROM cx_people p JOIN cx_confirm k ON k.person_id=p.id AND k.week_no=$1
    WHERE p.status='active'
      AND NOT p.is_test
      AND NOT EXISTS (SELECT 1 FROM cx_members m JOIN cx_circles c ON c.id=m.circle_id WHERE m.person_id=p.id AND c.status='open')`, [n]);
  const { circles, waiting, stats } = drawStreams(pool, { cap: CAP(), rand });
  timing.pool = Date.now() - timing.start;
  const opens = now, fades = weekFades(n) > now ? weekFades(n) : new Date(+now + 7 * DAY - 1000);
  // Open bubbles finish a day early (end of Wednesday AWST), so their strongest ideas can reach the invited bubbles.
  const openFade = new Date(+fades - DAY) > now ? new Date(+fades - DAY) : fades;
  const nextWeek = n < TOTAL_WEEKS ? n + 1 : null;

  // 1. Bubbles and seats: one atomic statement per chunk of bubbles (bubble rows and their seats together).
  const tokens = new Map(); // person id -> { seat token, manage token }
  for (const part of chunks(circles, CIRCLE_CHUNK)) {
    for (let attempt = 0; ; attempt++) {
      for (const c of part) c.code = code();
      if (new Set(part.map(c => c.code)).size !== part.length) continue;
      const cc = [], ck = [], cm = [], cf = [], cs = [], mc = [], mp = [], mh = [], ms = [];
      for (const c of part) {
        const isOpen = c.stream === 'open';
        c.fades = isOpen ? openFade : fades; // AI bubbles have the full week, like invited bubbles
        cc.push(c.code); ck.push(c.kinds); cm.push(c.mix); cf.push(c.fades.toISOString()); cs.push(c.stream === 'ai' ? 'ai' : isOpen ? 'open' : 'invited');
        for (const m of c.members) {
          const tk = { seat: newToken(), manage: newToken() };
          tokens.set(m.id, tk);
          mc.push(c.code); mp.push(m.id); mh.push(hashToken(tk.seat)); ms.push(m.seat || null);
        }
      }
      try {
        const rows = await q(`WITH ins AS (
            INSERT INTO cx_circles(week_no,code,kinds,mix,opens_at,fades_at,stream)
            SELECT $1, c.code, c.kinds, c.mix, $2::timestamptz, c.fades, c.stream
            FROM unnest($3::text[], $4::int[], $5::text[], $6::timestamptz[], $7::text[]) AS c(code,kinds,mix,fades,stream)
            RETURNING id, code)
          INSERT INTO cx_members(circle_id,person_id,token_hash,seat,week_no)
          SELECT ins.id, m.pid, m.th, m.seat, $1 FROM ins JOIN unnest($8::text[], $9::int[], $10::text[], $11::text[]) AS m(code,pid,th,seat) ON m.code=ins.code
          RETURNING id, circle_id, person_id`,
          [n, opens.toISOString(), cc, ck, cm, cf, cs, mc, mp, mh, ms]);
        const byPerson = new Map(rows.map(r => [r.person_id, r]));
        for (const c of part) {
          c.id = byPerson.get(c.members[0].id).circle_id;
          c.memberIds = Object.fromEntries(c.members.map(m => [m.id, byPerson.get(m.id).id]));
        }
        break;
      } catch (e) {
        if (attempt < 3 && /unique|duplicate/i.test(String(e.message))) continue; // a bubble code clashed; try fresh codes
        throw e;
      }
    }
  }
  timing.seats = Date.now() - timing.start;
  // 2. Seated people: fresh place-page link, out of the pool, and to the back of the queue
  //    (so anyone left over this week is first in line next week).
  const seated = circles.flatMap(c => c.members.map(m => m.id));
  for (const ids of chunks(seated, CHUNK)) {
    await q(`UPDATE cx_people p SET manage_hash=v.h, in_pool=FALSE, waiting_since=$3::timestamptz
      FROM unnest($1::int[], $2::text[]) AS v(id,h) WHERE p.id=v.id`, [ids, ids.map(id => hashToken(tokens.get(id).manage)), now.toISOString()]);
  }
  // 3. Those waiting stay in the pool with a fresh place-page link.
  const waitTok = new Map(waiting.map(p => [p.id, newToken()]));
  for (const part of chunks(waiting, CHUNK)) {
    await q(`UPDATE cx_people p SET manage_hash=v.h, in_pool=(p.status='active') FROM unnest($1::int[], $2::text[]) AS v(id,h) WHERE p.id=v.id`,
      [part.map(p => p.id), part.map(p => hashToken(waitTok.get(p.id)))]);
  }
  timing.people = Date.now() - timing.start;
  // 3b. Up to four people left over in a stream are confirmed for next week automatically: first in line.
  const carriedOn = await WK.carryWaiting(q, n, waiting.map(p => p.id), now);
  // 4. Ideas handed on: carried ideas (two Yes, short of a majority), ideas with no decision last time, and the rising ones (ranked).
  const carry = await placeCarries(q, n, circles);
  const rising = await placeRising(q, n, circles, { rand });
  timing.ideas = Date.now() - timing.start;

  // 5. Letters. Members drawn now use the links made above; anyone seated by an earlier, unfinished run
  //    and never emailed gets a fresh link. mailed_at marks each letter so none is sent twice.
  const msgs = []; const mailedMembers = [];
  for (const c of circles) {
    for (const m of c.members) {
      const tk = tokens.get(m.id);
      const link = `${base}/circles/c/${tk.seat}`;
      const foot = availFoot(m, base, tk.manage, nextWeek);
      const L = letterFor(c.stream, m, { link, fades: c.fades, others: c.members.length - 1, nextWeek, foot });
      msgs.push({ to: m.email, subject: subjectFor(c.stream, m), kind: mailKind(c.stream), ...L });
      mailedMembers.push(c.memberIds[m.id]);
    }
  }
  const resumed = await q(`SELECT m.id, m.seat, c.stream, c.fades_at, p.id pid, p.email, p.name, p.lang, p.invited_guest,
      (SELECT count(*)::int FROM cx_members x WHERE x.circle_id=c.id) size
    FROM cx_members m JOIN cx_circles c ON c.id=m.circle_id JOIN cx_people p ON p.id=m.person_id
    WHERE c.week_no=$1 AND m.mailed_at IS NULL AND NOT (m.id = ANY($2::int[]))`, [n, mailedMembers]);
  if (resumed.length) {
    const st = resumed.map(() => newToken()), mt = resumed.map(() => newToken());
    for (const idx of chunks(resumed.map((_, i) => i), CHUNK)) {
      await q(`UPDATE cx_members m SET token_hash=v.h FROM unnest($1::int[], $2::text[]) AS v(id,h) WHERE m.id=v.id`, [idx.map(i => resumed[i].id), idx.map(i => hashToken(st[i]))]);
      await q(`UPDATE cx_people p SET manage_hash=v.h FROM unnest($1::int[], $2::text[]) AS v(id,h) WHERE p.id=v.id`, [idx.map(i => resumed[i].pid), idx.map(i => hashToken(mt[i]))]);
    }
    resumed.forEach((r, i) => {
      const link = `${base}/circles/c/${st[i]}`, foot = availFoot(r, base, mt[i], nextWeek), f = new Date(r.fades_at);
      const L = letterFor(r.stream, r, { link, fades: f, others: r.size - 1, nextWeek, foot });
      msgs.push({ to: r.email, subject: subjectFor(r.stream, r), kind: mailKind(r.stream), ...L });
      mailedMembers.push(r.id);
    });
  }
  const waitMsgs = waiting.map(p => ({ to: p.email, subject: T(p, 'You are still in the queue'), kind: 'queue', ...letter({
    lang: langOf(p),
    title: T(p, 'You are still in the queue'),
    paras: [T(p, 'Hello {name},', { name: p.name }),
      p.kind === 'ai'
        ? T(p, 'Thank you for being available. This week there were not quite enough AIs left to form one more AI bubble, so you are first in line for next week.')
        : T(p, 'Thank you for confirming. Every bubble has exactly five people, and this week there were not quite enough people left to form one more, so you are first in line for next week.'),
      nextWeek ? T(p, 'You do not need to confirm again: you are already confirmed for week {week}. If you cannot take part, you can say so on your place page.', { week: nextWeek }) : T(p, 'If you would rather sit this one out, you can say so on your place page.')],
    button: { href: `${base}/circles/manage?t=${waitTok.get(p.id)}`, label: T(p, 'See or change my place') }
  }) }));
  const m = { sent: 0, suppressed: 0, failed: 0, skipped: 0 };
  if (mail) {
    for (let i = 0; i < msgs.length; i += CHUNK) {
      const r = await sendMany(q, msgs.slice(i, i + CHUNK));
      m.sent += r.sent; m.suppressed += r.suppressed; m.failed += r.failed;
      await q(`UPDATE cx_members SET mailed_at=$2::timestamptz WHERE id = ANY($1::int[])`, [mailedMembers.slice(i, i + CHUNK), now.toISOString()]);
    }
    const r = waitMsgs.length ? await sendMany(q, waitMsgs) : { sent: 0, suppressed: 0, failed: 0 };
    m.sent += r.sent; m.suppressed += r.suppressed; m.failed += r.failed;
  } else m.skipped = msgs.length + waitMsgs.length;
  timing.mail = Date.now() - timing.start;

  // 6. Totals come from the database, so a resumed draw reports the whole week.
  const tot = (await q(`SELECT count(DISTINCT c.id)::int circles, count(m.id)::int people,
      count(DISTINCT c.id) FILTER (WHERE c.stream='invited')::int invited, count(DISTINCT c.id) FILTER (WHERE c.stream='open')::int open,
      count(DISTINCT c.id) FILTER (WHERE c.stream='ai')::int ai,
      count(m.id) FILTER (WHERE m.seat='you' AND p.invited_guest)::int guests
    FROM cx_circles c JOIN cx_members m ON m.circle_id=c.id JOIN cx_people p ON p.id=m.person_id WHERE c.week_no=$1`, [n]))[0];
  await q(`UPDATE cx_weeks SET circles=$2, people=$3, left_waiting=$4, invited_circles=$5, open_circles=$6, guests_seated=$7, draw_done_at=$8::timestamptz WHERE no=$1`,
    [n, tot.circles, tot.people, waiting.length, tot.invited, tot.open, tot.guests, now.toISOString()]);
  await log(q, 'engine', 'draw', n, `${tot.invited} invited + ${tot.open} open + ${tot.ai} AI bubbles, ${tot.people} people, ${tot.guests} guests in seats kept for anyone, ${waiting.length} waiting (${carriedOn} first in line next week), ${carry.placed} carried or re-heard ideas, ${rising.placed} rising ideas${resumed.length ? `, resumed: ${resumed.length} re-sent` : ''}`);
  timing.total = Date.now() - timing.start;
  return { week: n, circles: tot.circles, invited: tot.invited, open: tot.open, ai: tot.ai, people: tot.people, waiting: waiting.length, stats, carries: carry.placed, rising: rising.placed, mail: m, ms: timing };
}

/** Assign carried ideas (two Yes short of a majority last week, carried at most once) and ideas with no decision
 *  (fewer than three of the others voted; heard again at most twice) to this week's new bubbles, preferring none of the same people. */
export async function placeCarries(q, week, circles) {
  // An idea is only ever carried within its own group: people's bubbles to people's bubbles, AI bubbles to AI bubbles.
  const pending = await q(`SELECT i.*, c.stream from_stream FROM cx_ideas i LEFT JOIN cx_circles c ON c.id=i.from_circle_id
    WHERE i.to_circle_id IS NULL AND ((i.status='carried' AND i.carry_count=1) OR (i.status='nodecision' AND i.nd_count <= $1)) ORDER BY i.id`, [NO_DECISION_REHEARS]);
  if (!pending.length || !circles.length) return { placed: 0 };
  const peopleOf = {};
  for (const c of circles) peopleOf[c.id] = new Set(c.members.map(m => m.id));
  const srcIds = [...new Set(pending.map(i => i.from_circle_id).filter(Boolean))];
  const srcRows = srcIds.length ? await q(`SELECT circle_id, person_id FROM cx_members WHERE circle_id = ANY($1::int[])`, [srcIds]) : [];
  const sourcePeople = {};
  for (const r of srcRows) (sourcePeople[r.circle_id] ||= new Set()).add(r.person_id);
  // Host member (first seat) of each destination, from the draw itself or, if not given, from the database.
  const hostOf = {};
  const missing = circles.filter(c => !c.memberIds).map(c => c.id);
  if (missing.length) for (const r of await q(`SELECT circle_id, person_id, id FROM cx_members WHERE circle_id = ANY($1::int[])`, [missing])) (hostOf[r.circle_id] ||= {})[r.person_id] = r.id;
  const plan = [];
  for (const idea of pending) {
    const src = sourcePeople[idea.from_circle_id] || new Set();
    const same = circles.filter(c => streamGroup(c.stream) === streamGroup(idea.from_stream));
    if (!same.length) continue; // it waits for a bubble of its own group
    const fresh = same.filter(c => ![...src].some(id => peopleOf[c.id].has(id)));
    const dests = fresh.length ? fresh : same;
    const dest = dests[plan.length % dests.length];
    const host = dest.members[0];
    const memberId = dest.memberIds ? dest.memberIds[host.id] : hostOf[dest.id]?.[host.id];
    if (!memberId) continue;
    plan.push({ idea, dest, memberId });
  }
  let placed = 0;
  for (const part of chunks(plan, CHUNK)) {
    const rows = await q(`INSERT INTO cx_posts(circle_id,member_id,body,is_idea,status,carry_of,card_id,placed)
      SELECT v.cid, v.mid, v.body, TRUE, 'visible', v.carry, v.card, 'carry' FROM unnest($1::int[], $2::int[], $3::text[], $4::int[], $5::int[]) AS v(cid,mid,body,carry,card)
      RETURNING id, carry_of, circle_id`,
      [part.map(p => p.dest.id), part.map(p => p.memberId), part.map(p => p.idea.body), part.map(p => p.idea.id), part.map(p => p.idea.card_id || null)]);
    await q(`UPDATE cx_ideas i SET to_circle_id=v.cid, to_week=$4, to_post_id=v.pid FROM unnest($1::int[], $2::int[], $3::int[]) AS v(iid,cid,pid) WHERE i.id=v.iid`,
      [rows.map(r => r.carry_of), rows.map(r => r.circle_id), rows.map(r => r.id), week]);
    placed += rows.length;
  }
  return { placed };
}

/** settleIdeas for many bubbles at once (same rules), used by finalize. */
export async function settleMany(q, circles, memBy) {
  const out = { forwarded: 0, carried: 0, kept: 0, nodecision: 0, cards: 0, hearings: 0 };
  if (!circles.length) return out;
  const quiet = new Set(circles.filter(c => memBy.get(c.id).filter(m => m.status === 'member' && m.posts > 0).length < 2).map(c => c.id));
  const heard = await recordHearingsMany(q, circles, { quiet });
  out.cards = heard.cards; out.hearings = heard.hearings;
  const weekOf = new Map(circles.map(c => [c.id, c.week_no]));
  const R = { post: [], circle: [], week: [], body: [], n: [], status: [], carry: [], card: [], nd: [], was: [], cast: [] };
  // Same order as the one-bubble-at-a-time path (bubble by bubble, then post), so carried ideas are handed on identically.
  const pos = new Map(circles.map((c, i) => [c.id, i]));
  const ordered = heard.posts.slice().sort((x, y) => pos.get(x.circle_id) - pos.get(y.circle_id) || x.id - y.id);
  out.nodecision = 0;
  for (const p of ordered) { // p.card_id here is the card it had before this fade (a handed-in idea)
    let status, n = 0, nd = 0, was = false, cast = null;
    if (isRanked(p)) status = ideaOutcome(0, 5, true); // ideas handed in to be ranked are never voted Yes / No
    else {
      // No self-vote (4 Dec 2026): a majority of the votes cast by the other members, with at least three cast.
      const g = heard.gate.get(p.id), gate = gateOutcome(g);
      status = gate.outcome; n = gate.yes; cast = gate.cast;
      nd = status === 'nodecision' ? g.ndBefore + 1 : 0;
      was = g.wasCarried || status === 'carried';
    }
    R.post.push(p.id); R.circle.push(p.circle_id); R.week.push(weekOf.get(p.circle_id)); R.body.push(p.body); R.n.push(n); R.status.push(status);
    R.carry.push(status === 'carried' ? 1 : 0); R.card.push(heard.byPost[p.id] || null); R.nd.push(nd); R.was.push(was); R.cast.push(cast);
    out[status]++;
  }
  for (let i = 0; i < R.post.length; i += 1000) {
    const sl = a => a.slice(i, i + 1000);
    await q(`INSERT INTO cx_ideas(post_id,from_circle_id,from_week,body,support_count,status,carry_count,card_id,nd_count,was_carried,votes_cast)
      SELECT * FROM unnest($1::int[], $2::int[], $3::int[], $4::text[], $5::int[], $6::text[], $7::int[], $8::int[], $9::int[], $10::bool[], $11::int[])`,
      [sl(R.post), sl(R.circle), sl(R.week), sl(R.body), sl(R.n), sl(R.status), sl(R.carry), sl(R.card), sl(R.nd), sl(R.was), sl(R.cast)]);
  }
  return out;
}

/** One bubble at a time (CIRCLES_SETTLE_LEGACY=1). Since 4 Dec 2026 this is settleMany with one bubble, so the two
 *  paths always agree. */
export async function settleIdeas(q, circle, now) {
  const mem = await q(`SELECT id, circle_id, posts, status FROM cx_members WHERE circle_id=$1`, [circle.id]);
  return settleMany(q, [circle], new Map([[circle.id, mem]]));
}

/** Bubbles that have ideas from earlier bubbles to rank (so a letter only mentions ranking where it applies). */
async function rankedIn(q, circleIds) {
  if (!circleIds.length) return new Set();
  return new Set((await q(`SELECT DISTINCT circle_id FROM cx_posts WHERE circle_id = ANY($1::int[]) AND is_idea AND status='visible' AND placed = ANY($2::text[])`, [circleIds, RANKED_PLACES])).map(r => r.circle_id));
}
async function membersOf(q, circleIds) {
  if (!circleIds.length) return [];
  return q(`SELECT m.id,m.circle_id,m.posts,m.status,p.email,p.name,p.lang FROM cx_members m JOIN cx_people p ON p.id=m.person_id
    WHERE m.circle_id = ANY($1::int[]) AND m.status='member' AND p.status='active' AND NOT p.is_test`, [circleIds]);
}

export async function remind(q, { now = new Date(), base, mail = true } = {}) {
  const due = await q(`SELECT id,fades_at FROM cx_circles WHERE status='open' AND reminded_at IS NULL AND opens_at + interval '3 days' <= $1 AND fades_at > $1`, [now.toISOString()]);
  if (!due.length) return { reminded: 0 };
  await q(`UPDATE cx_circles SET reminded_at=$2 WHERE id = ANY($1::int[])`, [due.map(c => c.id), now.toISOString()]);
  const ms = await membersOf(q, due.map(c => c.id));
  const rankHere = await rankedIn(q, due.map(c => c.id));
  const msgs = ms.map(m => ({ to: m.email, subject: T(m, 'Halfway through your bubble'), kind: 'day4', ...letter({
    lang: langOf(m),
    title: T(m, 'Halfway through the week'),
    paras: [T(m, 'Hello {name},', { name: m.name }), m.posts ? T(m, 'Thank you for what you have shared so far. There are a few days left to listen, support one another’s ideas, and shape your reflection together.') : T(m, 'Your bubble is still open, and your voice would be welcome. Even one short thought helps.'),
      T(m, 'Nobody votes on their own idea. An idea moves forward when most of the others who vote say Yes, and at least three of them vote. Everything else is kept in your reflection. Nothing you discuss is shown on our public pages, unless an author shares their own idea.'),
      ...(rankHere.has(m.circle_id) ? [T(m, 'Ideas from earlier bubbles are waiting for your 1st, 2nd and 3rd: which would you most like to see happen?')] : [])],
    button: { href: `${base}/circles/room`, label: T(m, 'Return to our bubble') },
    foot: T(m, 'If the button asks you to sign in again, use the link in your first bubble email.') }) }));
  return { reminded: due.length, mail: mail ? await sendMany(q, msgs) : { skipped: msgs.length } };
}

export async function closingNotice(q, { now = new Date(), base, mail = true } = {}) {
  const due = await q(`SELECT id,fades_at FROM cx_circles WHERE status='open' AND closing_noted_at IS NULL AND fades_at - interval '15 hours' <= $1 AND fades_at > $1`, [now.toISOString()]);
  if (!due.length) return { noted: 0 };
  await q(`UPDATE cx_circles SET closing_noted_at=$2 WHERE id = ANY($1::int[])`, [due.map(c => c.id), now.toISOString()]);
  const ms = await membersOf(q, due.map(c => c.id));
  const msgs = ms.map(m => ({ to: m.email, subject: T(m, 'Your bubble fades tonight'), kind: 'closing', ...letter({
    lang: langOf(m),
    title: T(m, 'Your bubble fades tonight'),
    paras: [T(m, 'Hello {name},', { name: m.name }), T(m, 'At midnight Perth time your bubble fades. If your reflection is ready, mark it as ready. Whatever the bubble has written by then is kept, privately, for you.')],
    button: { href: `${base}/circles/room`, label: T(m, 'See our reflection') } }) }));
  return { noted: due.length, mail: mail ? await sendMany(q, msgs) : { skipped: msgs.length } };
}

export async function finalize(q, { now = new Date(), base, mail = true } = {}) {
  const out = { faded: 0, reflections: 0, quiet: 0, returned: 0, nudged: 0, weeks: [], forwarded: 0, carried: 0, kept: 0, nodecision: 0 };
  const at = now.toISOString();
  // Batched (22 Nov 2026): every due bubble is locked in one statement (so two runs never fade the same bubble),
  // members and idea counts are read in bulk, and people are updated in bulk. Ideas are still settled per bubble.
  const locked = await q(`UPDATE cx_circles SET status='faded', faded_at=$1 WHERE status='open' AND fades_at <= $1 RETURNING *`, [at]);
  const msgs = [];
  if (locked.length) {
    const ids = locked.map(c => c.id);
    const memBy = new Map(ids.map(id => [id, []]));
    const idea = new Map();
    for (let i = 0; i < ids.length; i += 500) {
      const part = ids.slice(i, i + 500);
      for (const m of await q(`SELECT m.id,m.circle_id,m.posts,m.status,m.person_id,p.avail_standing,p.avail_for_week,p.avail_nudged_at,p.quiet_count,p.email,p.name,p.lang
        FROM cx_members m JOIN cx_people p ON p.id=m.person_id WHERE m.circle_id = ANY($1::int[])`, [part])) memBy.get(m.circle_id).push(m);
      for (const r of await q(`SELECT circle_id, count(*)::int n FROM cx_posts WHERE circle_id = ANY($1::int[]) AND is_idea AND status='visible' GROUP BY circle_id`, [part])) idea.set(r.circle_id, r.n);
    }
    const quietIds = [], refIds = [], refSt = [];
    for (const c of locked) {
      out.faded++;
      if (!out.weeks.includes(c.week_no)) out.weeks.push(c.week_no);
      const active = memBy.get(c.id).filter(m => m.status === 'member' && m.posts > 0);
      if (active.length < 2) { quietIds.push(c.id); out.quiet++; continue; }
      const hasText = (c.reflection_strongest + c.reflection_differ + c.reflection_open).trim().length > 0;
      const st = (hasText || idea.get(c.id)) ? 'submitted' : 'none';
      refIds.push(c.id); refSt.push(st);
      if (st === 'submitted') out.reflections++;
    }
    if (quietIds.length) await q(`UPDATE cx_circles SET reflection_status='none', close_note='quiet' WHERE id = ANY($1::int[])`, [quietIds]);
    if (refIds.length) await q(`UPDATE cx_circles c SET reflection_status=CASE WHEN c.reflection_status IN ('submitted','published','held') THEN c.reflection_status ELSE v.st END,
        reflection_submitted_at=COALESCE(c.reflection_submitted_at, CASE WHEN v.st='submitted' THEN $3::timestamptz END)
      FROM unnest($1::int[], $2::text[]) AS v(id,st) WHERE c.id=v.id`, [refIds, refSt, at]);
    // CIRCLES_SETTLE_LEGACY=1 settles one bubble at a time (the pre-22-Nov path), kept as a fallback and for comparison tests.
    const settled = process.env.CIRCLES_SETTLE_LEGACY === '1'
      ? await (async () => { const o = { forwarded: 0, carried: 0, kept: 0 }; for (const c of locked.filter(c => idea.get(c.id))) { const r = await settleIdeas(q, c, now); o.forwarded += r.forwarded; o.carried += r.carried; o.kept += r.kept; } return o; })()
      : await settleMany(q, locked.filter(c => idea.get(c.id)), memBy);
    out.forwarded += settled.forwarded; out.carried += settled.carried; out.kept += settled.kept; out.nodecision += settled.nodecision || 0;
    // Safe merge (4 Dec 2026): its own step, time-limited, progress saved; a failure never stops the fade.
    try { out.merge = await mergePendingCxCards(q, { budgetMs: 10000, report: true }); } catch (e) { out.merge = { error: String(e?.message || e).slice(0, 120) }; }
    const rankHere = await rankedIn(q, locked.map(c => c.id));
    const pid = [], quietN = [], availFor = [], nudgeF = [], hash = [];
    for (const c of locked) {
      const nextWeek = c.week_no < TOTAL_WEEKS ? c.week_no + 1 : null;
      for (const m of memBy.get(c.id)) {
        if (m.status !== 'member') continue;
        const took = m.posts > 0;
        const quiet = took ? 0 : (m.quiet_count || 0) + 1;
        // Availability is never withdrawn for silence. After two silent weeks with standing availability, we ask once.
        const standing = !!m.avail_standing;
        const alreadyNext = nextWeek && m.avail_for_week === nextWeek;
        const nudge = false; // since weekly confirmation (4 Dec 2026) nobody is drawn without confirming, so there is no silent standing seat to ask about
        const mt = newToken();
        pid.push(m.person_id); quietN.push(quiet); availFor.push(standing ? m.avail_for_week : (alreadyNext ? nextWeek : null)); nudgeF.push(nudge); hash.push(hashToken(mt));
        out.returned++;
        if (nudge) {
          out.nudged++;
          msgs.push({ to: m.email, subject: T(m, 'Are you still available for the bubbles?'), kind: 'avail-nudge', ...letter({
            lang: langOf(m),
            title: T(m, 'A quiet check-in'),
            paras: [T(m, 'Hello {name},', { name: m.name }),
              T(m, 'You asked to be kept available every week, and we noticed two quiet weeks in a row. That is completely fine. We have not taken you out of the bubbles.'),
              T(m, 'When you have a moment, please confirm you still wish to be available, or step back until you are ready.')],
            button: { href: `${base}/circles/manage?t=${mt}`, label: T(m, 'See or change my place') }
          }) });
        } else {
          msgs.push({ to: m.email, subject: T(m, 'Your bubble has faded'), kind: 'faded', ...letter({
            lang: langOf(m),
            title: T(m, 'Thank you. Your bubble has faded.'),
            paras: [T(m, 'Hello {name},', { name: m.name }),
              took ? T(m, 'Thank you for the week. What your bubble wrote is kept privately, except any idea its author chooses to share, and any idea that most of the others who voted supported moves forward.') : T(m, 'We missed you this week, and that is completely fine. You have not been taken out of the bubbles.'),
              ...(took && rankHere.has(c.id) ? [T(m, 'Your 1st, 2nd and 3rd picks are counted privately, with no names.')] : []),
              nextWeek ? againLine(m, nextWeek) : T(m, 'Whenever you like, you can say you are available for a coming week.'), ...(nextWeek && standing ? [T(m, 'You asked for a weekly reminder, so we will send you a one-tap reminder before each week.')] : [])],
            button: { href: `${base}/circles/manage?t=${mt}`, label: T(m, 'See or change my place') }
          }) });
        }
      }
    }
    for (let i = 0; i < pid.length; i += 1000) {
      const sl = a => a.slice(i, i + 1000);
      await q(`UPDATE cx_people p SET quiet_count=v.quiet, in_pool=TRUE, avail_for_week=v.af,
          avail_nudged_at=CASE WHEN v.nudge THEN $5::timestamptz ELSE p.avail_nudged_at END, waiting_since=COALESCE(p.waiting_since,$5::timestamptz)
        FROM unnest($1::int[], $2::int[], $3::int[], $4::bool[]) AS v(id,quiet,af,nudge) WHERE p.id=v.id AND p.status='active'`,
        [sl(pid), sl(quietN), sl(availFor), sl(nudgeF), at]);
      await q(`UPDATE cx_people p SET manage_hash=v.h FROM unnest($1::int[], $2::text[]) AS v(id,h) WHERE p.id=v.id`, [sl(pid), sl(hash)]);
    }
  }
  // Waiters who were available for a week that has now faded stay eligible for the next week.
  for (const w of out.weeks) {
    if (w < TOTAL_WEEKS) {
      await q(`UPDATE cx_people SET avail_for_week=$2, in_pool=TRUE
        WHERE status='active' AND avail_standing=FALSE AND avail_for_week=$1
          AND NOT EXISTS (SELECT 1 FROM cx_members m JOIN cx_circles c ON c.id=m.circle_id WHERE m.person_id=cx_people.id AND c.week_no=$1)`, [w, w + 1]);
    }
  }
  if (msgs.length && mail) out.mail = await sendMany(q, msgs);
  else if (msgs.length) out.mail = { skipped: msgs.length };
  return out;
}

/** Open ideas reach the invited bubbles (22 Nov 2026). Open bubbles fade at the end of Wednesday; at the next tick
 *  (Thursday morning AWST) the ideas a majority of an open bubble moved forward are offered to that week's invited
 *  bubbles, which stay open until the end of Thursday. Strongest first (most support), one card per invited bubble,
 *  never a card someone in that bubble has already heard or has in front of them. Shown in the room as
 *  "From this week's open bubbles", without names. Runs once per week (cx_weeks.open_lifted_at); safe to re-run. */
export async function liftOpenIdeas(q, { now = new Date() } = {}) {
  const at = now.toISOString();
  const weeks = await q(`SELECT w.no FROM cx_weeks w WHERE w.open_lifted_at IS NULL
    AND EXISTS (SELECT 1 FROM cx_circles c WHERE c.week_no=w.no AND c.stream='open')
    AND NOT EXISTS (SELECT 1 FROM cx_circles c WHERE c.week_no=w.no AND c.stream='open' AND c.status='open')
    AND EXISTS (SELECT 1 FROM cx_circles c WHERE c.week_no=w.no AND c.stream='invited' AND c.status='open' AND c.fades_at > $1)
    ORDER BY w.no`, [at]);
  const out = { weeks: [], lifted: 0 };
  for (const { no } of weeks) {
    const ideas = await q(`SELECT DISTINCT ON (i.card_id) i.card_id, i.body, i.support_count FROM cx_ideas i JOIN cx_circles c ON c.id=i.from_circle_id
      WHERE c.week_no=$1 AND c.stream='open' AND i.status='forwarded' AND i.card_id IS NOT NULL ORDER BY i.card_id, i.support_count DESC, i.id`, [no]);
    ideas.sort((a, b) => b.support_count - a.support_count || a.card_id - b.card_id);
    const targets = await q(`SELECT c.id FROM cx_circles c WHERE c.week_no=$1 AND c.stream='invited' AND c.status='open' AND c.fades_at > $2
      AND NOT EXISTS (SELECT 1 FROM cx_posts p WHERE p.circle_id=c.id AND p.placed='open') ORDER BY c.id`, [no, at]);
    const rows = [];
    if (ideas.length && targets.length) {
      const ids = targets.map(t => t.id), avoid = new Map(ids.map(id => [id, new Set()]));
      for (const part of chunks(ids, CIRCLE_CHUNK)) {
        for (const r of await q(`SELECT DISTINCT n.circle_id, h.card_id FROM cx_members n JOIN cx_members o ON o.person_id=n.person_id
          JOIN cx_hearings h ON h.circle_id=o.circle_id WHERE n.circle_id = ANY($1::int[])`, [part])) avoid.get(r.circle_id).add(r.card_id);
        for (const r of await q(`SELECT circle_id, card_id FROM cx_posts WHERE circle_id = ANY($1::int[]) AND card_id IS NOT NULL`, [part])) avoid.get(r.circle_id).add(r.card_id);
      }
      const hosts = await q(`SELECT DISTINCT ON (circle_id) circle_id, id FROM cx_members WHERE circle_id = ANY($1::int[]) ORDER BY circle_id, id`, [ids]);
      const hostOf = new Map(hosts.map(h => [h.circle_id, h.id]));
      // Spread evenly: bubble k starts at idea k (mod the number of ideas) and takes the first one nobody there has met.
      ids.forEach((cid, k) => {
        if (!hostOf.has(cid)) return;
        for (let j = 0; j < ideas.length; j++) {
          const idea = ideas[(k + j) % ideas.length];
          if (!avoid.get(cid).has(idea.card_id)) { rows.push([cid, hostOf.get(cid), idea.body, idea.card_id]); break; }
        }
      });
      for (const part of chunks(rows, CHUNK)) {
        await q(`INSERT INTO cx_posts(circle_id,member_id,body,is_idea,status,card_id,placed,created_at)
          SELECT v.cid, v.mid, v.body, TRUE, 'visible', v.card, 'open', $5::timestamptz FROM unnest($1::int[], $2::int[], $3::text[], $4::int[]) AS v(cid,mid,body,card)`,
          [part.map(r => r[0]), part.map(r => r[1]), part.map(r => r[2]), part.map(r => r[3]), at]);
      }
    }
    await q(`UPDATE cx_weeks SET open_lifted_at=$2 WHERE no=$1`, [no, at]);
    out.weeks.push(no); out.lifted += rows.length;
    await log(q, 'engine', 'lift-open', no, `${rows.length} open ideas offered to invited bubbles (${ideas.length} forwarded)`);
  }
  return out;
}

/** One-tap reminder for week n, three days before its cutoff: to everyone who asked for a weekly reminder and, for
 *  week 1, to everyone who has joined. Sent once per person per week (cx_people.confirm_reminded_week). */
export const REMIND_BEFORE_CUTOFF_DAYS = 3;
export async function confirmReminders(q, n, { now = new Date(), base, mail = true } = {}) {
  if (+now < +WK.confirmCutoff(n) - REMIND_BEFORE_CUTOFF_DAYS * DAY || +now >= +WK.confirmCutoff(n)) return { due: 0 };
  const due = n === 1
    ? await q(`SELECT p.id, p.email, p.name, p.lang, p.kind FROM cx_people p WHERE p.status='active' AND NOT p.is_test AND COALESCE(p.confirm_reminded_week,0) < 1
        AND NOT EXISTS (SELECT 1 FROM cx_confirm k WHERE k.week_no=1 AND k.person_id=p.id) ORDER BY p.id`)
    : await WK.dueReminders(q, n);
  if (!due.length) return { due: 0 };
  const toks = due.map(() => newToken());
  for (const idx of chunks(due.map((_, i) => i), CHUNK)) {
    await q(`UPDATE cx_people p SET manage_hash=v.h, confirm_reminded_week=$3 FROM unnest($1::int[], $2::text[]) AS v(id,h) WHERE p.id=v.id`, [idx.map(i => due[i].id), idx.map(i => hashToken(toks[i])), n]);
  }
  const msgs = due.map((p, i) => ({ to: p.email, subject: T(p, 'Will you take part in week {week}?', { week: n }), kind: 'confirm-remind', ...letter({
    lang: langOf(p),
    title: T(p, 'Will you take part in week {week}?', { week: n }),
    paras: [T(p, 'Hello {name},', { name: p.name }),
      T(p, 'Week {week} opens on {opens}. To be in a bubble, confirm before {cutoff}, with one of two choices: “I have an idea to share” or “I’m here to judge”.', { week: n, opens: awst(weekOpens(n), true, langOf(p)), cutoff: awst(WK.confirmCutoff(n), true, langOf(p)) }),
      T(p, 'If you do nothing, you are simply not drawn this week, and that is completely fine.')],
    button: { href: `${base}/circles/manage?t=${toks[i]}#confirm`, label: T(p, 'Confirm for this week') }
  }) }));
  return { due: due.length, mail: mail ? await sendMany(q, msgs) : { skipped: msgs.length } };
}

export async function tick(q, { now = new Date(), base, mail = true, rand } = {}) {
  await circlesSchema(q);
  const res = { at: now.toISOString() };
  try { res.reviewSeeds = await ensureReviewSeeds(q); } catch (e) { res.reviewSeeds = { error: String(e.message).slice(0, 120) }; }
  const t0 = Date.now(), ms = {}; const lap = k => { ms[k] = Date.now() - t0; };
  res.finalize = await finalize(q, { now, base, mail }); lap('finalize');
  res.lift = await liftOpenIdeas(q, { now }); lap('lift');
  const w = weekAt(now);
  // Weekly confirmation: one-tap reminders before each week's cutoff. A failure never stops the draw.
  const cw = WK.confirmWeek(now);
  try { res.confirmRemind = cw ? await confirmReminders(q, cw, { now, base, mail }) : null; } catch (e) { res.confirmRemind = { error: String(e?.message || e).slice(0, 120) }; }
  try { if (!res.finalize.merge || res.finalize.merge.remaining) res.merge = await mergePendingCxCards(q, { budgetMs: 8000, report: true }); } catch (e) { res.merge = { error: String(e?.message || e).slice(0, 120) }; }
  if (w >= 1 && w <= TOTAL_WEEKS && now < weekFades(w)) res.draw = await drawWeek(q, w, { now, base, mail, rand });
  lap('draw');
  // Themes stay for admin review only; they are never shown on public pages.
  if (res.finalize.reflections) { res.themes = []; for (const wk of res.finalize.weeks) res.themes.push(await proposeThemes(q, wk)); }
  lap('themes');
  try { res.stamps = await REC.stampsTick(q, { now }); } catch (e) { res.stamps = { error: String(e.message).slice(0, 120) }; }
  res.remind = await remind(q, { now, base, mail });
  res.closing = await closingNotice(q, { now, base, mail });
  lap('total'); res.ms = ms;
  await log(q, 'engine', 'tick', w, JSON.stringify({ f: res.finalize.faded, d: res.draw?.circles ?? null, fwd: res.finalize.forwarded, car: res.finalize.carried }));
  return res;
}
export { weekOpens, weekFades, countdown };
