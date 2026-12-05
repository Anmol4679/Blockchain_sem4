import path from 'node:path';
import fs from 'node:fs';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { ethers } from 'ethers';
import { sha256HexOfString } from '../frontend/src/utils/crypto.js';
import { summarize, writeCsv } from './_utils.mjs';

const LEVELS = [10, 50, 100];

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const port = srv.address().port;
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

async function waitForRpc(provider, rpcUrl, timeoutMs = 25000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      await provider.getBlockNumber();
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  throw new Error(`Hardhat node on ${rpcUrl} did not become ready within ${timeoutMs} ms`);
}

async function main() {
  const PORT = await getFreePort();
  const RPC_URL = `http://127.0.0.1:${PORT}`;
  const hhProc = spawn('npx', ['hardhat', 'node', '--port', String(PORT)], {
    stdio: 'ignore',
    shell: process.platform === 'win32',
  });

  const provider = new ethers.JsonRpcProvider(RPC_URL, undefined, {
    batchMaxCount: 1,
    pollingInterval: 25,
  });
  provider.pollingInterval = 25;
  const rows = [];

  try {
    await waitForRpc(provider, RPC_URL);
    await new Promise((r) => setTimeout(r, 400));
    console.log(`[concurrency] Ephemeral Hardhat JSON-RPC ready on ${RPC_URL} (polling=${provider.pollingInterval}ms)`);

    const admin = new ethers.Wallet(
      '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80',
      provider
    );

    const acArt = JSON.parse(
      fs.readFileSync(path.join('artifacts', 'contracts', 'PatientChainAccessControl.sol', 'PatientChainAccessControl.json'), 'utf8')
    );
    const rrArt = JSON.parse(
      fs.readFileSync(path.join('artifacts', 'contracts', 'ReportRegistry.sol', 'ReportRegistry.json'), 'utf8')
    );

    let adminNonce = await provider.getTransactionCount(admin.address);
    const ACFactory = new ethers.ContractFactory(acArt.abi, acArt.bytecode, admin);
    const ac = await ACFactory.deploy(admin.address, { nonce: adminNonce++ });
    await ac.waitForDeployment();
    const acAddr = await ac.getAddress();

    const RRFactory = new ethers.ContractFactory(rrArt.abi, rrArt.bytecode, admin);
    const rr = await RRFactory.deploy(acAddr, { nonce: adminNonce++ });
    await rr.waitForDeployment();

    const MOCK_PUB_KEY = '0x04' + '11'.repeat(64);
    const WRAPPED_KEY = '0x' + 'aa'.repeat(125);
    const CID = 'QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG';

    const maxN = Math.max(...LEVELS);
    const patient = ethers.Wallet.createRandom().connect(provider);
    await provider.send('hardhat_setBalance', [patient.address, '0x56BC75E2D63100000']);
    await (await ac.connect(admin).onboardPatient(patient.address, 'Pt. Concurrent', { nonce: adminNonce++ })).wait();
    await (await ac.connect(patient).publishKey(MOCK_PUB_KEY, { nonce: 0 })).wait();

    const doctors = [];
    const onboardTxs = [];
    for (let i = 0; i < maxN; i++) {
      const d = ethers.Wallet.createRandom().connect(provider);
      await provider.send('hardhat_setBalance', [d.address, '0x56BC75E2D63100000']);
      onboardTxs.push(ac.connect(admin).onboardDoctor(d.address, `Dr. C${i}`, { nonce: adminNonce++ }));
      doctors.push(d);
    }
    const onboardSent = await Promise.all(onboardTxs);
    await Promise.all(onboardSent.map((t) => t.wait()));

    const pubSent = await Promise.all(
      doctors.map((d) => ac.connect(d).publishKey(MOCK_PUB_KEY, { nonce: 0 }))
    );
    await Promise.all(pubSent.map((t) => t.wait()));
    const docNonces = doctors.map(() => 1);
    console.log(`[concurrency] Onboarded ${maxN} doctors + 1 patient`);

    const verifyHash = sha256HexOfString('concurrent-verify-seed');
    await (
      await rr
        .connect(doctors[0])
        .createReport(verifyHash, patient.address, 'Verify Seed', CID, verifyHash, WRAPPED_KEY, WRAPPED_KEY, {
          nonce: docNonces[0]++,
        })
    ).wait();

    for (const N of LEVELS) {
      const writePromises = [];
      const tWriteStart = performance.now();
      for (let i = 0; i < N; i++) {
        const doc = doctors[i];
        const nonce = docNonces[i]++;
        const repId = sha256HexOfString(`conc-write-${N}-${i}`);
        const c = rr.connect(doc);
        writePromises.push(
          (async () => {
            const t0 = performance.now();
            try {
              const tx = await c.createReport(
                repId,
                patient.address,
                `Concurrent Report ${N}-${i}`,
                CID,
                repId,
                WRAPPED_KEY,
                WRAPPED_KEY,
                { nonce, gasLimit: 900000 }
              );
              await tx.wait();
              return { ok: true, ms: performance.now() - t0 };
            } catch (e) {
              return { ok: false, ms: performance.now() - t0, err: e.message };
            }
          })()
        );
      }
      const writeRes = await Promise.all(writePromises);
      const writeWallMs = performance.now() - tWriteStart;
      const wSuccess = writeRes.filter((x) => x.ok);
      const wLatList = wSuccess.length > 0 ? wSuccess.map((x) => x.ms) : [0];
      const wStats = summarize(wLatList);
      const wRate = (wSuccess.length / N) * 100;
      const wTps = (wSuccess.length / writeWallMs) * 1000;

      rows.push({
        op_type: 'write_createReport',
        concurrency: N,
        success_count: wSuccess.length,
        failed_count: N - wSuccess.length,
        success_rate_pct: wRate.toFixed(2),
        total_wall_ms: writeWallMs.toFixed(2),
        throughput_ops_s: wTps.toFixed(2),
        mean_latency_ms: wStats.mean.toFixed(2),
        p95_latency_ms: wStats.p95.toFixed(2),
      });
      console.log(
        `[concurrency write N=${N}] ok=${wSuccess.length}/${N} (${wRate.toFixed(1)}%), wall=${writeWallMs.toFixed(1)}ms, tps=${wTps.toFixed(2)}, mean=${wStats.mean.toFixed(1)}ms, p95=${wStats.p95.toFixed(1)}ms`
      );

      const readPromises = [];
      const tReadStart = performance.now();
      for (let i = 0; i < N; i++) {
        readPromises.push(
          (async () => {
            const t0 = performance.now();
            try {
              const out = await rr.verifyReport(verifyHash);
              if (!out[0]) throw new Error('verify returned false');
              return { ok: true, ms: performance.now() - t0 };
            } catch {
              return { ok: false, ms: performance.now() - t0 };
            }
          })()
        );
      }
      const readRes = await Promise.all(readPromises);
      const readWallMs = performance.now() - tReadStart;
      const rSuccess = readRes.filter((x) => x.ok);
      const rLatList = rSuccess.length > 0 ? rSuccess.map((x) => x.ms) : [0];
      const rStats = summarize(rLatList);
      const rRate = (rSuccess.length / N) * 100;
      const rRps = (rSuccess.length / readWallMs) * 1000;

      rows.push({
        op_type: 'read_verifyReport',
        concurrency: N,
        success_count: rSuccess.length,
        failed_count: N - rSuccess.length,
        success_rate_pct: rRate.toFixed(2),
        total_wall_ms: readWallMs.toFixed(2),
        throughput_ops_s: rRps.toFixed(2),
        mean_latency_ms: rStats.mean.toFixed(2),
        p95_latency_ms: rStats.p95.toFixed(2),
      });
      console.log(
        `[concurrency read N=${N}] ok=${rSuccess.length}/${N} (${rRate.toFixed(1)}%), wall=${readWallMs.toFixed(1)}ms, rps=${rRps.toFixed(2)}, mean=${rStats.mean.toFixed(1)}ms, p95=${rStats.p95.toFixed(1)}ms`
      );
    }

    writeCsv(
      path.join('results', 'raw', 'concurrency_bench_raw.csv'),
      [
        'op_type',
        'concurrency',
        'success_count',
        'failed_count',
        'success_rate_pct',
        'total_wall_ms',
        'throughput_ops_s',
        'mean_latency_ms',
        'p95_latency_ms',
      ],
      rows
    );
    console.log('Saved results/raw/concurrency_bench_raw.csv');
  } finally {
    if (hhProc && !hhProc.killed) {
      if (process.platform === 'win32') {
        spawn('taskkill', ['/pid', String(hhProc.pid), '/f', '/t'], { stdio: 'ignore' });
      } else {
        hhProc.kill('SIGTERM');
      }
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
