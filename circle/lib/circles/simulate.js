// Test-only helpers (CIRCLES_TEST_MODE=1, never in production). Fake people use the
// reserved .invalid domain, so no email can ever reach a real inbox.
import { newToken, hashToken } from './guard.js';
import { POLICY } from './schema.js';
const NAMES = 'Amara Bilal Chen Dana Eitan Fatima Gabriel Hana Ibrahim Jun Kofi Lena Mateo Nadia Omar Priya Quentin Rosa Sipho Tomas Uma Vikram Wanjiru Xin Yusuf Zara Aiko Bruno Carmen Dmitri Esi Farid Grace Hiroshi Ines Joao Kavya Liam Maya Noor Olu Paulo Rania Sofia Tariq Usha Valentina Wei Yara Zeynep Ana'.split(' ');
const COUNTRIES = ['AU', 'BR', 'IN', 'KE', 'NG', 'DE', 'JP', 'MX', 'ID', 'EG', 'GB', 'CA', 'PH', 'ZA', 'FR', 'TZ', 'PK', 'CO', 'GH', 'NZ'];
export const MIX_48 = [['individual', 10], ['student', 10], ['university', 8], ['company', 8], ['faith', 6], ['nation', 4], ['other', 2]];
export const MIX_SIM = [['individual', 25], ['student', 10], ['university', 8], ['company', 10], ['faith', 6], ['nation', 6]];
const KINDS = MIX_48;
const ORGS = { university: ['University of Nairobi', 'Universidade de São Paulo', 'IIT Delhi', 'University of Tokyo', 'UWA', 'University of Lagos', 'Monash University'], company: ['Harvest Foods', 'GreenGrid Energy', 'Pacific Logistics', 'Andes Coffee Co', 'Sunrise Bakeries', 'Kilimo Tech', 'Riverbank Bank'], faith: ['St Mary’s Parish', 'Masjid Al-Noor', 'Sikh Gurdwara Perth', 'Buddhist Council', 'Interfaith Table'], nation: ['Ministry of Agriculture', 'Embassy food desk', 'City council'], student: ['Student Guild', 'Food Society', '', ''], other: ['Community kitchen', 'Food bank'] };
export async function seedPeople(q, n = 48, { now = new Date(), mix = KINDS, standing = true, week = null, isTest = false } = {}) {
  const pool = mix.flatMap(([k, w]) => Array(w).fill(k));
  const ids = [];
  for (let i = 0; i < n; i++) {
    const kind = pool[i % pool.length];
    const org = kind === 'individual' ? null : (ORGS[kind][i % ORGS[kind].length] || null);
    const name = NAMES[i % NAMES.length] + (i >= NAMES.length ? ' ' + (i + 1) : '');
    const email = `test-${Date.now().toString(36)}-${i}@example.invalid`;
    const r = await q(`INSERT INTO cx_people(email,name,country,kind,org,email_domain,behalf_claim,behalf_ok,show_name,show_on_map,repeat,avail_standing,avail_for_week,in_pool,waiting_since,status,confirmed_at,policy_version,is_test,manage_hash)
      VALUES($1,$2,$3,$4,$5,'example.invalid',$6,$6,$7,TRUE,$8,$8,$9,TRUE,$10,'active',$10,$11,$13,$12) RETURNING id`,
      [email, name, COUNTRIES[(i * 7) % COUNTRIES.length], kind, org, kind !== 'individual' && kind !== 'student' && i % 3 === 0, i % 4 === 0, standing, week, now.toISOString(), POLICY, hashToken(newToken()), !!isTest]);
    ids.push(r[0].id);
  }
  // Weekly confirmation (4 Dec 2026): only confirmed people are drawn. Test people "available every week" are
  // confirmed for every week; people available for one week are confirmed for that week. About one in three has an idea.
  const weeks = week ? [week] : standing ? Array.from({ length: 33 }, (_, i) => i + 1) : [];
  for (const w of weeks) await q(`INSERT INTO cx_confirm(week_no, person_id, role, source) SELECT $1, v.id, CASE WHEN v.i % 3 = 0 THEN 'idea' ELSE 'judge' END, 'test'
    FROM unnest($2::int[], $3::int[]) AS v(id, i) ON CONFLICT DO NOTHING`, [w, ids, ids.map((_, i) => i)]);
  return { seeded: ids.length };
}
const LINES = [
  ['A school meal is the simplest promise a country can make. Where it exists, attendance rises and children learn better.', true],
  ['From a company view: we throw away good food every night because the logistics of giving it away cost more than the bin. Fix that cost and supply appears.', true],
  ['In my faith, feeding a stranger is not charity, it is a duty. Many temples already run kitchens that serve anyone. Perhaps the agreement could recognise and connect them.', true],
  ['I am not sure "assured" can mean the same thing everywhere. In a war zone, who gives the assurance?', false],
  ['As a student I skipped meals to pay rent. It is not only far away, it is on our own campuses.', false],
  ['What if every city kept a public register of where a free meal can be found today? Simple, local, and anyone can add to it.', true],
  ['Governments move slowly, but a declaration that ordinary people sign can make it awkward for them to stay still.', false],
  ['Farmers need fair prices or there is no food to promise. Any answer has to include the people who grow it.', true],
  ['I disagree a little: a meal a day is a floor, not a goal. I worry it lets us feel we have done enough.', false],
  ['Could a small levy on food waste fund school meals? Waste less, feed more.', true],
  ['I like the idea of the register. In our village the mosque, the church and the school could all be on it.', false],
  ['The hardest part is the last mile: getting the food to the person, with dignity.', false],
  ['Thank you all. I have learned more this week than in a year of reading reports.', false]
];
const pick = (arr, i) => arr[((i % arr.length) + arr.length) % arr.length];
async function postAs(q, cid, mid, body, isIdea, parent = null, status = 'visible', reason = null, at) {
  const r = await q(`INSERT INTO cx_posts(circle_id,member_id,parent_id,body,is_idea,status,screen_reason,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`, [cid, mid, parent, body, isIdea, status, reason, at]);
  await q(`UPDATE cx_members SET posts=posts+1, last_seen=$2 WHERE id=$1`, [mid, at]);
  return r[0].id;
}
export async function simulate(q, { stage = 'converse', now = new Date(), budgetMs = 0 } = {}) {
  const t0 = Date.now(); // budgetMs (test tool only): stop early and report more:true; both stages skip bubbles already done
  const circles = await q(`SELECT id FROM cx_circles WHERE status='open' ORDER BY id`);
  const at = now.toISOString();
  let posts = 0, reflections = 0, votes = 0;
  for (const [ci, c] of circles.entries()) {
    if (budgetMs && Date.now() - t0 > budgetMs) return { stage, posts, reflections, votes, more: true };
    const mem = await q(`SELECT id FROM cx_members WHERE circle_id=$1 AND status='member' ORDER BY id`, [c.id]);
    if (stage === 'converse') {
      const already = (await q(`SELECT count(*)::int n FROM cx_posts WHERE circle_id=$1`, [c.id]))[0].n;
      if (already) continue; // leave circles that already have a real conversation alone
      if (ci === circles.length - 1) { await postAs(q, c.id, mem[0].id, 'Hello everyone, looking forward to this week.', false, null, 'visible', null, at); posts++; continue; } // a quiet circle
      const speakers = mem.slice(0, 3 + (ci % 3));
      let first = null;
      for (const [k, m] of speakers.entries()) {
        const [body, idea] = pick(LINES, ci * 3 + k);
        const id = await postAs(q, c.id, m.id, body, idea, k === 2 ? first : null, 'visible', null, at);
        if (!first) first = id;
        posts++;
      }
      if (ci === 1) { await postAs(q, c.id, mem[4].id, 'BUY FOLLOWERS NOW, crypto giveaway, whatsapp me', false, null, 'held', 'spam', at); posts++; }
    }
    if (stage === 'reflect') {
      if ((await q(`SELECT count(*)::int n FROM cx_votes WHERE circle_id=$1`, [c.id]))[0].n) continue;
      const active = await q(`SELECT id FROM cx_members WHERE circle_id=$1 AND status='member' AND posts>0 ORDER BY id`, [c.id]);
      if (active.length < 2) continue;
      // Yes / No only on the bubble's own new ideas (and a carried one); ideas handed in to rank get 1st, 2nd, 3rd.
      const ideas = await q(`SELECT id, body, member_id, placed, carry_of, card_id FROM cx_posts WHERE circle_id=$1 AND is_idea AND status='visible' AND (placed IS NULL OR placed NOT IN ('rising','open')) ORDER BY id`, [c.id]);
      const toRank = await q(`SELECT id FROM cx_posts WHERE circle_id=$1 AND is_idea AND status='visible' AND placed IN ('rising','open') ORDER BY id`, [c.id]);
      for (const [k, m] of active.entries()) for (let j = 0; j < Math.min(3, toRank.length); j++)
        await q(`INSERT INTO cx_ranks(circle_id,member_id,post_id,rank) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING`, [c.id, m.id, toRank[(k + j) % toRank.length].id, j + 1]);
      const strongest = ideas.map(i => i.body.split('.')[0] + '.').join('\n') || 'We kept coming back to dignity: food that arrives without shame.';
      await q(`UPDATE cx_circles SET reflection_strongest=$2, reflection_differ=$3, reflection_open=$4, reflection_version=reflection_version+1, reflection_status='draft' WHERE id=$1`,
        [c.id, strongest, ci % 2 ? 'Whether a meal a day is a floor or a goal. Two of us worry it lets the world feel finished too soon.' : 'How much to rely on governments, and how much on neighbours.', ci % 3 ? 'Who gives the assurance in places at war?' : 'How do farmers get a fair price inside any promise?']);
      reflections++;
      if (ideas.length) {
        // No self-vote (4 Dec 2026): every member except the author says Yes or No.
        // First idea: all four others say Yes (forwarded). Second: two Yes, two No (carried). Others: one Yes (kept).
        const voters = await q(`SELECT id FROM cx_members WHERE circle_id=$1 AND status='member' ORDER BY id`, [c.id]);
        for (const [x, idea] of ideas.entries()) {
          const own = !idea.placed && !idea.carry_of;
          const others = voters.filter(m => !(own && m.id === idea.member_id));
          const nYes = x === 0 ? others.length : x === 1 ? 2 : 1;
          for (const [k, m] of others.entries()) {
            if (k < nYes) { await q(`INSERT INTO cx_votes(circle_id,member_id,post_id) VALUES($1,$2,$3) ON CONFLICT (circle_id, member_id, post_id) DO NOTHING`, [c.id, m.id, idea.id]); votes++; }
            else await q(`INSERT INTO cx_objections(card_id,post_id,circle_id,member_id,week_no,reason) VALUES($1,$2,$3,$4,(SELECT week_no FROM cx_circles WHERE id=$3),'') ON CONFLICT (post_id, member_id) DO NOTHING`, [idea.card_id || null, idea.id, c.id, m.id]);
          }
        }
      }
      for (const m of active.slice(0, Math.floor(active.length / 2) + 1)) await q(`UPDATE cx_members SET agreed=TRUE WHERE id=$1`, [m.id]);
    }
    if (stage === 'report' && ci === 2) {
      // Two members report the same person, which pauses that person until an admin decides.
      const target = mem[0];
      const p = await q(`SELECT id FROM cx_posts WHERE member_id=$1 ORDER BY id LIMIT 1`, [target.id]);
      for (const r of mem.slice(1, 3)) await q(`INSERT INTO cx_reports(circle_id,post_id,reporter_id,reported_id,reason) VALUES($1,$2,$3,$4,'Felt dismissive (simulated)') ON CONFLICT DO NOTHING`, [c.id, p[0]?.id || null, r.id, target.id]);
      await q(`UPDATE cx_members SET status='suspended' WHERE id=$1`, [target.id]);
      await q(`UPDATE cx_posts SET status='held', screen_reason='reported' WHERE member_id=$1`, [target.id]);
    }
  }
  return { stage, circles: circles.length, posts, reflections, votes };
}
export async function resetTestData(q) {
  for (const t of ['cx_ideas', 'cx_records', 'cx_stamps', 'cx_ranks', 'cx_votes', 'cx_reports', 'cx_posts', 'cx_members', 'cx_themes', 'cx_circles', 'cx_weeks', 'cx_mail', 'cx_events', 'cx_blocks']) await q(`DELETE FROM ${t}`);
  await q(`DELETE FROM cx_people`);
  return { ok: true, reset: true };
}

