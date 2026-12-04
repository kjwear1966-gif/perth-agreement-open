import map from '../lib/routes/map.js';import outreach from '../lib/routes/outreach.js';import heldback from '../lib/routes/heldback.js';
import moderationDay from '../lib/routes/moderation-day.js';
import ideasJson from '../lib/routes/ideas-json.js';import ideasPage from '../lib/routes/ideas-page.js';import file from '../lib/routes/file.js';import circle from '../lib/routes/circle.js';import practiceTop5 from '../lib/routes/practice-top5.js';
const R={map,outreach,heldback,'moderation-day':moderationDay,'ideas-json':ideasJson,'ideas-page':ideasPage,file,circle,'practice-top5':practiceTop5};
export default function h(req,res){const r=new URL(req.url,'http://x').searchParams.get('r');const f=R[r];if(!f){res.statusCode=404;return res.end('Not found');}return f(req,res);}
