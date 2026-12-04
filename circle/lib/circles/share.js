// An author may share their OWN idea publicly (Kevin, 23 Nov 2026 7:02 AM AWST).
// - Entirely optional. Default private; nothing pre-ticked; no nudges or reminders.
// - Only the idea's words go out, as Anonymous or under the organisation on the author's invitation.
//   An AI participant's idea goes out labelled AI (share_as 'ai'), apart from people's ideas.
// - It goes in as a normal pending public idea (comments table, kind 'bubble'), so the same moderation
//   (moderation_cli / admin approve) decides it. Nothing here can approve anything.
// - Never votes, counts, members, names, country or discussion. Withdraw at any time.
import { clean, limited } from '../core.js';
import { ensureModerationSchema, transitionAtomic, recordEvent } from '../moderation.js';
import { postId } from './guard.js';

export const SHARE_POLICY = 'share-2026-11-23';
export const SHARE_SITE = 'https://circle.theperthagreement.com';
export const AUTHOR_ONLY_MSG = 'Only the person who shared an idea can share it publicly.';
export const WITHDRAW_ONLY_MSG = 'Only the person who shared an idea can withdraw it.';
export const CHOOSE_MSG = 'Please choose how your idea is shown.';
const WITHDRAW_FROM = ['pending', 'approved', 'held', 'needs_human', 'hidden'];

const ready = new WeakSet();
export async function ensureShareSchema(q) {
  if (ready.has(q)) return;
  await ensureModerationSchema(q);
  await q(`ALTER TABLE comments ADD COLUMN IF NOT EXISTS share_post_id INT`);
  await q(`ALTER TABLE comments ADD COLUMN IF NOT EXISTS share_person_id INT`);
  await q(`ALTER TABLE comments ADD COLUMN IF NOT EXISTS share_as TEXT`);
  await q(`ALTER TABLE comments ADD COLUMN IF NOT EXISTS withdrawn_at TIMESTAMPTZ`);
  // At most one live public copy per idea; a withdrawn copy stays as the consent history.
  await q(`CREATE UNIQUE INDEX IF NOT EXISTS comments_share_live_uidx ON comments(share_post_id) WHERE kind='bubble' AND status<>'withdrawn'`);
  ready.add(q);
}

/** The organisation written on the author's own personal invitation, or null. Never a personal name. */
export async function orgFor(q, personId) {
  const r = await q(`SELECT NULLIF(btrim(i.org),'') org FROM cx_people p JOIN cx_invites i ON i.id=p.invite_id AND i.person_id=p.id AND i.status='claimed' WHERE p.id=$1`, [personId]);
  return r[0]?.org || null;
}

const pub = s => s === 'approved' ? 'public' : s === 'pending' ? 'pending' : 'notpublished';
export const shareLink = (id, base = SHARE_SITE) => `${String(base).replace(/\/+$/, '')}/ideas/${id}`;

/** The reader's own shares, keyed by post id. Only ever built for the author's own posts. */
export async function myShares(q, me) {
  await ensureShareSchema(q);
  const r = await q(`SELECT id, share_post_id, share_as, status FROM comments WHERE kind='bubble' AND share_person_id=$1 AND status<>'withdrawn'`, [me.person_id]);
  return Object.fromEntries(r.map(x => [x.share_post_id, { id: x.id, as: x.share_as, state: pub(x.status), link: pub(x.status) === 'public' ? `/ideas/${x.id}` : null }]));
}

/** The idea must be the reader's own words: their member row, an idea, visible, never a card handed in. */
async function ownIdea(q, me, id) {
  const r = await q(`SELECT p.id, p.body FROM cx_posts p JOIN cx_members m ON m.id=p.member_id
    WHERE p.id=$1 AND p.member_id=$2 AND m.person_id=$3 AND p.is_idea AND p.status='visible' AND p.placed IS NULL AND p.carry_of IS NULL`, [id, me.id, me.person_id]);
  return r[0] || null;
}

