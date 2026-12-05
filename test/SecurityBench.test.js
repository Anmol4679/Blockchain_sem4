const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("Security Verification Suite (Paper Step 4)", function () {
  let accessControl;
  let reportRegistry;
  let admin, doctor1, doctor2, patient1, attacker;
  let cryptoMod;

  beforeEach(async function () {
    cryptoMod = await import("../frontend/src/utils/crypto.js");
    [admin, doctor1, doctor2, patient1, attacker] = await ethers.getSigners();

    const ACFactory = await ethers.getContractFactory("PatientChainAccessControl");
    accessControl = await ACFactory.deploy(admin.address);
    await accessControl.waitForDeployment();

    const RRFactory = await ethers.getContractFactory("ReportRegistry");
    reportRegistry = await RRFactory.deploy(await accessControl.getAddress());
    await reportRegistry.waitForDeployment();

    await accessControl.connect(admin).onboardDoctor(doctor1.address, "Dr. Alice");
    await accessControl.connect(admin).onboardDoctor(doctor2.address, "Dr. Bob");
    await accessControl.connect(admin).onboardPatient(patient1.address, "Patient Carol");

    const doc1Keys = await cryptoMod.deriveKeypairFromWallet(doctor1);
    const doc2Keys = await cryptoMod.deriveKeypairFromWallet(doctor2);
    const patKeys = await cryptoMod.deriveKeypairFromWallet(patient1);

    await accessControl.connect(doctor1).publishKey(ethers.hexlify(doc1Keys.publicKey));
    await accessControl.connect(doctor2).publishKey(ethers.hexlify(doc2Keys.publicKey));
    await accessControl.connect(patient1).publishKey(ethers.hexlify(patKeys.publicKey));
  });

  async function callGetReportForCaller(reportId, callerAddress) {
    const data = reportRegistry.interface.encodeFunctionData("getReportForCaller", [reportId]);
    const res = await ethers.provider.call({
      to: await reportRegistry.getAddress(),
      data,
      from: callerAddress,
    });
    return reportRegistry.interface.decodeFunctionResult("getReportForCaller", res);
  }

  it("SEC-1: Unauthorized address cannot read or access a record", async function () {
    const pdf = new TextEncoder().encode("Sample confidential PDF payload");
    const hash = cryptoMod.sha256Hex(pdf);
    const docKeys = await cryptoMod.deriveKeypairFromWallet(doctor1);
    const patKeys = await cryptoMod.deriveKeypairFromWallet(patient1);
    const aesKey = await cryptoMod.generateAESKey();
    const docWrap = ethers.hexlify(await cryptoMod.wrapKey(aesKey, docKeys.publicKey));
    const patWrap = ethers.hexlify(await cryptoMod.wrapKey(aesKey, patKeys.publicKey));

    await reportRegistry
      .connect(doctor1)
      .createReport(hash, patient1.address, "Confidential Report", "QmTestCid1234567890", hash, docWrap, patWrap);

    await expect(callGetReportForCaller(hash, attacker.address)).to.be.revertedWithCustomError(
      reportRegistry,
      "NotAuthorizedCaller"
    );
    await expect(callGetReportForCaller(hash, doctor2.address)).to.be.revertedWithCustomError(
      reportRegistry,
      "NotAuthorizedCaller"
    );
  });

  it("SEC-2: Revoked doctor loses access and contract reverts on read", async function () {
    const pdf = new TextEncoder().encode("Revocation test PDF payload");
    const hash = cryptoMod.sha256Hex(pdf);
    const doc1Keys = await cryptoMod.deriveKeypairFromWallet(doctor1);
    const doc2Keys = await cryptoMod.deriveKeypairFromWallet(doctor2);
    const patKeys = await cryptoMod.deriveKeypairFromWallet(patient1);
    const aesKey = await cryptoMod.generateAESKey();

    await reportRegistry
      .connect(doctor1)
      .createReport(
        hash,
        patient1.address,
        "Shared Report",
        "QmSharedCid",
        hash,
        ethers.hexlify(await cryptoMod.wrapKey(aesKey, doc1Keys.publicKey)),
        ethers.hexlify(await cryptoMod.wrapKey(aesKey, patKeys.publicKey))
      );

    const doc2Wrap = ethers.hexlify(await cryptoMod.wrapKey(aesKey, doc2Keys.publicKey));
    await reportRegistry.connect(patient1).grantAccess(hash, doctor2.address, doc2Wrap);
    const before = await callGetReportForCaller(hash, doctor2.address);
    expect(before[0]).to.equal("QmSharedCid");

    await reportRegistry.connect(patient1).revokeAccess(hash, doctor2.address);
    await expect(callGetReportForCaller(hash, doctor2.address)).to.be.revertedWithCustomError(
      reportRegistry,
      "NotAuthorizedCaller"
    );

    // Deactivated doctor also loses role & ability to issue reports
    await accessControl.connect(admin).deactivateUser(doctor1.address);
    expect(await accessControl.isActiveDoctor(doctor1.address)).to.equal(false);
    const hash2 = cryptoMod.sha256Hex(new TextEncoder().encode("Second PDF"));
    await expect(
      reportRegistry
        .connect(doctor1)
        .createReport(hash2, patient1.address, "Blocked Report", "QmCid2", hash2, "0x01", "0x01")
    ).to.be.revertedWithCustomError(reportRegistry, "NotAuthorizedDoctor");
  });

  it("SEC-3: User without proper role cannot call restricted functions", async function () {
    const hash = cryptoMod.sha256Hex(new TextEncoder().encode("Role gate test"));
    await expect(accessControl.connect(attacker).onboardDoctor(attacker.address, "Evil")).to.be.revertedWithCustomError(
      accessControl,
      "OnlyAdmin"
    );
    await expect(accessControl.connect(patient1).onboardPatient(attacker.address, "Evil")).to.be.revertedWithCustomError(
      accessControl,
      "OnlyAdmin"
    );
    await expect(accessControl.connect(doctor1).deactivateUser(patient1.address)).to.be.revertedWithCustomError(
      accessControl,
      "OnlyAdmin"
    );
    await expect(
      accessControl.connect(attacker).publishKey("0x04" + "11".repeat(64))
    ).to.be.revertedWithCustomError(accessControl, "UserNotFound");
    await expect(
      reportRegistry.connect(patient1).createReport(hash, patient1.address, "Self Report", "QmCid", hash, "0x01", "0x01")
    ).to.be.revertedWithCustomError(reportRegistry, "NotAuthorizedDoctor");

    // Create valid report, then test unauthorized grant/revoke/revokeReport
    await reportRegistry
      .connect(doctor1)
      .createReport(hash, patient1.address, "Valid", "QmCid", hash, "0x01", "0x01");

    await expect(reportRegistry.connect(attacker).grantAccess(hash, doctor2.address, "0x01")).to.be.revertedWithCustomError(
      reportRegistry,
      "NotAuthorizedCaller"
    );
    await expect(reportRegistry.connect(attacker).revokeAccess(hash, doctor2.address)).to.be.revertedWithCustomError(
      reportRegistry,
      "NotAuthorizedCaller"
    );
    await expect(reportRegistry.connect(patient1).revokeReport(hash)).to.be.revertedWithCustomError(
      reportRegistry,
      "NotAuthorizedOrAdmin"
    );
  });

  it("SEC-4: One flipped byte in AES-256-GCM ciphertext is rejected", async function () {
    const plaintext = new TextEncoder().encode("Patient diagnosis: healthy sinus rhythm");
    const aesKey = await cryptoMod.generateAESKey();
    const encrypted = await cryptoMod.encryptAES(plaintext, aesKey);

    // Flip 1 bit in the ciphertext body (after the 12-byte IV)
    const tampered = new Uint8Array(encrypted);
    tampered[20] ^= 0x01;

    let failed = false;
    try {
      await cryptoMod.decryptAES(tampered, aesKey);
    } catch {
      failed = true;
    }
    expect(failed).to.equal(true);
  });

  it("SEC-5: Modified file no longer matches the on-chain SHA-256 hash", async function () {
    const original = new TextEncoder().encode("Original immutable medical report bytes");
    const modified = new TextEncoder().encode("Original immutable medical report byteX");
    const origHash = cryptoMod.sha256Hex(original);
    const modHash = cryptoMod.sha256Hex(modified);

    await reportRegistry
      .connect(doctor1)
      .createReport(origHash, patient1.address, "Integrity Test", "QmCidInt", origHash, "0x01", "0x01");

    const origVerify = await reportRegistry.verifyReport(origHash);
    expect(origVerify[0]).to.equal(true);

    const modVerify = await reportRegistry.verifyReport(modHash);
    expect(modVerify[0]).to.equal(false);
    expect(modHash).to.not.equal(origHash);
  });

  it("SEC-6: Replayed or duplicate transaction behavior is blocked or idempotent as implemented", async function () {
    const hash = cryptoMod.sha256Hex(new TextEncoder().encode("Replay test payload"));
    const hashAlt = cryptoMod.sha256Hex(new TextEncoder().encode("Different report ID"));

    await reportRegistry
      .connect(doctor1)
      .createReport(hash, patient1.address, "Replay Test", "QmCidRep", hash, "0x01", "0x01");

    // Duplicate reportId
    await expect(
      reportRegistry.connect(doctor1).createReport(hash, patient1.address, "Replay", "QmCidRep", hashAlt, "0x01", "0x01")
    ).to.be.revertedWithCustomError(reportRegistry, "ReportAlreadyExists");

    // New reportId with duplicate content sha256Hash
    await expect(
      reportRegistry.connect(doctor1).createReport(hashAlt, patient1.address, "Replay", "QmCidRep", hash, "0x01", "0x01")
    ).to.be.revertedWithCustomError(reportRegistry, "HashAlreadyExists");

    // Duplicate grantAccess
    await reportRegistry.connect(patient1).grantAccess(hash, doctor2.address, "0x02");
    await expect(
      reportRegistry.connect(patient1).grantAccess(hash, doctor2.address, "0x02")
    ).to.be.revertedWithCustomError(reportRegistry, "DuplicateGrant");

    // Duplicate doctor onboarding
    await expect(
      accessControl.connect(admin).onboardDoctor(doctor1.address, "Dr. Duplicate")
    ).to.be.revertedWithCustomError(accessControl, "UserAlreadyExists");

    // Double revokeAccess is an idempotent no-op (does not revert)
    await reportRegistry.connect(patient1).revokeAccess(hash, doctor2.address);
    await expect(reportRegistry.connect(patient1).revokeAccess(hash, doctor2.address)).to.not.be.reverted;

    // Double revokeReport reverts
    await reportRegistry.connect(doctor1).revokeReport(hash);
    await expect(reportRegistry.connect(doctor1).revokeReport(hash)).to.be.revertedWithCustomError(
      reportRegistry,
      "ReportRevokedError"
    );
  });

  it("SEC-7: Wrong private key cannot unwrap the ECIES key", async function () {
    const patKeys = await cryptoMod.deriveKeypairFromWallet(patient1);
    const attackerKeys = await cryptoMod.deriveKeypairFromWallet(attacker);
    const aesKey = await cryptoMod.generateAESKey();
    const wrappedForPatient = await cryptoMod.wrapKey(aesKey, patKeys.publicKey);

    let failed = false;
    try {
      await cryptoMod.unwrapKey(wrappedForPatient, attackerKeys.privateKey);
    } catch {
      failed = true;
    }
    expect(failed).to.equal(true);
  });
});
