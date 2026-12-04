// Groups a week's reflections into a handful of draft themes for a person to review.
// Nothing here publishes anything: every theme starts as 'draft' and waits in the admin queue.
// Default is a simple keyword grouping that costs nothing. Set CIRCLES_AI=gateway to ask a
// model through the Vercel AI Gateway for better titles and summaries (small cost per week).
const STOP = new Set(`a about above after again against all also am an and any are as at be because been before being below between both but by can
could did do does doing down during each every few for from further get had has have having he her here hers him his how i if in into is it its
itself just let like make many may me more most much must my no nor not now of off on once only or other our ours out over own people person
same she should so some such than that the their them then there these they this those through to too under until up very was we were what when
where which while who whom why will with would you your yours idea ideas think thought one meal meals every day nutritious food world everyone
need needs could would really maybe perhaps agree disagree circle week question answer answers yet born child children earth assured least`.split(/\s+/));
const words = t => String(t || '').toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, ' ').split(/\s+/).filter(w => w.length > 3 && !STOP.has(w));
const stem = w => w.replace(/(ing|ers|ies|es|s|ed|ly)$/, '');
export function clusterReflections(items, max = 8) {
  const df = new Map(), orig = new Map(), docs = items.map(it => {
    const ws = words(`${it.strongest} ${it.differ} ${it.open} ${it.ideas || ''}`);
    for (const w of ws) { const k = stem(w), m = orig.get(k) || new Map(); m.set(w, (m.get(w) || 0) + 1); orig.set(k, m); }
    const set = new Set(ws.map(stem));
    for (const w of set) df.set(w, (df.get(w) || 0) + 1);
    return { ...it, set };
  });
  const groups = [];
  const used = new Set();
  const ranked = [...df.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]);
  for (const [w] of ranked) {
    if (groups.length >= max) break;
    const members = docs.filter(d => d.set.has(w) && !used.has(d.id));
    if (members.length < 2) continue;
    members.forEach(d => used.add(d.id));
    const co = new Map();
    for (const d of members) for (const x of d.set) if (x !== w) co.set(x, (co.get(x) || 0) + 1);
    const also = [...co.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([x]) => x);
    groups.push({ key: w, also, ids: members.map(d => d.id) });
  }
  // Show real words, not stems: the most common original form of each stem.
  const word = k => [...(orig.get(k) || new Map([[k, 1]])).entries()].sort((a, b) => b[1] - a[1])[0][0];
  for (const g of groups) { g.key = word(g.key); g.also = g.also.map(word); }
  const rest = docs.filter(d => !used.has(d.id)).map(d => d.id);
  if (rest.length) groups.push({ key: null, also: [], ids: rest });
  return groups;
}
async function aiThemes(items) {
  const token = process.env.AI_GATEWAY_API_KEY || process.env.VERCEL_OIDC_TOKEN;
  if (!token) return null;
  // At most 150 reflections (evenly spaced) and a 60-second limit, so a busy week cannot stall the weekly tick (22 Nov 2026).
  if (items.length > 150) { const step = items.length / 150; items = Array.from({ length: 150 }, (_, i) => items[Math.floor(i * step)]); }
  const prompt = `These are short reflections written by small bubbles of people, each answering: "Should every person on Earth, and every child yet to be born, be assured at least one nutritious meal every day?". Group them into at most 8 themes. Reply only with JSON: [{"title":"...","summary":"two plain sentences, warm, no jargon","ids":[...]}].\n\n` +
    items.map(i => `#${i.id}: ${i.strongest} | Differ: ${i.differ} | Open: ${i.open}`.slice(0, 1200)).join('\n');
  let r;
  try { r = await fetch('https://ai-gateway.vercel.sh/v1/chat/completions', {
    signal: AbortSignal.timeout(60000), method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: JSON.stringify({ model: process.env.CIRCLES_AI_MODEL || 'openai/gpt-4.1-mini', messages: [{ role: 'user', content: prompt }], temperature: 0.2 })
  }); } catch { return null; }
  if (!r.ok) return null;
  let j; try { j = await r.json(); } catch { return null; }
  const m = String(j.choices?.[0]?.message?.content || '').match(/\[[\s\S]*\]/);
  return m ? JSON.parse(m[0]) : null;
}
export async function proposeThemes(q, week) {
  const rows = await q(`SELECT c.id, c.reflection_strongest strongest, c.reflection_differ differ, c.reflection_open open,
      (SELECT string_agg(p.body, ' ') FROM cx_posts p WHERE p.circle_id=c.id AND p.is_idea AND p.status='visible') ideas
    FROM cx_circles c WHERE c.week_no=$1 AND c.reflection_status IN ('submitted','published')`, [week]);
  if (!rows.length) return { week, themes: 0 };
  await q(`DELETE FROM cx_themes WHERE week_no=$1 AND status='draft'`, [week]);
  let made = 0;
  if (process.env.CIRCLES_AI === 'gateway') {
    try {
      const ai = await aiThemes(rows);
      if (ai && ai.length) {
        for (const t of ai.slice(0, 8)) {
          await q(`INSERT INTO cx_themes(week_no,title,summary,circle_ids,source) VALUES($1,$2,$3,$4,'ai')`, [week, String(t.title).slice(0, 120), String(t.summary || '').slice(0, 600), (t.ids || []).map(Number).filter(Boolean)]);
          made++;
        }
        return { week, themes: made, source: 'ai' };
      }
    } catch { /* fall back to keywords */ }
  }
  for (const g of clusterReflections(rows)) {
    const title = g.key ? `${g.key[0].toUpperCase()}${g.key.slice(1)}${g.also.length ? ', ' + g.also.join(', ') : ''}` : 'Other threads';
    const summary = g.key ? `${g.ids.length} circles touched on ${g.key}${g.also.length ? ' alongside ' + g.also.join(', ') : ''}. Draft grouping, please rename and summarise before approving.` : `${g.ids.length} reflections that did not group with others. They are kept, and may hold the most original thinking.`;
    await q(`INSERT INTO cx_themes(week_no,title,summary,circle_ids,source) VALUES($1,$2,$3,$4,'heuristic')`, [week, title, summary, g.ids]);
    made++;
  }
  return { week, themes: made, source: 'heuristic' };
}
