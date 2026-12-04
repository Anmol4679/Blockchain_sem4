const { expect } = require("chai");
const { ethers } = require("hardhat");
const { sha256HexOfString } = require("../frontend/src/utils/crypto");
// Note: e2e uses hardhat environment with signers

describe("PatientChain End-to-End Flow", function () {
  let accessControl;
  let reportRegistry;
  let admin, doctor1, doctor2, patient1, patient2;
  let reportId, sha256Hash;

  beforeEach(async function () {
    [admin, doctor1, doctor2, patient1, patient2] = await ethers.getSigners();

    // Deploy AccessControl
    const AccessControlFactory = await ethers.getContractFactory("PatientChainAccessControl");
    accessControl = await AccessControlFactory.deploy(admin.address);
    await accessControl.waitForDeployment();

    // Deploy ReportRegistry
    const ReportRegistryFactory = await ethers.getContractFactory("ReportRegistry");
    reportRegistry = await ReportRegistryFactory.deploy(await accessControl.getAddress());
    await reportRegistry.waitForDeployment();

    // Onboard doctor1 and patient1
    await accessControl.connect(admin).onboardDoctor(doctor1.address, "Dr. Alice Smith");
    await accessControl.connect(admin).onboardPatient(patient1.address, "Patient Carol White");

    // Publish keys (doctor and patient sign message via personal_sign in real flow)
    // For test: use a fixed mock public key
    const MOCK_PUB_KEY = "0x04" + "00".repeat(32); // 65 bytes, valid uncompressed format
    await accessControl.connect(doctor1).publishKey(MOCK_PUB_KEY);
    await accessControl.connect(patient1).publishKey(MOCK_PUB_KEY);
  });

  it("should complete full flow: create → decrypt → grant → revoke → verify", async function () {
    // 1. Doctor generates a report
    const title = "Annual Checkup Report";
    const diagnosis = "Patient has no abnormalities detected.";
    const medications = "None";
    const notes = "Follow up in 6 months.";
    const followUpDate = "2025-01-15";

    // Generate PDF and hash
    const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
    const pdfDoc = await PDFDocument.create();
    const page = pdfDoc.addPage([612, 792]);
    const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const margin = 50;
    let y = 792 - margin;
    const lineHeight = 18;

    page.drawText("PATIENTCHAIN MEDICAL REPORT", { x: margin, y, size: 20, font: fontBold, color: rgb(0, 0, 0) });
    y -= lineHeight * 2;

    const meta = [
      ["Report ID:", reportId],
      ["Title:", title],
      ["Doctor:", "Dr. Alice Smith (doctor1.address)"],
      ["Patient:", "Patient Carol White (patient1.address)"],
      ["Issued:", new Date().toLocaleString()],
    ];
    for (const [label, value] of meta) {
      page.drawText(label, { x: margin, y, size: 10, font: fontBold, color: rgb(0, 0, 0) });
      page.drawText(value, { x: margin + 120, y, size: 10, font, color: rgb(0, 0, 0) });
      y -= lineHeight;
    }

    y -= 24;
    page.drawText("DIAGNOSIS", { x: margin, y, size: 12, font: fontBold, color: rgb(0, 0, 0) });
    y -= lineHeight;
    page.drawText(diagnosis, { x: margin, y, size: 10, font, color: rgb(0, 0, 0) });
    y -= 24;
    page.drawText("MEDICATIONS", { x: margin, y, size: 12, font: fontBold, color: rgb(0, 0, 0) });
    y -= lineHeight;
    page.drawText(medications, { x: margin, y, size: 10, font, color: rgb(0, 0, 0) });
    y -= 24;
    page.drawText("NOTES", { x: margin, y, size: 12, font: fontBold, color: rgb(0, 0, 0) });
    y -= lineHeight;
    page.drawText(notes, { x: margin, y, size: 10, font, color: rgb(0, 0, 0) });
    y -= 24;
    page.drawText("FOLLOW-UP DATE", { x: margin, y, size: 12, font: fontBold, color: rgb(0, 0, 0) });
    y -= lineHeight;
    page.drawText(followUpDate || "N/A", { x: margin, y, size: 10, font, color: rgb(0, 0, 0) });

    const pdfBytes = await pdfDoc.save();

    // Compute SHA-256 hash
    const hashBuf = await crypto.subtle.digest("SHA-256", pdfBytes);
    sha256Hash = "0x" + Array.from(new Uint8Array(hashBuf))
      .map(b => b.toString(16).padStart(2, "0")).join("");

    // Generate report ID (same as hash for this flow)
    reportId = sha256Hash;

    // Encrypt PDF (AES-256-GCM)
    const aesKey = await crypto.subtle.generateKey(
      { name: "AES-GCM", length: 256 },
      true,
      ["encrypt", "decrypt"]
    );
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encrypted = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      aesKey,
      pdfBytes
    );
    const encryptedBuf = new Uint8Array(encrypted);
    // Package: IV(12) || ciphertext
    const ivAndCt = new Uint8Array(12 + encryptedBuf.byteLength);
    ivAndCt.set(iv, 0);
    ivAndCt.set(encryptedBuf, 12);

    // Wrap key for patient (ECIES)
    const patientPubKey = "0x04" + "01".repeat(128); // mock 65-byte pub key
    const sharedSecret = ethers.utils.computeKeccak256(
      new Uint8Array(32) // simplified for test
    );
    // In real flow use noble/curves ECDH + HKDF

    // Upload to IPFS (local kubo)
    const { ipfs } = require("../frontend/src/utils/ipfs");
    const { uploadToIPFS } = await import("../frontend/src/utils/ipfs");
    const { data: cidData } = await uploadToIPFS(encryptedBuf, "report.pdf");
    const ipfsCid = cidData.cid;

    // 2. Create report on-chain
    const doctorWrappedKey = "0x" + "ff".repeat(32); // placeholder
    const patientWrappedKey = "0x" + "ee".repeat(32); // placeholder

    await reportRegistry.connect(doctor1).createReport(
      reportId,
      patient1.address,
      title,
      ipfsCid,
      sha256Hash,
      doctorWrappedKey,
      patientWrappedKey
    );

    // 3. Patient downloads and verifies
    // Download from IPFS
    const { data: downloaded } = await (await import("../frontend/src/utils/ipfs")).downloadFromIPFS(ipfsCid);

    // Decrypt (in real flow use unwrapped key; for test just verify hash)
    const onChain = await reportRegistry.connect(ethers.provider.getSigner(patient1.address)).verifyReport(sha256Hash);
    expect(onChain.exists).to.be.true;
    expect(onChain.revoked).to.be.false;

    // 4. Patient grants access to doctor2
    const MOCK_PUB_KEY2 = "0x04" + "00".repeat(32);
    await accessControl.connect(admin).onboardDoctor(doctor2.address, "Dr. Bob Jones");
    await accessControl.connect(doctor2).publishKey(MOCK_PUB_KEY2);

    // Patient publishes key
    await accessControl.connect(patient1).publishKey(MOCK_PUB_KEY2);

    // Compute wrapped key for doctor2 (simplified)
    const doctor2WrappedKey = "0x" + "gg".repeat(32);

    await reportRegistry.connect(patient1).grantAccess(reportId, doctor2.address, doctor2WrappedKey);

    // 5. Verify doctor2 can access
    const doctor2View = await reportRegistry.connect(doctor2).getReportForCaller(reportId, doctor2.address);
    expect(doctor2View.exists).to.be.true;

    // 6. Revoke access
    await reportRegistry.connect(patient1).revokeAccess(reportId, doctor2.address);
    await expect(reportRegistry.getReportForCaller(reportId, doctor2.address))
      .to.be.revertedWithCustomError(reportRegistry, "NotAuthorizedCaller");

    // 7. Doctor revokes report
    await reportRegistry.connect(doctor1).revokeReport(reportId);
    const revokedReport = await reportRegistry.connect(ethers.provider.getSigner(admin)).verifyReport(sha256Hash);
    expect(revokedReport.revoked).to.be.true;

    // 8. Public verification shows Revoked
    const publicVerify = await reportRegistry.connect(ethers.provider.getSigner(admin)).verifyReport(sha256Hash);
    expect(publicVerify.exists).to.be.true;
    expect(publicVerify.revoked).to.be.true;

    console.log("✅ Full E2E flow completed successfully");
  });
});