export async function shareIdea(q, me, b) {
  await ensureShareSchema(q);
  if (!['member', 'left'].includes(me.status)) return { code: 403, body: { error: AUTHOR_ONLY_MSG } };
  const id = postId(b.post_id);
  if (!id) return { code: 400, body: { error: 'Please choose an idea.' } };
  const idea = await ownIdea(q, me, id);
  if (!idea) return { code: 403, body: { error: AUTHOR_ONLY_MSG } };
  // Consent is an explicit choice every time: no default.
  if (b.consent !== true) return { code: 400, body: { error: CHOOSE_MSG } };
  let as = b.as === 'org' ? 'org' : b.as === 'anonymous' ? 'anonymous' : b.as === 'ai' ? 'ai' : null;
  if (!as) return { code: 400, body: { error: CHOOSE_MSG } };
  // An AI participant's idea is always shown as an AI idea (23 Nov 2026); only an AI's idea can be.
  const isAi = (await q(`SELECT kind FROM cx_people WHERE id=$1`, [me.person_id]))[0]?.kind === 'ai';
  if (isAi) { if (as === 'org') return { code: 400, body: { error: CHOOSE_MSG } }; as = 'ai'; }
  else if (as === 'ai') return { code: 400, body: { error: CHOOSE_MSG } };
  const org = as === 'org' ? await orgFor(q, me.person_id) : null;
  if (as === 'org' && !org) return { code: 400, body: { error: CHOOSE_MSG } };
  if (await limited(q, 'cxshare:' + me.person_id, 10, 60)) return { code: 429, body: { error: 'Please wait a little.' } };
  const text = clean(idea.body, 4000, true);
  let r;
  try {
    r = await q(`INSERT INTO comments(university_id, kind, body, original_body, name, role, affiliation, country, is_private, status,
        consent_publish, consent_policy_version, consent_at, share_post_id, share_person_id, share_as)
      VALUES(NULL, 'bubble', $1, $1, NULL, NULL, $2, NULL, FALSE, 'pending', TRUE, $3, now(), $4, $5, $6) RETURNING id, status, consent_at`,
      [text, org, SHARE_POLICY, id, me.person_id, as]);
  } catch (e) {
    if (!/unique|duplicate/i.test(String(e.message || e))) throw e;
    const cur = (await myShares(q, me))[id];
    return { code: 200, body: { ok: true, already: true, share: cur || null } };
  }
  await recordEvent(q, { comment_id: r[0].id, actor: 'author', op: 'author_share', to_status: 'pending', meta: { policy: SHARE_POLICY, as } });
  return { code: 200, body: { ok: true, share: { id: r[0].id, as, state: 'pending', link: null } } };
}

export async function withdrawShare(q, me, b) {
  await ensureShareSchema(q);
  const id = postId(b.post_id);
  if (!id) return { code: 400, body: { error: 'Please choose an idea.' } };
  const c = await q(`SELECT id FROM comments WHERE kind='bubble' AND share_post_id=$1 AND share_person_id=$2 AND status<>'withdrawn'`, [id, me.person_id]);
  if (!c.length) return { code: 403, body: { error: WITHDRAW_ONLY_MSG } };
  const t = await transitionAtomic(q, { id: c[0].id, to: 'withdrawn', from_allowed: WITHDRAW_FROM, actor: 'author', op: 'author_withdraw' });
  if (!t.ok) return { code: 409, body: { error: 'Please try again.' } };
  await q(`UPDATE comments SET withdrawn_at=COALESCE(withdrawn_at, now()) WHERE id=$1`, [c[0].id]);
  return { code: 200, body: { ok: true } };
}

/** When a person deletes their details, any idea they shared goes too. */
export async function dropSharesOf(q, personId) {
  await ensureShareSchema(q);
  await q(`DELETE FROM comments WHERE kind='bubble' AND share_person_id=$1`, [personId]);
}

/** Public status for shared bubble ideas: 'forwarded' when a bubble moved it forward, following the carry chain
 * (an idea carried to a new bubble lives on as a new post there, cx_ideas.to_post_id), else 'discussed'. */
export async function shareStatuses(q, postIds) {
  const out = {};
  if (!postIds.length) return out;
  try {
    const r = await q(`WITH RECURSIVE ch(root, post_id, depth) AS (
        SELECT x, x, 0 FROM unnest($1::int[]) AS x
        UNION ALL
        SELECT ch.root, i.to_post_id, ch.depth + 1 FROM ch JOIN cx_ideas i ON i.post_id=ch.post_id
          WHERE i.status='carried' AND i.to_post_id IS NOT NULL AND ch.depth < 40)
      SELECT DISTINCT ch.root FROM ch JOIN cx_ideas f ON f.post_id=ch.post_id AND f.status='forwarded'`, [postIds]);
    for (const x of r) out[x.root] = 'forwarded';
  } catch { /* bubble tables not created yet */ }
  return out;
}

export const EDIT_WITHDRAWN_MSG = 'You edited this idea, so its public copy was withdrawn. You can share the new words.';
/** The author changed the words: the public copy (a snapshot of the old words) comes off. Returns true if one did. */
export async function withdrawOnEdit(q, me, id) {
  await ensureShareSchema(q);
  const c = await q(`SELECT id FROM comments WHERE kind='bubble' AND share_post_id=$1 AND share_person_id=$2 AND status<>'withdrawn'`, [id, me.person_id]);
  if (!c.length) return false;
  const t = await transitionAtomic(q, { id: c[0].id, to: 'withdrawn', from_allowed: WITHDRAW_FROM, actor: 'author', op: 'author_edit_withdraw' });
  await q(`UPDATE comments SET withdrawn_at=COALESCE(withdrawn_at, now()) WHERE id=$1`, [c[0].id]);
  return !!t.ok;
}
