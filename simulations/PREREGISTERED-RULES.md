# Pre-agreed rules (written BEFORE any experiment was run)
Written 4 Dec 2026 about 19:5x AWST (box clock is UTC; see file mtime). Offline sandbox. Nothing live.

## (a) Ranking-model switching rule
Candidates, all scored on the SAME bubble data from the SAME runs:
- M0 live: TrueSkill mu-3sigma + breadth bonus (the deployed ranking, imported code)
- M1 TrueSkill mu only
- M2 TrueSkill mu-3sigma, no bonus
- M3 average-with-prior (the live "shadow" points score, PRIOR 10)
- M4 Bradley-Terry, MAP with one pseudo win and one pseudo loss against an average idea
- M5 Plackett-Luce, same prior
- M6 Plackett-Luce, conservative (20th percentile over bubble-level bootstrap)
Primary metric: mean TRUE quality (latent q) of the top 3 distinct ideas among established ideas (5+ rooms), averaged over seeds.
Switch away from M0 only if ALL hold, over the main scenario with >=8 seeds:
 1. the candidate beats M0 on the primary metric by at least 0.15 q units, and a paired-seed bootstrap 95% interval for the difference is above 0;
 2. the candidate does not put MORE appealing-but-flawed ideas in the top 3 than M0 (mean), and does not lower the rate at which the strong late ideas (weeks 8, 20, 30) reach the top 10 by more than 10 points;
 3. it passes a connectivity check (the comparison network among established ideas is one connected piece, or the candidate says "cannot compare" for the rest);
 4. its advantage holds in the small-turnout world too (difference >= 0 there).
Otherwise keep M0. Ties go to the simpler method.

## (b) Second independent bubble
Adopt only if: mean true quality of the top 3 rises by >= 0.15 AND strong ideas lost at the gate rise by no more than 10 points AND the late ideas' top-10 rate falls by no more than 10 points. Otherwise do not adopt (offer as an option).

## (c) Combining
Judged under three pre-stated assumptions about how good AI combinations really are (child = better parent + synergy, synergy mean -0.5, 0, +0.5, sd 0.6). Recommend building only if the board (not our assumption) separates good from bad children (child ordering matches true ordering clearly better than chance) AND crowding costs stay small (originals' mean rooms down by less than 10% and top-3 quality does not fall under the pessimistic assumption).

## (d) Honest uncertainty
"Confidently separated" = probability of the stated order >= 0.90 using TrueSkill mu and sigma. We report how often that holds for 1 vs 2, 2 vs 3, 3 vs 4, and whether the claim is calibrated against the latent truth. Publish tied bands if calibration is poor or separation is rare.
