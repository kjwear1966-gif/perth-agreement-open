// Example: week 1 then week 2 from one seat (Kevin, t994u; public wording per Kevin's rules of 23 Nov 2026, 4:33 AM AWST).
// Static sample data, clearly marked. Public wording only: when a majority of the bubble agrees, the idea moves forward,
// and each week new bubbles look at it again, question it and improve it. The engine's other safeguards keep
// working in code (draw.js, engine.js, rise.js) but are deliberately not described on this page.
//  · Ideas are numbered in arrival order and keep their number (cx_posts.idea_no).
//  · One new idea per person per week; improving others' ideas is unlimited.
//  · No counts anywhere.
import { layout, esc, qbox } from './pages.js';
import { t } from './i18n.js';

const W1 = [
  { body: 'Community kitchens in every neighbourhood, run by local people, open to anyone who needs a meal.', vote: 'yes', out: 'rest' },
  { you: true, body: 'Every school serves a free hot breakfast made with food from local farmers, so children start each day well fed.', vote: 'yes', out: 'forward' },
  { body: 'Teach simple, low-cost cooking in schools and community centres, so families can make nourishing meals at home.', vote: 'yes', out: 'forward' },
  { body: 'Every nation makes a public promise to include one nutritious meal a day in its support for families.', vote: 'no', out: 'rest' },
  { body: 'Grow fruit and vegetables on unused public land, shared by the neighbourhood.', vote: 'no', out: 'rest' }
];
const W2_IN = [
  { tag: 'From earlier bubbles, for a fresh look', body: 'Older people and children cook and eat together once a week, sharing recipes across generations.' },
  { tag: 'From earlier bubbles, for a fresh look', body: 'Shared school gardens that supply the school kitchen, tended by pupils and neighbours.' },
  { tag: 'From earlier bubbles, for a fresh look', body: 'A local "meal map" showing where anyone can find a free, dignified meal each day.' }
];
const W2_OWN = [
  { you: true, body: 'Pair each school breakfast with a weekly family cooking evening, using the same local food.' },
  { body: 'Food that would be wasted by shops and farms is cooked into daily community meals.' },
  { body: 'Mobile kitchens that travel to remote villages on set days each week.' }
];
const W2_OPEN = { tag: 'From another bubble, for a fresh look', body: 'Local markets set aside a stall each day where anyone can collect fresh food, free.' };

const CSS = `
.wk{max-width:720px;margin:0 auto}
.wk .pxe{font:600 12.5px var(--sans);letter-spacing:.2em;text-transform:uppercase;color:#8a6718;margin:0 0 12px}
.wk .ex{display:inline-block;border:1.5px dashed #b8892b;border-radius:999px;padding:6px 16px;font:600 13px var(--sans);color:#7a5408;background:#fdf6e6;margin:0 0 18px}
.wk h2{font-size:30px;margin:44px 0 6px}.wk h3{font-family:var(--serif);font-weight:500;font-size:23px;margin:30px 0 6px}
.wk .line{font-size:15.5px;color:#2c3843;max-width:580px;margin:8px auto}
.wk .card{max-width:620px;margin:12px auto;padding:16px 18px;text-align:start;background:#fff;border:1px solid var(--soft);border-radius:12px}
.wk .card.me{border-color:#e6d3a6}.wk .card.in{background:#fbfaf6}
.wk .card.fw{border-color:#1f6f66;box-shadow:0 0 0 2px rgba(31,111,102,.14)}
.wk .lab{font:600 12px var(--sans);letter-spacing:.12em;text-transform:uppercase;color:#1f6f66;margin-bottom:5px}
.wk .card.me .lab{color:#8a6718}
.wk .card p{margin:0}
.wk .pill{display:inline-block;margin-top:10px;border-radius:999px;padding:4px 12px;font:600 13px var(--sans);background:#eef6ef;color:#1f6f66}
.wk .pill.no{background:#f0f1f2;color:#5d6670}
.wk .went{max-width:620px;margin:18px auto;padding:16px 20px;border-radius:12px;background:#eef6ef;color:#123b36;font-size:15.5px}
.wk .div{width:56px;height:1px;background:var(--gold);margin:46px auto 0}`;

