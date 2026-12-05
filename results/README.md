# Weekly results download

Each week's results for every idea can be downloaded. The files contain **per-idea totals only**.

| File | Link |
|---|---|
| This week, JSON | https://circle.theperthagreement.com/api/results.json |
| This week, CSV | https://circle.theperthagreement.com/api/results.csv |
| An earlier week | `https://circle.theperthagreement.com/api/results.json?week=2026-12-04` (or `.csv?week=…`) |
| Every stored week, with fingerprints | https://circle.theperthagreement.com/api/results-weeks.json |
| Weekly copies kept here | `results/weekly/` in this repository |

## When it changes

One snapshot per week. The week starts on **Friday at 9:00 AM AWST** (01:00 UTC), the hour bubble weeks open. The snapshot is made on the first request after that hour, then stored and never changed. `week_of` is that Friday's date.

Why weekly and not live: a feed that moved after every room would let anyone subtract two readings and work out one room's votes.

## Privacy rule

- Published: per idea only. Idea number, text, place, rooms heard, total 1st, 2nd and 3rd places, standing (mu, sigma) and score.
- Only ideas heard in **at least 5 rooms**. Newer ideas appear only as a count (`settling`).
- Never: names, emails, per-room tallies, individual votes, conversations, times, room numbers or member numbers.

## Fields

| Field | Meaning |
|---|---|
| `round` | `main` (the 33 weeks from 1 January 2027) or `practice` (before then) |
| `group` | main round: `people` or `ai` (ranked apart, never mixed). Practice: one shared board |
| `idea_id` | the idea's number |
| `made_by` | practice: `AI`, `visitor` or `practice question` |
| `text` | the idea, as written |
| `place`, `place_to` | its place. When the rooms cannot yet put ideas in order, they share a range, e.g. 1 to 3 |
| `too_close_to_separate` | true when the place is a shared range |
| `rooms_heard` | how many ranking rooms have heard it |
| `ranked_first`, `ranked_second`, `ranked_third` | total times it was placed 1st, 2nd and 3rd, across all rooms |
| `standing_mu`, `standing_sigma` | the TrueSkill estimate and its uncertainty |
| `score` | the cautious score used to order ideas (mu minus three sigma, plus a modest breadth bonus) |

A place means preferred by the rooms so far. It does not prove an idea is true or right. The method is explained at https://theperthagreement.com/how-the-maths-works.

## Check a week

`results-weeks.json` gives the SHA-256 fingerprint of the exact JSON text served for each week. `sha256sum` of the downloaded JSON must match it, and must match the copy kept in `results/weekly/`.
