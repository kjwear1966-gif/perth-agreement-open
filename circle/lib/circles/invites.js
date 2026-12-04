// Personal invitation links (approved by the Custodian, 22 Nov 2026).
// A link looks like  https://circle.theperthagreement.com/circles/join?invite=TOKEN
// - TOKEN is 24 random bytes (192 bits), so it cannot be guessed. Only a keyed hash
//   (HMAC with SESSION_SECRET) is stored, so a database copy cannot rebuild the links.
// - Opening the link only marks the form as an invited guest. The person still fills in the
//   normal form, passes Turnstile and confirms their email, exactly like anyone else.
// - The invitation is claimed when the email is confirmed, by that one person only (single holder).
//   An invitation minted to an email can only be claimed by that email (23 Nov 2026).
// - It can be revoked at any time; a revoked or unknown link simply joins as anyone.
// - An invited guest is always an individual. They sit in the seat kept for anyone in an invited
//   bubble, with first priority for that seat, never in an institutional seat.
// Short links (t1087u, 23 Nov 2026): every invitation can also have a short code, shown in letters as
//   https://theperthagreement.com/join/CODE   (main site redirects to /circles/join?invite=CODE here)
// - CODE is 12 characters from a 31-letter alphabet with no 0, O, 1, I or L (about 59 bits), random, unguessable.
// - Only a keyed hash is stored (short_hash), like the long token. The long link keeps working unchanged.
// - Codes are read case-insensitively. Lookups by short code are rate-limited per IP in the router.
import crypto from 'node:crypto';
import { newToken, hashToken } from './guard.js';

export const INVITE_RE = /^[A-Za-z0-9_-]{20,64}$/;
export const SHORT_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; // 31 letters: no 0 O 1 I L
export const SHORT_LEN = 12;
export const SHORT_RE = new RegExp(`^[${SHORT_ALPHABET}]{${SHORT_LEN}}$`);
export const SHORT_BASE = 'https://theperthagreement.com/join/';
export const inviteLink = (base, token) => `${String(base).replace(/\/+$/, '')}/circles/join?invite=${encodeURIComponent(token)}`;
export const shortLink = (code, base = SHORT_BASE) => `${base}${code}`;
/** A well-formed short code (upper-cased), else null. */
export const normShort = c => { const s = String(c || '').trim().toUpperCase(); return SHORT_RE.test(s) ? s : null; };
export const isShort = c => !!normShort(c);
/** Uniform random code (rejection sampling, no modulo bias). */
export function newShortCode() {
  let out = '';
  while (out.length < SHORT_LEN) for (const b of crypto.randomBytes(16)) { if (b < 248 && out.length < SHORT_LEN) out += SHORT_ALPHABET[b % 31]; }
  return out;
}
const shortHash = c => hashToken('short:' + c);
const clip = (s, n) => (s == null ? null : String(s).trim().slice(0, n) || null);

/** Create one invitation. Returns the raw token once; it is never stored. */
export async function mintInvite(q, { name, email = null, note = null, org = null }) {
  const nm = clip(name, 120);
  if (!nm) throw new Error('name required');
  const token = newToken(), code = newShortCode();
  const r = await q(`INSERT INTO cx_invites(token_hash,name,email,note,org,short_hash) VALUES($1,$2,$3,$4,$5,$6) RETURNING id`,
    [hashToken(token), nm, clip(email, 160)?.toLowerCase() || null, clip(note, 500), clip(org, 120), shortHash(code)]);
  return { id: r[0].id, token, code };
}

/** Give an existing invitation a short code (only if it has none). Returns the raw code once, or null. */
export async function addShortCode(q, id) {
  for (let i = 0; i < 5; i++) {
    const code = newShortCode();
    try {
      const r = await q(`UPDATE cx_invites SET short_hash=$2 WHERE id=$1 AND short_hash IS NULL RETURNING id`, [id, shortHash(code)]);
      return r.length ? code : null;
    } catch (e) { if (!/unique|duplicate/i.test(String(e && e.message))) throw e; }
  }
  throw new Error('could not make a unique short code');
}

/** Hash used to look a credential up: the long token's hash, or the short code's. */
export const credentialHash = token => { const c = normShort(token); return c ? { col: 'short_hash', h: shortHash(c) } : (INVITE_RE.test(String(token || '')) ? { col: 'token_hash', h: hashToken(String(token)) } : null); };

/** Look an invitation up by its raw token. Returns null for unknown or malformed tokens. */
export async function findInvite(q, token) {
  const k = token ? credentialHash(token) : null;
  if (!k) return null;
  const r = await q(`SELECT * FROM cx_invites WHERE ${k.col}=$1`, [k.h]);
  return r[0] || null;
}

/** Usable by this person? Active, or already claimed by the same person. */
export function inviteUsable(inv, personId = null) {
  if (!inv) return false;
  if (inv.status === 'active') return true;
  return inv.status === 'claimed' && personId != null && inv.person_id === personId;
}

/** An invitation minted to an email is only for that email (23 Nov 2026). Invitations without an email: any one holder. */
export function inviteEmailOk(inv, email) {
  if (!inv) return false;
  if (!inv.email) return true;
  return String(inv.email).trim().toLowerCase() === String(email || '').trim().toLowerCase();
}

/** Note the first time a link is opened (informational only; email scanners may open links too). */
export async function markOpened(q, inv) {
  if (inv && !inv.opened_at) await q(`UPDATE cx_invites SET opened_at=now() WHERE id=$1 AND opened_at IS NULL`, [inv.id]);
}

/** Claim on email confirmation. Atomic: only one person can ever hold an invitation. */
export async function claimInvite(q, inviteId, personId) {
  if (!inviteId) return false;
  // Only the email the invitation was minted to can claim it (when it names one).
  const r = await q(`UPDATE cx_invites SET status='claimed', person_id=$2, claimed_at=COALESCE(claimed_at, now())
    WHERE id=$1 AND (status='active' OR (status='claimed' AND person_id=$2))
      AND (email IS NULL OR lower(btrim(email)) = (SELECT lower(btrim(email)) FROM cx_people WHERE id=$2)) RETURNING id`, [inviteId, personId]);
  const ok = r.length > 0;
  await q(`UPDATE cx_people SET invited_guest=$2, invite_id=CASE WHEN $2 THEN invite_id ELSE NULL END WHERE id=$1`, [personId, ok]);
  return ok;
}

/** Revoke by id. If someone already holds it, they become an ordinary participant (never removed). */
export async function revokeInvite(q, id) {
  const r = await q(`UPDATE cx_invites SET status='revoked', revoked_at=now() WHERE id=$1 AND status<>'revoked' RETURNING person_id`, [id]);
  if (!r.length) return { revoked: false };
  if (r[0].person_id) await q(`UPDATE cx_people SET invited_guest=FALSE WHERE id=$1`, [r[0].person_id]);
  await q(`UPDATE cx_people SET invite_id=NULL WHERE invite_id=$1 AND status='pending'`, [id]);
  return { revoked: true, held: !!r[0].person_id };
}

export async function listInvites(q) {
  return q(`SELECT id,name,email,note,status,person_id IS NOT NULL AS held,opened_at,claimed_at,revoked_at,created_at FROM cx_invites ORDER BY id`);
}
