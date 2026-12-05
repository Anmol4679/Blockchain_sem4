const hre = require("hardhat");
const path = require("path");
const { randomFillSync } = require("node:crypto");
const { performance } = require("node:perf_hooks");

const IPFS_API_URL = process.env.VITE_IPFS_API_URL || "http://127.0.0.1:5001/api/v0";
const SIZES_MB = [0.1, 1, 5, 10, 50];
const WARMUP_RUNS = 3;
const MEASURED_RUNS = 30;

async function probeKubo() {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), 1500);
  try {
    const res = await fetch(`${IPFS_API_URL}/version`, { method: "POST", signal: controller.signal });
    clearTimeout(id);
    return res.ok;
  } catch {
    clearTimeout(id);
    return false;
  }
}

async function kuboAdd(bytes) {
  const formData = new FormData();
  formData.append("file", new Blob([bytes]), "report.enc");
  const res = await fetch(`${IPFS_API_URL}/add?pin=false`, { method: "POST", body: formData });
  const json = await res.json();
  return json.Hash;
}

async function kuboCat(cid) {
  const res = await fetch(`${IPFS_API_URL}/cat?arg=${encodeURIComponent(cid)}`, { method: "POST" });
  return new Uint8Array(await res.arrayBuffer());
}

async function main() {
  const { ethers } = hre;
  const { writeCsv, summarize } = await import("./_utils.mjs");
  const {
    sha256Hex,
    generateAESKey,
    encryptAES,
    decryptAES,
    wrapKey,
    unwrapKey,
    deriveKeypairFromWallet,
  } = await import("../frontend/src/utils/crypto.js");

  const hasKubo = await probeKubo();
  console.log(`[e2e] Kubo IPFS available: ${hasKubo}`);

  const [admin, doctor, patient] = await ethers.getSigners();
  const ACFactory = await ethers.getContractFactory("PatientChainAccessControl");
  const ac = await ACFactory.deploy(admin.address);
  await ac.waitForDeployment();
  const RRFactory = await ethers.getContractFactory("ReportRegistry");
  const rr = await RRFactory.deploy(await ac.getAddress());
  await rr.waitForDeployment();
  const rrAddress = await rr.getAddress();

  await (await ac.connect(admin).onboardDoctor(doctor.address, "Dr. E2E")).wait();
  await (await ac.connect(admin).onboardPatient(patient.address, "Pt. E2E")).wait();

  const docKeys = await deriveKeypairFromWallet(doctor);
  const patKeys = await deriveKeypairFromWallet(patient);
  await (await ac.connect(doctor).publishKey(ethers.hexlify(docKeys.publicKey))).wait();
  await (await ac.connect(patient).publishKey(ethers.hexlify(patKeys.publicKey))).wait();

  const uploadRows = [];
  const retrievalRows = [];
  const summaryRows = [];

  for (const sizeMB of SIZES_MB) {
    if (typeof global.gc === "function") global.gc();
    await new Promise((r) => setTimeout(r, 150));
    const byteLen = Math.round(sizeMB * 1024 * 1024);
    const plainBuf = new Uint8Array(byteLen);

    // Warm-up + measured runs
    const upTotals = [];
    const retTotals = [];

    for (let idx = 1 - WARMUP_RUNS; idx <= MEASURED_RUNS; idx++) {
      randomFillSync(plainBuf);
      const isWarmup = idx <= 0;

      // === UPLOAD STAGES ===
      const tHash0 = performance.now();
      const sha256Hash = sha256Hex(plainBuf);
      const dtHash = performance.now() - tHash0;

      const tEnc0 = performance.now();
      const aesKey = await generateAESKey();
      const encrypted = await encryptAES(plainBuf, aesKey);
      const dtEnc = performance.now() - tEnc0;

      const tWrap0 = performance.now();
      const docWrapped = await wrapKey(aesKey, docKeys.publicKey);
      const patWrapped = await wrapKey(aesKey, patKeys.publicKey);
      const dtWrap = performance.now() - tWrap0;

      let cid = `QmBench${sha256Hash.slice(2, 42)}`;
      let dtIpfsAdd = null;
      if (hasKubo) {
        const tIpfs0 = performance.now();
        cid = await kuboAdd(encrypted);
        dtIpfsAdd = performance.now() - tIpfs0;
      }

      const tTx0 = performance.now();
      const tx = await rr
        .connect(doctor)
        .createReport(
          sha256Hash,
          patient.address,
          `E2E Report ${sizeMB}MB #${idx}`,
          cid,
          sha256Hash,
          ethers.hexlify(docWrapped),
          ethers.hexlify(patWrapped)
        );
      await tx.wait();
      const dtTx = performance.now() - tTx0;

      const upTotalMeasured = dtHash + dtEnc + dtWrap + (dtIpfsAdd ?? 0) + dtTx;

      // === RETRIEVAL STAGES ===
      const tPerm0 = performance.now();
      const authList = await rr.getAccessList(sha256Hash);
      const isAuth = authList.some((a) => a.toLowerCase() === patient.address.toLowerCase());
      if (!isAuth) throw new Error("Authorization check failed");
      const dtPerm = performance.now() - tPerm0;

      const tRead0 = performance.now();
      const callData = rr.interface.encodeFunctionData("getReportForCaller", [sha256Hash]);
      const rawCall = await ethers.provider.call({ to: rrAddress, data: callData, from: patient.address });
      const decoded = rr.interface.decodeFunctionResult("getReportForCaller", rawCall);
      const dtRead = performance.now() - tRead0;

      const fetchedWrapped = ethers.getBytes(decoded[1]);
      const onChainHash = decoded[7];

      let cipherToDecrypt = encrypted;
      let dtIpfsCat = null;
      if (hasKubo) {
        const tCat0 = performance.now();
        cipherToDecrypt = await kuboCat(decoded[0]);
        dtIpfsCat = performance.now() - tCat0;
      }

      const tUnwrap0 = performance.now();
      const unwrappedKey = await unwrapKey(fetchedWrapped, patKeys.privateKey);
      const dtUnwrap = performance.now() - tUnwrap0;

      const tDec0 = performance.now();
      const decrypted = await decryptAES(cipherToDecrypt, unwrappedKey);
      const dtDec = performance.now() - tDec0;

      const tVer0 = performance.now();
      const verifyHash = sha256Hex(decrypted);
      if (verifyHash !== onChainHash) throw new Error("Integrity hash mismatch");
      const dtVer = performance.now() - tVer0;

      const retTotalMeasured = dtPerm + dtRead + (dtIpfsCat ?? 0) + dtUnwrap + dtDec + dtVer;

      if (!isWarmup) {
        upTotals.push(upTotalMeasured);
        retTotals.push(retTotalMeasured);

        uploadRows.push({
          size_mb: sizeMB,
          bytes: byteLen,
          run_index: idx,
          sha256_ms: dtHash.toFixed(6),
          encrypt_aes_ms: dtEnc.toFixed(6),
          ecies_wrap_ms: dtWrap.toFixed(6),
          ipfs_add_ms: dtIpfsAdd !== null ? dtIpfsAdd.toFixed(6) : "0",
          onchain_tx_ms: dtTx.toFixed(6),
          total_measured_ms: upTotalMeasured.toFixed(6),
        });

        retrievalRows.push({
          size_mb: sizeMB,
          bytes: byteLen,
          run_index: idx,
          perm_check_ms: dtPerm.toFixed(6),
          chain_read_ms: dtRead.toFixed(6),
          ipfs_cat_ms: dtIpfsCat !== null ? dtIpfsCat.toFixed(6) : "0",
          ecies_unwrap_ms: dtUnwrap.toFixed(6),
          decrypt_aes_ms: dtDec.toFixed(6),
          sha256_verify_ms: dtVer.toFixed(6),
          total_measured_ms: retTotalMeasured.toFixed(6),
        });
      }
    }

    const upStats = summarize(upTotals);
    const retStats = summarize(retTotals);
    summaryRows.push({
      flow: "upload",
      size_mb: sizeMB,
      runs: MEASURED_RUNS,
      mean_ms: upStats.mean.toFixed(4),
      std_ms: upStats.std.toFixed(4),
      median_ms: upStats.median.toFixed(4),
      p95_ms: upStats.p95.toFixed(4),
    });
    summaryRows.push({
      flow: "retrieval",
      size_mb: sizeMB,
      runs: MEASURED_RUNS,
      mean_ms: retStats.mean.toFixed(4),
      std_ms: retStats.std.toFixed(4),
      median_ms: retStats.median.toFixed(4),
      p95_ms: retStats.p95.toFixed(4),
    });
    console.log(
      `[e2e ${sizeMB} MB] upload mean=${upStats.mean.toFixed(2)} ms | retrieval mean=${retStats.mean.toFixed(2)} ms`
    );
  }

  writeCsv(
    path.join("results", "raw", "e2e_upload_raw.csv"),
    [
      "size_mb",
      "bytes",
      "run_index",
      "sha256_ms",
      "encrypt_aes_ms",
      "ecies_wrap_ms",
      "ipfs_add_ms",
      "onchain_tx_ms",
      "total_measured_ms",
    ],
    uploadRows
  );
  writeCsv(
    path.join("results", "raw", "e2e_retrieval_raw.csv"),
    [
      "size_mb",
      "bytes",
      "run_index",
      "perm_check_ms",
      "chain_read_ms",
      "ipfs_cat_ms",
      "ecies_unwrap_ms",
      "decrypt_aes_ms",
      "sha256_verify_ms",
      "total_measured_ms",
    ],
    retrievalRows
  );
  writeCsv(
    path.join("results", "raw", "e2e_summary.csv"),
    ["flow", "size_mb", "runs", "mean_ms", "std_ms", "median_ms", "p95_ms"],
    summaryRows
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
