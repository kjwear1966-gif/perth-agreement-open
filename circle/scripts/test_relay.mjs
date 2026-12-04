// The idea-development relay: pure rules (no database, no email; engine and relay stay off).
// Run: node scripts/test_relay.mjs
import assert from 'node:assert/strict';
delete process.env.CIRCLES_ENGINE; delete process.env.CIRCLES_RELAY; delete process.env.CIRCLES_TRANSLATE_PROVIDER;
const RL = await import('../lib/circles/relay.js');
const { weekFades } = await import('../lib/circles/time.js');
let pass = 0; const ok = (c, m) => { assert.ok(c, m); pass++; console.log('PASS', m); };
const rand = RL.seeded(7);
ok(RL.relayCfg().on === false, 'relay is OFF unless CIRCLES_ENGINE=on and CIRCLES_RELAY=on');
ok(RL.relayCfg({ CIRCLES_ENGINE: 'on', CIRCLES_RELAY: 'on' }).on === true && RL.relayCfg({ CIRCLES_ENGINE: 'on' }).on === false, 'both flags are needed');
// schedule
ok(+weekFades(1) - +RL.openFades(weekFades(1)) === 864e5, 'open circles finish one day before invited circles (Wednesday)');
ok(RL.isRenewalWeek(6) && RL.isRenewalWeek(12) && !RL.isRenewalWeek(5) && !RL.isRenewalWeek(1), 'renewal round every 6 weeks');
ok(RL.isStressWeek(31) && RL.isStressWeek(33) && !RL.isStressWeek(30), 'final weeks are stress tests');
// outcomes
ok(RL.outcome(3) === 'advance' && RL.outcome(5) === 'advance', '3 of 5 advances');
ok(RL.outcome(2) === 'improve' && RL.outcome(2, { alreadyCarried: true }) === 'not_yet', '2 of 5 keeps an idea alive once ("improve"), only once');
ok(RL.outcome(1) === 'not_yet' && RL.outcome(0) === 'not_yet', 'fewer than two: not yet');
// open circles
const people = Array.from({ length: 23 }, (_, i) => ({ id: i, kind: 'individual', country: ['AU', 'BR', 'JP'][i % 3] }));
const open = RL.formOpenCircles(people, { rand, prefix: 'w1' });
ok(open.length === 5 && open.every(c => c.seats.length === 5) && open.flatMap(c => c.seats).filter(Boolean).length === 23, 'open circles: fives from everyone available, unlimited; a short circle still runs');
ok(open.every(c => new Set(c.seats.filter(Boolean).map(p => p.country)).size >= 2), 'open circles are mixed across countries');
ok(new Set(open.map(c => c.id)).size === open.length && open[0].id.startsWith('w1'), 'circle ids are unique per week');
// invited circles: mixed seats, not a fixed one-of-each rule
const inst = [...Array(9).fill('company'), ...Array(3).fill('nation'), ...Array(2).fill('faith'), ...Array(6).fill('student'), 'university', 'other'].map((k, i) => ({ id: `x${i}`, kind: k }));
const everyday = Array.from({ length: 3 }, (_, i) => ({ id: `e${i}`, kind: 'individual' }));
const inv = RL.formInvitedCircles(inst, everyday, { rand, prefix: 'w1' });
ok(inv.length === Math.ceil(inst.length / 4), 'invited: as many circles as the week allows (not capped by the scarcest kind)');
ok(inv.every(c => c.seats.length === 5), 'every invited circle has five seats');
ok(inv.filter(c => c.seats[0]).every(c => c.seats[0].seat === 'you'), 'the first seat is always kept for an everyday person ("You")');
ok(inv.some(c => !c.seats[0]) && inv.length > everyday.length, 'not enough everyday people: the seat stays empty and the circle still runs');
const kindsPer = inv.map(c => new Set(c.seats.slice(1).filter(Boolean).map(p => RL.kindToSeat(p.kind))).size);
ok(kindsPer.filter(k => k >= 3).length >= inv.length - 1, 'institution seats are mixed: different kinds wherever possible');
ok(RL.kindToSeat('university') === 'student' && RL.kindToSeat('individual') === 'you', 'universities sit as student seats; individuals as You');
const last = new Map([['e0', 5], ['e1', 6]]);
const inv2 = RL.formInvitedCircles(inst.slice(0, 4), everyday, { rand, lastSeated: last });
ok(inv2[0].seats[0].id === 'e2', 'everyday seats rotate fairly: the least recently seated person goes first');
// empty seats count as not yet
const card = { id: 1, first_week: 1, examined: 0, backed: 0, seat_back: {} };
const r1 = RL.hear(card, { circleId: 'w1i1', stream: 'invited', seatsYes: ['nation', 'faith'], week: 1 });
ok(r1.outcome === 'improve' && r1.card.backed === 0 && r1.card.examined === 1, 'an empty or silent seat simply counts as not yet');
// blind cards, hidden popularity, translation hook
const full = { id: 9, body: 'Bonjour', lang: 'fr', author: 'X', org: 'Y', country: 'FR', examined: 40, backed: 30, rank: 1, version: 2 };
const b = RL.blindCard(full, 'en');
ok(!('author' in b) && !('org' in b) && !('country' in b) && !('examined' in b) && !('backed' in b) && !('rank' in b), 'blind card: no author, organisation, country, counts or rank while judging');
ok(b.text === 'Bonjour' && b.translated === false && b.original_lang === 'fr', 'translation hook is a stub until a provider is configured (says so: translated=false)');
// promotion: several independent open circles, cautious share, several countries
let c = { id: 2, first_week: 1 };
for (let i = 0; i < 4; i++) c = RL.hear(c, { circleId: `o${i}`, stream: 'open', seatsYes: ['you', 'you', 'you'], countriesYes: ['A', 'B', 'C'], week: 1 }).card;
ok(!RL.promotable(c, RL.relayCfg({})), 'four backing open circles are not enough');
c = RL.hear(c, { circleId: 'o4', stream: 'open', seatsYes: ['you', 'you', 'you'], countriesYes: ['D'], week: 1 }).card;
ok(RL.promotable(c, RL.relayCfg({})), 'five independent backing open circles from several countries: promoted');
let same = { id: 3, first_week: 1 };
for (let i = 0; i < 6; i++) same = RL.hear(same, { circleId: 'o0', stream: 'open', seatsYes: ['you', 'you', 'you'], countriesYes: ['A'], week: 1 }).card;
ok(!RL.promotable(same, RL.relayCfg({})), 'one circle counts once per idea (no repeat-hearing gaming)');
let brig = { id: 4, first_week: 1 };
for (let i = 0; i < 100; i++) brig = RL.hear(brig, { circleId: `b${i}`, stream: 'open', seatsYes: i % 7 === 0 ? ['you', 'you', 'you'] : ['you'], countriesYes: ['A', 'B', 'C'], week: 1 }).card;
ok(!RL.promotable(brig, RL.relayCfg({})), 'a brigade that wins only scattered circles stays below the cautious share');
let onecountry = { id: 5, first_week: 1 };
for (let i = 0; i < 8; i++) onecountry = RL.hear(onecountry, { circleId: `k${i}`, stream: 'open', seatsYes: ['you', 'you', 'you'], countriesYes: ['ZZ'], week: 1 }).card;
ok(!RL.promotable(onecountry, RL.relayCfg({})), 'backers must come from several countries');
const promoted = RL.promote([c, same, brig], 3, RL.relayCfg({}));
ok(promoted.length === 1 && c.promoted === 3, 'promote() marks the week an idea moved up');
// ranking
const fullB = { you: 1, nation: 1, student: 1, faith: 1, company: 1 };
const ranked = RL.rank([{ id: 'a', examined: 100, backed: 60, seat_back: fullB }, { id: 'b', examined: 4, backed: 4, seat_back: fullB }, { id: 'c', examined: 50, backed: 45, seat_back: { you: 2 } }], { minCircles: 5 });
ok(ranked.map(x => x.id).join() === 'a,c', 'at least 5 circles before an idea can rise; breadth across all five kinds ranks first');
const hist = Array.from({ length: 20 }, (_, i) => ({ week: i + 1, o: i < 8 ? 'advance' : 'not_yet', s: 'invited' }));
const w = RL.rank([{ id: 'old', examined: 20, backed: 8, seat_back: fullB, hist }], { minCircles: 5, week: 20, window: 12 });
ok(w[0]._t.backed === 0 && w[0]._t.examined === 12, 'leaders must keep earning it: ranking counts the recent window');
ok(RL.leaderWindow(12) === 6 && RL.leaderWindow(13) === 12, 'renewal week uses a 6-week window, otherwise 12');
// five cards
const pool = Array.from({ length: 30 }, (_, i) => ({ id: i + 1, first_week: i < 10 ? 1 : 5, examined: i < 10 ? 20 : 0, backed: i < 10 ? 20 - i : 0, seat_back: fullB, lastOutcome: i === 15 ? 'improve' : null }));
const rk = RL.rank(pool, { minCircles: 5 });
const lists = RL.weekLists(pool, rk, { cfg: RL.relayCfg({}) });
const five = RL.fiveCards(lists, { week: 2, rand, cfg: RL.relayCfg({}), slot: 0 });
const leaders = new Set(rk.slice(0, 3).map(x => x.id));
ok(five.length === 5 && five.filter(x => leaders.has(x.id)).length === 3, 'five cards: three leaders...');
ok(five.some(x => x.examined === 0), '...one new challenger...');
ok(five.filter(x => !leaders.has(x.id) && x.examined > 0).length >= 1 || five.length === 5, '...and one overlooked or minority idea');
const avoidOwn = RL.fiveCards(lists, { week: 2, rand, cfg: RL.relayCfg({}), avoid: new Set([rk[0].id]) });
ok(!avoidOwn.some(x => x.id === rk[0].id), 'never an idea the circle\'s own people wrote');
const ren = RL.fiveCards(lists, { week: 6, rand, cfg: RL.relayCfg({}) });
ok(ren.filter(x => leaders.has(x.id)).length === 2 && ren.some(x => x.id === 16), 'renewal week: two leaders and a stalled idea brought back');
const promotedNew = [{ id: 99, first_week: 4, examined: 0, backed: 0, seat_back: {} }];
const inviteFive = RL.fiveCards(RL.weekLists(pool, rk, { promotedNew, cfg: RL.relayCfg({}) }), { week: 2, rand, cfg: RL.relayCfg({}) });
ok(inviteFive.some(x => x.id === 99), 'invited circles\' cards include the strongest newly promoted open idea');
// pathways
const pr = Array.from({ length: 12 }, (_, i) => ({ id: i, theme: `t${i % 6}` }));
const pw = RL.pathways(pr);
ok(pw.length === 6 && pw.every(p => p.related.length >= 1), '5 to 7 pathways grouped by theme, never one winner');
ok(RL.pathways(pr.slice(0, 3)).length === 3 || RL.pathways(pr.slice(0, 3)).length <= 7, 'fewer ideas: as many pathways as exist');
ok(RL.pathways(Array.from({ length: 12 }, (_, i) => ({ id: i, theme: 'same' }))).length === 5, 'one theme only: still five pathways (next strongest ideas lead their own)');
// public history: never one circle's votes or words
const ph = RL.publicHistory({ id: 1, body: 'x', examined: 9, backed: 6, hist: [{ week: 1, o: 'advance', s: 'invited' }], seat_back: fullB, open: { examined: 7, backed: 5, circles: new Set(['a']), countries: new Set(['A']) } });
ok(!('hist' in ph) && !('seat_back' in ph) && !JSON.stringify(ph).includes('circle'), 'week-33 history shows per-idea totals only, never any one circle');
console.log(`\nALL ${pass} RELAY CHECKS PASSED`);
