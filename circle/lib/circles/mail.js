import { mask } from './guard.js';
// All Circles mail goes out from the invitations address with replies to contact@.
// In preview, CIRCLES_EMAIL_ALLOWLIST limits real sending to listed addresses; everything else
// is recorded as "suppressed" so the full flow can be tested without writing to anyone.
const FROM = 'The Perth Agreement <invitations@mail.theperthagreement.com>';
const REPLY_TO = 'contact@theperthagreement.com';
export function mailAllowed(to) {
  const list = (process.env.CIRCLES_EMAIL_ALLOWLIST || '').toLowerCase().split(/[,\s]+/).filter(Boolean);
  if (process.env.VERCEL_ENV === 'production' && !process.env.CIRCLES_EMAIL_ALLOWLIST) return true;
  return list.includes(String(to).toLowerCase());
}
export async function sendMail(q, { to, subject, text, html, kind, attachments }, fetchImpl = fetch) {
  const masked = mask(to);
  if (!mailAllowed(to) || !process.env.RESEND_API_KEY) {
    await q(`INSERT INTO cx_mail(to_masked,kind,status) VALUES($1,$2,'suppressed')`, [masked, kind]);
    return { ok: true, suppressed: true };
  }
  try {
    const r = await fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'content-type': 'application/json' },
      body: JSON.stringify({ from: FROM, to: [to], reply_to: REPLY_TO, subject, text, html, ...(attachments ? { attachments } : {}) })
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(String(j.message || r.status).slice(0, 200));
    await q(`INSERT INTO cx_mail(to_masked,kind,status,provider_id) VALUES($1,$2,'sent',$3)`, [masked, kind, j.id || null]);
    return { ok: true, id: j.id };
  } catch (e) {
    await q(`INSERT INTO cx_mail(to_masked,kind,status,error) VALUES($1,$2,'failed',$3)`, [masked, kind, String(e.message).slice(0, 200)]);
    return { ok: false, error: e.message };
  }
}
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
/** A calm, centred email. paras are plain strings; button is {href,label}. */
export function letter({ title, paras = [], button, foot, lang = 'en' }) {
  const text = [title, '', ...paras.flatMap(p => [p, '']), button ? `${button.label}: ${button.href}` : '', '', foot || '', '', 'The Perth Agreement · Perth, Western Australia · theperthagreement.com'].join('\n');
  const dir = lang === 'ar' ? 'rtl' : 'ltr';
  const html = `<!doctype html><html lang="${lang}" dir="${dir}"><body style="margin:0;background:#f7f3ea;padding:32px 12px;font-family:Georgia,serif;color:#14202b">
<div style="max-width:560px;margin:0 auto;background:#fffdf8;border:1px solid #e3d8c2;border-radius:6px;padding:36px 28px;text-align:center">
<div style="font-size:12px;letter-spacing:.22em;text-transform:uppercase;color:#b8892b;font-family:Arial,sans-serif">The Perth Agreement</div>
<h1 style="font-weight:500;font-size:26px;line-height:1.3;margin:14px 0 18px">${esc(title)}</h1>
${paras.map(p => `<p style="font-size:17px;line-height:1.6;margin:0 0 14px">${esc(p)}</p>`).join('')}
${button ? `<p style="margin:26px 0 8px"><a href="${esc(button.href)}" style="display:inline-block;background:#0e1d2b;color:#fff;text-decoration:none;font-family:Arial,sans-serif;font-weight:600;padding:14px 32px;border-radius:999px">${esc(button.label)}</a></p>` : ''}
${foot ? `<p style="font-size:13px;color:#6b737b;font-family:Arial,sans-serif;line-height:1.5;margin-top:22px">${esc(foot)}</p>` : ''}
</div><p style="text-align:center;font-size:12px;color:#8a8f94;font-family:Arial,sans-serif;margin-top:16px">The Perth Agreement · Perth, Western Australia</p></body></html>`;
  return { text, html };
}
/** Send many letters. Allowed addresses go through Resend's batch endpoint, 100 at a time. */
export async function sendMany(q, msgs, fetchImpl = fetch) {
  const allowed = [], suppressed = [];
  for (const m of msgs) (mailAllowed(m.to) && process.env.RESEND_API_KEY ? allowed : suppressed).push(m);
  if (suppressed.length) {
    await q(`INSERT INTO cx_mail(to_masked,kind,status) SELECT * FROM unnest($1::text[],$2::text[],$3::text[])`,
      [suppressed.map(m => mask(m.to)), suppressed.map(m => m.kind), suppressed.map(() => 'suppressed')]);
  }
  let sent = 0, failed = 0; const results = [];
  for (const m of suppressed) results.push({ to: m.to, ok: true, suppressed: true });
  // Resend's batch endpoint does not take attachments (the inline swan emblem), so those go one by one.
  for (const m of allowed.filter(m => m.attachments)) { const r = await sendMail(q, m, fetchImpl); results.push({ to: m.to, ...r }); if (r.ok) sent++; else failed++; }
  const plain = allowed.filter(m => !m.attachments);
  for (let i = 0; i < plain.length; i += 100) {
    const chunk = plain.slice(i, i + 100);
    try {
      const r = await fetchImpl('https://api.resend.com/emails/batch', {
        method: 'POST',
        headers: { authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'content-type': 'application/json' },
        body: JSON.stringify(chunk.map(m => ({ from: FROM, to: [m.to], reply_to: REPLY_TO, subject: m.subject, text: m.text, html: m.html })))
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(String(j.message || r.status).slice(0, 200));
      const ids = (j.data || []).map(x => x.id);
      await q(`INSERT INTO cx_mail(to_masked,kind,status,provider_id) SELECT a, b, 'sent', c FROM unnest($1::text[],$2::text[],$3::text[]) AS v(a,b,c)`,
        [chunk.map(m => mask(m.to)), chunk.map(m => m.kind), chunk.map((_, k) => ids[k] || null)]);
      sent += chunk.length; chunk.forEach((m, k) => results.push({ to: m.to, ok: true, id: ids[k] || null }));
    } catch (e) {
      await q(`INSERT INTO cx_mail(to_masked,kind,status,error) SELECT a, b, 'failed', $3 FROM unnest($1::text[],$2::text[]) AS v(a,b)`,
        [chunk.map(m => mask(m.to)), chunk.map(m => m.kind), String(e.message).slice(0, 200)]);
      failed += chunk.length; chunk.forEach(m => results.push({ to: m.to, ok: false, error: String(e.message).slice(0, 200) }));
    }
  }
  return { sent, suppressed: suppressed.length, failed, results };
}
