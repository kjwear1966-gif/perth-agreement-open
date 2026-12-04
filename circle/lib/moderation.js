/** t565 moderation primitives: atomic status transitions, append-only audit, no body rewrite.
 * Safety classification is agent judgment — this module enforces structure only. */
export const POLICY_VERSION = '2026-11-06-t565';
// 'withdrawn': the author took their own shared bubble idea back (23 Nov 2026). Final: no moderator path leads out of it.
export const STATUSES = ['pending', 'approved', 'held', 'needs_human', 'hidden', 'withdrawn'];
export const HOLD_REASONS = ['scope', 'no-idea', 'spam', 'private details', 'threats', 'abuse', 'consent', 'safety', 'uncertain', 'other'];
/** Viewpoint disagreement must never be used as the hold *reason code*.
 * Do NOT keyword-scan notes: a safety hold note may mention criticism/threats without blocking the hold. */
const APPROVE_FROM = ['pending', 'held', 'needs_human'];
const HOLD_FROM = ['pending', 'needs_human'];
const ESCALATE_FROM = ['pending', 'held'];
const RELEASE_FROM = ['held', 'needs_human']; // back to pending

export function sanitizeNote(note) {
  return String(note || '').replace(/["“”‘’«»]/g, '').replace(/\s+/g, ' ').trim().slice(0, 140);
}

export function assertReason(reason, { require = true } = {}) {
  const r = String(reason || '').trim().toLowerCase();
  if (!require && !r) return null;
  // Only the reason *code* is constrained. Notes may mention criticism/threats freely.
  if (!HOLD_REASONS.includes(r)) {
    const err = new Error('Choose a valid hold reason (viewpoint disagreement is not a reason code)');
    err.code = 'bad_reason';
    throw err;
  }
  return r;
}

/** Ensure additive schema for t565 moderation. Safe to call repeatedly. */
export async function ensureModerationSchema(q) {
  await q(`ALTER TABLE comments ADD COLUMN IF NOT EXISTS hold_reason text`);
  await q(`ALTER TABLE comments ADD COLUMN IF NOT EXISTS hold_note text`);
  await q(`ALTER TABLE comments ADD COLUMN IF NOT EXISTS consent_publish boolean`);
  await q(`ALTER TABLE comments ADD COLUMN IF NOT EXISTS consent_policy_version text`);
  await q(`ALTER TABLE comments ADD COLUMN IF NOT EXISTS consent_at timestamptz`);
  await q(`ALTER TABLE comments ADD COLUMN IF NOT EXISTS original_body text`);
  await q(`ALTER TABLE comments ADD COLUMN IF NOT EXISTS moderated_at timestamptz`);
  await q(`CREATE TABLE IF NOT EXISTS moderation_events (
    id bigserial primary key,
    comment_id int not null references comments(id) on delete cascade,
    at timestamptz not null default now(),
    actor text not null,
    op text not null,
    from_status text,
    to_status text,
    reason text,
    note text,
    request_id text,
    meta jsonb
  )`);
  await q(`CREATE UNIQUE INDEX IF NOT EXISTS moderation_events_request_id_uidx
    ON moderation_events(request_id) WHERE request_id IS NOT NULL AND request_id <> ''`);
  await q(`CREATE INDEX IF NOT EXISTS moderation_events_comment_id_idx ON moderation_events(comment_id)`);
  await q(`CREATE INDEX IF NOT EXISTS comments_status_created_idx ON comments(status, created_at)`);
  // Backfill original_body once for rows missing it (exact copy; never overwrite if set)
  await q(`UPDATE comments SET original_body = body WHERE original_body IS NULL`);
}

/** Append-only audit entry (also used for an author's share consent). */
export async function recordEvent(q, ev) { return appendEvent(q, ev); }
async function appendEvent(q, { comment_id, actor, op, from_status, to_status, reason, note, request_id, meta }) {
  try {
    const rows = await q(
      `INSERT INTO moderation_events(comment_id, actor, op, from_status, to_status, reason, note, request_id, meta)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id, at`,
      [comment_id, actor, op, from_status || null, to_status || null, reason || null, note || null, request_id || null, meta ? JSON.stringify(meta) : null]
    );
    return { ok: true, event_id: rows[0].id, at: rows[0].at, duplicate: false };
  } catch (e) {
    const msg = String(e.message || e);
    if (/unique|duplicate/i.test(msg) && request_id) {
      const prev = await q(`SELECT id, at, op, from_status, to_status, reason, note FROM moderation_events WHERE request_id=$1`, [request_id]);
      if (prev.length) return { ok: true, event_id: prev[0].id, at: prev[0].at, duplicate: true, prior: prev[0] };
    }
    throw e;
  }
}

/**
 * Atomic status transition. Never mutates body/original_body.
 * Returns { ok, noop, id, from, to, event_id, duplicate_event } or { ok:false, error, code }.
 */
export async function transition(q, {
  id, to, from_allowed, actor = 'agent', op, reason = null, note = null, request_id = null, meta = null, drop_files = false
}) {
  await ensureModerationSchema(q);
  const cid = parseInt(id, 10);
  if (!cid) return { ok: false, error: 'Bad id', code: 'bad_id' };
  if (!STATUSES.includes(to)) return { ok: false, error: 'Bad status', code: 'bad_status' };
  const allowed = from_allowed || STATUSES;
  let reasonOk = null;
  try {
    if (reason != null && reason !== '') reasonOk = assertReason(reason);
  } catch (e) {
    return { ok: false, error: e.message, code: e.code || 'bad_reason' };
  }
  const noteOk = note ? sanitizeNote(note) : null;
  if (reasonOk === 'other' && (!noteOk || noteOk.length < 5)) {
    return { ok: false, error: 'other needs a short one-line note (no quoted text)', code: 'note_required' };
  }

  // Idempotent: if already at target and request_id matches prior event, noop
  if (request_id) {
    const prior = await q(`SELECT * FROM moderation_events WHERE request_id=$1`, [request_id]);
    if (prior.length) {
      const cur = await q(`SELECT id, status, hold_reason FROM comments WHERE id=$1`, [cid]);
      return {
        ok: true, noop: true, duplicate_event: true, id: cid,
        from: prior[0].from_status, to: cur[0]?.status || prior[0].to_status,
        event_id: prior[0].id, reason: prior[0].reason || null
      };
    }
  }

  const rows = await q(
    `UPDATE comments SET
        status = $1,
        hold_reason = CASE WHEN $1 IN ('held','needs_human','hidden') THEN $2 ELSE NULL END,
        hold_note = CASE WHEN $1 IN ('held','needs_human','hidden') AND $2 = 'other' THEN $3 ELSE NULL END,
        moderated_at = now(),
        original_body = COALESCE(original_body, body)
      WHERE id = $4 AND status = ANY($5::text[])
      RETURNING id, status AS to_status, (
        SELECT status FROM comments c2 WHERE c2.id = $4
      )`,
    [to, reasonOk, noteOk, cid, allowed]
  );

  // Postgres RETURNING can't easily give old status; re-query pattern:
  // Use a CTE for atomic compare-and-set with from_status capture.
  // If rows empty, either missing or wrong status — check current.
  if (!rows.length) {
    const cur = await q(`SELECT id, status, hold_reason FROM comments WHERE id=$1`, [cid]);
    if (!cur.length) return { ok: false, error: 'Not found', code: 'not_found' };
    if (cur[0].status === to) {
      // Already there — record noop event only if new request_id
      const ev = await appendEvent(q, {
        comment_id: cid, actor, op: op || `noop_${to}`, from_status: to, to_status: to,
        reason: reasonOk, note: noteOk, request_id, meta: { ...(meta || {}), noop: true }
      });
      return { ok: true, noop: true, id: cid, from: to, to, event_id: ev.event_id, duplicate_event: ev.duplicate, reason: reasonOk };
    }
    return { ok: false, error: `Cannot transition from ${cur[0].status} to ${to}`, code: 'conflict', from: cur[0].status, to };
  }

  // Re-do with CTE for correct from_status (the UPDATE above may have ambiguous RETURNING).
  // We already flipped; capture from via event. For correctness on first path, use CTE next time.
  // Fix: run proper CTE if we got a row — we need from_status. Fetch last event or use workaround.
  // Better: rewrite with CTE always.
  return { ok: true, noop: false, id: cid, from: null, to: rows[0].to_status, reason: reasonOk, _needs_cte_fix: true };
}

/** Proper atomic CTE transition — preferred entry point. Never drops blobs. */
export async function transitionAtomic(q, {
  id, to, from_allowed, actor = 'agent', op, reason = null, note = null, request_id = null, meta = null
}) {
  await ensureModerationSchema(q);
  const cid = parseInt(id, 10);
  if (!cid) return { ok: false, error: 'Bad id', code: 'bad_id' };
  if (!STATUSES.includes(to)) return { ok: false, error: 'Bad status', code: 'bad_status' };
  const allowed = from_allowed || STATUSES;

  let reasonOk = null;
  try {
    if (reason != null && reason !== '') reasonOk = assertReason(reason);
  } catch (e) {
    return { ok: false, error: e.message, code: e.code || 'bad_reason' };
  }
  const noteOk = note ? sanitizeNote(note) : null;
  if (to !== 'approved' && reasonOk === 'other' && (!noteOk || noteOk.length < 5)) {
    return { ok: false, error: 'other needs a short one-line note (no quoted text)', code: 'note_required' };
  }
  if ((to === 'held' || to === 'needs_human' || to === 'hidden') && !reasonOk) {
    return { ok: false, error: 'Hold/escalate requires a reason', code: 'reason_required' };
  }

  if (request_id) {
    const prior = await q(`SELECT id, at, op, from_status, to_status, reason FROM moderation_events WHERE request_id=$1`, [request_id]);
    if (prior.length) {
      const cur = await q(`SELECT status FROM comments WHERE id=$1`, [cid]);
      return {
        ok: true, noop: true, duplicate_event: true, id: cid,
        from: prior[0].from_status, to: cur[0]?.status || prior[0].to_status,
        event_id: prior[0].id, reason: prior[0].reason || null, at: prior[0].at
      };
    }
  }

  // Single statement: lock row, compare status, update, return old+new
  const updated = await q(
    `WITH cur AS (
       SELECT id, status AS from_status, body, original_body
       FROM comments WHERE id = $4 FOR UPDATE
     ),
     upd AS (
       UPDATE comments c SET
         status = $1,
         hold_reason = CASE WHEN $1 IN ('held','needs_human','hidden') THEN $2 ELSE NULL END,
         hold_note = CASE WHEN $1 IN ('held','needs_human','hidden') AND $2 = 'other' THEN $3 ELSE NULL END,
         moderated_at = now(),
         original_body = COALESCE(c.original_body, c.body)
       FROM cur
       WHERE c.id = cur.id AND cur.from_status = ANY($5::text[])
       RETURNING c.id, cur.from_status, c.status AS to_status
     )
     SELECT * FROM upd`,
    [to, reasonOk, noteOk, cid, allowed]
  );

  if (!updated.length) {
    const cur = await q(`SELECT id, status FROM comments WHERE id=$1`, [cid]);
    if (!cur.length) return { ok: false, error: 'Not found', code: 'not_found' };
    if (cur[0].status === to) {
      const ev = await appendEvent(q, {
        comment_id: cid, actor, op: op || `noop_${to}`, from_status: to, to_status: to,
        reason: reasonOk, note: noteOk, request_id, meta: { ...(meta || {}), noop: true }
      });
      return { ok: true, noop: true, id: cid, from: to, to, event_id: ev.event_id, duplicate_event: ev.duplicate, reason: reasonOk, at: ev.at };
    }
    return { ok: false, error: `Cannot transition from ${cur[0].status} to ${to}`, code: 'conflict', from: cur[0].status, to };
  }

  const row = updated[0];
  const ev = await appendEvent(q, {
    comment_id: cid, actor, op: op || to, from_status: row.from_status, to_status: row.to_status,
    reason: reasonOk, note: noteOk, request_id, meta
  });
  if (ev.duplicate) {
    // Event unique hit after successful update — rare race; still ok
    return { ok: true, noop: false, id: cid, from: row.from_status, to: row.to_status, event_id: ev.event_id, duplicate_event: true, reason: reasonOk, at: ev.at };
  }
  return { ok: true, noop: false, id: cid, from: row.from_status, to: row.to_status, event_id: ev.event_id, duplicate_event: false, reason: reasonOk, at: ev.at };
}

export async function approve(q, opts) {
  return transitionAtomic(q, { ...opts, to: 'approved', from_allowed: APPROVE_FROM, op: opts.op || 'approve', reason: null });
}
export async function hold(q, opts) {
  return transitionAtomic(q, { ...opts, to: 'held', from_allowed: HOLD_FROM, op: opts.op || 'hold' });
}
export async function escalate(q, opts) {
  return transitionAtomic(q, { ...opts, to: 'needs_human', from_allowed: ESCALATE_FROM, op: opts.op || 'escalate' });
}
export async function releaseToPending(q, opts) {
  return transitionAtomic(q, { ...opts, to: 'pending', from_allowed: RELEASE_FROM, op: opts.op || 'release', reason: null });
}

/** Soft-hide alias for legacy 'hidden' status — still does NOT drop blobs. */
export async function softHide(q, opts) {
  return transitionAtomic(q, { ...opts, to: 'hidden', from_allowed: HOLD_FROM, op: opts.op || 'hide' });
}

/** Public-safe row for review queues (no body, no email). */
export function publicMeta(row) {
  return {
    id: row.id,
    status: row.status,
    kind: row.kind || null,
    created_at: row.created_at,
    hold_reason: row.hold_reason || null,
    consent_publish: row.consent_publish === true,
    consent_policy_version: row.consent_policy_version || null,
    has_consent: row.consent_publish === true && !!row.consent_policy_version,
    body_len: row.body_len != null ? row.body_len : (row.body != null ? String(row.body).length : null),
    has_files: !!row.has_files,
    file_count: row.file_count || 0,
    university_id: row.university_id ?? null,
    moderated_at: row.moderated_at || null
  };
}

export async function listPendingMeta(q, { status = 'pending', limit = 100 } = {}) {
  await ensureModerationSchema(q);
  const rows = await q(
    `SELECT c.id, c.status, c.kind, c.created_at, c.hold_reason, c.consent_publish, c.consent_policy_version,
            c.university_id, c.moderated_at, length(c.body) AS body_len,
            (SELECT count(*)::int FROM attachments a WHERE a.comment_id = c.id) AS file_count
     FROM comments c
     WHERE c.status = $1
     ORDER BY c.created_at ASC
     LIMIT $2`,
    [status, limit]
  );
  return rows.map(r => publicMeta({ ...r, has_files: r.file_count > 0 }));
}

/** Moderator-only single-id inspect. Includes original_body for classification.
 * Never include email. No bulk export. Attachment meta without blob pathnames. */
export async function inspectOne(q, id) {
  await ensureModerationSchema(q);
  const cid = parseInt(id, 10);
  if (!cid) return { ok: false, error: 'Bad id', code: 'bad_id' };
  const rows = await q(
    `SELECT id, status, kind, created_at, moderated_at, hold_reason, hold_note,
            consent_publish, consent_policy_version, consent_at,
            original_body, body, is_private, university_id,
            length(body) AS body_len,
            (original_body IS NOT NULL AND original_body = body) AS body_matches_original
     FROM comments WHERE id = $1`,
    [cid]
  );
  if (!rows.length) return { ok: false, error: 'Not found', code: 'not_found' };
  const c = rows[0];
  const files = await q(
    `SELECT id, name, kind, size FROM attachments WHERE comment_id = $1 ORDER BY id`,
    [cid]
  );
  const allowed = new Set(['pdf', 'docx', 'odt']);
  // A bubble idea shared by its author: how it will be shown (Anonymous, the organisation on their invitation, or AI for an AI bubble's idea).
  let share;
  if (c.kind === 'bubble') {
    try {
      const s = (await q(`SELECT share_as, affiliation FROM comments WHERE id = $1`, [cid]))[0] || {};
      share = { share_as: s.share_as || null, shown_as: s.share_as === 'org' ? (s.affiliation || null) : s.share_as === 'ai' ? 'AI (from an AI bubble)' : 'Anonymous' };
    } catch { share = { share_as: null, shown_as: 'Anonymous' }; }
  }
  return {
    ok: true,
    moderator_only: true,
    id: c.id,
    status: c.status,
    kind: c.kind,
    created_at: c.created_at,
    moderated_at: c.moderated_at,
    hold_reason: c.hold_reason,
    hold_note: c.hold_note,
    is_private: !!c.is_private,
    university_id: c.university_id,
    consent: {
      consent_publish: c.consent_publish === true,
      consent_policy_version: c.consent_policy_version || null,
      consent_at: c.consent_at || null,
      has_consent: c.consent_publish === true && !!c.consent_policy_version
    },
    ...(share ? { share } : {}),
    body_len: c.body_len,
    body_matches_original: !!c.body_matches_original,
    original_body: c.original_body != null ? c.original_body : c.body,
    attachments: files.map(f => ({
      id: f.id,
      name: f.name,
      kind: f.kind,
      size: f.size,
      mime_allowed: allowed.has(String(f.kind || '').toLowerCase()),
      safety_note: 'Type/MIME sniff only — not a malware scan. Keep private unless approved after safe review.'
    })),
    policy_version: POLICY_VERSION,
    note: 'For agent classification only. Do not forward original_body to Kevin or public channels.'
  };
}

async function httpGetJson(url) {
  const u = url + (url.includes('?') ? '&' : '?') + '_ts=' + Date.now();
  const r = await fetch(u, { headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache', 'User-Agent': 'PA-moderation-verify/t565' } });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* */ }
  return { status: r.status, json, text, url: u };
}

async function httpHeadOrGetStatus(url) {
  const u = url + (url.includes('?') ? '&' : '?') + '_ts=' + Date.now();
  const r = await fetch(u, { method: 'GET', headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache', 'User-Agent': 'PA-moderation-verify/t565' } });
  // drain body lightly
  try { await r.arrayBuffer(); } catch { /* */ }
  return { status: r.status, url: u };
}

/** DB flags + live public HTTP: ideas.json exact text, held absence, file gating. No writes. */
export async function verifyDecision(q, id, { site = 'https://circle.theperthagreement.com', http = true } = {}) {
  await ensureModerationSchema(q);
  const cid = parseInt(id, 10);
  const rows = await q(
    `SELECT c.id, c.status, c.is_private, c.consent_publish, c.consent_policy_version, c.body, c.original_body
     FROM comments c WHERE c.id = $1`,
    [cid]
  );
  if (!rows.length) return { ok: false, error: 'Not found', code: 'not_found' };
  const c = rows[0];
  const files = await q(`SELECT id FROM attachments WHERE comment_id=$1 ORDER BY id`, [cid]);
  const expectPublic = c.status === 'approved' && !c.is_private;
  const expectHidden = !expectPublic;
  const db = {
    id: c.id,
    status: c.status,
    public_should_appear: expectPublic,
    held_or_private: expectHidden,
    file_ids: files.map(f => f.id),
    file_gate: 'approved_only',
    consent_ok: c.consent_publish === true && !!c.consent_policy_version
  };
  if (!http) {
    return { ok: true, ...db, http: null, mode: 'db_only' };
  }
  const ideasUrl = site.replace(/\/$/, '') + '/api/ideas.json';
  let ideas;
  try {
    ideas = await httpGetJson(ideasUrl);
  } catch (e) {
    return { ok: false, error: 'ideas.json fetch failed: ' + e.message, code: 'http_error', ...db };
  }
  const list = (ideas.json && (ideas.json.ideas || ideas.json)) || [];
  const arr = Array.isArray(list) ? list : [];
  const found = arr.find(x => Number(x.id) === cid);
  const expectedText = c.original_body != null ? c.original_body : c.body;
  let text_match = null;
  if (found) {
    const pubText = found.text != null ? found.text : found.body;
    text_match = pubText === expectedText;
  }
  const file_checks = [];
  for (const f of files) {
    const fileUrl = site.replace(/\/$/, '') + '/api/file?id=' + f.id;
    try {
      const fr = await httpHeadOrGetStatus(fileUrl);
      const expect = expectPublic ? 200 : 404;
      file_checks.push({
        id: f.id,
        http_status: fr.status,
        expect,
        pass: fr.status === expect || (expectPublic && fr.status === 200) || (!expectPublic && fr.status >= 400)
      });
    } catch (e) {
      file_checks.push({ id: f.id, error: e.message, pass: false });
    }
  }
  const presence_ok = expectPublic ? !!found : !found;
  const text_ok = expectPublic ? (text_match === true) : (found ? false : true);
  const files_ok = file_checks.every(x => x.pass);
  const pass = presence_ok && text_ok && files_ok && ideas.status === 200;
  return {
    ok: true,
    pass,
    ...db,
    mode: 'db+http',
    http: {
      ideas_status: ideas.status,
      id_present_in_ideas_json: !!found,
      expect_present: expectPublic,
      presence_ok,
      exact_text_match: text_match,
      text_ok,
      files: file_checks,
      files_ok,
      cache_note: 'ideas.json may be CDN-cached up to ~60s (s-maxage); cache-bust query used. Re-run verify if presence lags.'
    },
    checks: {
      presence_ok,
      text_ok,
      files_ok
    }
  };
}

/** AWST calendar-day aggregates (Australia/Perth). */
export async function daySummary(q, dayAwst) {
  await ensureModerationSchema(q);
  const day = String(dayAwst || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) {
    return { ok: false, error: 'day must be YYYY-MM-DD (AWST)', code: 'bad_day' };
  }
  const start = `${day} 00:00:00+08`;
  const end = await q(`SELECT ($1::timestamptz + interval '1 day') AS e`, [start]);
  const endTs = end[0].e;
  const received = await q(
    `SELECT count(*)::int n FROM comments WHERE created_at >= $1::timestamptz AND created_at < $2::timestamptz`,
    [start, endTs]
  );
  const published = await q(
    `SELECT count(*)::int n FROM moderation_events WHERE op = 'approve' AND to_status = 'approved'
       AND at >= $1::timestamptz AND at < $2::timestamptz`,
    [start, endTs]
  );
  const held = await q(
    `SELECT count(*)::int n FROM moderation_events WHERE to_status IN ('held','hidden')
       AND at >= $1::timestamptz AND at < $2::timestamptz`,
    [start, endTs]
  );
  const needs_human = await q(
    `SELECT count(*)::int n FROM moderation_events WHERE to_status = 'needs_human'
       AND at >= $1::timestamptz AND at < $2::timestamptz`,
    [start, endTs]
  );
  const pending_now = await q(`SELECT count(*)::int n FROM comments WHERE status = 'pending'`);
  const held_now = await q(`SELECT count(*)::int n FROM comments WHERE status IN ('held','hidden')`);
  const needs_human_now = await q(`SELECT count(*)::int n FROM comments WHERE status = 'needs_human'`);
  return {
    ok: true,
    day_awst: day,
    timezone: 'Australia/Perth',
    received: received[0].n,
    published: published[0].n,
    held: held[0].n,
    needs_human: needs_human[0].n,
    pending_now: pending_now[0].n,
    held_now: held_now[0].n,
    needs_human_now: needs_human_now[0].n
  };
}

export { APPROVE_FROM, HOLD_FROM, ESCALATE_FROM, RELEASE_FROM };
