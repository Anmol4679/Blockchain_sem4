import path from 'node:path';
import { randomFillSync } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { summarize, writeCsv } from './_utils.mjs';

const IPFS_API_URL = process.env.VITE_IPFS_API_URL || 'http://127.0.0.1:5001/api/v0';
const SIZES_MB = [0.1, 1, 5, 10, 50];
const RUNS = 20;

async function probeKubo() {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), 2000);
  try {
    const res = await fetch(`${IPFS_API_URL}/version`, { method: 'POST', signal: controller.signal });
    clearTimeout(id);
    if (!res.ok) return { ok: false, reason: `HTTP ${res.status}` };
    const data = await res.json();
    return { ok: true, version: data.Version || 'unknown' };
  } catch (e) {
    clearTimeout(id);
    return { ok: false, reason: e.message || String(e) };
  }
}

async function main() {
  const probe = await probeKubo();
  if (!probe.ok) {
    console.log(`[ipfs] Kubo daemon not reachable at ${IPFS_API_URL} (${probe.reason}). Skipping ipfs_bench.`);
    process.exit(0);
  }

  console.log(`[ipfs] Connected to Kubo ${probe.version}. Running ${RUNS} runs per size...`);
  const rawRows = [];
  const summaryRows = [];

  for (const sizeMB of SIZES_MB) {
    const byteLen = Math.round(sizeMB * 1024 * 1024);
    const payload = new Uint8Array(byteLen);
    const addTimes = [];
    const catTimes = [];

    for (let r = 1; r <= RUNS; r++) {
      randomFillSync(payload);
      const formData = new FormData();
      formData.append('file', new Blob([payload]), `bench_${sizeMB}_${r}.bin`);

      const tAdd0 = performance.now();
      const addRes = await fetch(`${IPFS_API_URL}/add?pin=false`, { method: 'POST', body: formData });
      const addJson = await addRes.json();
      const dtAdd = performance.now() - tAdd0;
      const cid = addJson.Hash;
      addTimes.push(dtAdd);

      const tCat0 = performance.now();
      const catRes = await fetch(`${IPFS_API_URL}/cat?arg=${encodeURIComponent(cid)}`, { method: 'POST' });
      const catBuf = new Uint8Array(await catRes.arrayBuffer());
      const dtCat = performance.now() - tCat0;
      catTimes.push(dtCat);

      let equal = catBuf.length === payload.length;
      if (equal) {
        for (let i = 0; i < payload.length; i++) {
          if (catBuf[i] !== payload[i]) {
            equal = false;
            break;
          }
        }
      }
      if (!equal) throw new Error(`IPFS byte verification mismatch at ${sizeMB} MB run ${r}`);

      rawRows.push({
        operation: 'add',
        size_mb: sizeMB,
        bytes: byteLen,
        run_index: r,
        duration_ms: dtAdd.toFixed(6),
        throughput_mb_s: (sizeMB / (dtAdd / 1000)).toFixed(4),
        verified_equal: equal,
        cid,
      });
      rawRows.push({
        operation: 'cat',
        size_mb: sizeMB,
        bytes: byteLen,
        run_index: r,
        duration_ms: dtCat.toFixed(6),
        throughput_mb_s: (sizeMB / (dtCat / 1000)).toFixed(4),
        verified_equal: equal,
        cid,
      });
    }

    for (const [op, arr] of [
      ['add', addTimes],
      ['cat', catTimes],
    ]) {
      const s = summarize(arr);
      summaryRows.push({
        operation: op,
        size_mb: sizeMB,
        bytes: byteLen,
        runs: s.runs,
        mean_ms: s.mean.toFixed(6),
        std_ms: s.std.toFixed(6),
        median_ms: s.median.toFixed(6),
        p95_ms: s.p95.toFixed(6),
        mean_throughput_mb_s: (sizeMB / (s.mean / 1000)).toFixed(4),
        kubo_version: probe.version,
      });
      console.log(
        `[ipfs] ${op} (${sizeMB} MB): mean=${s.mean.toFixed(2)} ms, std=${s.std.toFixed(2)} ms, p95=${s.p95.toFixed(2)} ms`
      );
    }
  }

  writeCsv(
    path.join('results', 'raw', 'ipfs_bench_raw.csv'),
    ['operation', 'size_mb', 'bytes', 'run_index', 'duration_ms', 'throughput_mb_s', 'verified_equal', 'cid'],
    rawRows
  );
  writeCsv(
    path.join('results', 'raw', 'ipfs_bench_summary.csv'),
    ['operation', 'size_mb', 'bytes', 'runs', 'mean_ms', 'std_ms', 'median_ms', 'p95_ms', 'mean_throughput_mb_s', 'kubo_version'],
    summaryRows
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
