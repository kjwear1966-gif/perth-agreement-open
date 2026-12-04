// Pure draw: turns a waiting pool into circles of five. No database, so it can be tested alone.
// Fixed seats: You (one everyday person), a nation, a student guild, a faith, and a company.
// Exactly one everyday person per circle, never more. Number of circles = min(floor(institutions/4),
// everyday people waiting, cap). If a preferred institutional kind runs short, that seat is filled
// from another institutional kind (universities preferentially fill the student-guild seat).
// Everyday people and leftover institutions (not a multiple of four) wait, longest first.
export const YOU = 'individual';
export const INST_SEATS = ['nation', 'student', 'faith', 'company'];
export const INSTITUTIONAL = new Set(['nation', 'student', 'faith', 'company', 'university', 'other']);
/** Closest substitutes, in order, when a preferred institutional seat cannot be filled from its own kind. */
export const FILL = {
  student: ['university', 'nation', 'faith', 'company', 'other'],
  nation: ['faith', 'company', 'student', 'university', 'other'],
  faith: ['nation', 'student', 'company', 'university', 'other'],
  company: ['nation', 'faith', 'student', 'university', 'other']
};

export function isInstitution(p) { return INSTITUTIONAL.has(p.kind); }
export function isEveryday(p) { return p.kind === YOU; }
/** AI participants (Kevin, 23 Nov 2026): an AI or bot that joined as one. Drawn only with other AIs, into AI bubbles. */
export const AI = 'ai';
export function isAI(p) { return p.kind === AI; }

/** Longest wait first, then a random tie-break. */
export function queueOf(list, rand = Math.random) {
  return list.map(p => ({ p, r: rand() }))
    .sort((a, b) => (+new Date(a.p.waiting_since || 0) - +new Date(b.p.waiting_since || 0)) || a.r - b.r)
    .map(x => x.p);
}

const orgOf = p => (p.org || '').trim().toLowerCase();

function takeFrom(arr, { avoidOrgs = new Set() } = {}) {
  const i = arr.findIndex(p => !orgOf(p) || !avoidOrgs.has(orgOf(p)));
  if (i >= 0) return arr.splice(i, 1)[0];
  return arr.length ? arr.shift() : null;
}

export function drawCircles(pool, { cap = 500, rand = Math.random } = {}) {
  const youQ = queueOf(pool.filter(isEveryday), rand);
  const instQ = queueOf(pool.filter(isInstitution), rand);
  const n = Math.max(0, Math.min(cap, Math.floor(instQ.length / 4), youQ.length));
  if (n < 1) return { circles: [], waiting: queueOf(pool, rand), n: 0 };

  const instTaken = instQ.slice(0, n * 4);
  const instLeft = instQ.slice(n * 4);
  const youTaken = youQ.slice(0, n);
  const youLeft = youQ.slice(n);

  const byKind = {};
  for (const k of INSTITUTIONAL) byKind[k] = [];
  for (const p of instTaken) byKind[p.kind].push(p);

  // Seat You first, then deal each preferred institutional kind across the circles
  // so a short kind is shared, not piled onto the last circles. Empty seats are
  // then filled from other institutional kinds (universities prefer the student-guild seat).
  const shells = [];
  for (let i = 0; i < n; i++) {
    const you = youTaken[i];
    const orgs = new Set();
    if (orgOf(you)) orgs.add(orgOf(you));
    shells.push({ members: [{ ...you, seat: 'you' }], orgs, holes: new Set(INST_SEATS) });
  }
  for (const seat of INST_SEATS) {
    for (const s of shells) {
      if (!s.holes.has(seat)) continue;
      if (!byKind[seat].length) break; // this kind is exhausted; later circles get a substitute in pass two
      const p = takeFrom(byKind[seat], { avoidOrgs: s.orgs }) || takeFrom(byKind[seat]);
      if (!p) break;
      s.members.push({ ...p, seat });
      s.holes.delete(seat);
      if (orgOf(p)) s.orgs.add(orgOf(p));
    }
  }
  function fillHole(s, seat) {
    let p = null;
    for (const k of FILL[seat]) { p = takeFrom(byKind[k], { avoidOrgs: s.orgs }); if (p) break; }
    if (!p) {
      for (const k of Object.keys(byKind)) {
        if (byKind[k].length) { p = byKind[k].shift(); break; }
      }
    }
    if (p) {
      s.members.push({ ...p, seat });
      s.holes.delete(seat);
      if (orgOf(p)) s.orgs.add(orgOf(p));
    }
    return p;
  }
  for (const s of shells) {
    for (const seat of [...s.holes]) fillHole(s, seat);
  }

  const circles = [];
  for (const s of shells) {
    if (s.members.length === 5) {
      const kinds = new Set(s.members.map(m => m.kind)).size;
      const seats = s.members.map(m => m.seat);
      circles.push({ members: s.members, kinds, mix: 'seats', seats });
    } else {
      instLeft.unshift(...s.members.filter(m => m.seat !== 'you'));
      youLeft.unshift(...s.members.filter(m => m.seat === 'you'));
    }
  }
  // Any reserved institution we failed to seat (should be none) joins the leftover queue, first for next week.
  for (const k of Object.keys(byKind)) instLeft.unshift(...byKind[k]);
  const waiting = [...youLeft, ...instLeft];
  return { circles, waiting, n };
}

