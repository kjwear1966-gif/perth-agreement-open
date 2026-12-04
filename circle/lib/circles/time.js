// Circle weeks run on Perth time (AWST, UTC+8, no daylight saving).
// Week 1 opens Friday 1 January 2027 at 9:00 AM AWST and fades at the end of Thursday 7 January.
export const TOTAL_WEEKS = 33;
export const SIGNING = '2027-08-27';
/** Most invited bubbles drawn in a week (CIRCLES_CAP, default 500). The draw uses it, and the rules page shows it live. */
export const invitedCap = () => Math.max(1, Math.min(500, parseInt(process.env.CIRCLES_CAP || '500', 10)));
const DAY = 864e5;
export function startMs() { return Date.parse((process.env.CIRCLES_START || '2027-01-01') + 'T09:00:00+08:00'); }
export function weekOpens(n) { return new Date(startMs() + (n - 1) * 7 * DAY); }
// End of the Thursday six days later, 23:59:59 AWST.
export function weekFades(n) { return new Date(startMs() + (n - 1) * 7 * DAY + 7 * DAY - 9 * 3600e3 - 1000); }
/** The week whose opening has most recently passed (0 before week 1). */
export function weekAt(now = new Date()) {
  const t = +now - startMs();
  if (t < 0) return 0;
  return Math.floor(t / (7 * DAY)) + 1;
}
export function countdown(now = new Date()) {
  const w = weekAt(now);
  if (w === 0) return { phase: 'before', week: 0, total: TOTAL_WEEKS, opens: weekOpens(1).toISOString() };
  if (w > TOTAL_WEEKS) return { phase: 'after', week: TOTAL_WEEKS, total: TOTAL_WEEKS };
  return { phase: 'running', week: w, total: TOTAL_WEEKS, opens: weekOpens(w).toISOString(), fades: weekFades(w).toISOString() };
}
export function awst(d, withTime = true, lang = 'en') {
  const o = { timeZone: 'Australia/Perth', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' };
  if (withTime) Object.assign(o, { hour: 'numeric', minute: '2-digit' });
  // English keeps the Australian form; other languages use their own date words (Intl).
  const loc = !lang || lang === 'en' ? 'en-AU' : lang;
  let out;
  try { out = new Intl.DateTimeFormat(loc, o).format(new Date(d)); } catch { out = new Intl.DateTimeFormat('en-AU', o).format(new Date(d)); }
  return out + (withTime ? ' AWST' : '');
}
/** Day of the circle week, 1 (Friday) to 7 (Thursday). */
export function dayOfWeek(n, now = new Date()) { return Math.floor((+now - +weekOpens(n)) / DAY) + 1; }
