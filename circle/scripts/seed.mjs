// Seeds universities from data/universities.json. New passcodes are written ONLY to ../private/passcodes.csv
import fs from 'fs';import {db,hashPasscode,newPasscode} from '../lib/core.js';
const priv='../private/passcodes.csv';const unis=JSON.parse(fs.readFileSync('data/universities.json'));
const existing=fs.existsSync(priv)?Object.fromEntries(fs.readFileSync(priv,'utf8').trim().split('\n').slice(1).map(l=>l.split(',')).map(a=>[a[0],a[a.length-1]])):{};
const q=await db();const out=['slug,university,body,country,passcode'];
for(const u of unis){const pc=existing[u.slug]||newPasscode(u.word);
  await q(`INSERT INTO universities(slug,name,body,country,lat,lon,passcode_hash) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(slug) DO UPDATE SET name=EXCLUDED.name,body=EXCLUDED.body,country=EXCLUDED.country,lat=EXCLUDED.lat,lon=EXCLUDED.lon,passcode_hash=EXCLUDED.passcode_hash`,[u.slug,u.name,u.body,u.country,u.lat,u.lon,hashPasscode(pc)]);
  out.push([u.slug,`"${u.name}"`,`"${u.body}"`,`"${u.country}"`,pc].join(','));}
fs.writeFileSync(priv,out.join('\n')+'\n',{mode:0o600});fs.chmodSync(priv,0o600);console.log('Seeded',unis.length,'universities (passcodes saved privately)');process.exit(0);
