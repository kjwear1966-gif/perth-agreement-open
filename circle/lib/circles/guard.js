import crypto from 'node:crypto';
export const KINDS = ['individual', 'student', 'university', 'company', 'faith', 'nation', 'other'];
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
// A short list of throwaway-address services. Extend from the admin page notes if new ones appear.
const DISPOSABLE = new Set(`10minutemail.com 10minutemail.net 20minutemail.com 33mail.com anonbox.net burnermail.io byom.de
discard.email discardmail.com dispostable.com dropmail.me emailondeck.com emailtemp.org fakeinbox.com fakemail.net fakemailgenerator.com
getairmail.com getnada.com guerrillamail.biz guerrillamail.com guerrillamail.de guerrillamail.info guerrillamail.net guerrillamail.org
guerrillamailblock.com harakirimail.com inboxbear.com incognitomail.org jetable.org mail-temp.com mail.tm mailcatch.com maildrop.cc
mailinator.com mailinator.net mailinator2.com mailnesia.com mailpoof.com mailsac.com mailtemp.net mintemail.com moakt.com mohmal.com
mytemp.email mytrashmail.com nada.email nwytg.net oneoffemail.com sharklasers.com spam4.me spambox.us spamgourmet.com spamex.com
temp-mail.io temp-mail.org tempail.com tempmail.com tempmail.dev tempmail.net tempmailo.com tempr.email tmail.ws tmpmail.net tmpmail.org
throwawaymail.com trashmail.com trashmail.de trashmail.net trashmail.io wegwerfmail.de yopmail.com yopmail.fr yopmail.net
emailfake.com tempinbox.com tmails.net minuteinbox.com 1secmail.com 1secmail.net 1secmail.org esiix.com wwjmp.com xojxe.com
linshiyouxiang.net 24hourmail.com spambog.com trbvm.com cuvox.de armyspy.com dayrep.com einrot.com fleckens.hu gustr.com jourrapide.com
rhyta.com superrito.com teleworm.us`.split(/\s+/).filter(Boolean));
// Personal mail services. An address here can never speak "on behalf of" an organisation.
const FREEMAIL = new Set(`gmail.com googlemail.com outlook.com hotmail.com hotmail.co.uk live.com msn.com yahoo.com yahoo.co.uk yahoo.fr ymail.com
icloud.com me.com mac.com aol.com proton.me protonmail.com pm.me gmx.com gmx.de gmx.net web.de mail.com zoho.com yandex.com yandex.ru
mail.ru qq.com 163.com 126.com sina.com naver.com daum.net hanmail.net bigpond.com optusnet.com.au rediffmail.com fastmail.com tutanota.com
hey.com orange.fr free.fr laposte.net libero.it t-online.de uol.com.br bol.com.br terra.com.br`.split(/\s+/).filter(Boolean));
export const domainOf = e => String(e).split('@').pop().toLowerCase();
export function isDisposable(email) {
  const d = domainOf(email);
  return DISPOSABLE.has(d) || [...DISPOSABLE].some(x => d.endsWith('.' + x));
}
export const isFreemail = email => FREEMAIL.has(domainOf(email));
export function normEmail(e) {
  e = String(e || '').trim().toLowerCase().slice(0, 160);
  return EMAIL_RE.test(e) ? e : null;
}
const secret = () => { const s = process.env.SESSION_SECRET; if (!s) throw new Error('SESSION_SECRET missing'); return s; };
export const hashToken = t => crypto.createHmac('sha256', secret() + ':cx').update(String(t)).digest('hex');
export const hashEmail = e => crypto.createHmac('sha256', secret() + ':cxmail').update(String(e).toLowerCase()).digest('hex');
export const newToken = () => crypto.randomBytes(24).toString('base64url');
export const mask = e => { const [u, d] = String(e).split('@'); return (u || '').slice(0, 2) + '…@' + (d || ''); };
/** Cloudflare Turnstile. Off when no secret is configured (the page then shows no widget). */
export async function turnstileOk(token, ip, fetchImpl = fetch) {
  const sec = process.env.TURNSTILE_SECRET_KEY;
  if (!sec) return true;
  if (!token) return false;
  try {
    const r = await fetchImpl('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ secret: sec, response: String(token), remoteip: ip || '' })
    });
    const j = await r.json();
    return !!j.success;
  } catch { return false; }
}

/** Strict id check, shared by the real bubbles and the practice round: whole positive ASCII numbers that fit, else null. */
export const postId = v => { const s = String(v ?? '').trim(); if (!/^\d{1,10}$/.test(s)) return null; const n = Number(s); return n > 0 && n <= 2147483647 ? n : null; };