// ---------------------------------------------------------------------------------------------
// Two streams (approved by the Custodian, 22 Nov 2026). This is what the weekly draw now uses.
//
// INVITED bubbles: up to `cap` a week (about 400). Four institutional seats, mixed as above, plus one
//   seat kept for anyone. Invited guests (people with a personal invitation link, confirmed) have first
//   priority for that seat; then other individuals, longest wait first. Guests always stay individuals.
//   (Superseded 4 Dec 2026 by fives only: see drawStreams below.)
// OPEN bubbles: everyone else, any number, no cap. Bubbles are as even as possible (all 4 or 5 people
//   once 12 or more are waiting; 3 is the smallest ever formed), mixed by country. If only one or two
//   people are left for the open stream, they wait, first in line next week.
// AI bubbles: AI participants only, formed like open bubbles, never mixed with people (23 Nov 2026).
// One person, one seat a week: each person is placed at most once (duplicates are ignored).
// ---------------------------------------------------------------------------------------------
/** Support rule. Every bubble now has exactly five seats (fives only, Kevin, 4 Dec 2026), so this is always 5.
 *  Kept as a function so older callers and older bubbles (drawn as 3 or 4) still read a seat count. */
export function supportSeats() { return 5; }
/** People's bubbles ('invited', 'open', or older NULL) and AI bubbles never share ideas. */
export const streamGroup = stream => (stream === 'ai' ? 'ai' : 'people');
export const majorityOf = seats => Math.floor(seats / 2) + 1;
export function ideaOutcome(n, seats, alreadyCarried) {
  if (n >= majorityOf(seats)) return 'forwarded';
  return n >= 2 && !alreadyCarried ? 'carried' : 'kept';
}
// ---------------------------------------------------------------------------------------------
// The decision gate (Kevin, 4 Dec 2026): nobody votes on their own idea.
// The votes that count are those of the other members of the bubble. An idea needs a majority of the votes cast by
// the others, and at least three of them must have voted: 3 Yes of the other 4; 2 of 3 when one of them is silent.
// When two or more of the others are silent there is no decision: the idea is heard again in a fresh bubble (twice at
// most). Two Yes short of a majority still carries an idea once to a fresh bubble.
// ---------------------------------------------------------------------------------------------
export const GATE_MIN_CAST = 3;
export const NO_DECISION_REHEARS = 2;
/** yesIds / noIds: member ids with a Yes / a No on the idea. authorId: the member who wrote it (null when it came
 *  from elsewhere). Returns { yes, cast, need, outcome } where outcome is forwarded / carried / kept / nodecision. */
export function gateOutcome({ yesIds = [], noIds = [], authorId = null, alreadyCarried = false } = {}) {
  const yes = new Set(yesIds.filter(id => id != null && id !== authorId));
  const no = new Set(noIds.filter(id => id != null && id !== authorId && !yes.has(id)));
  const cast = yes.size + no.size;
  if (cast < GATE_MIN_CAST) return { yes: yes.size, cast, need: null, outcome: 'nodecision' };
  const need = majorityOf(cast);
  const outcome = yes.size >= need ? 'forwarded' : yes.size >= 2 && !alreadyCarried ? 'carried' : 'kept';
  return { yes: yes.size, cast, need, outcome };
}
export const OPEN_MIN = 5;     // every bubble has five people (fives only)
export const INVITED_MIN = 5;
export const BUBBLE_SIZE = 5;
export const isGuest = p => isEveryday(p) && !!p.invited_guest;

function shuffleWith(a, rand) { const b = a.slice(); for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; }

/** Seat institutions into invited shells (pure). caps[i] = institutional seats in shell i (always 4 now).
 *  Kinds are dealt one at a time, each person to the next shell that still lacks their
 *  kind (universities count as the student-guild seat), scarcest kinds first, never two from the same organisation where avoidable,
 *  so every bubble gets as many different kinds as the week allows. Never a fixed one-of-each rule. */
