const hre = require("hardhat");
const path = require("path");
const { performance } = require("node:perf_hooks");

const CHECKPOINTS_N = [10, 50, 100, 250, 500];
const CHECKPOINTS_K = [1, 10, 25, 50, 100];

async function main() {
  const { ethers } = hre;
  const { writeCsv } = await import("./_utils.mjs");
  const { sha256HexOfString } = await import("../frontend/src/utils/crypto.js");

  const signers = await ethers.getSigners();
  const admin = signers[0];

  const ACFactory = await ethers.getContractFactory("PatientChainAccessControl");
  const ac = await ACFactory.deploy(admin.address);
  await ac.waitForDeployment();
  const RRFactory = await ethers.getContractFactory("ReportRegistry");
  const rr = await RRFactory.deploy(await ac.getAddress());
  await rr.waitForDeployment();
  const rrAddress = await rr.getAddress();

  const MOCK_PUB_KEY = "0x04" + "11".repeat(64); // 65 bytes
  const WRAPPED_KEY = "0x" + "aa".repeat(125); // 125-byte ECIES wrapped key
  const CID = "QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG";
  const TITLE = "Annual Checkup Report";

  // =========================================================================
  // Part A: Scalability with Patient Report Volume (N = 1 .. 500)
  // =========================================================================
  const doctor = ethers.Wallet.createRandom().connect(ethers.provider);
  const patient = ethers.Wallet.createRandom().connect(ethers.provider);
  await ethers.provider.send("hardhat_setBalance", [doctor.address, "0x56BC75E2D63100000"]);
  await ethers.provider.send("hardhat_setBalance", [patient.address, "0x56BC75E2D63100000"]);

  await (await ac.connect(admin).onboardDoctor(doctor.address, "Dr. Scale")).wait();
  await (await ac.connect(admin).onboardPatient(patient.address, "Pt. Scale")).wait();
  await (await ac.connect(doctor).publishKey(MOCK_PUB_KEY)).wait();
  await (await ac.connect(patient).publishKey(MOCK_PUB_KEY)).wait();

  const reportRows = [];
  const maxN = CHECKPOINTS_N[CHECKPOINTS_N.length - 1];

  for (let i = 1; i <= maxN; i++) {
    const repId = sha256HexOfString(`scale-report-${i}`);
    const tx = await rr
      .connect(doctor)
      .createReport(repId, patient.address, TITLE, CID, repId, WRAPPED_KEY, WRAPPED_KEY);
    const rec = await tx.wait();

    if (CHECKPOINTS_N.includes(i)) {
      const createGas = Number(rec.gasUsed);

      // Paginated read (0, 50) - average of 5 reads
      let sumPagMs = 0;
      for (let r = 0; r < 5; r++) {
        const t0 = performance.now();
        await rr.getReportsByPatient(patient.address, 0, 50);
        sumPagMs += performance.now() - t0;
      }
      const pagEstGas = Number(await rr.getReportsByPatient.estimateGas(patient.address, 0, 50));

      // Full read (0, i) - average of 5 reads
      let sumFullMs = 0;
      for (let r = 0; r < 5; r++) {
        const t0 = performance.now();
        await rr.getReportsByPatient(patient.address, 0, i);
        sumFullMs += performance.now() - t0;
      }
      const fullEstGas = Number(await rr.getReportsByPatient.estimateGas(patient.address, 0, i));

      // Single-report authorized read latency
      const callData = rr.interface.encodeFunctionData("getReportForCaller", [repId]);
      let sumGetMs = 0;
      for (let r = 0; r < 5; r++) {
        const t0 = performance.now();
        await ethers.provider.call({ to: rrAddress, data: callData, from: patient.address });
        sumGetMs += performance.now() - t0;
      }

      reportRows.push({
        num_reports: i,
        create_report_gas: createGas,
        read_paginated_50_gas: pagEstGas,
        read_paginated_50_ms: (sumPagMs / 5).toFixed(4),
        read_full_gas: fullEstGas,
        read_full_ms: (sumFullMs / 5).toFixed(4),
        get_report_caller_ms: (sumGetMs / 5).toFixed(4),
      });
      console.log(
        `[scale-reports N=${i}] createGas=${createGas} | pag50Gas=${pagEstGas} (${(sumPagMs / 5).toFixed(2)}ms) | fullGas=${fullEstGas} (${(sumFullMs / 5).toFixed(2)}ms)`
      );
    }
  }

  // =========================================================================
  // Part B: Scalability with Authorized Doctors per Report (K = 1 .. 100)
  // =========================================================================
  const maxK = CHECKPOINTS_K[CHECKPOINTS_K.length - 1];
  const granteeDocs = [];
  for (let i = 0; i < maxK; i++) {
    const d = ethers.Wallet.createRandom().connect(ethers.provider);
    await ethers.provider.send("hardhat_setBalance", [d.address, "0x56BC75E2D63100000"]);
    await (await ac.connect(admin).onboardDoctor(d.address, `Dr. Grantee ${i}`)).wait();
    await (await ac.connect(d).publishKey(MOCK_PUB_KEY)).wait();
    granteeDocs.push(d);
  }

  const sharedRepId = sha256HexOfString("scale-shared-report");
  await (
    await rr.connect(doctor).createReport(sharedRepId, patient.address, TITLE, CID, sharedRepId, WRAPPED_KEY, WRAPPED_KEY)
  ).wait();

  const doctorRows = [];
  for (let k = 1; k <= maxK; k++) {
    const targetDoc = granteeDocs[k - 1];
    const txG = await rr.connect(patient).grantAccess(sharedRepId, targetDoc.address, WRAPPED_KEY);
    const recG = await txG.wait();

    if (CHECKPOINTS_K.includes(k)) {
      const grantGas = Number(recG.gasUsed);
      const callData = rr.interface.encodeFunctionData("getReportForCaller", [sharedRepId]);

      // Worst-case read (last doctor in _authorizedDoctors array)
      const readLastGas = Number(
        await ethers.provider.estimateGas({ to: rrAddress, data: callData, from: targetDoc.address })
      );
      let sumReadMs = 0;
      for (let r = 0; r < 5; r++) {
        const t0 = performance.now();
        await ethers.provider.call({ to: rrAddress, data: callData, from: targetDoc.address });
        sumReadMs += performance.now() - t0;
      }

      // getAccessList read gas & ms
      const listGas = Number(await rr.getAccessList.estimateGas(sharedRepId));
      let sumListMs = 0;
      for (let r = 0; r < 5; r++) {
        const t0 = performance.now();
        await rr.getAccessList(sharedRepId);
        sumListMs += performance.now() - t0;
      }

      // Measure revokeAccess gas at position 0 (first grantee, worst linear scan) via static+estimateGas or fresh state snapshot
      const snapId = await ethers.provider.send("evm_snapshot", []);
      const firstGrantee = granteeDocs[0];
      const revokeHeadRec = await (await rr.connect(patient).revokeAccess(sharedRepId, firstGrantee.address)).wait();
      const revokeHeadGas = Number(revokeHeadRec.gasUsed);
      await ethers.provider.send("evm_revert", [snapId]);

      const snapId2 = await ethers.provider.send("evm_snapshot", []);
      const revokeTailRec = await (await rr.connect(patient).revokeAccess(sharedRepId, targetDoc.address)).wait();
      const revokeTailGas = Number(revokeTailRec.gasUsed);
      await ethers.provider.send("evm_revert", [snapId2]);

      doctorRows.push({
        authorized_grantees_k: k,
        total_authorized_len: k + 2,
        grant_access_gas: grantGas,
        get_report_last_gas: readLastGas,
        get_report_last_ms: (sumReadMs / 5).toFixed(4),
        get_access_list_gas: listGas,
        get_access_list_ms: (sumListMs / 5).toFixed(4),
        revoke_first_grantee_gas: revokeHeadGas,
        revoke_last_grantee_gas: revokeTailGas,
      });
      console.log(
        `[scale-doctors K=${k}] grantGas=${grantGas} | readLastGas=${readLastGas} | revokeFirst=${revokeHeadGas} | revokeLast=${revokeTailGas}`
      );
    }
  }

  writeCsv(
    path.join("results", "raw", "scalability_reports_raw.csv"),
    [
      "num_reports",
      "create_report_gas",
      "read_paginated_50_gas",
      "read_paginated_50_ms",
      "read_full_gas",
      "read_full_ms",
      "get_report_caller_ms",
    ],
    reportRows
  );
  writeCsv(
    path.join("results", "raw", "scalability_doctors_raw.csv"),
    [
      "authorized_grantees_k",
      "total_authorized_len",
      "grant_access_gas",
      "get_report_last_gas",
      "get_report_last_ms",
      "get_access_list_gas",
      "get_access_list_ms",
      "revoke_first_grantee_gas",
      "revoke_last_grantee_gas",
    ],
    doctorRows
  );
  console.log("Saved scalability_reports_raw.csv and scalability_doctors_raw.csv");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
