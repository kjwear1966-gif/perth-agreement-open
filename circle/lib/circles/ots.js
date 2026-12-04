// Minimal OpenTimestamps support: build a detached .ots proof for one SHA-256 digest,
// submit it to public calendars, and later upgrade it to a Bitcoin attestation.
// Only a 32-byte fingerprint ever leaves this server. No names, no emails, no wallets, no fees.
import crypto from 'node:crypto';

export const CALENDARS = ['https://a.pool.opentimestamps.org', 'https://b.pool.opentimestamps.org', 'https://a.pool.eternitywall.com'];
const MAGIC = Buffer.from('004f70656e54696d657374616d7073000050726f6f6600bf89e2e884e89294', 'hex');
const PENDING = '83dfe30d2ef90c8e', BITCOIN = '0588960d73d71901';
const UNARY = { 0x02: 'sha1', 0x03: 'ripemd160', 0x08: 'sha256' };
const BINARY = { 0xf0: 'append', 0xf1: 'prepend' };

class R { constructor(b) { this.b = b; this.i = 0; }
  byte() { if (this.i >= this.b.length) throw new Error('ots: truncated'); return this.b[this.i++]; }
  bytes(n) { if (this.i + n > this.b.length) throw new Error('ots: truncated'); const s = this.b.subarray(this.i, this.i + n); this.i += n; return Buffer.from(s); }
  varuint() { let v = 0, s = 0, c; do { c = this.byte(); v += (c & 0x7f) * 2 ** s; s += 7; } while (c & 0x80); return v; }
  varbytes() { return this.bytes(this.varuint()); } }
const varuint = n => { const o = []; do { let c = n % 128; n = Math.floor(n / 128); if (n) c |= 0x80; o.push(c); } while (n); return Buffer.from(o); };
const varbytes = b => Buffer.concat([varuint(b.length), b]);

function applyOp(tag, arg, msg) {
  if (tag === 0xf0) return Buffer.concat([msg, arg]);
  if (tag === 0xf1) return Buffer.concat([arg, msg]);
  if (UNARY[tag]) return crypto.createHash(UNARY[tag]).update(msg).digest();
  throw new Error('ots: unsupported op 0x' + tag.toString(16));
}
/** A timestamp node: attestations made about msg, and ops leading to further nodes. */
export function parseNode(r, msg, depth = 0) {
  if (depth > 256) throw new Error('ots: too deep');
  const node = { msg, att: [], ops: [] };
  const item = tag => {
    if (tag === 0x00) { const t = r.bytes(8).toString('hex'); node.att.push({ tag: t, payload: r.varbytes() }); return; }
    const arg = BINARY[tag] ? r.varbytes() : null;
    node.ops.push({ tag, arg, child: parseNode(r, applyOp(tag, arg, msg), depth + 1) });
  };
  let tag = r.byte();
  while (tag === 0xff) { item(r.byte()); tag = r.byte(); }
  item(tag);
  return node;
}
export function serializeNode(n) {
  const items = [...n.att.map(a => Buffer.concat([Buffer.from([0]), Buffer.from(a.tag, 'hex'), varbytes(a.payload)])),
    ...n.ops.map(o => Buffer.concat([Buffer.from([o.tag]), o.arg ? varbytes(o.arg) : Buffer.alloc(0), serializeNode(o.child)]))];
  if (!items.length) throw new Error('ots: empty node');
  return Buffer.concat(items.map((b, i) => i < items.length - 1 ? Buffer.concat([Buffer.from([0xff]), b]) : b));
}
export function parseFile(buf) {
  const r = new R(buf);
  if (!r.bytes(MAGIC.length).equals(MAGIC)) throw new Error('ots: not a timestamp file');
  if (r.varuint() !== 1) throw new Error('ots: unknown version');
  if (r.byte() !== 0x08) throw new Error('ots: only sha256 files');
  const digest = r.bytes(32);
  return { digest, root: parseNode(r, digest) };
}
export const serializeFile = ({ digest, root }) => Buffer.concat([MAGIC, varuint(1), Buffer.from([0x08]), digest, serializeNode(root)]);
function walk(n, f) { f(n); for (const o of n.ops) walk(o.child, f); }
export function summary(file) {
  const s = { pending: [], bitcoin: [] };
  walk(file.root, n => { for (const a of n.att) {
    if (a.tag === PENDING) s.pending.push(new R(a.payload).varbytes().toString());
    if (a.tag === BITCOIN) s.bitcoin.push(new R(a.payload).varuint());
  } });
  return s;
}

/** Submit a digest to the calendars. Returns the .ots bytes (pending until Bitcoin confirms, usually a few hours). */
export async function stamp(digest, { fetchImpl = fetch, calendars = CALENDARS, nonce = crypto.randomBytes(16) } = {}) {
  if (!Buffer.isBuffer(digest) || digest.length !== 32) throw new Error('ots: digest must be 32 bytes');
  const inner = crypto.createHash('sha256').update(Buffer.concat([digest, nonce])).digest();
  const node = { msg: inner, att: [], ops: [] };
  const errors = [];
  for (const c of calendars) {
    try {
      const r = await fetchImpl(c + '/digest', { method: 'POST', headers: { Accept: 'application/vnd.opentimestamps.v1', 'User-Agent': 'the-perth-agreement-circles' }, body: inner, signal: AbortSignal.timeout(15000) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const sub = parseNode(new R(Buffer.from(await r.arrayBuffer())), inner);
      node.att.push(...sub.att); node.ops.push(...sub.ops);
    } catch (e) { errors.push(`${c}: ${e.message}`); }
  }
  if (!node.att.length && !node.ops.length) throw new Error('ots: no calendar answered (' + errors.join('; ') + ')');
  const root = { msg: digest, att: [], ops: [{ tag: 0xf0, arg: nonce, child: { msg: Buffer.concat([digest, nonce]), att: [], ops: [{ tag: 0x08, arg: null, child: node }] } }] };
  return { ots: serializeFile({ digest, root }), errors };
}

/** Ask each calendar whether a pending attestation has reached Bitcoin. Returns the upgraded bytes and summary. */
export async function upgrade(otsBytes, { fetchImpl = fetch } = {}) {
  const file = parseFile(Buffer.from(otsBytes));
  let changed = false;
  const todo = [];
  walk(file.root, n => { for (const a of n.att) if (a.tag === PENDING) todo.push([n, new R(a.payload).varbytes().toString()]); });
  for (const [n, uri] of todo) {
    if (!/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(uri)) continue; // only plain https calendar origins
    try {
      const r = await fetchImpl(`${uri}/timestamp/${n.msg.toString('hex')}`, { headers: { Accept: 'application/vnd.opentimestamps.v1' }, signal: AbortSignal.timeout(15000) });
      if (!r.ok) continue;
      const sub = parseNode(new R(Buffer.from(await r.arrayBuffer())), n.msg);
      const s = summary({ root: sub });
      if (!s.bitcoin.length) continue;
      n.ops.push(...sub.ops); n.att.push(...sub.att.filter(a => a.tag !== PENDING)); changed = true;
    } catch { /* try again on the next daily run */ }
  }
  return { ots: changed ? serializeFile(file) : Buffer.from(otsBytes), changed, ...summary(file) };
}
