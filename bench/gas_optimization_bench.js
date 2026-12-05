import hre from "hardhat";
import crypto from "node:crypto";
import path from "node:path";
import { writeCsv, summarize } from "./_utils.mjs";

const { ethers } = hre;

const ASSUMED_GWEI = 20;
const ASSUMED_ETH_USD = 3000;
const MOCK_PUBKEY = "0x04" + "11".repeat(64);
const MOCK_WRAPPED_KEY = "0x04" + "aa".repeat(124); // 125 bytes
const STANDARD_TITLE = "Annual Checkup Report"; // 21 bytes
const STANDARD_CID = "QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG";

function randBytes32() {
  return "0x" + crypto.randomBytes(32).toString("hex");
}

function gasToEthUsd(gas) {
  const eth = (gas * ASSUMED_GWEI) / 1e9;
  const usd = eth * ASSUMED_ETH_USD;
  return { eth, usd };
}

async function deployPair(registryName, admin) {
  const AccessControlFactory = await ethers.getContractFactory("PatientChainAccessControl");
  const ac = await AccessControlFactory.deploy(admin.address);
  await ac.waitForDeployment();
  const acAddr = await ac.getAddress();

  const RegistryFactory = await ethers.getContractFactory(registryName);
  const reg = await RegistryFactory.deploy(acAddr);
  await reg.waitForDeployment();
  const deployTx = reg.deploymentTransaction();
  const deployRcpt = await deployTx.wait();
  return { ac, reg, deployGas: Number(deployRcpt.gasUsed) };
}

async function measureVariant(variantName, registryName, signers) {
  const [admin, doc1, doc2, pat1] = signers;
  const { ac, reg, deployGas } = await deployPair(registryName, admin);

  await (await ac.connect(admin).onboardDoctor(doc1.address, "Dr. One")).wait();
  await (await ac.connect(admin).onboardDoctor(doc2.address, "Dr. Two")).wait();
  await (await ac.connect(admin).onboardPatient(pat1.address, "Patient One")).wait();
  await (await ac.connect(doc1).publishKey(MOCK_PUBKEY)).wait();
  await (await ac.connect(doc2).publishKey(MOCK_PUBKEY)).wait();
  await (await ac.connect(pat1).publishKey(MOCK_PUBKEY)).wait();

  const rows = [];
  rows.push({ variant: variantName, operation: "deploy (Registry)", run_index: 1, gas_used: deployGas });

  // First write (Run 1) + 3 steady-state writes (Runs 1..3) on the same doc1/pat1 pair
  const reportIds = [];
  for (let i = 1; i <= 4; i++) {
    const rid = randBytes32();
    const h = randBytes32();
    const rcpt = await (await reg.connect(doc1).createReport(
      rid, pat1.address, STANDARD_TITLE, STANDARD_CID, h, MOCK_WRAPPED_KEY, MOCK_WRAPPED_KEY
    )).wait();
    const op = i === 1 ? "createReport (first)" : "createReport (steady)";
    const runIdx = i === 1 ? 1 : i - 1;
    rows.push({ variant: variantName, operation: op, run_index: runIdx, gas_used: Number(rcpt.gasUsed) });
    reportIds.push(rid);
  }

  // Runs 2..3 of deploy + createReport (first) on fresh contract instances
  for (let r = 2; r <= 3; r++) {
    const fresh = await deployPair(registryName, admin);
    await (await fresh.ac.connect(admin).onboardDoctor(doc1.address, "Dr. One")).wait();
    await (await fresh.ac.connect(admin).onboardDoctor(doc2.address, "Dr. Two")).wait();
    await (await fresh.ac.connect(admin).onboardPatient(pat1.address, "Patient One")).wait();
    await (await fresh.ac.connect(doc1).publishKey(MOCK_PUBKEY)).wait();
    await (await fresh.ac.connect(doc2).publishKey(MOCK_PUBKEY)).wait();
    await (await fresh.ac.connect(pat1).publishKey(MOCK_PUBKEY)).wait();
    const ridF = randBytes32();
    const hF = randBytes32();
    const rcptF = await (await fresh.reg.connect(doc1).createReport(
      ridF, pat1.address, STANDARD_TITLE, STANDARD_CID, hF, MOCK_WRAPPED_KEY, MOCK_WRAPPED_KEY
    )).wait();
    rows.push({ variant: variantName, operation: "createReport (first)", run_index: r, gas_used: Number(rcptF.gasUsed) });
    rows.push({ variant: variantName, operation: "deploy (Registry)", run_index: r, gas_used: fresh.deployGas });
  }

  // grantAccess, revokeAccess, revokeReport across 3 separate reports (runs 1..3)
  for (let i = 0; i < 3; i++) {
    const rid = reportIds[i];
    const rcGrant = await (await reg.connect(pat1).grantAccess(rid, doc2.address, MOCK_WRAPPED_KEY)).wait();
    rows.push({ variant: variantName, operation: "grantAccess", run_index: i + 1, gas_used: Number(rcGrant.gasUsed) });

    const rcRevAcc = await (await reg.connect(pat1).revokeAccess(rid, doc2.address)).wait();
    rows.push({ variant: variantName, operation: "revokeAccess", run_index: i + 1, gas_used: Number(rcRevAcc.gasUsed) });

    const rcRevRep = await (await reg.connect(doc1).revokeReport(rid)).wait();
    rows.push({ variant: variantName, operation: "revokeReport", run_index: i + 1, gas_used: Number(rcRevRep.gasUsed) });
  }

  return rows;
}