function seatInstitutions(caps, instTaken) {
  const lane = p => (p.kind === 'university' ? 'student' : INST_SEATS.includes(p.kind) ? p.kind : 'other');
  const lanes = new Map();
  for (const p of instTaken) { const k = lane(p); if (!lanes.has(k)) lanes.set(k, []); lanes.get(k).push(p); }
  const shells = caps.map(cap => ({ members: [], orgs: new Set(), lanes: new Set(), holes: new Set(INST_SEATS), cap }));
  const n = shells.length;
  // Scarcest kinds first, so they are spread one per bubble before the plentiful kinds fill the rest.
  const order = [...lanes.entries()].sort((a, b) => a[1].length - b[1].length);
  let cursor = 0;
  const left = [];
  for (const [k, list] of order) for (const p of list) {
    let pick = -1, fallback = -1, last = -1;
    for (let t = 0; t < n; t++) {
      const i = (cursor + t) % n, s = shells[i];
      if (s.members.length >= s.cap) continue;
      if (last < 0) last = i;
      const orgClash = orgOf(p) && s.orgs.has(orgOf(p));
      if (orgClash) continue;
      if (fallback < 0) fallback = i;
      if (!s.lanes.has(k)) { pick = i; break; }
    }
    const i = pick >= 0 ? pick : fallback >= 0 ? fallback : last;
    if (i < 0) { left.push(p); continue; }
    const s = shells[i];
    const seat = s.holes.has(k) ? k : [...s.holes][0];
    s.members.push({ ...p, seat }); s.holes.delete(seat); s.lanes.add(k); if (orgOf(p)) s.orgs.add(orgOf(p));
    cursor = (i + 1) % n;
  }
  return { shells, left };
}

/** Open bubbles of exactly five (pure). `people` arrives longest-waiting first; the first 5 x floor(n/5) are seated,
 *  mixed by country, and the rest (at most four) wait, first in line next week. Returns { bubbles, left }. */
export function formOpen(people, { rand = Math.random, size = BUBBLE_SIZE } = {}) {
  const k = Math.floor(people.length / size);
  if (k < 1) return { bubbles: [], left: people.slice() };
  const seated = people.slice(0, k * size), left = people.slice(k * size);
  const lanes = new Map();
  for (const p of shuffleWith(seated, rand)) { const c = p.country || '?'; if (!lanes.has(c)) lanes.set(c, []); lanes.get(c).push(p); }
  const order = shuffleWith([...lanes.values()], rand).sort((a, b) => b.length - a.length), mixed = [];
  while (order.some(l => l.length)) for (const l of order) if (l.length) mixed.push(l.shift());
  const bubbles = Array.from({ length: k }, () => []);
  mixed.forEach((p, i) => bubbles[i % k].push({ ...p, seat: p.seat === 'ai' ? 'ai' : 'open' })); // round-robin: every bubble gets five
  return { bubbles, left };
}

/** Two people can trade places when they hold the same kind of seat, or when both are everyday people (not invited
 *  guests) moving between the seat kept for anyone and an open seat. */
const swappable = (x, y) => x.seat === y.seat || (isEveryday(x) && isEveryday(y) && !isGuest(x) && !isGuest(y) && ['you', 'open'].includes(x.seat) && ['you', 'open'].includes(y.seat));
/** Spread people who said "I have an idea to share" (p.proposer) evenly across bubbles (pure, in place).
 *  Only swaps two people who can trade places (see swappable), so invited seats stay as drawn, and never puts two
 *  people from the same organisation together. */
export function spreadProposers(list) {
  if (list.length < 2) return 0;
  const count = c => c.members.filter(m => m.proposer).length;
  const total = list.reduce((a, c) => a + count(c), 0);
  const hi = Math.ceil(total / list.length), lo = Math.floor(total / list.length);
  let swaps = 0;
  for (let guard = 0; guard < total * 2 + 10; guard++) {
    const rich = list.filter(c => count(c) > hi || (count(c) > lo && list.some(d => count(d) < lo)));
    const poor = list.filter(c => count(c) < lo || (count(c) < hi && list.some(d => count(d) > hi)));
    let done = false;
    outer: for (const a of rich) for (const b of poor) {
      if (a === b || count(a) - count(b) < 2) continue;
      for (let i = 0; i < a.members.length; i++) {
        const x = a.members[i]; if (!x.proposer) continue;
        for (let j = 0; j < b.members.length; j++) {
          const y = b.members[j]; if (y.proposer || !swappable(x, y)) continue;
          const orgsA = new Set(a.members.filter((_, k) => k !== i).map(orgOf).filter(Boolean));
          const orgsB = new Set(b.members.filter((_, k) => k !== j).map(orgOf).filter(Boolean));
          if ((orgOf(y) && orgsA.has(orgOf(y))) || (orgOf(x) && orgsB.has(orgOf(x)))) continue;
          a.members[i] = { ...y, seat: x.seat }; b.members[j] = { ...x, seat: y.seat }; swaps++; done = true; break outer;
        }
      }
    }
    if (!done) break;
  }
  for (const c of list) { c.seats = c.members.map(m => m.seat); }
  return swaps;
}

