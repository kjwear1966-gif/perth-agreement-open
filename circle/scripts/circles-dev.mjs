// Local preview of Circles: node scripts/circles-dev.mjs (uses PGlite unless DATABASE_URL is set).
import http from 'http'; import fs from 'fs'; import path from 'path';
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2', '.png': 'image/png' };
const { handle } = await import('../lib/circles/api.js');
const admin = (await import('../api/admin.js')).default;
http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/circles' || u.pathname.startsWith('/circles/')) {
    const p = u.pathname.replace(/^\/circles\/?/, '');
    u.searchParams.set('path', p); req.url = '/api/circles?' + u.searchParams.toString();
    return handle(req, res);
  }
  if (u.pathname === '/api/admin') return admin(req, res);
  const f = path.join('public', u.pathname);
  if (!f.startsWith('public') || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.statusCode = 404; return res.end('nf'); }
  res.setHeader('Content-Type', types[path.extname(f)] || 'application/octet-stream'); res.end(fs.readFileSync(f));
}).listen(process.env.PORT || 3100, () => console.log('circles dev on', process.env.PORT || 3100));
