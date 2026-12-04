// Signup-first join page (30 Nov 2026, PA-101): Count me in form first, then short welcome and Come and have a play. No voting steps, no "draw" language, no practice-day pill.
import assert from 'node:assert/strict';
import * as P from '../lib/circles/pages.js';
import { t, LANGS } from '../lib/circles/i18n.js';

const VOTE = /vote Yes or No|1st, 2nd and 3rd|pick your 1st/i;
const BAD = /few minutes|if selected|not guaranteed|lottery|popularity|leading ideas|most good|\breached\b/i;
let n = 0;
const now = new Date('2026-11-26T08:00:00+08:00'); // Day 3 of 33, before week 1

for (const lang of Object.keys(LANGS)) {
  const h = P.homePage({ lang, now, turnstileKey: 'k' });
  assert.ok(h.includes(P.esc(t('Come and have a play.', lang))), `practice title ${lang}`);
  assert.ok(h.includes(P.esc(t('Try a Thought Bubble', lang))), `practice button ${lang}`);
  assert.ok(h.includes(P.esc(t('Try a Thought Bubble with four AI participants. Share an idea, explore other ideas, and see how the thinking moves forward.', lang))), `practice body ${lang}`);
  assert.ok(h.includes(P.esc(t('Nobody in your Thought Bubble knows who you are. Every vote is equal.', lang))), `anon line ${lang}`);
  assert.ok(h.includes(P.esc(t('We keep your email privately, to confirm your place and to send you your group, reminders and results. It’s never shown to your group or published.', lang))), `email line ${lang}`);
  assert.ok(h.includes(P.esc(t('Welcome. Your voice matters.', lang))), `welcome ${lang}`);
  const emailAt = h.indexOf('id="f-email"');
  const welcomeAt = h.indexOf(P.esc(t('Welcome. Your voice matters.', lang)));
  const playAt = h.indexOf(P.esc(t('Come and have a play.', lang).replace(/[.。]\s*$/, '')));
  assert.ok(emailAt > 0 && welcomeAt > 0 && welcomeAt < emailAt, `minimal first screen: welcome comes first, sign-up form only after Count me in ${lang}`);
  assert.ok(playAt > 0 && playAt < emailAt, `play button sits on the first screen, above the (hidden) sign-up step ${lang}`);
  assert.ok(!/\bautofocus\b/i.test(h), `no autofocus ${lang}`);

  assert.ok(h.includes('>' + P.esc(t('Count me in.', lang)) + '</h1>'), `count me in heading ${lang}`);
  assert.ok(h.includes(P.esc(t('Join a Thought Bubble from Friday 1 January 2027.', lang))), `january lead ${lang}`);
  assert.ok(h.includes('type="submit">' + P.esc(t('Count me in', lang))), `join button ${lang}`);
  assert.ok(h.includes('id="aiWelcome"') && h.includes('name="joiner"') && h.includes(P.esc(t('Who is joining?', lang))), `Who is joining is on the form ${lang}`);
  assert.ok(!h.includes('details class="ai-reg"'), `AI choice is not buried in a dropdown ${lang}`);
  const who = h.indexOf(P.esc(t('Who is joining?', lang)));
  const email = h.indexOf('id="f-email"');
  const welcome = h.indexOf('id="aiWelcome"');
  assert.ok(who > 0 && who < email && welcome > 0 && welcome < email, `Who is joining? and AI welcome sit above the fields ${lang}`);
  assert.ok(h.includes('id="aiWelcome" hidden'), `AI welcome is hidden until AI is chosen ${lang}`);
  assert.ok(h.includes('name="email"') && h.includes('name="name"') && h.includes('name="country"') && h.includes('name="consent"'), `required fields ${lang}`);
  assert.ok(h.includes('name="kind"') && h.includes('name="standing"') && h.includes('name="show_on_map"') && h.includes('name="website"'), `hidden/optional fields kept ${lang}`);
  assert.ok(h.includes('cf-turnstile') && h.includes('circles-assets/join.js'), `turnstile and join.js ${lang}`);
  const ideas = 'https://theperthagreement.com' + (lang === 'en' ? '' : '/' + lang) + '/ideas-so-far';
  assert.ok(h.includes(`href="${ideas}"`), `ideas-so-far ${lang}`);
  assert.ok(h.includes(P.esc(t('See the ideas emerging so far', lang))), `ideas link text ${lang}`);
  assert.ok(h.includes('data-jm-open') && h.includes('id="join-step"') && h.includes(P.esc(t('Anonymous to your group. Free. In your own time.', lang))) && h.includes(P.esc(t('Try a Thought Bubble with four AIs.', lang))), `minimal first screen pieces ${lang}`);
  assert.ok(h.includes(P.esc(t('Come and have a play.', lang).replace(/[.。]\s*$/, ''))) && h.includes(P.esc(t('Free. No commitment.', lang))), `play button and explanation ${lang}`);
  assert.ok(h.includes(P.esc(t('Your time. Your language. Your choice.', lang))), `closing ${lang}`);
  assert.ok(h.includes(P.esc(t("We're asking for thinking, not money.", lang))), `thinking not money ${lang}`);
  assert.ok(!/About 2 minutes|about 2 minutes|no sign-up|No sign-up/i.test(h), `no time or no-signup promise ${lang}`);
  const closes = (h.match(/data-close/g) || []).length;
  assert.ok(closes >= 3, `Close at top and bottom of remaining dropdowns ${lang} (${closes})`);

  assert.ok(!h.includes(P.esc(t('Practice: day {n} of 33', lang, { n: 3 }))) && !/pxc-day/.test(h), `no practice day pill ${lang}`);
  assert.ok(h.includes(P.esc(t('33 weeks. One Thought Bubble a week. No meetings. Join any week, skip any week.', lang))), `2027 weeks line ${lang}`);
  assert.ok(h.includes(P.esc(t('Free. Open to anyone 18 or over, anywhere in the world.', lang))), `age/free ${lang}`);
  const visible = h.replace(/<div class="jm-step"[\s\S]*$/, '').replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<details[\s\S]*?<\/details>/gi, '');
  assert.ok(!VOTE.test(visible), `no voting steps in the open cards ${lang}`);
  assert.ok(!BAD.test(h), `banned ${lang}`);
  const form = h.indexOf('id="joinForm"');
  const how = h.indexOf('class="howbox');
  assert.ok(form > 0 && how > 0 && how < form, `How it works on the first screen, form in the step after Count me in ${lang}`);
  if (lang !== 'en') {
    assert.notEqual(t('Try a Thought Bubble', lang), 'Try a Thought Bubble', `translated practice ${lang}`);
    assert.notEqual(t('Count me in', lang), 'Count me in', `translated button ${lang}`);
  }
  if (lang === 'ar') assert.ok(h.includes('dir="rtl"'));
  const joinMsg = h.indexOf('id="joinMsg"');
  const more = h.indexOf('details class="more"');
  const btn = h.indexOf('type="submit">' + P.esc(t('Count me in', lang)));
  assert.ok(btn > 0 && joinMsg > btn && joinMsg < more, `confirmation sits under the button, not under dropdowns ${lang}`);
  assert.ok(h.includes('.join-ok'), `success style is present ${lang}`);
  const inTitle = t('You’re in!', lang);
  const already = t('You’re already in!', lang);
  const saved = t('We’ve saved your place for Friday 1 January 2027. Check your email for a confirmation.', lang);
  const noMail = t('We’ve saved your place for Friday 1 January 2027. We couldn’t send the email just now. Please try again in a little while, or write to contact@theperthagreement.com.', lang);
  if (lang !== 'en') {
    assert.notEqual(inTitle, 'You’re in!', `translated you’re in ${lang}`);
    assert.notEqual(already, 'You’re already in!', `translated already ${lang}`);
    assert.notEqual(saved, 'We’ve saved your place for Friday 1 January 2027. Check your email for a confirmation.', `translated saved ${lang}`);
  }
  assert.ok(!/\bdrawn?\b/i.test([inTitle, already, saved, noMail].join(' ')), `no draw in confirmation wording ${lang}`);
  assert.ok(!/check your email for a confirmation/i.test(noMail), `failed-email wording does not claim an email was sent ${lang}`);
  n++;
}