// Fives only (Kevin, 4 Dec 2026). Every bubble has exactly five people; no part bubbles and no empty seats.
// INVITED bubbles: four institutional seats plus the seat kept for anyone, and only when all five can be filled.
//   Institutions left over (fewer than four, nobody for the seat kept for anyone, or beyond the cap) sit in an open
//   bubble that week rather than wait, and keep first priority for an invited seat next week.
// OPEN bubbles: everyone else, longest wait first, in fives. At most four people are left waiting; they are first in line next week.
// AI bubbles: AI participants only, in fives, never mixed with people. At most four AIs wait.
// People who said "I have an idea to share" are spread evenly across the bubbles of each stream.
export function drawStreams(pool, { cap = 500, rand = Math.random } = {}) {
  const seen = new Set(), uniq = [];
  for (const p of pool) { if (seen.has(p.id)) continue; seen.add(p.id); uniq.push(p); }
  const instQ = queueOf(uniq.filter(isInstitution), rand);
  const guests = queueOf(uniq.filter(isGuest), rand);
  const others = queueOf(uniq.filter(p => isEveryday(p) && !isGuest(p)), rand);
  const youQ = [...guests, ...others];

  // Invited bubbles: only full ones (four institutions and someone for the seat kept for anyone), within the cap.
  const n = Math.max(0, Math.min(cap, Math.floor(instQ.length / 4), youQ.length));
  const instTaken = instQ.slice(0, n * 4);
  const instLeft = instQ.slice(n * 4);
  const { shells, left } = n ? seatInstitutions(Array(n).fill(4), instTaken) : { shells: [], left: [] };
  instLeft.unshift(...left);
  let yi = 0, guestsSeated = 0;
  const invited = [];
  for (const s of shells) {
    if (s.members.length !== 4 || yi >= youQ.length) { instLeft.unshift(...s.members.map(({ seat, ...m }) => m)); continue; }
    const you = youQ[yi++]; if (isGuest(you)) guestsSeated++;
    s.members.unshift({ ...you, seat: 'you' });
    const kinds = new Set(s.members.map(m => m.kind)).size;
    invited.push({ members: s.members, kinds, mix: 'seats', stream: 'invited', seats: s.members.map(m => m.seat) });
  }

  // Everyone else goes to an open bubble of five: remaining individuals and any institutions not seated in an invited
  // bubble, longest wait first. Guests and institutions keep first priority for the invited seat next week.
  const rest = queueOf([...youQ.slice(yi), ...instLeft], rand);
  const { bubbles, left: openLeft } = formOpen(rest, { rand });
  const open = bubbles.map(members => ({ members, kinds: 1, mix: 'open', stream: 'open', seats: members.map(m => m.seat) }));
  const { bubbles: aiB, left: aiLeft } = formOpen(queueOf(uniq.filter(isAI), rand), { rand });
  const ai = aiB.map(members => ({ members: members.map(m => ({ ...m, seat: 'ai' })), kinds: 1, mix: 'ai', stream: 'ai', seats: members.map(() => 'ai') }));
  const swaps = spreadProposers([...invited, ...open]) + spreadProposers(ai);
  const waiting = [...openLeft, ...aiLeft];
  const circles = [...invited, ...open, ...ai];
  const instInOpen = open.reduce((a, c) => a + c.members.filter(isInstitution).length, 0);
  const stats = {
    invited: invited.length, open: open.length, ai: ai.length, bubbles: circles.length,
    people: circles.reduce((a, c) => a + c.members.length, 0),
    guests_available: guests.length, guests_in_invited: guestsSeated,
    guests_in_open: open.reduce((a, c) => a + c.members.filter(isGuest).length, 0),
    anyone_seats_empty: 0, institutions_in_open: instInOpen,
    proposers: circles.reduce((a, c) => a + c.members.filter(m => m.proposer).length, 0), proposer_swaps: swaps,
    invited_sizes: countSizes(invited), open_sizes: countSizes(open),
    waiting_individuals: openLeft.filter(p => !isInstitution(p)).length, waiting_institutions: openLeft.filter(isInstitution).length, waiting_ai: aiLeft.length, ai_sizes: countSizes(ai)
  };
  return { circles, invited, open, ai, waiting, stats, n: circles.length };
}
function countSizes(list) { const o = {}; for (const c of list) o[c.members.length] = (o[c.members.length] || 0) + 1; return o; }
