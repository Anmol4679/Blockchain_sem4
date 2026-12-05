import path from 'node:path';
import { randomFillSync } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { ethers } from 'ethers';
import { p256 } from '@noble/curves/p256';
import {
  sha256Hex,
  encryptAES,
  decryptAES,
  generateAESKey,
  wrapKey,
  unwrapKey,
  deriveKeypairFromWallet,
} from '../frontend/src/utils/crypto.js';
import { summarize, writeCsv } from './_utils.mjs';

const SIZES_MB = [0.1, 1, 5, 10, 50];
const WARMUP_RUNS = 3;
const MEASURED_RUNS = 30;

async function main() {
  const rawRows = [];
  const summaryRows = [];

  // 1. Key-level operations (ECIES wrap/unwrap + wallet key derivation)
  const recipientPriv = p256.utils.randomPrivateKey();
  const recipientPub = p256.getPublicKey(recipientPriv, false);
  const sampleAesKey = await generateAESKey();
  const sampleWrapped = await wrapKey(sampleAesKey, recipientPub);
  const testWallet = ethers.Wallet.createRandom();

  const keyOps = [
    {
      name: 'ecies_wrap',
      fn: async () => {
        await wrapKey(sampleAesKey, recipientPub);
      },
    },
    {
      name: 'ecies_unwrap',
      fn: async () => {
        await unwrapKey(sampleWrapped, recipientPriv);
      },
    },
    {
      name: 'wallet_derive_keypair',
      fn: async () => {
        await deriveKeypairFromWallet(testWallet);
      },
    },
  ];

  for (const op of keyOps) {
    for (let w = 0; w < WARMUP_RUNS; w++) await op.fn();
    const durations = [];
    for (let r = 1; r <= MEASURED_RUNS; r++) {
      const t0 = performance.now();
      await op.fn();
      const dt = performance.now() - t0;
      durations.push(dt);
      rawRows.push({
        operation: op.name,
        size_mb: 0,
        bytes: 32,
        run_index: r,
        duration_ms: dt.toFixed(6),
        throughput_mb_s: 'NA',
      });
    }
    const stats = summarize(durations);
    summaryRows.push({
      operation: op.name,
      size_mb: 0,
      bytes: 32,
      runs: stats.runs,
      mean_ms: stats.mean.toFixed(6),
      std_ms: stats.std.toFixed(6),
      median_ms: stats.median.toFixed(6),
      p95_ms: stats.p95.toFixed(6),
      mean_throughput_mb_s: 'NA',
    });
    console.log(`[crypto] ${op.name}: mean=${stats.mean.toFixed(3)} ms, p95=${stats.p95.toFixed(3)} ms`);
  }

  // 2. Payload-size operations (SHA-256, AES-256-GCM encrypt & decrypt)
  for (const sizeMB of SIZES_MB) {
    if (typeof global.gc === 'function') global.gc();
    await new Promise((r) => setTimeout(r, 150));
    const byteLen = Math.round(sizeMB * 1024 * 1024);
    const plainBuf = new Uint8Array(byteLen);
    const aesKey = await generateAESKey();

    // Warm-up
    for (let w = 0; w < WARMUP_RUNS; w++) {
      randomFillSync(plainBuf);
      sha256Hex(plainBuf);
      const ct = await encryptAES(plainBuf, aesKey);
      await decryptAES(ct, aesKey);
    }

    const shaDurations = [];
    const encDurations = [];
    const decDurations = [];

    for (let r = 1; r <= MEASURED_RUNS; r++) {
      // Fresh random data each run (outside timed windows)
      randomFillSync(plainBuf);

      // SHA-256
      const tSha0 = performance.now();
      sha256Hex(plainBuf);
      const dtSha = performance.now() - tSha0;
      shaDurations.push(dtSha);
      rawRows.push({
        operation: 'sha256',
        size_mb: sizeMB,
        bytes: byteLen,
        run_index: r,
        duration_ms: dtSha.toFixed(6),
        throughput_mb_s: (sizeMB / (dtSha / 1000)).toFixed(4),
      });

      // AES-256-GCM Encrypt
      const tEnc0 = performance.now();
      const ct = await encryptAES(plainBuf, aesKey);
      const dtEnc = performance.now() - tEnc0;
      encDurations.push(dtEnc);
      rawRows.push({
        operation: 'aes_gcm_encrypt',
        size_mb: sizeMB,
        bytes: byteLen,
        run_index: r,
        duration_ms: dtEnc.toFixed(6),
        throughput_mb_s: (sizeMB / (dtEnc / 1000)).toFixed(4),
      });

      // AES-256-GCM Decrypt
      const tDec0 = performance.now();
      await decryptAES(ct, aesKey);
      const dtDec = performance.now() - tDec0;
      decDurations.push(dtDec);
      rawRows.push({
        operation: 'aes_gcm_decrypt',
        size_mb: sizeMB,
        bytes: byteLen,
        run_index: r,
        duration_ms: dtDec.toFixed(6),
        throughput_mb_s: (sizeMB / (dtDec / 1000)).toFixed(4),
      });
    }

    for (const [opName, arr] of [
      ['sha256', shaDurations],
      ['aes_gcm_encrypt', encDurations],
      ['aes_gcm_decrypt', decDurations],
    ]) {
      const stats = summarize(arr);
      const tp = sizeMB / (stats.mean / 1000);
      summaryRows.push({
        operation: opName,
        size_mb: sizeMB,
        bytes: byteLen,
        runs: stats.runs,
        mean_ms: stats.mean.toFixed(6),
        std_ms: stats.std.toFixed(6),
        median_ms: stats.median.toFixed(6),
        p95_ms: stats.p95.toFixed(6),
        mean_throughput_mb_s: tp.toFixed(4),
      });
      console.log(
        `[crypto] ${opName} (${sizeMB} MB): mean=${stats.mean.toFixed(3)} ms, std=${stats.std.toFixed(3)} ms, p95=${stats.p95.toFixed(3)} ms, tp=${tp.toFixed(2)} MB/s`
      );
    }
  }

  writeCsv(
    path.join('results', 'raw', 'crypto_bench_raw.csv'),
    ['operation', 'size_mb', 'bytes', 'run_index', 'duration_ms', 'throughput_mb_s'],
    rawRows
  );
  writeCsv(
    path.join('results', 'raw', 'crypto_bench_summary.csv'),
    ['operation', 'size_mb', 'bytes', 'runs', 'mean_ms', 'std_ms', 'median_ms', 'p95_ms', 'mean_throughput_mb_s'],
    summaryRows
  );
  console.log('Saved results/raw/crypto_bench_raw.csv and crypto_bench_summary.csv');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