/** Test tool only (preview / tests): the same converse + reflect simulation as simulate(), done in a few set-based
 *  statements so thousands of simulated people can be prepared inside one request for timing runs (22 Nov 2026). */
export async function simulateBulk(q, { stage = 'converse', now = new Date() } = {}) {
  const at = now.toISOString();
  if (stage === 'converse') {
    const r = await q(`WITH c AS (SELECT id, (row_number() OVER (ORDER BY id) - 1)::int ci, count(*) OVER ()::int nc FROM cx_circles x
        WHERE status='open' AND NOT EXISTS (SELECT 1 FROM cx_posts p WHERE p.circle_id=x.id AND p.placed IS NULL)),
      m AS (SELECT m.id mid, m.circle_id, c.ci, c.nc, (row_number() OVER (PARTITION BY m.circle_id ORDER BY m.id) - 1)::int k
        FROM cx_members m JOIN c ON c.id=m.circle_id WHERE m.status='member')
      INSERT INTO cx_posts(circle_id,member_id,body,is_idea,status,created_at)
      SELECT circle_id, mid, CASE WHEN ci=nc-1 THEN 'Hello everyone, looking forward to this week.' ELSE ($2::text[])[((ci*3+k) % $4) + 1] END,
             CASE WHEN ci=nc-1 THEN FALSE ELSE ($3::boolean[])[((ci*3+k) % $4) + 1] END, 'visible', $1::timestamptz
      FROM m WHERE k < CASE WHEN ci=nc-1 THEN 1 ELSE 3 + (ci % 3) END RETURNING member_id`, [at, LINES.map(l => l[0]), LINES.map(l => l[1]), LINES.length]);
    await q(`UPDATE cx_members m SET posts=m.posts+v.n, last_seen=$2 FROM (SELECT x AS id, count(*)::int n FROM unnest($1::int[]) x GROUP BY x) v WHERE m.id=v.id`, [r.map(x => x.member_id), at]);
    return { stage, posts: r.length, bulk: true };
  }
  if (stage === 'reflect') {
    const todo = (await q(`SELECT c.id, (row_number() OVER (ORDER BY c.id) - 1)::int ci FROM cx_circles c WHERE c.status='open'
      AND NOT EXISTS (SELECT 1 FROM cx_votes v WHERE v.circle_id=c.id)
      AND (SELECT count(*) FROM cx_members m WHERE m.circle_id=c.id AND m.status='member' AND m.posts>0) >= 2`));
    if (!todo.length) return { stage, reflections: 0, votes: 0, bulk: true };
    const ids = todo.map(t => t.id), ci = todo.map(t => t.ci);
    await q(`UPDATE cx_circles c SET reflection_strongest=COALESCE((SELECT string_agg(split_part(p.body, '.', 1) || '.', E'\\n' ORDER BY p.id) FROM cx_posts p WHERE p.circle_id=c.id AND p.is_idea AND p.status='visible'), 'We kept coming back to dignity: food that arrives without shame.'),
      reflection_differ=CASE WHEN v.ci % 2 = 1 THEN 'Whether a meal a day is a floor or a goal. Two of us worry it lets the world feel finished too soon.' ELSE 'How much to rely on governments, and how much on neighbours.' END,
      reflection_open=CASE WHEN v.ci % 3 > 0 THEN 'Who gives the assurance in places at war?' ELSE 'How to keep local food cultures at the centre.' END,
      reflection_version=reflection_version+1, reflection_status='draft'
      FROM unnest($1::int[], $2::int[]) AS v(id, ci) WHERE c.id=v.id`, [ids, ci]);
    // No self-vote (4 Dec 2026), the same pattern as simulate(): every member except the author says Yes or No;
    // first idea all Yes, second idea two Yes, later ideas one Yes, the rest No.
    const VOTES = `WITH i AS (SELECT id post_id, circle_id, card_id, CASE WHEN placed IS NULL AND carry_of IS NULL THEN member_id END author,
          (row_number() OVER (PARTITION BY circle_id ORDER BY id))::int x
        FROM cx_posts WHERE circle_id = ANY($1::int[]) AND is_idea AND status='visible' AND (placed IS NULL OR placed NOT IN ('rising','open'))),
      v AS (SELECT i.post_id, i.circle_id, i.card_id, i.x, m.id mid, (row_number() OVER (PARTITION BY i.post_id ORDER BY m.id))::int k, count(*) OVER (PARTITION BY i.post_id)::int n
        FROM i JOIN cx_members m ON m.circle_id=i.circle_id AND m.status='member' AND m.id IS DISTINCT FROM i.author),
      d AS (SELECT *, k <= CASE WHEN x=1 THEN n WHEN x=2 THEN 2 ELSE 1 END AS yes FROM v)`;
    const v = await q(VOTES + ` INSERT INTO cx_votes(circle_id,member_id,post_id) SELECT circle_id, mid, post_id FROM d WHERE yes ON CONFLICT (circle_id, member_id, post_id) DO NOTHING RETURNING post_id`, [ids]);
    await q(VOTES + ` INSERT INTO cx_objections(card_id,post_id,circle_id,member_id,week_no,reason) SELECT d.card_id, d.post_id, d.circle_id, d.mid, c.week_no, '' FROM d JOIN cx_circles c ON c.id=d.circle_id WHERE NOT d.yes ON CONFLICT (post_id, member_id) DO NOTHING`, [ids]);
    await q(`WITH a AS (SELECT m.id mid, m.circle_id, (row_number() OVER (PARTITION BY m.circle_id ORDER BY m.id) - 1)::int k
        FROM cx_members m WHERE m.circle_id = ANY($1::int[]) AND m.status='member' AND m.posts>0),
      r AS (SELECT circle_id, array_agg(id ORDER BY id) ids FROM cx_posts WHERE circle_id = ANY($1::int[]) AND is_idea AND status='visible' AND placed IN ('rising','open') GROUP BY circle_id)
      INSERT INTO cx_ranks(circle_id,member_id,post_id,rank)
      SELECT a.circle_id, a.mid, r.ids[((a.k + g.j - 1) % array_length(r.ids, 1)) + 1], g.j FROM a JOIN r USING (circle_id) CROSS JOIN generate_series(1, 3) g(j)
      WHERE g.j <= array_length(r.ids, 1) ON CONFLICT DO NOTHING`, [ids]);
    await q(`UPDATE cx_members m SET agreed=TRUE FROM (SELECT id, (row_number() OVER (PARTITION BY circle_id ORDER BY id) - 1)::int k, count(*) OVER (PARTITION BY circle_id)::int na
      FROM cx_members WHERE circle_id = ANY($1::int[]) AND status='member' AND posts>0) a WHERE m.id=a.id AND a.k < floor(a.na / 2) + 1`, [ids]);
    return { stage, reflections: ids.length, votes: v.length, bulk: true };
  }
  return simulate(q, { stage, now });
}
