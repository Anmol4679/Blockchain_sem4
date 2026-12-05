import path from 'node:path';
import { randomFillSync } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import {
  generateAESKey,
  encryptAES,
  decryptAES,
  sha256Hex,
} from '../frontend/src/utils/crypto.js';
import { summarize, writeCsv } from './_utils.mjs';

const SIZE_MB = 50;
const BYTE_LEN = Math.round(SIZE_MB * 1024 * 1024);
const WARMUP_RUNS = 3;
const MEASURED_RUNS = 30;

async function main() {
  const plainBuf = new Uint8Array(BYTE_LEN);
  const aesKey = await generateAESKey();

  for (let w = 0; w < WARMUP_RUNS; w++) {
    randomFillSync(plainBuf);
    const ct = await encryptAES(plainBuf, aesKey);
    await decryptAES(ct, aesKey);
  }

  const rawRows = [];
  const peakRssList = [];
  const cpuPctList = [];

  for (let r = 1; r <= MEASURED_RUNS; r++) {
    randomFillSync(plainBuf);

    let peakRss = process.memoryUsage().rss;
    let peakHeap = process.memoryUsage().heapUsed;
    const sampler = setInterval(() => {
      const m = process.memoryUsage();
      if (m.rss > peakRss) peakRss = m.rss;
      if (m.heapUsed > peakHeap) peakHeap = m.heapUsed;
    }, 10);

    const cpuBefore = process.cpuUsage();
    const t0 = performance.now();

    sha256Hex(plainBuf);
    const ct = await encryptAES(plainBuf, aesKey);
    await decryptAES(ct, aesKey);

    const wallMs = performance.now() - t0;
    const cpuDelta = process.cpuUsage(cpuBefore);
    clearInterval(sampler);

    const mAfter = process.memoryUsage();
    if (mAfter.rss > peakRss) peakRss = mAfter.rss;
    if (mAfter.heapUsed > peakHeap) peakHeap = mAfter.heapUsed;

    const cpuMs = (cpuDelta.user + cpuDelta.system) / 1000;
    const cpuPctSingleCore = (cpuMs / wallMs) * 100;
    const peakRssMb = peakRss / (1024 * 1024);
    const peakHeapMb = peakHeap / (1024 * 1024);

    peakRssList.push(peakRssMb);
    cpuPctList.push(cpuPctSingleCore);

    rawRows.push({
      workload: '50MB_hash_encrypt_decrypt',
      run_index: r,
      wall_ms: wallMs.toFixed(4),
      cpu_time_ms: cpuMs.toFixed(4),
      avg_cpu_pct: cpuPctSingleCore.toFixed(2),
      peak_rss_mb: peakRssMb.toFixed(2),
      peak_heap_mb: peakHeapMb.toFixed(2),
      note: 'Client Node.js process during 50 MB SHA-256 + AES-256-GCM encrypt/decrypt',
    });
  }

  const rssStats = summarize(peakRssList);
  const cpuStats = summarize(cpuPctList);
  console.log(
    `[resource] 50 MB workload: peak_rss max=${rssStats.max.toFixed(2)} MB (mean=${rssStats.mean.toFixed(2)} MB), avg_cpu=${cpuStats.mean.toFixed(1)}%`
  );

  writeCsv(
    path.join('results', 'raw', 'resource_usage_raw.csv'),
    ['workload', 'run_index', 'wall_ms', 'cpu_time_ms', 'avg_cpu_pct', 'peak_rss_mb', 'peak_heap_mb', 'note'],
    rawRows
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
