import { B, genBody } from './core.mjs';
const bodies = Array.from({ length: 4000 }, (_, i) => genBody(11, i) + ' idea ' + i);
let t = Date.now(), n = 0;
for (let i = 0; i < 200; i++) for (let j = 0; j < 100; j++) { B.isNearDuplicate(bodies[i], bodies[(i + j + 1) % 4000]); n++; }
const per = (Date.now() - t) / n; // ms per pair
console.log('ms per isNearDuplicate pair', per.toFixed(5));
for (const N of [1000, 3000, 10000, 50000]) console.log('N ideas', N, 'worst-case weekly merge pass (N^2/2 pairs):', (per * N * N / 2 / 1000).toFixed(1), 's');
