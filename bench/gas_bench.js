const hre = require("hardhat");
const path = require("path");
const { performance } = require("node:perf_hooks");

const ASSUMED_GAS_PRICE_GWEI = 20;
const ASSUMED_ETH_USD = 3000;
const RUNS = 3;

function gasToEth(gasUsed) {
  return Number(gasUsed) * ASSUMED_GAS_PRICE_GWEI * 1e-9;
}

function gasToUsd(gasUsed) {
  return gasToEth(gasUsed) * ASSUMED_ETH_USD;
}

async function main() {
  const { ethers } = hre;
  const { writeCsv } = await import("./_utils.mjs");
  const { sha256HexOfString } = await import("../frontend/src/utils/crypto.js");

  const signers = await ethers.getSigners();
  const admin = signers[0];

  const deployRows = [];
  const fnRows = [];
  const sizeRows = [];

  const MOCK_PUB_KEY = "0x04" + "11".repeat(64); // 65 bytes
  const MOCK_WRAPPED_KEY = "0x" + "aa".repeat(125); // 125-byte ECIES wrapped key (65 ephPub + 12 iv + 48 wrapped AES-GCM)

  // 1. Contract Deployment Benchmarks (3 runs)
  const acArtifact = await hre.artifacts.readArtifact("PatientChainAccessControl");
  const rrArtifact = await hre.artifacts.readArtifact("ReportRegistry");
  const acCreationBytes = (acArtifact.bytecode.length - 2) / 2;
  const acRuntimeBytes = (acArtifact.deployedBytecode.length - 2) / 2;
  const rrCreationBytes = (rrArtifact.bytecode.length - 2) / 2;
  const rrRuntimeBytes = (rrArtifact.deployedBytecode.length - 2) / 2;

  for (let r = 1; r <= RUNS; r++) {
    const ACFactory = await ethers.getContractFactory("PatientChainAccessControl");
    const ac = await ACFactory.deploy(admin.address);
    const acReceipt = await ac.deploymentTransaction().wait();

    const RRFactory = await ethers.getContractFactory("ReportRegistry");
    const rr = await RRFactory.deploy(await ac.getAddress());
    const rrReceipt = await rr.deploymentTransaction().wait();

    for (const [name, receipt, cBytes, rBytes] of [
      ["PatientChainAccessControl", acReceipt, acCreationBytes, acRuntimeBytes],
      ["ReportRegistry", rrReceipt, rrCreationBytes, rrRuntimeBytes],
    ]) {
      const gas = Number(receipt.gasUsed);
      deployRows.push({
        contract: name,
        run_index: r,
        gas_used: gas,
        creation_bytecode_bytes: cBytes,
        runtime_bytecode_bytes: rBytes,
        assumed_gas_price_gwei: ASSUMED_GAS_PRICE_GWEI,
        assumed_eth_usd: ASSUMED_ETH_USD,
        est_cost_eth: gasToEth(gas).toFixed(8),
        est_cost_usd: gasToUsd(gas).toFixed(4),
      });
    }
  }

  // 2. Per-function gas benchmarks (3 fresh runs each)
  const ACFactory = await ethers.getContractFactory("PatientChainAccessControl");
  const ac = await ACFactory.deploy(admin.address);
  await ac.waitForDeployment();
  const RRFactory = await ethers.getContractFactory("ReportRegistry");
  const rr = await RRFactory.deploy(await ac.getAddress());
  await rr.waitForDeployment();

  async function recordTx(contractName, fnName, runIdx, txPromise) {
    const t0 = performance.now();
    const tx = await txPromise;
    const receipt = await tx.wait();
    const dt = performance.now() - t0;
    const gas = Number(receipt.gasUsed);
    fnRows.push({
      contract: contractName,
      function_name: fnName,
      run_index: runIdx,
      gas_used: gas,
      tx_latency_ms: dt.toFixed(4),
      assumed_gas_price_gwei: ASSUMED_GAS_PRICE_GWEI,
      assumed_eth_usd: ASSUMED_ETH_USD,
      est_cost_eth: gasToEth(gas).toFixed(8),
      est_cost_usd: gasToUsd(gas).toFixed(4),
    });
    return receipt;
  }

  for (let r = 1; r <= RUNS; r++) {
    // Fresh funded wallets for each run so storage writes are non-zero->non-zero consistently
    const doc = ethers.Wallet.createRandom().connect(ethers.provider);
    const doc2 = ethers.Wallet.createRandom().connect(ethers.provider);
    const pat = ethers.Wallet.createRandom().connect(ethers.provider);
    const auxAdmin = ethers.Wallet.createRandom().connect(ethers.provider);
    for (const w of [doc, doc2, pat, auxAdmin]) {
      await ethers.provider.send("hardhat_setBalance", [w.address, "0x56BC75E2D63100000"]); // 100 ETH
    }

    await recordTx("PatientChainAccessControl", "onboardDoctor", r, ac.connect(admin).onboardDoctor(doc.address, "Dr. Benchmark Alpha"));
    await ac.connect(admin).onboardDoctor(doc2.address, "Dr. Benchmark Beta");
    await recordTx("PatientChainAccessControl", "onboardPatient", r, ac.connect(admin).onboardPatient(pat.address, "Pt. Benchmark Alpha"));

    await recordTx("PatientChainAccessControl", "publishKey", r, ac.connect(doc).publishKey(MOCK_PUB_KEY));
    await ac.connect(doc2).publishKey(MOCK_PUB_KEY);
    await ac.connect(pat).publishKey(MOCK_PUB_KEY);

    const reportId = sha256HexOfString(`gas-bench-report-${r}`);
    const cid = "QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG"; // 46-byte CIDv0

    await recordTx(
      "ReportRegistry",
      "createReport (first)",
      r,
      rr.connect(doc).createReport(reportId, pat.address, "Annual Checkup Report", cid, reportId, MOCK_WRAPPED_KEY, MOCK_WRAPPED_KEY)
    );
    const reportId2 = sha256HexOfString(`gas-bench-report-steady-${r}`);
    await recordTx(
      "ReportRegistry",
      "createReport (steady)",
      r,
      rr.connect(doc).createReport(reportId2, pat.address, "Annual Checkup Report", cid, reportId2, MOCK_WRAPPED_KEY, MOCK_WRAPPED_KEY)
    );
    await recordTx("ReportRegistry", "grantAccess", r, rr.connect(pat).grantAccess(reportId, doc2.address, MOCK_WRAPPED_KEY));
    await recordTx("ReportRegistry", "revokeAccess", r, rr.connect(pat).revokeAccess(reportId, doc2.address));
    await recordTx("ReportRegistry", "revokeReport", r, rr.connect(doc).revokeReport(reportId));

    const defaultAdminRole = await ac.DEFAULT_ADMIN_ROLE();
    await recordTx("PatientChainAccessControl", "grantRole", r, ac.connect(admin).grantRole(defaultAdminRole, auxAdmin.address));
    await recordTx("PatientChainAccessControl", "revokeRole", r, ac.connect(admin).revokeRole(defaultAdminRole, auxAdmin.address));
    await ac.connect(admin).grantRole(defaultAdminRole, auxAdmin.address);
    await recordTx("PatientChainAccessControl", "renounceRole", r, ac.connect(auxAdmin).renounceRole(defaultAdminRole, auxAdmin.address));

    await recordTx("PatientChainAccessControl", "deactivateUser", r, ac.connect(admin).deactivateUser(pat.address));
  }

  // 3. Gas vs Input String Length (32 .. 1024 bytes, 3 runs each)
  const LENGTHS = [32, 64, 128, 256, 512, 1024];
  const fixedDoc = ethers.Wallet.createRandom().connect(ethers.provider);
  const fixedPat = ethers.Wallet.createRandom().connect(ethers.provider);
  await ethers.provider.send("hardhat_setBalance", [fixedDoc.address, "0x56BC75E2D63100000"]);
  await ethers.provider.send("hardhat_setBalance", [fixedPat.address, "0x56BC75E2D63100000"]);
  await ac.connect(admin).onboardDoctor(fixedDoc.address, "Dr. Fixed");
  await ac.connect(admin).onboardPatient(fixedPat.address, "Pt. Fixed");
  await ac.connect(fixedDoc).publishKey(MOCK_PUB_KEY);
  await ac.connect(fixedPat).publishKey(MOCK_PUB_KEY);

  for (const len of LENGTHS) {
    const strPayload = "A".repeat(len);
    for (let r = 1; r <= RUNS; r++) {
      // onboardDoctor(name of length len)
      const tempDoc = ethers.Wallet.createRandom();
      const txOnb = await ac.connect(admin).onboardDoctor(tempDoc.address, strPayload);
      const recOnb = await txOnb.wait();
      sizeRows.push({
        function_name: "onboardDoctor(name)",
        input_length_bytes: len,
        run_index: r,
        gas_used: Number(recOnb.gasUsed),
      });

      // createReport(title of length len)
      const repId = sha256HexOfString(`size-bench-${len}-${r}`);
      const txCr = await rr
        .connect(fixedDoc)
        .createReport(
          repId,
          fixedPat.address,
          strPayload,
          "QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG",
          repId,
          MOCK_WRAPPED_KEY,
          MOCK_WRAPPED_KEY
        );
      const recCr = await txCr.wait();
      sizeRows.push({
        function_name: "createReport(title)",
        input_length_bytes: len,
        run_index: r,
        gas_used: Number(recCr.gasUsed),
      });
    }
  }

  writeCsv(
    path.join("results", "raw", "gas_deployment_raw.csv"),
    [
      "contract",
      "run_index",
      "gas_used",
      "creation_bytecode_bytes",
      "runtime_bytecode_bytes",
      "assumed_gas_price_gwei",
      "assumed_eth_usd",
      "est_cost_eth",
      "est_cost_usd",
    ],
    deployRows
  );
  writeCsv(
    path.join("results", "raw", "gas_functions_raw.csv"),
    [
      "contract",
      "function_name",
      "run_index",
      "gas_used",
      "tx_latency_ms",
      "assumed_gas_price_gwei",
      "assumed_eth_usd",
      "est_cost_eth",
      "est_cost_usd",
    ],
    fnRows
  );
  writeCsv(
    path.join("results", "raw", "gas_vs_input_size_raw.csv"),
    ["function_name", "input_length_bytes", "run_index", "gas_used"],
    sizeRows
  );

  console.log("Saved gas_deployment_raw.csv, gas_functions_raw.csv, and gas_vs_input_size_raw.csv");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
