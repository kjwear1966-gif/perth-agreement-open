import {db} from '../core.js';
import {aiSchema} from '../circles/practice-ai.js';
import {topFivePublic} from '../circles/practice-living.js';

// Same public origins already allowed for /api/public on Circle.
const CORS = /^https:\/\/((www\.)?theperthagreement\.com|the-perth-agreement[a-z0-9-]*\.vercel\.app|tpa-home-preview\.vercel\.app)$/;

function cors(req, res) {
  const origin = req.headers?.origin || req.headers?.Origin || '';
  // Always vary on Origin so a no-Origin CDN hit is never served to a browser.
  res.setHeader('Vary', 'Origin');
  if (CORS.test(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  }
}

export default async function h(req, res) {
  try {
    const method = (req.method || 'GET').toUpperCase();
    cors(req, res);
    if (method === 'OPTIONS') {
      res.statusCode = 204;
      return res.end();
    }
    if (method !== 'GET' && method !== 'HEAD') {
      res.statusCode = 405;
      res.setHeader('Allow', 'GET, HEAD, OPTIONS');
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      return res.end(JSON.stringify({error: 'Method not allowed'}));
    }
    const q = await db();
    await aiSchema(q);
    const data = await topFivePublic(q);
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.statusCode = 200;
    res.end(method === 'HEAD' ? '' : JSON.stringify(data));
  } catch (err) {
    console.error(err);
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({error: 'Server error'}));
  }
}