const invited = P.homePage({ lang: 'en', now, invite: { token: 'TOKEN' } });
assert.ok(!invited.includes('name="joiner"') && !invited.includes('id="aiWelcome"'), 'invite form has no AI choice');
assert.ok(invited.includes('Count me in') && invited.includes('name="email"') && invited.includes('name="country"'), 'invite form keeps the required fields');
n++;

const later = P.homePage({ lang: 'en', now: new Date('2027-01-08T09:00:00+08:00') });
assert.ok(later.includes('Week 2 of 33') || later.includes('<b>Week 2</b> of 33'), 'after week 1 the live week line is shown');
const laterVisible = later.replace(/<script[\s\S]*?<\/script>/gi, '');
assert.ok(!laterVisible.includes('33 weeks from Friday 1 January 2027'), 'old pre-start line is not used');
assert.ok(!laterVisible.includes('Join a Thought Bubble from Friday 1 January 2027.'), 'pre-start lead hides once week 1 has opened');
assert.ok(laterVisible.includes('33 weeks. One Thought Bubble a week.'), 'process line stays after week 1 opens');
n++;
const conf = P.confirmPage({ lang: 'en', token: 'TOK' });
assert.ok(conf.includes('each week, you confirm on your place page')); // weekly confirmation (4 Dec 2026)
assert.ok(!/\bdrawn?\b/i.test(conf), 'confirm page has no draw language');
n++;
for (const lang of Object.keys(LANGS)) {
  const page = P.homePage({ lang, now });
  const visible = page.replace(/<script[\s\S]*?<\/script>/gi, '');
  assert.ok(!/\bdrawn?\b/i.test(visible), `no draw language on join page ${lang}`);
}
n++;

console.log(`test_join_simple: ${n} checks passed`);
