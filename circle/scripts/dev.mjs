import http from 'http';import fs from 'fs';import path from 'path';
const types={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.svg':'image/svg+xml'};
http.createServer(async(req,res)=>{const u=new URL(req.url,'http://x');
 if(u.pathname.startsWith('/api/')){const m=await import('../api/'+path.basename(u.pathname)+'.js');return m.default(req,res);}
 let f='public'+(u.pathname==='/'?'/index.html':u.pathname==='/admin'?'/admin.html':['/bigger-picture','/how-we-invite','/outreach'].includes(u.pathname)?u.pathname+'.html':u.pathname);if(!fs.existsSync(f)){res.statusCode=404;return res.end('nf');}
 res.setHeader('Content-Type',types[path.extname(f)]||'application/octet-stream');res.end(fs.readFileSync(f));}).listen(3000,()=>console.log('dev on 3000'));
