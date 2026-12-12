#!/usr/bin/env node
// Mide el TTFB del Home contra un servidor ya levantado (local o deploy).
// Uso:
//   node scripts/measure-home-ttfb.mjs [url] [runs]
//   node scripts/measure-home-ttfb.mjs http://localhost:3000/es 10
//
// TTFB = tiempo hasta recibir los headers de respuesta (fetch resuelve ahí).
// No inventa números: imprime las muestras crudas para pegarlas en el PR.

const url = process.argv[2] ?? 'http://localhost:3000/es';
const runs = Number(process.argv[3] ?? 10);

if (!Number.isFinite(runs) || runs < 1) {
  console.error('runs debe ser un entero >= 1');
  process.exit(1);
}

const samples = [];

for (let i = 0; i < runs; i++) {
  const started = performance.now();
  let response;
  try {
    response = await fetch(url, {
      redirect: 'manual',
      headers: { 'cache-control': 'no-cache' },
    });
  } catch (err) {
    console.error(`[${i + 1}/${runs}] error de red: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
  const ttfb = performance.now() - started;
  await response.arrayBuffer();
  samples.push(ttfb);
  console.log(`[${i + 1}/${runs}] status=${response.status} ttfb=${ttfb.toFixed(1)}ms`);
}

const sorted = [...samples].sort((a, b) => a - b);
const avg = samples.reduce((sum, v) => sum + v, 0) / samples.length;
const p50 = sorted[Math.floor(sorted.length * 0.5)];
const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];

console.log('');
console.log(`url:  ${url}`);
console.log(`runs: ${runs}`);
console.log(`ttfb min/avg/p50/p95/max: ${sorted[0].toFixed(1)} / ${avg.toFixed(1)} / ${p50.toFixed(1)} / ${p95.toFixed(1)} / ${sorted[sorted.length - 1].toFixed(1)} ms`);
