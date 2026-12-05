const hre = require("hardhat");
const path = require("path");
const { randomFillSync } = require("node:crypto");
const { performance } = require("node:perf_hooks");

const PAYLOAD_BYTES_LIST = [1024, 4096, 16384, 24576, 32768, 65536];
const RUNS = 3;

async function main() {
  const { ethers } = hre;
  const { writeCsv } = await import("./_utils.mjs");
  const { sha256Hex, sha256HexOfString, generateAESKey, encryptAES, wrapKey, deriveKeypairFromWallet } = await import(
    "../frontend/src/utils/crypto.js"
  );

  const [admin, doctor, patient] = await ethers.getSigners();

  const ACFactory = await ethers.getContractFactory("PatientChainAccessControl");
  const ac = await ACFactory.deploy(admin.address);
  await ac.waitForDeployment();
  const RRFactory = await ethers.getContractFactory("ReportRegistry");
  const rr = await RRFactory.deploy(await ac.getAddress());
  await rr.waitForDeployment();
  const BLFactory = await ethers.getContractFactory("OnChainBaseline");
  const baseline = await BLFactory.deploy();
  await baseline.waitForDeployment();

  await (await ac.connect(admin).onboardDoctor(doctor.address, "Dr. Baseline")).wait();
  await (await ac.connect(admin).onboardPatient(patient.address, "Pt. Baseline")).wait();
  const docKeys = await deriveKeypairFromWallet(doctor);
  const patKeys = await deriveKeypairFromWallet(patient);
  await (await ac.connect(doctor).publishKey(ethers.hexlify(docKeys.publicKey))).wait();
  await (await ac.connect(patient).publishKey(ethers.hexlify(patKeys.publicKey))).wait();

  const rows = [];

  for (const sizeBytes of PAYLOAD_BYTES_LIST) {
    const plainBuf = new Uint8Array(sizeBytes);

    for (let r = 1; r <= RUNS; r++) {
      randomFillSync(plainBuf);

      // --- Hybrid (PatientChain ReportRegistry; crypto + on-chain metadata/keys) ---
      const tHyb0 = performance.now();
      const shaHash = sha256Hex(plainBuf);
      const aesKey = await generateAESKey();
      const encrypted = await encryptAES(plainBuf, aesKey);
      const docW = await wrapKey(aesKey, docKeys.publicKey);
      const patW = await wrapKey(aesKey, patKeys.publicKey);
      const cid = `QmBase${shaHash.slice(2, 42)}`;
      const fixedTitle = "Annual Checkup Report"; // 21 bytes, matching T2/T6
      const txH = await rr
        .connect(doctor)
        .createReport(
          shaHash,
          patient.address,
          fixedTitle,
          cid,
          shaHash,
          ethers.hexlify(docW),
          ethers.hexlify(patW)
        );
      const recH = await txH.wait();
      const dtHyb = performance.now() - tHyb0;

      rows.push({
        design: "hybrid_patientchain",
        payload_bytes: sizeBytes,
        run_index: r,
        gas_used: Number(recH.gasUsed),
        latency_ms: dtHyb.toFixed(4),
        status: "MEASURED",
        note: "Crypto + ReportRegistry.createReport (IPFS network add not measured)",
      });

      // --- Full On-Chain Baseline (OnChainBaseline.storeReport storing encrypted bytes) ---
      const baseRepId = sha256HexOfString(`baseline-${sizeBytes}-${r}`);
      try {
        const tBase0 = performance.now();
        const aesKeyB = await generateAESKey();
        const encryptedB = await encryptAES(plainBuf, aesKeyB);
        const docWB = await wrapKey(aesKeyB, docKeys.publicKey);
        const patWB = await wrapKey(aesKeyB, patKeys.publicKey);
        const txB = await baseline
          .connect(doctor)
          .storeReport(
            baseRepId,
            patient.address,
            `Baseline ${sizeBytes}B #${r}`,
            ethers.hexlify(encryptedB),
            shaHash,
            ethers.hexlify(docWB),
            ethers.hexlify(patWB)
          );
        const recB = await txB.wait();
        const dtBase = performance.now() - tBase0;

        rows.push({
          design: "onchain_baseline",
          payload_bytes: sizeBytes,
          run_index: r,
          gas_used: Number(recB.gasUsed),
          latency_ms: dtBase.toFixed(4),
          status: "MEASURED",
          note: "Full encrypted payload stored directly in EVM storage",
        });
        console.log(
          `[baseline ${sizeBytes} B run ${r}] hybridGas=${Number(recH.gasUsed)} (${dtHyb.toFixed(1)}ms) | onchainGas=${Number(recB.gasUsed)} (${dtBase.toFixed(1)}ms)`
        );
      } catch (e) {
        rows.push({
          design: "onchain_baseline",
          payload_bytes: sizeBytes,
          run_index: r,
          gas_used: "FAILED_GAS_LIMIT",
          latency_ms: "FAILED",
          status: "FAILED",
          note: e.shortMessage || e.message,
        });
        console.log(`[baseline ${sizeBytes} B run ${r}] FAILED: ${e.shortMessage || e.message}`);
      }
    }
  }

  writeCsv(
    path.join("results", "raw", "baseline_comparison_raw.csv"),
    ["design", "payload_bytes", "run_index", "gas_used", "latency_ms", "status", "note"],
    rows
  );
  console.log("Saved results/raw/baseline_comparison_raw.csv");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