async function main() {
  const signers = await ethers.getSigners();
  const baseRows = await measureVariant("baseline_array_indexed", "ReportRegistry", signers);
  const optRows = await measureVariant("optimized_event_indexed", "ReportRegistryEventIndexed", signers);
  const allRows = [...baseRows, ...optRows].map((r) => {
    const u = gasToEthUsd(r.gas_used);
    return { ...r, est_usd_20gwei_3000eth: u.usd.toFixed(4) };
  });

  const outRaw = path.join("results", "raw", "gas_optimization_raw.csv");
  writeCsv(outRaw, ["variant", "operation", "run_index", "gas_used", "est_usd_20gwei_3000eth"], allRows);

  const ops = ["deploy (Registry)", "createReport (first)", "createReport (steady)", "grantAccess", "revokeAccess", "revokeReport"];
  const compRows = [];
  for (const op of ops) {
    const bVals = baseRows.filter((r) => r.operation === op).map((r) => r.gas_used);
    const oVals = optRows.filter((r) => r.operation === op).map((r) => r.gas_used);
    const bStats = summarize(bVals);
    const oStats = summarize(oVals);
    const saved = bStats.mean - oStats.mean;
    const pct = (saved / bStats.mean) * 100;
    const bUsd = gasToEthUsd(bStats.mean).usd;
    const oUsd = gasToEthUsd(oStats.mean).usd;
    compRows.push({
      operation: op,
      before_mean_gas: Math.round(bStats.mean),
      before_std_gas: bStats.std.toFixed(1),
      after_mean_gas: Math.round(oStats.mean),
      after_std_gas: oStats.std.toFixed(1),
      gas_saved: Math.round(saved),
      reduction_pct: pct.toFixed(2),
      before_usd: bUsd.toFixed(2),
      after_usd: oUsd.toFixed(2),
    });
  }
  const outSummary = path.join("results", "raw", "gas_optimization_summary.csv");
  writeCsv(outSummary, ["operation", "before_mean_gas", "before_std_gas", "after_mean_gas", "after_std_gas", "gas_saved", "reduction_pct", "before_usd", "after_usd"], compRows);
  console.log("Wrote", outRaw, "and", outSummary);
  console.table(compRows);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
