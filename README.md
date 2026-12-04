# The Perth Agreement: open code

**Licence: GNU Affero General Public License v3.0 or later (AGPL-3.0-or-later). See `LICENSE`.**
You may read, check, copy, change and run this code. If you run a changed version as a public service, you must publish your changes under the same licence, so no one can quietly turn the method into a closed copy that cannot be checked.
Copyright 2026 Kevin Wear, Custodian of The Perth Agreement. The name "The Perth Agreement", the emblem and the seal are not licensed with the code.

**Public repository:** https://github.com/kjwear1966-gif/perth-agreement-open

## What this is

The Perth Agreement asks one question, word for word:

> Should every person on Earth, and every child yet to be born, be assured at least one nutritious meal every day?

It is a question, not a plan. The project is trying to find out whether ordinary people anywhere can reason together,
at scale, without status getting in the way. This folder is the software that runs the part called **Thought Bubbles**
(the "Circle" site), plus the offline simulations used to test its ranking. It is published so that anyone can check it,
challenge it, copy it, run their own copy and tell us where it is wrong.

We are not publishing it to show that it is clever. We are publishing it so that others can help us do better.

## What is in the folder

| Folder | What it holds |
|---|---|
| `circle/` | The Thought Bubbles application: how people are placed in rooms of five, how votes and rankings are recorded, the ranking maths (`circle/lib/circles/rise.js`, `practice-trueskill.js`, `practice-method-b.js`, `draw.js`), screening of ideas, and the tests. Plain Node.js; the database is Postgres (Neon in production, an in-memory PGlite copy for local runs). |
| `simulations/` | An offline 33-week simulation that drives the real ranking code with simulated people and ideas, the rules we wrote down before running it (`PREREGISTERED-RULES.md`). Saved result files are not included; see "Saved results are not included" below to regenerate them. |
| `LICENSE` | The full AGPL-3.0 licence text. |

## What is deliberately NOT in this release

- **People and their words.** No emails, names, discussion text, individual votes, timestamps or IP addresses. Only aggregate
  results are ever published: idea texts, rankings and room counts. What is said and voted inside a bubble stays inside the bubble.
- **Secrets.** No passwords, API keys, tokens or deployment settings. The code reads them from environment variables, which you supply yourself.
- **Git history.** This is a fresh copy of the current code, not the working history.
- **Branding and binary assets** (emblem, seal, certificate backgrounds, fonts). See `circle/ASSETS-NOT-INCLUDED.md`.
- **The main website generator** (`theperthagreement.com`) and the outreach lists behind it. It needs its own review first.
- **Third-party contact addresses.** The outreach record page keeps its text, but the addresses of invited groups are replaced by `[address omitted]`.

## How a week works

1. Each week, people confirm with one tap: "I have an idea to share" or "I'm here to judge". Nobody is seated unless they confirm. Confirmation closes 24 hours before bubbles open.
2. People are placed in mixed bubbles of **exactly five**. If the numbers do not divide into fives, up to four people wait, and they go first the following week.
3. **Nobody votes on their own idea.** The other four vote Yes or No. An idea moves on with **3 Yes votes from the other four**, or 2 of 3 if one person does not vote. With two or more missing votes there is no decision that week, and the idea is heard again in a fresh bubble (up to two more times). An idea with exactly two Yes votes gets one second look in a fresh bubble. Ideas that do not move on are kept, never deleted.
4. Later bubbles are shown five ideas that have moved on. Each person picks a **1st, 2nd and 3rd**, answering: "Which of these ideas would you most like to see happen?"
5. Those picks update each idea's standing (below). The top is shown as a **leading group of about ten**, not as a fixed 1st, 2nd and 3rd.

## How ranking works, in plain English

Every idea carries two hidden numbers: an estimate of how well it stands (μ, "mu") and how unsure we are about that estimate (σ, "sigma").
A new idea starts unsure. After each bubble's combined 1st, 2nd and 3rd places, both numbers are updated **once per bubble** using the
standard TrueSkill method (open, published algorithm). The more bubbles rank an idea, the more certain it becomes.

The number used to order ideas is:

```
standing = μ − 3σ + breadth bonus

breadth = (regions/5 + sectors/4 + clusters/5) / 3        (each capped at 5, 4 and 5)
cross   = 0.25 per pair of opinion clusters that usually disagree and both supported the idea (capped at 1)
bonus   = 2 × breadth + 1.5 × cross
```

- `μ − 3σ` is a cautious figure: an idea that few people have ranked is held back a little, because one lucky room can mislead.
- The **breadth bonus** is a small reward when support comes from different regions, sectors and groups that often disagree. These categories are optional, coarse, and never required to take part. Only the combined picture is published, never who sat where.
- Starting values are the published TrueSkill defaults: μ₀ = 25, σ₀ = 25/3, β = 25/6, with a drift τ = 25/40 so a late idea can still move an early leader.
- **Every new idea is guaranteed at least five bubbles** before its standing is treated as settled. Unsettled ideas are seated first. Remaining places are drawn by sampling from each idea's μ and σ (so uncertain ideas sometimes get a place, not only the leaders), with a soft cap of about 40% so no idea fills every room.
- Near-duplicate ideas can be merged (credit kept together, merge logged). The live rule merges only exact or very nearly exact wording. A translation is **not** merged automatically.
- Optional "lens" questions (Evidence, Ethics, Economics and so on) can sit beside an idea to help a person think. They **never** enter the standing.

## Limitations and known weaknesses

We would rather you hear these from us.

