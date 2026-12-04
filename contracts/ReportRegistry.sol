// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/access/AccessControl.sol";
import "./PatientChainAccessControl.sol";

/**
 * @title ReportRegistry
 * @notice Registry for tamper-proof medical reports with encrypted content on IPFS.
 * @dev Doctors create reports for patients. Patients can grant/revoke access to other doctors.
 *      All encryption keys are wrapped per-recipient using ECIES. Zero patient PII on-chain.
 */
contract ReportRegistry {
    PatientChainAccessControl public immutable accessControl;

    /// @notice Medical report stored on-chain (metadata only; content on IPFS)
    struct Report {
        bytes32 reportId;        // Unique identifier (SHA-256 of canonical report bytes)
        bytes32 sha256Hash;      // SHA-256 of the final PDF bytes (for verification)
        address doctor;          // Issuing doctor
        address patient;         // Subject patient
        string title;            // Report title
        string ipfsCid;          // IPFS CID of encrypted PDF
        uint256 issuedAt;        // Block timestamp
        bool revoked;            // True if report revoked by doctor/admin
    }

    /// @notice Mapping from reportId to Report
    mapping(bytes32 => Report) private _reports;

    /// @notice Mapping from reportId to (recipient doctor => wrapped key)
    ///        Only the recipient (or patient/issuing doctor) can read their wrapped key.
    mapping(bytes32 => mapping(address => bytes)) private _wrappedKeys;

    /// @notice Mapping from reportId to authorized recipient doctors (includes issuing doctor + patient)
    mapping(bytes32 => address[]) private _authorizedDoctors;

    /// @notice Index: patient => array of reportIds
    mapping(address => bytes32[]) private _reportsByPatient;

    /// @notice Index: doctor (author) => array of reportIds they authored
    mapping(address => bytes32[]) private _reportsByDoctor;

    /// @notice Index: doctor (grantee) => array of reportIds shared with them
    mapping(address => bytes32[]) private _reportsSharedWith;

    /// @notice Track if a reportId has been used (prevent duplicates)
    mapping(bytes32 => bool) private _reportIdUsed;

    /// @notice Track if a sha256Hash has been used (prevent duplicate content)
    mapping(bytes32 => bool) private _hashUsed;

    /// @notice Mapping from sha256Hash to reportId for verification
    mapping(bytes32 => bytes32) private _hashToReportId;

    /// @notice Emitted when a report is created
    event ReportCreated(
        bytes32 indexed reportId,
        bytes32 indexed sha256Hash,
        address indexed doctor,
        address patient,
        string title,
        string ipfsCid,
        uint256 issuedAt
    );

    /// @notice Emitted when access is granted to a doctor
    event AccessGranted(
        bytes32 indexed reportId,
        address indexed doctor,
        address indexed grantedBy
    );

    /// @notice Emitted when access is revoked from a doctor
    event AccessRevoked(
        bytes32 indexed reportId,
        address indexed doctor,
        address indexed revokedBy
    );

    /// @notice Emitted when a report is revoked
    event ReportRevoked(
        bytes32 indexed reportId,
        address indexed revokedBy,
        uint256 revokedAt
    );

    /// @notice Custom errors
    error InvalidAddress();
    error InvalidReportId();
    error InvalidHash();
    error InvalidTitle();
    error InvalidCID();
    error InvalidWrappedKey();
    error ReportAlreadyExists(bytes32 reportId);
    error HashAlreadyExists(bytes32 sha256Hash);
    error ReportNotFound(bytes32 reportId);
    error ReportRevokedError(bytes32 reportId);
    error NotAuthorizedDoctor();
    error NotAuthorizedPatient();
    error NotAuthorizedCaller();
    error PatientNotActive();
    error DoctorNotActive();
    error PatientKeyNotPublished();
    error DoctorKeyNotPublished();
    error CannotRevokeOwnerOrSubject();
    error DuplicateGrant();
    error NotAuthorizedOrAdmin();

    /**
     * @notice Initializes the ReportRegistry with the AccessControl contract.
     * @param accessControlAddress Address of the deployed PatientChainAccessControl contract.
     */
    constructor(address accessControlAddress) {
        if (accessControlAddress == address(0)) revert InvalidAddress();
        accessControl = PatientChainAccessControl(accessControlAddress);
    }

    /**
     * @notice Create a new medical report. One atomic transaction.
     * @dev Caller must be an active doctor. Patient must be active with published key.
     *      Rejects duplicate reportId or sha256Hash.
     *      Authorizes the issuing doctor and the patient automatically.
     * @param reportId Unique report identifier (SHA-256 of canonical bytes).
     * @param patient Address of the patient (subject).
     * @param title Report title.
     * @param ipfsCid IPFS CID of the encrypted PDF.
     * @param sha256Hash SHA-256 hash of the final PDF bytes (for verification).
     * @param doctorWrappedKey AES key wrapped for the issuing doctor (ECIES).
     * @param patientWrappedKey AES key wrapped for the patient (ECIES).
     */
    function createReport(
        bytes32 reportId,
        address patient,
        string calldata title,
        string calldata ipfsCid,
        bytes32 sha256Hash,
        bytes calldata doctorWrappedKey,
        bytes calldata patientWrappedKey
    ) external {
        // Validate caller is an active doctor
        if (!accessControl.isActiveDoctor(msg.sender)) revert NotAuthorizedDoctor();

        // Validate patient is active
        if (!accessControl.isActivePatient(patient)) revert PatientNotActive();

        // Validate patient has published a public key
        bytes memory patientPubKey = accessControl.getPublicKey(patient);
        if (patientPubKey.length != 65) revert PatientKeyNotPublished();

        // Validate inputs
        if (reportId == bytes32(0)) revert InvalidReportId();
        if (sha256Hash == bytes32(0)) revert InvalidHash();
        if (bytes(title).length == 0) revert InvalidTitle();
        if (bytes(ipfsCid).length == 0) revert InvalidCID();
        if (doctorWrappedKey.length == 0) revert InvalidWrappedKey();
        if (patientWrappedKey.length == 0) revert InvalidWrappedKey();

        // Check for duplicates
        if (_reportIdUsed[reportId]) revert ReportAlreadyExists(reportId);
        if (_hashUsed[sha256Hash]) revert HashAlreadyExists(sha256Hash);

        // Create report
        _reports[reportId] = Report({
            reportId: reportId,
            sha256Hash: sha256Hash,
            doctor: msg.sender,
            patient: patient,
            title: title,
            ipfsCid: ipfsCid,
            issuedAt: block.timestamp,
            revoked: false
        });

        // Store wrapped keys for issuing doctor and patient
        _wrappedKeys[reportId][msg.sender] = doctorWrappedKey;
        _wrappedKeys[reportId][patient] = patientWrappedKey;

        // Authorize issuing doctor and patient
        _authorizedDoctors[reportId].push(msg.sender);
        _authorizedDoctors[reportId].push(patient);

        // Update indexes
        _reportsByPatient[patient].push(reportId);
        _reportsByDoctor[msg.sender].push(reportId);
        _reportsSharedWith[patient].push(reportId); // Patient can access their own reports

        // Mark as used
        _reportIdUsed[reportId] = true;
        _hashUsed[sha256Hash] = true;
        _hashToReportId[sha256Hash] = reportId;

        emit ReportCreated(reportId, sha256Hash, msg.sender, patient, title, ipfsCid, block.timestamp);
    }

    /**
     * @notice Grant a doctor access to a report.
     * @dev Callable by the patient (subject) OR the issuing doctor.
     *      Recipient must be an active doctor with a published key.
     *      The patient and issuing doctor can never be revoked.
     *      Re-grant must not create duplicates.
     * @param reportId Report identifier.
     * @param doctor Address of the doctor to grant access to.
     * @param wrappedKey AES key wrapped for the recipient doctor (ECIES).
     */
    function grantAccess(
        bytes32 reportId,
        address doctor,
        bytes calldata wrappedKey
    ) external {
        Report storage report = _reports[reportId];
        if (report.reportId == bytes32(0)) revert ReportNotFound(reportId);
        if (report.revoked) revert ReportRevokedError(reportId);

        // Only patient (subject) or issuing doctor can grant
        if (msg.sender != report.patient && msg.sender != report.doctor) {
            revert NotAuthorizedCaller();
        }

        // Recipient must be an active doctor
        if (!accessControl.isActiveDoctor(doctor)) revert DoctorNotActive();

        // Recipient must have published a key
        bytes memory doctorPubKey = accessControl.getPublicKey(doctor);
        if (doctorPubKey.length != 65) revert DoctorKeyNotPublished();

        // Validate wrapped key
        if (wrappedKey.length == 0) revert InvalidWrappedKey();

        // Check if already authorized (prevent duplicates)
        for (uint256 i = 0; i < _authorizedDoctors[reportId].length; i++) {
            if (_authorizedDoctors[reportId][i] == doctor) {
                revert DuplicateGrant();
            }
        }

        // Store wrapped key and add to authorized list
        _wrappedKeys[reportId][doctor] = wrappedKey;
        _authorizedDoctors[reportId].push(doctor);
        _reportsSharedWith[doctor].push(reportId);

        emit AccessGranted(reportId, doctor, msg.sender);
    }

    /**
     * @notice Revoke a doctor's access to a report.
     * @dev Callable by the patient (subject) OR the issuing doctor.
     *      The patient and issuing doctor can NEVER be revoked.
     *      Clears the stored wrapped key and removes from authorized list (swap-and-pop).
     * @param reportId Report identifier.
     * @param doctor Address of the doctor to revoke access from.
     */
    function revokeAccess(
        bytes32 reportId,
        address doctor
    ) external {
        Report storage report = _reports[reportId];
        if (report.reportId == bytes32(0)) revert ReportNotFound(reportId);
        if (report.revoked) revert ReportRevokedError(reportId);

        // Only patient (subject) or issuing doctor can revoke
        if (msg.sender != report.patient && msg.sender != report.doctor) {
            revert NotAuthorizedCaller();
        }

        // Cannot revoke the patient (subject) or the issuing doctor
        if (doctor == report.patient || doctor == report.doctor) {
            revert CannotRevokeOwnerOrSubject();
        }

        // Find and remove from authorized list (swap-and-pop)
        address[] storage authList = _authorizedDoctors[reportId];
        uint256 index = type(uint256).max;
        for (uint256 i = 0; i < authList.length; i++) {
            if (authList[i] == doctor) {
                index = i;
                break;
            }
        }
        if (index == type(uint256).max) {
            // Not in list - nothing to do
            return;
        }

        // Swap with last and pop
        authList[index] = authList[authList.length - 1];
        authList.pop();

        // Clear wrapped key
        delete _wrappedKeys[reportId][doctor];

        // Remove from sharedWith index (swap-and-pop)
        bytes32[] storage sharedList = _reportsSharedWith[doctor];
        for (uint256 i = 0; i < sharedList.length; i++) {
            if (sharedList[i] == reportId) {
                sharedList[i] = sharedList[sharedList.length - 1];
                sharedList.pop();
                break;
            }
        }

        emit AccessRevoked(reportId, doctor, msg.sender);
    }

    /**
     * @notice Revoke a report entirely (mark as revoked).
     * @dev Callable by the issuing doctor or admin.
     * @param reportId Report identifier.
     */
    function revokeReport(bytes32 reportId) external {
        Report storage report = _reports[reportId];
        if (report.reportId == bytes32(0)) revert ReportNotFound(reportId);
        if (report.revoked) revert ReportRevokedError(reportId);

        // Only issuing doctor or admin can revoke
        if (msg.sender != report.doctor && !accessControl.hasRole(accessControl.DEFAULT_ADMIN_ROLE(), msg.sender)) {
            revert NotAuthorizedOrAdmin();
        }

        report.revoked = true;
        emit ReportRevoked(reportId, msg.sender, block.timestamp);
    }

    /**
     * @notice Get report data for an authorized caller.
     * @dev Reverts unless msg.sender is authorized (issuing doctor, patient, or granted doctor).
     *      Returns the CID, the caller's wrapped key, and metadata.
     *      Must be called with explicit { from } via a read provider.
     * @param reportId Report identifier.
     * @return ipfsCid IPFS CID of encrypted PDF.
     * @return wrappedKey Caller's wrapped AES key (ECIES).
     * @return doctor Issuing doctor address.
     * @return patient Patient address.
     * @return title Report title.
     * @return issuedAt Block timestamp.
     * @return revoked Whether report is revoked.
     * @return sha256Hash SHA-256 of PDF bytes for verification.
     */
    function getReportForCaller(
        bytes32 reportId
    ) external view returns (
        string memory ipfsCid,
        bytes memory wrappedKey,
        address doctor,
        address patient,
        string memory title,
        uint256 issuedAt,
        bool revoked,
        bytes32 sha256Hash
    ) {
        Report storage report = _reports[reportId];
        if (report.reportId == bytes32(0)) revert ReportNotFound(reportId);

        // Check authorization
        bool authorized = false;
        address[] storage authList = _authorizedDoctors[reportId];
        for (uint256 i = 0; i < authList.length; i++) {
            if (authList[i] == msg.sender) {
                authorized = true;
                break;
            }
        }
        if (!authorized) revert NotAuthorizedCaller();

        return (
            report.ipfsCid,
            _wrappedKeys[reportId][msg.sender],
            report.doctor,
            report.patient,
            report.title,
            report.issuedAt,
            report.revoked,
            report.sha256Hash
        );
    }

    /**
     * @notice Public verification of a report by its SHA-256 hash.
     * @dev Never reverts. Returns (exists, revoked, doctor, patient, title, issuedAt).
     *      Works with no wallet (public view).
     * @param sha256Hash SHA-256 hash of the PDF bytes.
     */
    function verifyReport(
        bytes32 sha256Hash
    ) external view returns (
        bool exists,
        bool revoked,
        address doctor,
        address patient,
        string memory title,
        uint256 issuedAt
    ) {
        bytes32 reportId = _hashToReportId[sha256Hash];
        if (reportId == bytes32(0)) {
            return (false, false, address(0), address(0), "", 0);
        }
        Report storage report = _reports[reportId];
        return (true, report.revoked, report.doctor, report.patient, report.title, report.issuedAt);
    }

    /**
     * @notice Get all report IDs for a patient (paginated).
     * @param patient Patient address.
     * @param offset Starting index.
     * @param limit Maximum results.
     */
    function getReportsByPatient(
        address patient,
        uint256 offset,
        uint256 limit
    ) external view returns (bytes32[] memory) {
        bytes32[] storage all = _reportsByPatient[patient];
        uint256 start = offset < all.length ? offset : all.length;
        uint256 end = (start + limit < all.length) ? start + limit : all.length;
        uint256 count = end - start;
        bytes32[] memory result = new bytes32[](count);
        for (uint256 i = 0; i < count; i++) {
            result[i] = all[start + i];
        }
        return result;
    }

    /**
     * @notice Get all report IDs authored by a doctor (paginated).
     * @param doctor Doctor address.
     * @param offset Starting index.
     * @param limit Maximum results.
     */
    function getReportsByDoctor(
        address doctor,
        uint256 offset,
        uint256 limit
    ) external view returns (bytes32[] memory) {
        bytes32[] storage all = _reportsByDoctor[doctor];
        uint256 start = offset < all.length ? offset : all.length;
        uint256 end = (start + limit < all.length) ? start + limit : all.length;
        uint256 count = end - start;
        bytes32[] memory result = new bytes32[](count);
        for (uint256 i = 0; i < count; i++) {
            result[i] = all[start + i];
        }
        return result;
    }

    /**
     * @notice Get all report IDs shared with a doctor (paginated).
     * @param doctor Doctor address.
     * @param offset Starting index.
     * @param limit Maximum results.
     */
    function getReportsSharedWith(
        address doctor,
        uint256 offset,
        uint256 limit
    ) external view returns (bytes32[] memory) {
        bytes32[] storage all = _reportsSharedWith[doctor];
        uint256 start = offset < all.length ? offset : all.length;
        uint256 end = (start + limit < all.length) ? start + limit : all.length;
        uint256 count = end - start;
        bytes32[] memory result = new bytes32[](count);
        for (uint256 i = 0; i < count; i++) {
            result[i] = all[start + i];
        }
        return result;
    }

    /**
     * @notice Get all authorized doctors for a report (for AccessManager UI).
     * @param reportId Report identifier.
     */
    function getAccessList(bytes32 reportId) external view returns (address[] memory) {
        return _authorizedDoctors[reportId];
    }

    /**
     * @notice Helper to check if a report exists.
     * @param reportId Report identifier.
     */
    function reportExists(bytes32 reportId) external view returns (bool) {
        return _reports[reportId].reportId != bytes32(0);
    }
}