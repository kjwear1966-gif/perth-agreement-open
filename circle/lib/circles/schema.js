import { RISE_SCHEMA } from './rise.js';
import { WEEKLY_SCHEMA } from './weekly.js';
let ready = new WeakSet();
// Every statement here is idempotent. When simultaneous cold starts race on the same catalogue rows, Postgres can
// report a transient conflict; waiting a moment and running the statement again is always safe (23 Nov 2026).
const RACE = /tuple concurrently (updated|deleted)|duplicate key value violates unique constraint "pg_|already exists|deadlock detected|could not serialize/i;
async function again(q, t, tries = 8) {
  for (let i = 0; ; i++) {
    try { return await q(t); }
    catch (e) { if (i >= tries || !RACE.test(String(e?.message || e))) throw e; await new Promise(r => setTimeout(r, 20 + Math.random() * 60 * (i + 1))); }
  }
}
export const POLICY = 'circles-2026-11-22';
export async function circlesSchema(q) {
  if (ready.has(q)) return;
  const T = [
`CREATE TABLE IF NOT EXISTS cx_people(
  id SERIAL PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  country TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'individual',
  org TEXT,
  email_domain TEXT,
  behalf_claim BOOLEAN NOT NULL DEFAULT FALSE,
  behalf_ok BOOLEAN NOT NULL DEFAULT FALSE,
  lang TEXT NOT NULL DEFAULT 'en',
  show_name BOOLEAN NOT NULL DEFAULT FALSE,
  show_on_map BOOLEAN NOT NULL DEFAULT FALSE,
  repeat BOOLEAN NOT NULL DEFAULT TRUE,
  in_pool BOOLEAN NOT NULL DEFAULT FALSE,
  waiting_since TIMESTAMPTZ,
  quiet_count INT NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending',
  confirm_hash TEXT,
  confirm_exp TIMESTAMPTZ,
  manage_hash TEXT,
  consent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  policy_version TEXT NOT NULL,
  confirmed_at TIMESTAMPTZ,
  is_test BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
`CREATE TABLE IF NOT EXISTS cx_weeks(no INT PRIMARY KEY, drawn_at TIMESTAMPTZ, circles INT NOT NULL DEFAULT 0, people INT NOT NULL DEFAULT 0, left_waiting INT NOT NULL DEFAULT 0, finalized_at TIMESTAMPTZ)`,
`CREATE TABLE IF NOT EXISTS cx_circles(
  id SERIAL PRIMARY KEY,
  week_no INT NOT NULL,
  code TEXT UNIQUE NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  kinds INT NOT NULL DEFAULT 0,
  mix TEXT NOT NULL DEFAULT 'kinds',
  opens_at TIMESTAMPTZ NOT NULL,
  fades_at TIMESTAMPTZ NOT NULL,
  reminded_at TIMESTAMPTZ,
  closing_noted_at TIMESTAMPTZ,
  faded_at TIMESTAMPTZ,
  reflection_strongest TEXT NOT NULL DEFAULT '',
  reflection_differ TEXT NOT NULL DEFAULT '',
  reflection_open TEXT NOT NULL DEFAULT '',
  reflection_version INT NOT NULL DEFAULT 0,
  reflection_status TEXT NOT NULL DEFAULT 'none',
  favourite_post_id INT,
  reflection_submitted_at TIMESTAMPTZ,
  reflection_published_at TIMESTAMPTZ,
  close_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
`CREATE TABLE IF NOT EXISTS cx_members(
  id SERIAL PRIMARY KEY,
  circle_id INT NOT NULL REFERENCES cx_circles(id) ON DELETE CASCADE,
  person_id INT NOT NULL REFERENCES cx_people(id) ON DELETE CASCADE,
  token_hash TEXT UNIQUE NOT NULL,
  status TEXT NOT NULL DEFAULT 'member',
  agreed BOOLEAN NOT NULL DEFAULT FALSE,
  posts INT NOT NULL DEFAULT 0,
  last_seen TIMESTAMPTZ,
  UNIQUE(circle_id, person_id))`,
`CREATE TABLE IF NOT EXISTS cx_posts(
  id SERIAL PRIMARY KEY,
  circle_id INT NOT NULL REFERENCES cx_circles(id) ON DELETE CASCADE,
  member_id INT NOT NULL REFERENCES cx_members(id) ON DELETE CASCADE,
  parent_id INT REFERENCES cx_posts(id) ON DELETE SET NULL,
  body TEXT NOT NULL,
  is_idea BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'visible',
  screen_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
`CREATE TABLE IF NOT EXISTS cx_votes(circle_id INT NOT NULL REFERENCES cx_circles(id) ON DELETE CASCADE, member_id INT NOT NULL REFERENCES cx_members(id) ON DELETE CASCADE, post_id INT NOT NULL REFERENCES cx_posts(id) ON DELETE CASCADE, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY(circle_id, member_id))`,
`CREATE TABLE IF NOT EXISTS cx_reports(
  id SERIAL PRIMARY KEY,
  circle_id INT NOT NULL REFERENCES cx_circles(id) ON DELETE CASCADE,
  post_id INT REFERENCES cx_posts(id) ON DELETE SET NULL,
  reporter_id INT NOT NULL REFERENCES cx_members(id) ON DELETE CASCADE,
  reported_id INT REFERENCES cx_members(id) ON DELETE CASCADE,
  reason TEXT,
  status TEXT NOT NULL DEFAULT 'open',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(reporter_id, reported_id))`,
`CREATE TABLE IF NOT EXISTS cx_blocks(email_hash TEXT PRIMARY KEY, reason TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
`CREATE TABLE IF NOT EXISTS cx_reminders(person_id INT NOT NULL REFERENCES cx_people(id) ON DELETE CASCADE, kind TEXT NOT NULL, status TEXT NOT NULL, provider_id TEXT, error TEXT, at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY(person_id, kind))`,
`CREATE TABLE IF NOT EXISTS cx_themes(id SERIAL PRIMARY KEY, week_no INT NOT NULL, title TEXT NOT NULL, summary TEXT NOT NULL DEFAULT '', circle_ids INT[] NOT NULL DEFAULT '{}', status TEXT NOT NULL DEFAULT 'draft', source TEXT NOT NULL DEFAULT 'heuristic', created_at TIMESTAMPTZ NOT NULL DEFAULT now(), reviewed_at TIMESTAMPTZ)`,
`CREATE TABLE IF NOT EXISTS cx_mail(id SERIAL PRIMARY KEY, to_masked TEXT NOT NULL, kind TEXT NOT NULL, status TEXT NOT NULL, provider_id TEXT, error TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
`CREATE TABLE IF NOT EXISTS cx_events(id SERIAL PRIMARY KEY, actor TEXT NOT NULL, op TEXT NOT NULL, ref TEXT, note TEXT, at TIMESTAMPTZ NOT NULL DEFAULT now())`,
`CREATE TABLE IF NOT EXISTS hits(k TEXT NOT NULL, ts TIMESTAMPTZ NOT NULL DEFAULT now())`,
// Rate limits are checked on every pick (23 Nov 2026): an index keeps that count quick. Additive only.
`CREATE INDEX IF NOT EXISTS hits_k_ts ON hits(k, ts)`,
`CREATE INDEX IF NOT EXISTS cx_people_pool ON cx_people(in_pool, status)`,
`CREATE INDEX IF NOT EXISTS cx_posts_circle ON cx_posts(circle_id, created_at)`,
`CREATE INDEX IF NOT EXISTS cx_circles_week ON cx_circles(week_no, status)`,
`CREATE SEQUENCE IF NOT EXISTS cx_record_seq`,
`ALTER TABLE cx_people ADD COLUMN IF NOT EXISTS record_no INT UNIQUE`,
`CREATE TABLE IF NOT EXISTS cx_records(
  id SERIAL PRIMARY KEY,
  person_id INT NOT NULL REFERENCES cx_people(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  no TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  at TIMESTAMPTZ NOT NULL,
  week_no INT,
  circle_id INT REFERENCES cx_circles(id) ON DELETE SET NULL,
  circle_label TEXT,
  salt TEXT NOT NULL,
  token_hash TEXT UNIQUE NOT NULL,
  fingerprint TEXT NOT NULL,
  stamp_week INT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
`CREATE INDEX IF NOT EXISTS cx_records_person ON cx_records(person_id)`,
`CREATE TABLE IF NOT EXISTS cx_stamps(week_no INT PRIMARY KEY, digest TEXT NOT NULL, leaves TEXT[] NOT NULL DEFAULT '{}', n INT NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'off', ots TEXT, bitcoin_height INT, error TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), stamped_at TIMESTAMPTZ, upgraded_at TIMESTAMPTZ)`,
`ALTER TABLE cx_people ADD COLUMN IF NOT EXISTS avail_standing BOOLEAN`,
`ALTER TABLE cx_people ADD COLUMN IF NOT EXISTS avail_for_week INT`,
`ALTER TABLE cx_people ADD COLUMN IF NOT EXISTS avail_nudged_at TIMESTAMPTZ`,
`UPDATE cx_people SET avail_standing = COALESCE(avail_standing, repeat, FALSE)`,
`ALTER TABLE cx_people ALTER COLUMN avail_standing SET DEFAULT FALSE`,
`UPDATE cx_people SET avail_standing = FALSE WHERE avail_standing IS NULL`,
`ALTER TABLE cx_people ALTER COLUMN avail_standing SET NOT NULL`,
`ALTER TABLE cx_members ADD COLUMN IF NOT EXISTS seat TEXT`,
`ALTER TABLE cx_posts ADD COLUMN IF NOT EXISTS carry_of INT`,
`CREATE TABLE IF NOT EXISTS cx_ideas(
  id SERIAL PRIMARY KEY,
  post_id INT REFERENCES cx_posts(id) ON DELETE SET NULL,
  from_circle_id INT REFERENCES cx_circles(id) ON DELETE SET NULL,
  from_week INT NOT NULL,
  body TEXT NOT NULL,
  support_count INT NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  carry_count INT NOT NULL DEFAULT 0,
  to_circle_id INT REFERENCES cx_circles(id) ON DELETE SET NULL,
  to_week INT,
  to_post_id INT REFERENCES cx_posts(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
`CREATE INDEX IF NOT EXISTS cx_ideas_status ON cx_ideas(status, to_week)`,
`CREATE INDEX IF NOT EXISTS cx_members_person ON cx_members(person_id)`,
// Personal invitations (22 Nov 2026). Only a keyed hash of each token is stored; the link itself is
// written once to a private file by scripts/invites.mjs. One invitation, one holder; revocable.
`CREATE TABLE IF NOT EXISTS cx_invites(
  id SERIAL PRIMARY KEY,
  token_hash TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  email TEXT,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  person_id INT REFERENCES cx_people(id) ON DELETE SET NULL,
  opened_at TIMESTAMPTZ,
  claimed_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
`ALTER TABLE cx_people ADD COLUMN IF NOT EXISTS invite_id INT`,
// Optional organisation on an invitation (23 Nov 2026): the only name an author may show on an idea they share publicly.
`ALTER TABLE cx_invites ADD COLUMN IF NOT EXISTS org TEXT`,
// Short invitation links (t1087u, 23 Nov 2026): keyed hash of the short code; the long token keeps working.
`ALTER TABLE cx_invites ADD COLUMN IF NOT EXISTS short_hash TEXT`,
`CREATE UNIQUE INDEX IF NOT EXISTS cx_invites_short_hash ON cx_invites(short_hash)`,
`ALTER TABLE cx_people ADD COLUMN IF NOT EXISTS invited_guest BOOLEAN NOT NULL DEFAULT FALSE`,
// Two streams: 'invited' (mixed seats, one kept for anyone) and 'open' (anyone, no limit).
`ALTER TABLE cx_circles ADD COLUMN IF NOT EXISTS stream TEXT NOT NULL DEFAULT 'invited'`,
`ALTER TABLE cx_weeks ADD COLUMN IF NOT EXISTS invited_circles INT NOT NULL DEFAULT 0`,
`ALTER TABLE cx_weeks ADD COLUMN IF NOT EXISTS open_circles INT NOT NULL DEFAULT 0`,
`ALTER TABLE cx_weeks ADD COLUMN IF NOT EXISTS guests_seated INT NOT NULL DEFAULT 0`,
// Batched, resumable draw (22 Nov 2026): a draw is finished when draw_done_at is set; letters are marked per seat.
`ALTER TABLE cx_weeks ADD COLUMN IF NOT EXISTS draw_done_at TIMESTAMPTZ`,
`UPDATE cx_weeks SET draw_done_at=drawn_at WHERE drawn_at IS NOT NULL AND draw_done_at IS NULL AND drawn_at < now() - interval '1 day'`,
`ALTER TABLE cx_members ADD COLUMN IF NOT EXISTS mailed_at TIMESTAMPTZ`,
`ALTER TABLE cx_weeks ADD COLUMN IF NOT EXISTS open_lifted_at TIMESTAMPTZ`,
// One bubble per person per week, also at database level (23 Nov 2026). The draw writes the week on every seat;
// older seats keep NULL and are not affected. AI participants (cx_people.kind 'ai') need no new column.
`ALTER TABLE cx_members ADD COLUMN IF NOT EXISTS week_no INT`,
`CREATE UNIQUE INDEX IF NOT EXISTS cx_members_person_week_uidx ON cx_members(person_id, week_no) WHERE week_no IS NOT NULL`,
// Optional "Show my region" (23 Nov 2026): off unless the member switches it on. Their broad region is shown to
// their own bubble only after that bubble closes. Additive; older code ignores it.
`ALTER TABLE cx_members ADD COLUMN IF NOT EXISTS show_region BOOLEAN NOT NULL DEFAULT FALSE`
  ];
  for (const t of [...T, ...RISE_SCHEMA, ...IDEA_SCHEMA, ...WEEKLY_SCHEMA]) await again(q, t);
  // cx_votes primary key (circle_id, member_id, post_id): one statement under an advisory lock, so simultaneous
  // first-time setups cannot both try to add it (23 Nov 2026; same result as before).
  await again(q, `DO $do$
DECLARE k text; n text;
BEGIN
  SELECT string_agg(a.attname, ',' ORDER BY array_position(i.indkey, a.attnum)) INTO k FROM pg_index i
    JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum = ANY(i.indkey) WHERE i.indrelid='cx_votes'::regclass AND i.indisprimary;
  IF k = 'circle_id,member_id,post_id' THEN RETURN; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('cx_votes_pk'));
  SELECT string_agg(a.attname, ',' ORDER BY array_position(i.indkey, a.attnum)) INTO k FROM pg_index i
    JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum = ANY(i.indkey) WHERE i.indrelid='cx_votes'::regclass AND i.indisprimary;
  IF k = 'circle_id,member_id,post_id' THEN RETURN; END IF;
  SELECT conname INTO n FROM pg_constraint WHERE conrelid='cx_votes'::regclass AND contype='p';
  IF n IS NOT NULL THEN EXECUTE format('ALTER TABLE cx_votes DROP CONSTRAINT %I', n); END IF;
  ALTER TABLE cx_votes ADD PRIMARY KEY (circle_id, member_id, post_id);
END $do$`);
  ready.add(q);
}

// Stable idea numbers and one new idea per person per week (23 Nov 2026).
// Every idea gets a fixed number in its bubble the moment it becomes an idea (Idea 1, Idea 2 … in arrival order);
// withdrawals, holds and approvals never renumber. The counter row on cx_circles is locked by the UPDATE, so two ideas
// arriving together still get different numbers. One slot per person per bubble week: the primary key makes the
// one-new-idea limit atomic.
// Safe under many simultaneous cold starts: one statement (one transaction). A cheap read skips everything once the
// recorded version is in place; otherwise an advisory lock lets exactly one setup run while the others wait, re-check and skip.
export const IDEA_SCHEMA_VERSION = 'cx-idea-v2';
const IDEA_SCHEMA = [`DO $do$
DECLARE done boolean := false;
BEGIN
  SELECT EXISTS (SELECT 1 FROM pg_proc WHERE proname='cx_number_idea' AND obj_description(oid,'pg_proc')='${IDEA_SCHEMA_VERSION}')
     AND EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='cx_posts_idea_no' AND NOT tgisinternal)
     AND to_regclass('cx_idea_slots') IS NOT NULL INTO done;
  IF done THEN RETURN; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('cx_idea_schema'));
  SELECT EXISTS (SELECT 1 FROM pg_proc WHERE proname='cx_number_idea' AND obj_description(oid,'pg_proc')='${IDEA_SCHEMA_VERSION}')
     AND EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='cx_posts_idea_no' AND NOT tgisinternal)
     AND to_regclass('cx_idea_slots') IS NOT NULL INTO done;
  IF done THEN RETURN; END IF;
  ALTER TABLE cx_posts ADD COLUMN IF NOT EXISTS idea_no INT;
  ALTER TABLE cx_posts ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ;
  ALTER TABLE cx_circles ADD COLUMN IF NOT EXISTS idea_seq INT NOT NULL DEFAULT 0;
  UPDATE cx_posts p SET idea_no=r.n FROM (SELECT p2.id, row_number() OVER (PARTITION BY p2.circle_id ORDER BY p2.created_at, p2.id) n FROM cx_posts p2 JOIN cx_circles c ON c.id=p2.circle_id
    WHERE c.idea_seq=0 AND p2.is_idea AND p2.idea_no IS NULL) r WHERE p.id=r.id;
  UPDATE cx_circles c SET idea_seq=m.n FROM (SELECT circle_id, max(idea_no) n FROM cx_posts WHERE idea_no IS NOT NULL GROUP BY circle_id) m WHERE c.id=m.circle_id AND c.idea_seq < m.n;
  CREATE OR REPLACE FUNCTION cx_number_idea() RETURNS trigger LANGUAGE plpgsql AS $f$
  BEGIN
    IF NEW.is_idea AND NEW.idea_no IS NULL THEN
      UPDATE cx_circles SET idea_seq = idea_seq + 1 WHERE id = NEW.circle_id RETURNING idea_seq INTO NEW.idea_no;
    END IF;
    RETURN NEW;
  END $f$;
  CREATE OR REPLACE TRIGGER cx_posts_idea_no BEFORE INSERT OR UPDATE OF is_idea ON cx_posts FOR EACH ROW EXECUTE FUNCTION cx_number_idea();
  CREATE TABLE IF NOT EXISTS cx_idea_slots(
    person_id INT NOT NULL REFERENCES cx_people(id) ON DELETE CASCADE,
    week_no INT NOT NULL,
    post_id INT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (person_id, week_no));
  INSERT INTO cx_idea_slots(person_id, week_no, post_id)
    SELECT DISTINCT ON (m.person_id, c.week_no) m.person_id, c.week_no, p.id FROM cx_posts p JOIN cx_members m ON m.id=p.member_id JOIN cx_circles c ON c.id=p.circle_id
    WHERE p.is_idea AND p.improves_post_id IS NULL AND p.carry_of IS NULL AND p.placed IS NULL ORDER BY m.person_id, c.week_no, p.id
    ON CONFLICT DO NOTHING;
  COMMENT ON FUNCTION cx_number_idea() IS '${IDEA_SCHEMA_VERSION}';
END $do$`];
