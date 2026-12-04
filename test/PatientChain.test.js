const { expect } = require("chai");
const { ethers } = require("hardhat");
const { ZeroHash, ZeroAddress } = ethers;
const { sha256 } = require("@noble/hashes/sha256");

// SHA-256 everywhere (synchronous via @noble/hashes)
// Import: import { sha256 } from '@noble/hashes/sha256'
// Usage: "0x" + Buffer.from(sha256(new TextEncoder().encode(s))).toString('hex')
function sha256HexOfString(s) {
  const data = new TextEncoder().encode(s);
  const hash = sha256(data);
  return "0x" + Buffer.from(hash).toString('hex');
}

describe("PatientChain", function () {
  let accessControl;
  let reportRegistry;
  let admin, doctor1, doctor2, patient1, patient2, unauthorized, publicVerifier;

  // Sample data
  const DOCTOR1_NAME = "Dr. Alice Smith";
  const DOCTOR2_NAME = "Dr. Bob Jones";
  const PATIENT1_NAME = "Patient Carol White";
  const PATIENT2_NAME = "Patient David Brown";
  const REPORT_TITLE = "Annual Checkup Report";
  const REPORT_TITLE_2 = "Follow-up Consultation";
  const SAMPLE_IPFS_CID = "QmTest1234567890abcdef";
  const SAMPLE_SHA256 = sha256HexOfString("sample pdf content for hashing");
  const SAMPLE_SHA256_2 = sha256HexOfString("different pdf content for hashing");
  const INVALID_SHA256 = ZeroHash;

  // Mock wrapped keys (ECIES format: ephemeralPub(65) || iv(12) || ct)
  const MOCK_DOCTOR_WRAPPED_KEY = ethers.hexlify(ethers.toUtf8Bytes("mock-doctor-wrapped-key-32bytes!!"));
  const MOCK_PATIENT_WRAPPED_KEY = ethers.hexlify(ethers.toUtf8Bytes("mock-patient-wrapped-key-32bytes!!"));
  const MOCK_DOCTOR2_WRAPPED_KEY = ethers.hexlify(ethers.toUtf8Bytes("mock-doctor2-wrapped-key-32bytes!"));
  const MOCK_REPORT_ID = sha256HexOfString("report-id-1");
  const MOCK_REPORT_ID_2 = sha256HexOfString("report-id-2");
  const DUPLICATE_REPORT_ID = MOCK_REPORT_ID;
  const DUPLICATE_SHA256 = SAMPLE_SHA256;

  // P-256 uncompressed public key (65 bytes: 0x04 + 32-byte x + 32-byte y)
  const MOCK_PUB_KEY = "0x04" + "1".repeat(128); // 65 bytes

  // Helper to call getReportForCaller with a specific from address
  async function getReportForCaller(reportId, fromAddress) {
    // Use the provider directly with a custom from address
    const data = reportRegistry.interface.encodeFunctionData("getReportForCaller", [reportId]);
    const result = await ethers.provider.call({
      to: await reportRegistry.getAddress(),
      data,
      from: fromAddress
    });
    return reportRegistry.interface.decodeFunctionResult("getReportForCaller", result);
  }

  beforeEach(async function () {
    [admin, doctor1, doctor2, patient1, patient2, unauthorized, publicVerifier] = await ethers.getSigners();

    // Deploy AccessControl
    const AccessControlFactory = await ethers.getContractFactory("PatientChainAccessControl");
    accessControl = await AccessControlFactory.deploy(admin.address);
    await accessControl.waitForDeployment();

    // Deploy ReportRegistry
    const ReportRegistryFactory = await ethers.getContractFactory("ReportRegistry");
    reportRegistry = await ReportRegistryFactory.deploy(await accessControl.getAddress());
    await reportRegistry.waitForDeployment();

    // Onboard doctor1 and patient1
    await accessControl.connect(admin).onboardDoctor(doctor1.address, DOCTOR1_NAME);
    await accessControl.connect(admin).onboardPatient(patient1.address, PATIENT1_NAME);

    // Publish keys for doctor1 and patient1
    await accessControl.connect(doctor1).publishKey(MOCK_PUB_KEY);
    await accessControl.connect(patient1).publishKey(MOCK_PUB_KEY);
  });

  describe("PatientChainAccessControl - Role Onboarding & Deactivation", function () {
    it("should onboard a doctor and emit DoctorOnboarded", async function () {
      const newDoctor = unauthorized;
      await expect(accessControl.connect(admin).onboardDoctor(newDoctor.address, "Dr. New"))
        .to.emit(accessControl, "DoctorOnboarded")
        .withArgs(newDoctor.address, "Dr. New", admin.address);

      expect(await accessControl.hasRole(await accessControl.DOCTOR_ROLE(), newDoctor.address)).to.be.true;
      expect(await accessControl.isActiveDoctor(newDoctor.address)).to.be.true;
      const profile = await accessControl.getUser(newDoctor.address);
      expect(profile.name).to.equal("Dr. New");
      expect(profile.active).to.be.true;
    });

    it("should onboard a patient and emit PatientOnboarded", async function () {
      const newPatient = unauthorized;
      await expect(accessControl.connect(admin).onboardPatient(newPatient.address, "Patient New"))
        .to.emit(accessControl, "PatientOnboarded")
        .withArgs(newPatient.address, "Patient New", admin.address);

      expect(await accessControl.hasRole(await accessControl.PATIENT_ROLE(), newPatient.address)).to.be.true;
      expect(await accessControl.isActivePatient(newPatient.address)).to.be.true;
    });

    it("should reject onboarding with zero address", async function () {
      await expect(accessControl.connect(admin).onboardDoctor(ZeroAddress, "Dr. Zero"))
        .to.be.revertedWithCustomError(accessControl, "InvalidAddress");
      await expect(accessControl.connect(admin).onboardPatient(ZeroAddress, "Patient Zero"))
        .to.be.revertedWithCustomError(accessControl, "InvalidAddress");
    });

    it("should reject onboarding with empty name", async function () {
      await expect(accessControl.connect(admin).onboardDoctor(unauthorized.address, ""))
        .to.be.revertedWithCustomError(accessControl, "InvalidName");
    });

    it("should reject duplicate onboarding", async function () {
      await expect(accessControl.connect(admin).onboardDoctor(doctor1.address, "Dr. Duplicate"))
        .to.be.revertedWithCustomError(accessControl, "UserAlreadyExists");
    });

    it("should reject non-admin onboarding", async function () {
      await expect(accessControl.connect(doctor1).onboardDoctor(unauthorized.address, "Dr. Hack"))
        .to.be.revertedWithCustomError(accessControl, "OnlyAdmin");
    });

    it("should publish key and emit KeyPublished", async function () {
      await expect(accessControl.connect(doctor1).publishKey(MOCK_PUB_KEY))
        .to.emit(accessControl, "KeyPublished")
        .withArgs(doctor1.address, MOCK_PUB_KEY);

      const pubKey = await accessControl.getPublicKey(doctor1.address);
      expect(pubKey).to.equal(MOCK_PUB_KEY);
    });

    it("should reject key publish with wrong length", async function () {
      await expect(accessControl.connect(doctor1).publishKey("0x04" + "1".repeat(126)))
        .to.be.revertedWithCustomError(accessControl, "InvalidPublicKey");
    });

    it("should reject key publish with wrong prefix", async function () {
      await expect(accessControl.connect(doctor1).publishKey("0x02" + "1".repeat(128)))
        .to.be.revertedWithCustomError(accessControl, "InvalidPublicKey");
    });

    it("should reject key publish from non-onboarded user", async function () {
      await expect(accessControl.connect(unauthorized).publishKey(MOCK_PUB_KEY))
        .to.be.revertedWithCustomError(accessControl, "UserNotFound");
    });

    it("should deactivate user and emit UserDeactivated", async function () {
      await expect(accessControl.connect(admin).deactivateUser(doctor1.address))
        .to.emit(accessControl, "UserDeactivated")
        .withArgs(doctor1.address, admin.address);

      expect(await accessControl.isActiveDoctor(doctor1.address)).to.be.false;
      expect(await accessControl.hasRole(await accessControl.DOCTOR_ROLE(), doctor1.address)).to.be.false;
      const profile = await accessControl.getUser(doctor1.address);
      expect(profile.active).to.be.false;
      expect(profile.name).to.equal(DOCTOR1_NAME); // Profile preserved
    });

    it("should reject deactivation of non-existent user", async function () {
      await expect(accessControl.connect(admin).deactivateUser(unauthorized.address))
        .to.be.revertedWithCustomError(accessControl, "UserNotFound");
    });

    it("should reject deactivation of already inactive user", async function () {
      await accessControl.connect(admin).deactivateUser(doctor1.address);
      await expect(accessControl.connect(admin).deactivateUser(doctor1.address))
        .to.be.revertedWithCustomError(accessControl, "UserNotActive");
    });

    it("should return correct roleOf", async function () {
      expect(await accessControl.roleOf(admin.address)).to.equal("admin");
      expect(await accessControl.roleOf(doctor1.address)).to.equal("doctor");
      expect(await accessControl.roleOf(patient1.address)).to.equal("patient");
      expect(await accessControl.roleOf(unauthorized.address)).to.equal("none");
    });

    it("should return paginated doctors and patients", async function () {
      await accessControl.connect(admin).onboardDoctor(doctor2.address, DOCTOR2_NAME);
      await accessControl.connect(admin).onboardPatient(patient2.address, PATIENT2_NAME);

      const doctors = await accessControl.getAllDoctors(0, 10);
      expect(doctors.length).to.equal(2);
      expect(doctors[0].wallet).to.equal(doctor1.address);
      expect(doctors[1].wallet).to.equal(doctor2.address);

      const patients = await accessControl.getAllPatients(0, 10);
      expect(patients.length).to.equal(2);
      expect(patients[0].wallet).to.equal(patient1.address);
      expect(patients[1].wallet).to.equal(patient2.address);

      // Test pagination
      const page1 = await accessControl.getAllDoctors(0, 1);
      expect(page1.length).to.equal(1);
      const page2 = await accessControl.getAllDoctors(1, 1);
      expect(page2.length).to.equal(1);
      expect(page2[0].wallet).to.equal(doctor2.address);
    });

    it("should get doctor/patient counts", async function () {
      expect(await accessControl.getDoctorCount()).to.equal(1);
      expect(await accessControl.getPatientCount()).to.equal(1);
      await accessControl.connect(admin).onboardDoctor(doctor2.address, DOCTOR2_NAME);
      await accessControl.connect(admin).onboardPatient(patient2.address, PATIENT2_NAME);
      expect(await accessControl.getDoctorCount()).to.equal(2);
      expect(await accessControl.getPatientCount()).to.equal(2);
    });
  });

  describe("ReportRegistry - Report Creation", function () {
    it("should create a report and emit ReportCreated", async function () {
      const block = await ethers.provider.getBlock("latest");
      const expectedTimestamp = block.timestamp + 1; // Next block

      const tx = await reportRegistry.connect(doctor1).createReport(
        MOCK_REPORT_ID,
        patient1.address,
        REPORT_TITLE,
        SAMPLE_IPFS_CID,
        SAMPLE_SHA256,
        MOCK_DOCTOR_WRAPPED_KEY,
        MOCK_PATIENT_WRAPPED_KEY
      );
      const receipt = await tx.wait();
      const blockAfter = await ethers.provider.getBlock(receipt.blockNumber);

      await expect(tx)
        .to.emit(reportRegistry, "ReportCreated")
        .withArgs(MOCK_REPORT_ID, SAMPLE_SHA256, doctor1.address, patient1.address, REPORT_TITLE, SAMPLE_IPFS_CID, blockAfter.timestamp);
    });

    it("should reject report creation by non-doctor", async function () {
      await expect(
        reportRegistry.connect(patient1).createReport(
          MOCK_REPORT_ID,
          patient1.address,
          REPORT_TITLE,
          SAMPLE_IPFS_CID,
          SAMPLE_SHA256,
          MOCK_DOCTOR_WRAPPED_KEY,
          MOCK_PATIENT_WRAPPED_KEY
        )
      ).to.be.revertedWithCustomError(reportRegistry, "NotAuthorizedDoctor");
    });

    it("should reject report creation for inactive patient", async function () {
      await accessControl.connect(admin).deactivateUser(patient1.address);
      await expect(
        reportRegistry.connect(doctor1).createReport(
          MOCK_REPORT_ID,
          patient1.address,
          REPORT_TITLE,
          SAMPLE_IPFS_CID,
          SAMPLE_SHA256,
          MOCK_DOCTOR_WRAPPED_KEY,
          MOCK_PATIENT_WRAPPED_KEY
        )
      ).to.be.revertedWithCustomError(reportRegistry, "PatientNotActive");
    });

    it("should reject report creation for patient without published key", async function () {
      await accessControl.connect(admin).onboardPatient(patient2.address, PATIENT2_NAME);
      // patient2 has no key published
      await expect(
        reportRegistry.connect(doctor1).createReport(
          MOCK_REPORT_ID,
          patient2.address,
          REPORT_TITLE,
          SAMPLE_IPFS_CID,
          SAMPLE_SHA256,
          MOCK_DOCTOR_WRAPPED_KEY,
          MOCK_PATIENT_WRAPPED_KEY
        )
      ).to.be.revertedWithCustomError(reportRegistry, "PatientKeyNotPublished");
    });

    it("should reject duplicate reportId", async function () {
      await reportRegistry.connect(doctor1).createReport(
        MOCK_REPORT_ID,
        patient1.address,
        REPORT_TITLE,
        SAMPLE_IPFS_CID,
        SAMPLE_SHA256,
        MOCK_DOCTOR_WRAPPED_KEY,
        MOCK_PATIENT_WRAPPED_KEY
      );

      await expect(
        reportRegistry.connect(doctor1).createReport(
          DUPLICATE_REPORT_ID,
          patient1.address,
          REPORT_TITLE_2,
          SAMPLE_IPFS_CID,
          SAMPLE_SHA256_2,
          MOCK_DOCTOR_WRAPPED_KEY,
          MOCK_PATIENT_WRAPPED_KEY
        )
      ).to.be.revertedWithCustomError(reportRegistry, "ReportAlreadyExists");
    });

    it("should reject duplicate sha256Hash", async function () {
      await reportRegistry.connect(doctor1).createReport(
        MOCK_REPORT_ID,
        patient1.address,
        REPORT_TITLE,
        SAMPLE_IPFS_CID,
        SAMPLE_SHA256,
        MOCK_DOCTOR_WRAPPED_KEY,
        MOCK_PATIENT_WRAPPED_KEY
      );

      await expect(
        reportRegistry.connect(doctor1).createReport(
          MOCK_REPORT_ID_2,
          patient1.address,
          REPORT_TITLE_2,
          SAMPLE_IPFS_CID,
          DUPLICATE_SHA256,
          MOCK_DOCTOR_WRAPPED_KEY,
          MOCK_PATIENT_WRAPPED_KEY
        )
      ).to.be.revertedWithCustomError(reportRegistry, "HashAlreadyExists");
    });

    it("should reject invalid inputs (zero reportId, zero hash, empty title, empty CID, empty wrapped keys)", async function () {
      await expect(
        reportRegistry.connect(doctor1).createReport(
          ZeroHash,
          patient1.address,
          REPORT_TITLE,
          SAMPLE_IPFS_CID,
          SAMPLE_SHA256,
          MOCK_DOCTOR_WRAPPED_KEY,
          MOCK_PATIENT_WRAPPED_KEY
        )
      ).to.be.revertedWithCustomError(reportRegistry, "InvalidReportId");

      await expect(
        reportRegistry.connect(doctor1).createReport(
          MOCK_REPORT_ID,
          patient1.address,
          REPORT_TITLE,
          SAMPLE_IPFS_CID,
          ZeroHash,
          MOCK_DOCTOR_WRAPPED_KEY,
          MOCK_PATIENT_WRAPPED_KEY
        )
      ).to.be.revertedWithCustomError(reportRegistry, "InvalidHash");

      await expect(
        reportRegistry.connect(doctor1).createReport(
          MOCK_REPORT_ID,
          patient1.address,
          "",
          SAMPLE_IPFS_CID,
          SAMPLE_SHA256,
          MOCK_DOCTOR_WRAPPED_KEY,
          MOCK_PATIENT_WRAPPED_KEY
        )
      ).to.be.revertedWithCustomError(reportRegistry, "InvalidTitle");

      await expect(
        reportRegistry.connect(doctor1).createReport(
          MOCK_REPORT_ID,
          patient1.address,
          REPORT_TITLE,
          "",
          SAMPLE_SHA256,
          MOCK_DOCTOR_WRAPPED_KEY,
          MOCK_PATIENT_WRAPPED_KEY
        )
      ).to.be.revertedWithCustomError(reportRegistry, "InvalidCID");

      await expect(
        reportRegistry.connect(doctor1).createReport(
          MOCK_REPORT_ID,
          patient1.address,
          REPORT_TITLE,
          SAMPLE_IPFS_CID,
          SAMPLE_SHA256,
          "0x",
          MOCK_PATIENT_WRAPPED_KEY
        )
      ).to.be.revertedWithCustomError(reportRegistry, "InvalidWrappedKey");

      await expect(
        reportRegistry.connect(doctor1).createReport(
          MOCK_REPORT_ID,
          patient1.address,
          REPORT_TITLE,
          SAMPLE_IPFS_CID,
          SAMPLE_SHA256,
          MOCK_DOCTOR_WRAPPED_KEY,
          "0x"
        )
      ).to.be.revertedWithCustomError(reportRegistry, "InvalidWrappedKey");
    });

    it("should authorize both issuing doctor and patient automatically", async function () {
      await reportRegistry.connect(doctor1).createReport(
        MOCK_REPORT_ID,
        patient1.address,
        REPORT_TITLE,
        SAMPLE_IPFS_CID,
        SAMPLE_SHA256,
        MOCK_DOCTOR_WRAPPED_KEY,
        MOCK_PATIENT_WRAPPED_KEY
      );

      // Doctor can access
      const doctorView = await getReportForCaller(MOCK_REPORT_ID, doctor1.address);
      expect(doctorView.wrappedKey).to.equal(MOCK_DOCTOR_WRAPPED_KEY);

      // Patient can access
      const patientView = await getReportForCaller(MOCK_REPORT_ID, patient1.address);
      expect(patientView.wrappedKey).to.equal(MOCK_PATIENT_WRAPPED_KEY);

      // Unauthorized cannot access
      await expect(getReportForCaller(MOCK_REPORT_ID, unauthorized.address))
        .to.be.rejectedWith("NotAuthorizedCaller");
    });
  });

  describe("ReportRegistry - Grant Access", function () {
    beforeEach(async function () {
      await reportRegistry.connect(doctor1).createReport(
        MOCK_REPORT_ID,
        patient1.address,
        REPORT_TITLE,
        SAMPLE_IPFS_CID,
        SAMPLE_SHA256,
        MOCK_DOCTOR_WRAPPED_KEY,
        MOCK_PATIENT_WRAPPED_KEY
      );
      // Onboard doctor2 (key NOT published by default)
      await accessControl.connect(admin).onboardDoctor(doctor2.address, DOCTOR2_NAME);
    });

    async function publishDoctor2Key() {
      await accessControl.connect(doctor2).publishKey(MOCK_PUB_KEY);
    }

    it("should allow patient to grant access to a doctor", async function () {
      await publishDoctor2Key();
      await expect(
        reportRegistry.connect(patient1).grantAccess(MOCK_REPORT_ID, doctor2.address, MOCK_DOCTOR2_WRAPPED_KEY)
      ).to.emit(reportRegistry, "AccessGranted")
        .withArgs(MOCK_REPORT_ID, doctor2.address, patient1.address);

      const accessList = await reportRegistry.getAccessList(MOCK_REPORT_ID);
      expect(accessList).to.include(doctor2.address);

      const doctor2View = await getReportForCaller(MOCK_REPORT_ID, doctor2.address);
      expect(doctor2View.wrappedKey).to.equal(MOCK_DOCTOR2_WRAPPED_KEY);
    });

    it("should allow issuing doctor to grant access to another doctor", async function () {
      await publishDoctor2Key();
      await expect(
        reportRegistry.connect(doctor1).grantAccess(MOCK_REPORT_ID, doctor2.address, MOCK_DOCTOR2_WRAPPED_KEY)
      ).to.emit(reportRegistry, "AccessGranted")
        .withArgs(MOCK_REPORT_ID, doctor2.address, doctor1.address);
    });

    it("should reject grant by unauthorized caller", async function () {
      await expect(
        reportRegistry.connect(unauthorized).grantAccess(MOCK_REPORT_ID, doctor2.address, MOCK_DOCTOR2_WRAPPED_KEY)
      ).to.be.revertedWithCustomError(reportRegistry, "NotAuthorizedCaller");
    });

    it("should reject grant to non-doctor", async function () {
      await expect(
        reportRegistry.connect(patient1).grantAccess(MOCK_REPORT_ID, patient2.address, MOCK_DOCTOR2_WRAPPED_KEY)
      ).to.be.revertedWithCustomError(reportRegistry, "DoctorNotActive");
    });

    it("should reject grant to inactive doctor", async function () {
      await publishDoctor2Key();
      await accessControl.connect(admin).deactivateUser(doctor2.address);
      await expect(
        reportRegistry.connect(patient1).grantAccess(MOCK_REPORT_ID, doctor2.address, MOCK_DOCTOR2_WRAPPED_KEY)
      ).to.be.revertedWithCustomError(reportRegistry, "DoctorNotActive");
    });

    it("should reject grant to doctor without published key", async function () {
      // doctor2 onboarded but key not published
      await expect(
        reportRegistry.connect(patient1).grantAccess(MOCK_REPORT_ID, doctor2.address, MOCK_DOCTOR2_WRAPPED_KEY)
      ).to.be.revertedWithCustomError(reportRegistry, "DoctorKeyNotPublished");
    });

    it("should reject duplicate grant", async function () {
      await publishDoctor2Key();
      await reportRegistry.connect(patient1).grantAccess(MOCK_REPORT_ID, doctor2.address, MOCK_DOCTOR2_WRAPPED_KEY);
      await expect(
        reportRegistry.connect(patient1).grantAccess(MOCK_REPORT_ID, doctor2.address, MOCK_DOCTOR2_WRAPPED_KEY)
      ).to.be.revertedWithCustomError(reportRegistry, "DuplicateGrant");
    });

    it("should reject grant for non-existent report", async function () {
      await publishDoctor2Key();
      await expect(
        reportRegistry.connect(patient1).grantAccess(sha256HexOfString("nonexistent"), doctor2.address, MOCK_DOCTOR2_WRAPPED_KEY)
      ).to.be.revertedWithCustomError(reportRegistry, "ReportNotFound");
    });

    it("should reject grant for revoked report", async function () {
      await publishDoctor2Key();
      await reportRegistry.connect(doctor1).revokeReport(MOCK_REPORT_ID);
      await expect(
        reportRegistry.connect(patient1).grantAccess(MOCK_REPORT_ID, doctor2.address, MOCK_DOCTOR2_WRAPPED_KEY)
      ).to.be.revertedWithCustomError(reportRegistry, "ReportRevokedError");
    });

    it("should add report to doctor's sharedWith list", async function () {
      await publishDoctor2Key();
      await reportRegistry.connect(patient1).grantAccess(MOCK_REPORT_ID, doctor2.address, MOCK_DOCTOR2_WRAPPED_KEY);
      const shared = await reportRegistry.getReportsSharedWith(doctor2.address, 0, 10);
      expect(shared).to.include(MOCK_REPORT_ID);
    });
  });

  describe("ReportRegistry - Revoke Access", function () {
    beforeEach(async function () {
      await reportRegistry.connect(doctor1).createReport(
        MOCK_REPORT_ID,
        patient1.address,
        REPORT_TITLE,
        SAMPLE_IPFS_CID,
        SAMPLE_SHA256,
        MOCK_DOCTOR_WRAPPED_KEY,
        MOCK_PATIENT_WRAPPED_KEY
      );
      await accessControl.connect(admin).onboardDoctor(doctor2.address, DOCTOR2_NAME);
      await accessControl.connect(doctor2).publishKey(MOCK_PUB_KEY);
      await reportRegistry.connect(patient1).grantAccess(MOCK_REPORT_ID, doctor2.address, MOCK_DOCTOR2_WRAPPED_KEY);
    });

    it("should allow patient to revoke access", async function () {
      await expect(
        reportRegistry.connect(patient1).revokeAccess(MOCK_REPORT_ID, doctor2.address)
      ).to.emit(reportRegistry, "AccessRevoked")
        .withArgs(MOCK_REPORT_ID, doctor2.address, patient1.address);

      const accessList = await reportRegistry.getAccessList(MOCK_REPORT_ID);
      expect(accessList).not.to.include(doctor2.address);

      // Doctor2 can no longer access
      await expect(getReportForCaller(MOCK_REPORT_ID, doctor2.address))
        .to.be.rejectedWith("NotAuthorizedCaller");
    });

    it("should allow issuing doctor to revoke access", async function () {
      await expect(
        reportRegistry.connect(doctor1).revokeAccess(MOCK_REPORT_ID, doctor2.address)
      ).to.emit(reportRegistry, "AccessRevoked")
        .withArgs(MOCK_REPORT_ID, doctor2.address, doctor1.address);
    });

    it("should reject revoke by unauthorized caller", async function () {
      await expect(
        reportRegistry.connect(unauthorized).revokeAccess(MOCK_REPORT_ID, doctor2.address)
      ).to.be.revertedWithCustomError(reportRegistry, "NotAuthorizedCaller");
    });

    it("should reject revoke of patient (subject)", async function () {
      await expect(
        reportRegistry.connect(doctor1).revokeAccess(MOCK_REPORT_ID, patient1.address)
      ).to.be.revertedWithCustomError(reportRegistry, "CannotRevokeOwnerOrSubject");
    });

    it("should reject revoke of issuing doctor", async function () {
      await expect(
        reportRegistry.connect(patient1).revokeAccess(MOCK_REPORT_ID, doctor1.address)
      ).to.be.revertedWithCustomError(reportRegistry, "CannotRevokeOwnerOrSubject");
    });

    it("should remove from doctor's sharedWith list (swap-and-pop)", async function () {
      await reportRegistry.connect(patient1).revokeAccess(MOCK_REPORT_ID, doctor2.address);
      const shared = await reportRegistry.getReportsSharedWith(doctor2.address, 0, 10);
      expect(shared).not.to.include(MOCK_REPORT_ID);
    });

    it("should allow re-grant after revoke without duplicate", async function () {
      await reportRegistry.connect(patient1).revokeAccess(MOCK_REPORT_ID, doctor2.address);
      await expect(
        reportRegistry.connect(patient1).grantAccess(MOCK_REPORT_ID, doctor2.address, MOCK_DOCTOR2_WRAPPED_KEY)
      ).to.emit(reportRegistry, "AccessGranted");
    });
  });

  describe("ReportRegistry - Revoke Report", function () {
    beforeEach(async function () {
      await reportRegistry.connect(doctor1).createReport(
        MOCK_REPORT_ID,
        patient1.address,
        REPORT_TITLE,
        SAMPLE_IPFS_CID,
        SAMPLE_SHA256,
        MOCK_DOCTOR_WRAPPED_KEY,
        MOCK_PATIENT_WRAPPED_KEY
      );
    });

    it("should allow issuing doctor to revoke report", async function () {
      const block = await ethers.provider.getBlock("latest");
      const tx = await reportRegistry.connect(doctor1).revokeReport(MOCK_REPORT_ID);
      const receipt = await tx.wait();
      const blockAfter = await ethers.provider.getBlock(receipt.blockNumber);

      await expect(tx)
        .to.emit(reportRegistry, "ReportRevoked")
        .withArgs(MOCK_REPORT_ID, doctor1.address, blockAfter.timestamp);

      const report = await getReportForCaller(MOCK_REPORT_ID, doctor1.address);
      expect(report.revoked).to.be.true;
    });

    it("should allow admin to revoke report", async function () {
      await expect(
        reportRegistry.connect(admin).revokeReport(MOCK_REPORT_ID)
      ).to.emit(reportRegistry, "ReportRevoked");

      const report = await getReportForCaller(MOCK_REPORT_ID, doctor1.address);
      expect(report.revoked).to.be.true;
    });

    it("should reject revoke by non-issuing doctor", async function () {
      await accessControl.connect(admin).onboardDoctor(doctor2.address, DOCTOR2_NAME);
      await expect(
        reportRegistry.connect(doctor2).revokeReport(MOCK_REPORT_ID)
      ).to.be.revertedWithCustomError(reportRegistry, "NotAuthorizedOrAdmin");
    });

    it("should reject revoke by patient", async function () {
      await expect(
        reportRegistry.connect(patient1).revokeReport(MOCK_REPORT_ID)
      ).to.be.revertedWithCustomError(reportRegistry, "NotAuthorizedOrAdmin");
    });

    it("should reject revoke of already revoked report", async function () {
      await reportRegistry.connect(doctor1).revokeReport(MOCK_REPORT_ID);
      await expect(
        reportRegistry.connect(doctor1).revokeReport(MOCK_REPORT_ID)
      ).to.be.revertedWithCustomError(reportRegistry, "ReportRevokedError");
    });

    it("should reject revoke of non-existent report", async function () {
      await expect(
        reportRegistry.connect(doctor1).revokeReport(sha256HexOfString("nonexistent"))
      ).to.be.revertedWithCustomError(reportRegistry, "ReportNotFound");
    });
  });

  describe("ReportRegistry - getReportForCaller", function () {
    beforeEach(async function () {
      await reportRegistry.connect(doctor1).createReport(
        MOCK_REPORT_ID,
        patient1.address,
        REPORT_TITLE,
        SAMPLE_IPFS_CID,
        SAMPLE_SHA256,
        MOCK_DOCTOR_WRAPPED_KEY,
        MOCK_PATIENT_WRAPPED_KEY
      );
    });

    it("should revert for unauthorized caller", async function () {
      await expect(getReportForCaller(MOCK_REPORT_ID, unauthorized.address))
        .to.be.rejectedWith("NotAuthorizedCaller");
    });

    it("should return correct data for doctor", async function () {
      const result = await getReportForCaller(MOCK_REPORT_ID, doctor1.address);
      expect(result.ipfsCid).to.equal(SAMPLE_IPFS_CID);
      expect(result.wrappedKey).to.equal(MOCK_DOCTOR_WRAPPED_KEY);
      expect(result.doctor).to.equal(doctor1.address);
      expect(result.patient).to.equal(patient1.address);
      expect(result.title).to.equal(REPORT_TITLE);
      expect(result.revoked).to.be.false;
      expect(result.sha256Hash).to.equal(SAMPLE_SHA256);
    });

    it("should return correct data for patient", async function () {
      const result = await getReportForCaller(MOCK_REPORT_ID, patient1.address);
      expect(result.wrappedKey).to.equal(MOCK_PATIENT_WRAPPED_KEY);
    });

    it("should revert for non-existent report", async function () {
      await expect(getReportForCaller(sha256HexOfString("nonexistent"), doctor1.address))
        .to.be.rejectedWith("ReportNotFound");
    });
  });

  describe("ReportRegistry - verifyReport (Public)", function () {
    beforeEach(async function () {
      await reportRegistry.connect(doctor1).createReport(
        MOCK_REPORT_ID,
        patient1.address,
        REPORT_TITLE,
        SAMPLE_IPFS_CID,
        SAMPLE_SHA256,
        MOCK_DOCTOR_WRAPPED_KEY,
        MOCK_PATIENT_WRAPPED_KEY
      );
    });

    it("should return valid verification for existing report", async function () {
      const result = await reportRegistry.connect(publicVerifier).verifyReport(SAMPLE_SHA256);
      expect(result.exists).to.be.true;
      expect(result.revoked).to.be.false;
      expect(result.doctor).to.equal(doctor1.address);
      expect(result.patient).to.equal(patient1.address);
      expect(result.title).to.equal(REPORT_TITLE);
      expect(result.issuedAt).to.be.gt(0);
    });

    it("should return revoked=true after revokeReport", async function () {
      await reportRegistry.connect(doctor1).revokeReport(MOCK_REPORT_ID);
      const result = await reportRegistry.connect(publicVerifier).verifyReport(SAMPLE_SHA256);
      expect(result.exists).to.be.true;
      expect(result.revoked).to.be.true;
    });

    it("should return exists=false for unknown hash", async function () {
      const result = await reportRegistry.connect(publicVerifier).verifyReport(sha256HexOfString("unknown"));
      expect(result.exists).to.be.false;
      expect(result.revoked).to.be.false;
      expect(result.doctor).to.equal(ZeroAddress);
      expect(result.patient).to.equal(ZeroAddress);
      expect(result.title).to.equal("");
      expect(result.issuedAt).to.equal(0);
    });

    it("should never revert", async function () {
      // Even for zero hash
      const result = await reportRegistry.connect(publicVerifier).verifyReport(ZeroHash);
      expect(result.exists).to.be.false;
    });
  });

  describe("ReportRegistry - List Functions", function () {
    beforeEach(async function () {
      await reportRegistry.connect(doctor1).createReport(
        MOCK_REPORT_ID,
        patient1.address,
        REPORT_TITLE,
        SAMPLE_IPFS_CID,
        SAMPLE_SHA256,
        MOCK_DOCTOR_WRAPPED_KEY,
        MOCK_PATIENT_WRAPPED_KEY
      );
      await accessControl.connect(admin).onboardDoctor(doctor2.address, DOCTOR2_NAME);
      await accessControl.connect(doctor2).publishKey(MOCK_PUB_KEY);
      await reportRegistry.connect(patient1).grantAccess(MOCK_REPORT_ID, doctor2.address, MOCK_DOCTOR2_WRAPPED_KEY);
    });

    it("should return reports by patient", async function () {
      const reports = await reportRegistry.getReportsByPatient(patient1.address, 0, 10);
      expect(reports).to.include(MOCK_REPORT_ID);
    });

    it("should return reports by doctor (authored)", async function () {
      const reports = await reportRegistry.getReportsByDoctor(doctor1.address, 0, 10);
      expect(reports).to.include(MOCK_REPORT_ID);
    });

    it("should return reports shared with doctor", async function () {
      const reports = await reportRegistry.getReportsSharedWith(doctor2.address, 0, 10);
      expect(reports).to.include(MOCK_REPORT_ID);
    });

    it("should return access list for report", async function () {
      const accessList = await reportRegistry.getAccessList(MOCK_REPORT_ID);
      expect(accessList).to.include(doctor1.address);
      expect(accessList).to.include(patient1.address);
      expect(accessList).to.include(doctor2.address);
    });

    it("should support pagination", async function () {
      const page1 = await reportRegistry.getReportsByPatient(patient1.address, 0, 1);
      expect(page1.length).to.equal(1);
    });
  });

  describe("ReportRegistry - Event Args", function () {
    it("ReportCreated event should have correct args", async function () {
      const tx = await reportRegistry.connect(doctor1).createReport(
        MOCK_REPORT_ID,
        patient1.address,
        REPORT_TITLE,
        SAMPLE_IPFS_CID,
        SAMPLE_SHA256,
        MOCK_DOCTOR_WRAPPED_KEY,
        MOCK_PATIENT_WRAPPED_KEY
      );
      const receipt = await tx.wait();
      const event = receipt.logs.find(log => {
        try {
          const parsed = reportRegistry.interface.parseLog(log);
          return parsed.name === "ReportCreated";
        } catch { return false; }
      });
      expect(event).to.not.be.undefined;
      const parsed = reportRegistry.interface.parseLog(event);
      expect(parsed.args.reportId).to.equal(MOCK_REPORT_ID);
      expect(parsed.args.sha256Hash).to.equal(SAMPLE_SHA256);
      expect(parsed.args.doctor).to.equal(doctor1.address);
      expect(parsed.args.patient).to.equal(patient1.address);
      expect(parsed.args.title).to.equal(REPORT_TITLE);
      expect(parsed.args.ipfsCid).to.equal(SAMPLE_IPFS_CID);
    });

    it("AccessGranted event should have correct args", async function () {
      await reportRegistry.connect(doctor1).createReport(
        MOCK_REPORT_ID,
        patient1.address,
        REPORT_TITLE,
        SAMPLE_IPFS_CID,
        SAMPLE_SHA256,
        MOCK_DOCTOR_WRAPPED_KEY,
        MOCK_PATIENT_WRAPPED_KEY
      );
      await accessControl.connect(admin).onboardDoctor(doctor2.address, DOCTOR2_NAME);
      await accessControl.connect(doctor2).publishKey(MOCK_PUB_KEY);

      const tx = await reportRegistry.connect(patient1).grantAccess(MOCK_REPORT_ID, doctor2.address, MOCK_DOCTOR2_WRAPPED_KEY);
      const receipt = await tx.wait();
      const event = receipt.logs.find(log => {
        try {
          const parsed = reportRegistry.interface.parseLog(log);
          return parsed.name === "AccessGranted";
        } catch { return false; }
      });
      expect(event).to.not.be.undefined;
      const parsed = reportRegistry.interface.parseLog(event);
      expect(parsed.args.reportId).to.equal(MOCK_REPORT_ID);
      expect(parsed.args.doctor).to.equal(doctor2.address);
      expect(parsed.args.grantedBy).to.equal(patient1.address);
    });

    it("AccessRevoked event should have correct args", async function () {
      await reportRegistry.connect(doctor1).createReport(
        MOCK_REPORT_ID,
        patient1.address,
        REPORT_TITLE,
        SAMPLE_IPFS_CID,
        SAMPLE_SHA256,
        MOCK_DOCTOR_WRAPPED_KEY,
        MOCK_PATIENT_WRAPPED_KEY
      );
      await accessControl.connect(admin).onboardDoctor(doctor2.address, DOCTOR2_NAME);
      await accessControl.connect(doctor2).publishKey(MOCK_PUB_KEY);
      await reportRegistry.connect(patient1).grantAccess(MOCK_REPORT_ID, doctor2.address, MOCK_DOCTOR2_WRAPPED_KEY);

      const tx = await reportRegistry.connect(patient1).revokeAccess(MOCK_REPORT_ID, doctor2.address);
      const receipt = await tx.wait();
      const event = receipt.logs.find(log => {
        try {
          const parsed = reportRegistry.interface.parseLog(log);
          return parsed.name === "AccessRevoked";
        } catch { return false; }
      });
      expect(event).to.not.be.undefined;
      const parsed = reportRegistry.interface.parseLog(event);
      expect(parsed.args.reportId).to.equal(MOCK_REPORT_ID);
      expect(parsed.args.doctor).to.equal(doctor2.address);
      expect(parsed.args.revokedBy).to.equal(patient1.address);
    });

    it("ReportRevoked event should have correct args", async function () {
      await reportRegistry.connect(doctor1).createReport(
        MOCK_REPORT_ID,
        patient1.address,
        REPORT_TITLE,
        SAMPLE_IPFS_CID,
        SAMPLE_SHA256,
        MOCK_DOCTOR_WRAPPED_KEY,
        MOCK_PATIENT_WRAPPED_KEY
      );

      const tx = await reportRegistry.connect(doctor1).revokeReport(MOCK_REPORT_ID);
      const receipt = await tx.wait();
      const event = receipt.logs.find(log => {
        try {
          const parsed = reportRegistry.interface.parseLog(log);
          return parsed.name === "ReportRevoked";
        } catch { return false; }
      });
      expect(event).to.not.be.undefined;
      const parsed = reportRegistry.interface.parseLog(event);
      expect(parsed.args.reportId).to.equal(MOCK_REPORT_ID);
      expect(parsed.args.revokedBy).to.equal(doctor1.address);
    });
  });
});