// Day-1 reminders (22 Nov 2026): a short, warm email to everyone confirmed (invited guests who said yes,
// and confirmed public sign-ups), on 31 December 2026 and on 1 January 2027, Perth morning.
// Runs on its own: it does not need CIRCLES_ENGINE (the weekly engine stays off until the 28 Dec routine).
// is_test people are never mailed, in any environment (preview, production, or dry-run).
// Never twice: each (person, reminder) is claimed in cx_reminders before sending. A failed send may be
// retried by a later run; a sent or in-flight one never is. Dry-run is the default in the CLI.
import { sendMany, letter } from './mail.js';
import { t } from './i18n.js';
import { mask, hashEmail } from './guard.js';

export const REMINDERS = {
  dec31: { date: '2026-12-31', subject: 'Tomorrow, the first bubbles begin',
    title: 'Tomorrow, the first bubbles begin',
    paras: ['Thank you for saying yes.', 'On Friday 1 January 2027 the first bubbles of five begin. Your bubble link will arrive by email that morning, Perth time.', 'One question, one week, in your own time and your own language.'],
    button: ['Try a practice Thought Bubble', '/practice'] },
  jan1: { date: '2027-01-01', subject: 'Today the bubbles begin',
    title: 'Today is Day 1',
    paras: ['The first bubbles of five are drawn this morning, Perth time. Bubble links go out by email today.', 'Leave your title at the door. Bring your wisdom to the table.'],
    button: ['How the 33 weeks work', '/circles/hopes'] },
};
export const REMINDER_START_HOUR = 6; // not before 6 am Perth time

export async function remindersSchema(q) {
  await q(`CREATE TABLE IF NOT EXISTS cx_reminders(person_id INT NOT NULL REFERENCES cx_people(id) ON DELETE CASCADE, kind TEXT NOT NULL,
    status TEXT NOT NULL, provider_id TEXT, error TEXT, at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY(person_id, kind))`);
}
const perth = d => new Date(+d + 8 * 3600e3); // Australia/Perth has no daylight saving: UTC+8
/** Which reminder is due at this moment (Perth date and morning), or null. */
export function dueKind(now = new Date()) {
  const p = perth(now), day = p.toISOString().slice(0, 10);
  if (p.getUTCHours() < REMINDER_START_HOUR) return null;
  return Object.keys(REMINDERS).find(k => REMINDERS[k].date === day) || null;
}
export function reminderEmail(kind, { base, lang = 'en' }) {
  const R = REMINDERS[kind], T = s => t(s, lang);
  return { kind: 'reminder-' + kind, subject: T(R.subject), ...letter({ lang, title: T(R.title), paras: R.paras.map(T), button: { label: T(R.button[0]), href: base.replace(/\/+$/, '') + R.button[1] } }) };
}
const eligibleSql = () => `SELECT p.id, p.email, p.lang FROM cx_people p
  WHERE p.status='active' AND p.confirmed_at IS NOT NULL AND NOT p.is_test
    AND NOT EXISTS (SELECT 1 FROM cx_reminders r WHERE r.person_id=p.id AND r.kind=$1 AND r.status<>'failed')
  ORDER BY p.id`;

/** Run (or dry-run) one reminder. Returns counts; never prints addresses (only masked samples). */
export async function runReminders(q, { kind = null, now = new Date(), base, dryRun = true, production = process.env.VERCEL_ENV === 'production', fetchImpl = fetch, limit = 5000 } = {}) {
  await remindersSchema(q);
  const k = kind || dueKind(now);
  if (!k || !REMINDERS[k]) return { kind: null, due: false, note: 'No reminder is due now (31 Dec or 1 Jan, from 6 am Perth time).' };
  const blocked = new Set((await q(`SELECT email_hash FROM cx_blocks`)).map(r => r.email_hash));
  const people = (await q(eligibleSql(), [k])).filter(p => !blocked.has(hashEmail(p.email))).slice(0, limit);
  if (dryRun) return { kind: k, dryRun: true, would_send: people.length, sample: people.slice(0, 5).map(p => mask(p.email)) };
  if (!people.length) return { kind: k, sent: 0, failed: 0, suppressed: 0, already: true };
  // Claim first (atomic): only rows this run inserted, or earlier failures it re-claims, are sent.
  const claimed = await q(`INSERT INTO cx_reminders(person_id, kind, status) SELECT id, $2, 'sending' FROM unnest($1::int[]) AS v(id)
    ON CONFLICT (person_id, kind) DO UPDATE SET status='sending', at=now(), error=NULL WHERE cx_reminders.status='failed' RETURNING person_id`, [people.map(p => p.id), k]);
  const ids = new Set(claimed.map(r => r.person_id));
  const mine = people.filter(p => ids.has(p.id));
  const msgs = mine.map(p => ({ to: p.email, ...reminderEmail(k, { base, lang: p.lang || 'en' }) }));
  const r = await sendMany(q, msgs, fetchImpl);
  const byTo = new Map(r.results.map(x => [x.to, x]));
  const st = mine.map(p => { const x = byTo.get(p.email) || { ok: false, error: 'no result' }; return [p.id, x.ok ? (x.suppressed ? 'suppressed' : 'sent') : 'failed', x.id || null, x.error || null]; });
  await q(`UPDATE cx_reminders r SET status=v.s, provider_id=v.pid, error=v.e, at=now() FROM unnest($1::int[], $2::text[], $3::text[], $4::text[]) AS v(id,s,pid,e) WHERE r.person_id=v.id AND r.kind=$5`,
    [st.map(x => x[0]), st.map(x => x[1]), st.map(x => x[2]), st.map(x => x[3]), k]);
  return { kind: k, claimed: mine.length, sent: r.sent, suppressed: r.suppressed, failed: r.failed, ids: r.results.filter(x => x.id).map(x => x.id).slice(0, 5) };
}
