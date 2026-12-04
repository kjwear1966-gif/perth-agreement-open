import {geoEquirectangular,geoPath} from 'd3-geo';import {feature} from 'topojson-client';import fs from 'fs';
const w=JSON.parse(fs.readFileSync('node_modules/world-atlas/countries-110m.json'));
const land=feature(w,w.objects.land);const p=geoEquirectangular().scale(1000/(2*Math.PI)).translate([500,250]).precision(0.5);
const d=geoPath(p)(land).replace(/(\.\d)\d+/g,'$1');
fs.writeFileSync('public/land.svg',`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 16.667 1000 394.444"><path d="${d}" fill="#c3d4cd" stroke="#a9bfb6" stroke-width=".6"/></svg>`);