export function weeksPage({ lang = 'en' }) {
  const L = (s, v) => esc(t(s, lang, v));
  const lab = (n, extra) => `<div class="lab">${L('Idea {n}', { n })}${extra ? ' · ' + esc(extra) : ''}</div>`;
  const outPill = o => o === 'forward' ? `<span class="pill">${L('Moves forward')}</span>`
    : `<span class="pill no">${L('Rests here')}</span>`;
  const w1 = W1.map((x, i) => `<div class="card${x.you ? ' me' : ''}">${lab(i + 1, x.you ? t('Your idea', lang) : '')}<p>${esc(t(x.body, lang))}</p>
    <span class="pill${x.vote === 'yes' ? '' : ' no'}">${x.vote === 'yes' ? L('Your vote: 👍 Yes') : L('Your vote: 👎 No')}</span></div>`).join('');
  const r1 = W1.map((x, i) => `<div class="card${x.out === 'forward' ? ' fw' : ''}">${lab(i + 1, x.you ? t('Your idea', lang) : '')}<p>${esc(t(x.body, lang))}</p>${outPill(x.out)}</div>`).join('');
  let n = 0;
  const w2in = W2_IN.map(x => `<div class="card in">${lab(++n, t(x.tag, lang))}<p>${esc(t(x.body, lang))}</p></div>`).join('');
  const w2own = W2_OWN.map(x => `<div class="card${x.you ? ' me' : ''}">${lab(++n, x.you ? t('Your idea', lang) : '')}<p>${esc(t(x.body, lang))}</p></div>`).join('');
  const w2open = `<div class="card in">${lab(++n, t(W2_OPEN.tag, lang))}<p>${esc(t(W2_OPEN.body, lang))}</p></div>`;
  const body = `<style>${CSS}</style><section class="sect"><div class="wk">
 <p class="pxe">${L('Example · Sample ideas, not real bubbles')}</p>
 <h1 style="font-size:40px">${L('Week 1, then week 2, from your seat')}</h1>
 <p class="lead">${L('How ideas are numbered, how the vote works, and what you might see the next week.')}</p>
 <p class="ex">${L('Example only: the ideas below are made up to show the layout.')}</p>
 ${qbox(lang, true)}
 <div id="w1ideas"><h2>${L('Week 1 · Your bubble')}</h2>
 <p class="line">${L('Five people, and each of you can share one new idea. Ideas are numbered in the order they arrive and keep their number. You vote Yes or No on each one, your own included.')}</p>
 ${w1}</div>
 <div id="w1result"><h3>${L('Week 1 · When the bubble fades')}</h3>
 <p class="line">${L('When a majority of the bubble agrees, the idea moves forward. Votes stay private: no counts and no names. A real bubble does not show this list; the example shows what happens behind the scenes.')}</p>
 ${r1}
 <div class="went">${L('Your Idea 2 moved forward. Next week, new bubbles look at it again, question it and improve it.')}</div></div>
 <div class="div"></div>
 <div id="w2ideas"><h2>${L('Week 2 · Your next bubble')}</h2>
 <p class="line">${L('A new bubble of five. When it opens, it may already have a few ideas from earlier bubbles. They are numbered in the order they arrive, just like your own.')}</p>
 ${w2in}
 <h3>${L('Then your own new ideas')}</h3>
 <p class="line">${L('Each of you can share one new idea this week, and improve any idea as often as you like.')}</p>
 ${w2own}
 <p class="line">${L('Later in the week, an idea from another bubble may join yours.')}</p>
 ${w2open}
 </div>
 <p style="margin-top:34px"><a class="btn" href="/practice/ai">${L('Try a practice Thought Bubble')}</a></p>
</div></section>`;
  return layout({ title: t('Week 1 and week 2, an example', lang), lang, current: 'practice', noindex: false, body });
}
export const WEEKS_BODIES = [...W1, ...W2_IN, ...W2_OWN, W2_OPEN].map(x => x.body);
export const WEEKS_STRINGS = ['Moves forward', 'Rests here', 'Your vote: 👍 Yes', 'Your vote: 👎 No',
  'Example · Sample ideas, not real bubbles', 'Week 1, then week 2, from your seat', 'How ideas are numbered, how the vote works, and what you might see the next week.',
  'Example only: the ideas below are made up to show the layout.', 'Week 1 · Your bubble',
  'Five people, and each of you can share one new idea. Ideas are numbered in the order they arrive and keep their number. You vote Yes or No on each one, your own included.',
  'Week 1 · When the bubble fades',
  'When a majority of the bubble agrees, the idea moves forward. Votes stay private: no counts and no names. A real bubble does not show this list; the example shows what happens behind the scenes.',
  'Your Idea 2 moved forward. Next week, new bubbles look at it again, question it and improve it.',
  'Week 2 · Your next bubble', 'A new bubble of five. When it opens, it may already have a few ideas from earlier bubbles. They are numbered in the order they arrive, just like your own.',
  'Then your own new ideas', 'Each of you can share one new idea this week, and improve any idea as often as you like.',
  'Later in the week, an idea from another bubble may join yours.',
  'Try a practice Thought Bubble', 'Week 1 and week 2, an example'];