1. **Safe ideas may beat bold ones.** This is the most important weakness. The standing rewards ideas that many different people place highly, and it holds back ideas with few rankings (`μ − 3σ`). A bold idea that divides opinion could fall behind a pleasant, agreeable idea that achieves little. The breadth bonus can also reward agreeableness. Our simulations planted appealing-but-flawed ideas, divisive-but-flawed ideas, organised blocs and late strong ideas. **We have not yet tested a good idea that is divisive.** Consensus is not necessarily wisdom, and this needs independent mathematical scrutiny.
2. **One-account checks are limited.** Each email address gets one place. Gmail addresses that differ only by dots or a plus tag count as the same address, and so do Outlook, Hotmail, iCloud, Fastmail and Proton addresses that differ only by a plus tag. Those are the only alias checks. Throwaway email services are refused, joining is rate-limited and a bot check runs on the join form. None of this stops one person using several different real email addresses. One person, one voice is our aim, not something we can enforce.
3. **The top order is an estimate.** In a larger, harder retest (10 reruns, more strong rival ideas) the same top 3 returned only about 43% of the time (± 16 points), known high-quality ideas filled about 60% of top-3 places (± 15), and the order of 1st, 2nd and 3rd almost never reached 90% confidence. That is why the top is shown as a leading group.
4. **The simulations used simulated people.** They test mechanics only: whether a late idea can rise, whether a weak or captured idea falls, whether a rerun gives the same top. They do not show how real people would behave or feel. A late idea is guaranteed five bubbles, not a place at the top.
5. **Merging is weak across languages.** The live rule merged none of 30 simulated translated pairs. Until translation is switched on, ideas in several languages may compete as separate ideas.
6. **Who takes part is self-selected.** People need email and internet access, must be 18 or over, and the people hit hardest by hunger are the least likely to join. Results reflect who turns up.
7. **Five people for one week** tends to produce general, safe ideas. Bubbles are not given evidence briefs.
8. **Moderation involves judgement.** Ideas are screened against published rules; held ideas are kept with a logged reason, and a count is public. Anyone can disagree with how that line is drawn.
9. **The published simulation figures are from earlier code.** We reran the same scenario (`main`, 10 seeds) on the code in this folder. The overall picture is similar, but the numbers moved: the share of runs with a known strong idea in the top 3 went from 60% to 53%, and a strong late idea reached the top 10 in 63% of cases instead of 83%. With only 10 runs these differences may be partly chance, but they have not yet been checked. The numbers on the website should be refreshed from the new runs, and we would value help judging whether the change is real.
10. **Some tests fail without the missing assets,** and some older tests were written for earlier rules (see "Running it").

Factual errors will be corrected and the correction published. Questions of judgement go to the people taking part.

## Running it

You need **Node.js 24**. Nothing here needs a network connection or any secret to run the tests and simulations.

**The application tests**

```bash
cd circle
npm ci
node scripts/test_ranking_package.mjs     # rooms of five, the voting rule, leading group (119 checks)
node scripts/test_rise.mjs                # ranking and the points score
node scripts/test_method_b_live.mjs       # TrueSkill ranking wired to the live path (27 checks)
node scripts/test_circles.mjs             # joining, bubbles, privacy
for f in scripts/test_*.mjs; do echo "== $f"; node "$f" 2>&1 | tail -2; done   # everything
```

Tests use an in-memory database (PGlite), send no email and make no network calls. There are 32 test files. In our live working copy 22 pass and 10 fail; those 10 also fail there, and we have not yet worked through why. In this folder 18 pass: the 4 extra failures (`test_cert_fonts`, `test_invite_scale`, `test_practice`, `test_short_links`) are only the omitted branding and fonts, and stop with `missing asset ...`. A failing test here does not by itself mean the ranking is wrong, but please do tell us.

**The 33-week simulation**

```bash
cd simulations
mkdir -p results results_lite
node run_seed.mjs 42 main lite     # a quick 33-week run, scenario "main", seed 42 (about a minute); writes results_lite/main-42.json
node run_seed.mjs 42 main          # the full run (3 to 5 minutes); writes results/main-42.json
node summarise.mjs                 # computes summary.json from the runs in results/
```

**Saved results are not included**

The saved result files (`simulations/results/` and `simulations/summary.json`) are not in this repository. Anyone can regenerate them exactly: the runs are seeded, so the same seed gives identical numbers every time. The current results use scenario `main` with seeds 42, 555, 1234, 1787, 1792, 2026, 2718, 314, 7 and 99:

```bash
cd simulations
mkdir -p results
for s in 42 555 1234 1787 1792 2026 2718 314 7 99; do node run_seed.mjs $s main; done
node summarise.mjs
```

- Scenarios: `main`, `fat`, `small`, `big` (see `SCENARIOS` in `core.mjs`).
- `core.mjs` imports the real ranking code from `circle/lib/circles/`; only the world (people, ideas, judgments) is simulated.
- `PREREGISTERED-RULES.md` is what we agreed to measure, and when we would switch methods, before any experiment was run.
- `simulations/results-earlier-code/` holds only part of an earlier set of runs, kept as history. Those runs were made with the code **before** the new room rules (rooms of exactly five, nobody votes on their own idea) went live, and the figures on the website's "How the maths works" page came from them. They do not reproduce under the code in this folder, so do not treat them as a description of the current code.

## Reporting a flaw or a better way

Write to contact@theperthagreement.com. All suggestions stay on the public record whether or not they rise.

*This code was written with the help of AI tools.*
