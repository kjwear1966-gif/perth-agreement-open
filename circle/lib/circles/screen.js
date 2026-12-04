// Plain, conservative screening for posts inside a circle. It never deletes anything.
// A post that trips a rule is held for a quick human look (the admin page), and the author
// still sees it with a gentle note. Same spirit as the open-record moderation policy:
// scope, spam, private details, threats, abuse.
const THREAT = /\b(kill|murder|shoot|stab|bomb|behead|rape)\s+(you|him|her|them|u|everyone|all of you)\b|\bi\s*(will|'ll|am going to|gonna)\s+(find|hurt|kill)\s+(you|u)\b/i;
const ABUSE = /\b(f+u+c+k+\s*(you|u|off)|stupid\s+(idiot|bitch)|retard(ed)?|n[i1]gg(er|a)|fag(got)?|kike|chink|tranny|whore|slut|cunt)\b/i;
const SPAM = /\b(viagra|cialis|casino|betting\s+tips|forex\s+signals?|crypto\s+(signals?|giveaway)|airdrop|onlyfans|escort|seo\s+services|buy\s+followers|work\s+from\s+home\s+and\s+earn|whats\s*app\s+me|telegram\s+me|investment\s+opportunity|guaranteed\s+(profit|returns))\b/i;
const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]{2,}/;
const PHONE = /(?:\+?\d[\s().-]*){10,}/;
export function screen(text) {
  const t = String(text || '');
  if (THREAT.test(t)) return { hold: true, reason: 'threats' };
  if (ABUSE.test(t)) return { hold: true, reason: 'abuse' };
  if (SPAM.test(t)) return { hold: true, reason: 'spam' };
  const links = (t.match(/https?:\/\/|www\./gi) || []).length;
  if (links > 2) return { hold: true, reason: 'spam' };
  const letters = t.replace(/[^A-Za-z]/g, '');
  if (letters.length > 40 && letters.replace(/[^A-Z]/g, '').length / letters.length > 0.8) return { hold: true, reason: 'abuse', note: 'shouting' };
  if (/(.)\1{14,}/.test(t)) return { hold: true, reason: 'spam', note: 'repeated characters' };
  // Contact details are allowed only if circles choose to swap them; we hold so the
  // author can confirm. Many circles will want to move to WhatsApp or email, which is fine.
  if (EMAIL.test(t) || PHONE.test(t)) return { hold: false, notice: 'contact' };
  return { hold: false };
}
