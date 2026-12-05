const hre = require("hardhat");
const path = require("path");

const SIZES_MB = [0.1, 1, 5, 10, 50];
const ASSUMED_GAS_PRICE_GWEI = 20;
const ASSUMED_ETH_USD = 3000;

async function main() {
  const { ethers } = hre;
  const { writeCsv } = await import("./_utils.mjs");
  const { sha256HexOfString, generateAESKey, wrapKey, deriveKeypairFromWallet } = await import(
    "../frontend/src/utils/crypto.js"
  );

  const [admin, doctor, patient] = await ethers.getSigners();
  const ACFactory = await ethers.getContractFactory("PatientChainAccessControl");
  const ac = await ACFactory.deploy(admin.address);
  await ac.waitForDeployment();
  const RRFactory = await ethers.getContractFactory("ReportRegistry");
  const rr = await RRFactory.deploy(await ac.getAddress());
  await rr.waitForDeployment();

  await (await ac.connect(admin).onboardDoctor(doctor.address, "Dr. Storage")).wait();
  await (await ac.connect(admin).onboardPatient(patient.address, "Pt. Storage")).wait();

  const docKeys = await deriveKeypairFromWallet(doctor);
  const patKeys = await deriveKeypairFromWallet(patient);
  await (await ac.connect(doctor).publishKey(ethers.hexlify(docKeys.publicKey))).wait();
  await (await ac.connect(patient).publishKey(ethers.hexlify(patKeys.publicKey))).wait();

  const aesKey = await generateAESKey();
  const docWrapped = await wrapKey(aesKey, docKeys.publicKey);
  const patWrapped = await wrapKey(aesKey, patKeys.publicKey);

  const reportId = sha256HexOfString("storage-efficiency-sample");
  const title = "Annual Checkup Report"; // 21 bytes
  const cid = "QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG"; // 46-byte CIDv0

  const tx = await rr
    .connect(doctor)
    .createReport(
      reportId,
      patient.address,
      title,
      cid,
      reportId,
      ethers.hexlify(docWrapped),
      ethers.hexlify(patWrapped)
    );
  const receipt = await tx.wait();
  const hybridGas = Number(receipt.gasUsed);
  const calldataBytes = (tx.data.length - 2) / 2;

  // Logical bytes persisted in ReportRegistry state per record:
  // reportId(32) + sha256Hash(32) + doctor(20) + patient(20) + issuedAt(32) + revoked(1)
  // + title(utf8 bytes) + ipfsCid(utf8 bytes) + doctorWrappedKey(109) + patientWrappedKey(109)
  // + indexes: _authorizedDoctors(2*20=40) + _reportsByPatient(32) + _reportsByDoctor(32) + _reportsSharedWith(32) + _hashToReportId(32) + bools(2)
  const titleBytes = Buffer.byteLength(title, "utf8");
  const cidBytes = Buffer.byteLength(cid, "utf8");
  const wrappedKeysBytes = docWrapped.length + patWrapped.length;
  const structLogicalBytes = 32 + 32 + 20 + 20 + 32 + 1 + titleBytes + cidBytes;
  const indexLogicalBytes = 40 + 32 + 32 + 32 + 32 + 2;
  const totalOnChainLogicalBytes = structLogicalBytes + wrappedKeysBytes + indexLogicalBytes;

  const rows = [];
  for (const sizeMB of SIZES_MB) {
    const fileBytes = Math.round(sizeMB * 1024 * 1024);
    const reductionPct = (1 - totalOnChainLogicalBytes / fileBytes) * 100;

    // Estimate full on-chain payload gas using EVM Yellow Paper / EIP-2200 + EIP-2028 constants:
    // 21,000 base tx + 16 gas per non-zero calldata byte + 20,000 gas per 32-byte zero->non-zero SSTORE word
    const sstoreSlots = Math.ceil(fileBytes / 32);
    const estFullOnChainGas = 21000 + fileBytes * 16 + sstoreSlots * 20000 + hybridGas;
    const estFullOnChainUsd = estFullOnChainGas * ASSUMED_GAS_PRICE_GWEI * 1e-9 * ASSUMED_ETH_USD;
    const hybridUsd = hybridGas * ASSUMED_GAS_PRICE_GWEI * 1e-9 * ASSUMED_ETH_USD;

    rows.push({
      size_mb: sizeMB,
      file_bytes: fileBytes,
      onchain_struct_bytes: structLogicalBytes,
      onchain_wrapped_keys_bytes: wrappedKeysBytes,
      onchain_index_bytes: indexLogicalBytes,
      onchain_total_bytes: totalOnChainLogicalBytes,
      tx_calldata_bytes: calldataBytes,
      storage_reduction_pct: reductionPct.toFixed(6),
      hybrid_measured_gas: hybridGas,
      hybrid_est_usd: hybridUsd.toFixed(4),
      est_full_onchain_gas: estFullOnChainGas,
      est_full_onchain_usd: estFullOnChainUsd.toFixed(2),
      assumed_gas_price_gwei: ASSUMED_GAS_PRICE_GWEI,
      assumed_eth_usd: ASSUMED_ETH_USD,
      estimate_basis: "EVM constants: 20000 gas/32B SSTORE + 16 gas/calldata byte (ESTIMATE)",
    });

    console.log(
      `[storage ${sizeMB} MB] onchain=${totalOnChainLogicalBytes} B vs file=${fileBytes} B -> reduction=${reductionPct.toFixed(4)}% | hybridGas=${hybridGas} vs estFullOnChainGas=${estFullOnChainGas}`
    );
  }

  writeCsv(
    path.join("results", "raw", "storage_efficiency.csv"),
    [
      "size_mb",
      "file_bytes",
      "onchain_struct_bytes",
      "onchain_wrapped_keys_bytes",
      "onchain_index_bytes",
      "onchain_total_bytes",
      "tx_calldata_bytes",
      "storage_reduction_pct",
      "hybrid_measured_gas",
      "hybrid_est_usd",
      "est_full_onchain_gas",
      "est_full_onchain_usd",
      "assumed_gas_price_gwei",
      "assumed_eth_usd",
      "estimate_basis",
    ],
    rows
  );
  console.log("Saved results/raw/storage_efficiency.csv");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
