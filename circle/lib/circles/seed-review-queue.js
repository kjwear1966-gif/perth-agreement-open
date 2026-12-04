/**
 * Custodian practice questions (4 Dec 2026, Kevin t1776u/t1777u, t1779u).
 * These replace the earlier review-seed list. They are inserted into the
 * existing pre-1 January practice test (pxa_ideas, source='custodian')
 * when the practice app next runs. They are also queued in cx_review_seeds
 * for Week 1. This file does not INSERT into cx_posts / cx_cards.
 * See notes/seed-ideas-ai-review-20261204.md.
 */
import { weekAt, TOTAL_WEEKS } from './time.js';

export const REVIEW_SEED_LABEL =
  'Seeded by the custodian from public reviews. To be judged like any other idea.';

export const PRACTICE_ROUND_NOTE =
  'Practice round: these are real questions, but results here are not decisions. On 1 January the same questions go to the full crowd.';

export const PRACTICE_AI_MARK =
  'When an AI takes part, that input is marked as AI-assisted. AI input is never presented as a human vote.';

export const REVIEW_SEEDS = [
  { slug: 'one-real-person-one-voice', body: 'How can we best make sure each voice belongs to one real person, while protecting privacy?' },
  { slug: 'two-counts-verified-and-everyone', body: 'Should each idea show two counts, one from verified people and one from everyone, with the verified count deciding?' },
  { slug: 'starting-guidelines-improved', body: 'How should our starting guidelines be improved?' },
  { slug: 'reach-hunger-first-hand', body: 'How can we reach people who know hunger first-hand and make sure their voices are heard?' },
  { slug: 'youthful-council-chosen-protected', body: 'How should the youthful council be chosen and protected from capture?' },
  { slug: 'universities-study-method', body: 'Should universities be invited to study whether this method works?' },
  { slug: 'strongest-argument-against', body: 'What is the strongest argument against The Perth Agreement, and how should we answer it?' },
  { slug: 'best-part-and-make-it-work', body: 'What is the best part of this idea, and how can we make sure it works?' },
  { slug: 'self-sustaining-and-independent', body: 'How can The Perth Agreement become self-sustaining and keep improving, independent of any individual, institution, government or financial interest?' }
];

const WITHDRAWN_SLUGS = [
  'nutritious-meal-floor',
  'council-chosen-protected',
  'listen-to-hunger-first',
  'guard-against-manipulation',
  'study-whether-method-works',
  'improved-by-its-own-process',
  'how-should-guidelines-be-improved'
];

const TABLE = `
CREATE TABLE IF NOT EXISTS cx_review_seeds(
  slug TEXT PRIMARY KEY,
  body TEXT NOT NULL,
  label TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  released_at TIMESTAMPTZ
)`;

/** Upsert the prepared ideas as queued rows. Never creates bubble posts. */
export async function ensureReviewSeeds(q) {
  await q(TABLE);
  for (const s of REVIEW_SEEDS) {
    await q(
      `INSERT INTO cx_review_seeds(slug, body, label, status)
       VALUES($1,$2,$3,'queued')
       ON CONFLICT (slug) DO UPDATE SET body=EXCLUDED.body, label=EXCLUDED.label
       WHERE cx_review_seeds.status='queued'`,
      [s.slug, s.body, REVIEW_SEED_LABEL]
    );
  }
  if (WITHDRAWN_SLUGS.length) {
    await q(
      `UPDATE cx_review_seeds SET status='withdrawn'
       WHERE status='queued' AND slug = ANY($1)`,
      [WITHDRAWN_SLUGS]
    );
  }
  const n = (await q(`SELECT count(*)::int n FROM cx_review_seeds WHERE status='queued'`))[0].n;
  return { queued: n };
}

/**
 * Reserved for Week 1+. Does not create posts or cards yet: there is no
 * existing real-week seed-into-bubble path, and practice scores are not
 * auto-copied into the real 33 weeks. The public practice label states
 * the intended starting point; a later, careful release can use the
 * queued rows and practice record without inventing a publish path now.
 */
export async function releaseReviewSeeds(q, { now = new Date() } = {}) {
  const w = weekAt(now);
  if (w < 1 || w > TOTAL_WEEKS) return { released: 0, reason: 'not-in-33-weeks' };
  // Intentionally no INSERT into cx_posts / cx_cards.
  return { released: 0, reason: 'queued-only-until-release-path' };
}

/** Always present in the practice pool, even when the pool is already full. */
export async function ensureCustodianPracticeQuestions(q) {
  await q(`CREATE UNIQUE INDEX IF NOT EXISTS pxa_ideas_custodian ON pxa_ideas(body) WHERE source='custodian'`);
  for (const s of REVIEW_SEEDS) {
    await q(`INSERT INTO pxa_ideas(body, source, status) VALUES($1,'custodian','active') ON CONFLICT DO NOTHING`, [s.body]);
  }
  const n = (await q(`SELECT count(*)::int n FROM pxa_ideas WHERE source='custodian' AND status='active'`))[0].n;
  return { planted: n };
}

export function practiceQuestionsHtml({ T }) {
  const items = REVIEW_SEEDS.map(s => `<li dir="auto">${T(s.body)}</li>`).join('');
  return `<div class="cq" id="practice-questions">
 <h2 class="cq-h">${T('Practice questions')}</h2>
 <p class="cq-note">${T(PRACTICE_ROUND_NOTE)}</p>
 <p class="cq-note">${T("Ideas in any language are welcome. Until automatic translation is switched on, include an English version if you can.")}</p>
 <ol class="cq-list">${items}</ol>
 <p class="cq-ai">${T(PRACTICE_AI_MARK)}</p>
</div>`;
}

export const CQ_CSS = `
.cq{max-width:720px;margin:28px auto 8px;padding:22px 24px 20px;background:#fff;border:1px solid #e7e0d0;border-radius:18px;text-align:start;box-shadow:0 2px 10px -6px rgba(14,29,43,.18)}
.cq-h{margin:0 0 12px;color:#14233d;font:700 22px var(--serif),Georgia,serif;letter-spacing:0;text-transform:none;line-height:1.3}
.cq-note,.cq-ai{margin:0 0 14px;font:400 17px/1.55 var(--sans);color:#1d2833}
.cq-ai{margin:12px 0 0;font-size:16px;color:#36414c}
.cq-list{margin:0 0 0 1.2em;padding:0;font:400 17px/1.55 var(--sans);color:#1d2833}
.cq-list li{margin:0 0 10px}
.cq-list li:last-child{margin-bottom:0}
.tg.custodian{background:#f4efe4;color:#14233d;border-color:#e0d4b8}
`;
