// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "./PatientChainAccessControl.sol";

/**
 * @title ReportRegistryEventIndexed
 * @notice Evaluation-only optimized variant of ReportRegistry that replaces the
 *         three on-chain lookup arrays (_reportsByPatient, _reportsByDoctor,
 *         _reportsSharedWith) with indexed EVM event logs.
 * @dev All access-control, ECIES wrapped key, SHA-256 verification, and
 *      authorization guarantees remain identical to ReportRegistry.sol.
 */
contract ReportRegistryEventIndexed {
    PatientChainAccessControl public immutable accessControl;

    struct Report {
        bytes32 reportId;
        bytes32 sha256Hash;
        address doctor;
        address patient;
        string title;
        string ipfsCid;
        uint256 issuedAt;
        bool revoked;
    }

    mapping(bytes32 => Report) private _reports;
    mapping(bytes32 => mapping(address => bytes)) private _wrappedKeys;
    mapping(bytes32 => address[]) private _authorizedDoctors;
    mapping(bytes32 => bool) private _reportIdUsed;
    mapping(bytes32 => bool) private _hashUsed;
    mapping(bytes32 => bytes32) private _hashToReportId;

    event ReportCreated(
        bytes32 indexed reportId,
        bytes32 indexed sha256Hash,
        address indexed doctor,
        address patient,
        string title,
        string ipfsCid,
        uint256 issuedAt
    );

    /// @notice Indexed event enabling O(1) SSTORE-free patient history queries via eth_getLogs
    event PatientReportIndexed(
        address indexed patient,
        bytes32 indexed reportId,
        address indexed doctor
    );

    event AccessGranted(
        bytes32 indexed reportId,
        address indexed doctor,
        address indexed grantedBy
    );

    event AccessRevoked(
        bytes32 indexed reportId,
        address indexed doctor,
        address indexed revokedBy
    );

    event ReportRevoked(
        bytes32 indexed reportId,
        address indexed revokedBy,
        uint256 revokedAt
    );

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
    error NotAuthorizedCaller();
    error PatientNotActive();
    error DoctorNotActive();
    error PatientKeyNotPublished();
    error DoctorKeyNotPublished();
    error CannotRevokeOwnerOrSubject();
    error DuplicateGrant();
    error NotAuthorizedOrAdmin();

    constructor(address accessControlAddress) {
        if (accessControlAddress == address(0)) revert InvalidAddress();
        accessControl = PatientChainAccessControl(accessControlAddress);
    }

    function createReport(
        bytes32 reportId,
        address patient,
        string calldata title,
        string calldata ipfsCid,
        bytes32 sha256Hash,
        bytes calldata doctorWrappedKey,
        bytes calldata patientWrappedKey
    ) external {
        if (!accessControl.isActiveDoctor(msg.sender)) revert NotAuthorizedDoctor();
        if (!accessControl.isActivePatient(patient)) revert PatientNotActive();

        bytes memory patientPubKey = accessControl.getPublicKey(patient);
        if (patientPubKey.length != 65) revert PatientKeyNotPublished();

        if (reportId == bytes32(0)) revert InvalidReportId();
        if (sha256Hash == bytes32(0)) revert InvalidHash();
        if (bytes(title).length == 0) revert InvalidTitle();
        if (bytes(ipfsCid).length == 0) revert InvalidCID();
        if (doctorWrappedKey.length == 0) revert InvalidWrappedKey();
        if (patientWrappedKey.length == 0) revert InvalidWrappedKey();

        if (_reportIdUsed[reportId]) revert ReportAlreadyExists(reportId);
        if (_hashUsed[sha256Hash]) revert HashAlreadyExists(sha256Hash);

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

        _wrappedKeys[reportId][msg.sender] = doctorWrappedKey;
        _wrappedKeys[reportId][patient] = patientWrappedKey;

        _authorizedDoctors[reportId].push(msg.sender);
        _authorizedDoctors[reportId].push(patient);

        _reportIdUsed[reportId] = true;
        _hashUsed[sha256Hash] = true;
        _hashToReportId[sha256Hash] = reportId;

        emit ReportCreated(reportId, sha256Hash, msg.sender, patient, title, ipfsCid, block.timestamp);
        emit PatientReportIndexed(patient, reportId, msg.sender);
    }

    function grantAccess(
        bytes32 reportId,
        address doctor,
        bytes calldata wrappedKey
    ) external {
        Report storage report = _reports[reportId];
        if (report.reportId == bytes32(0)) revert ReportNotFound(reportId);
        if (report.revoked) revert ReportRevokedError(reportId);
        if (msg.sender != report.patient && msg.sender != report.doctor) revert NotAuthorizedCaller();
        if (!accessControl.isActiveDoctor(doctor)) revert DoctorNotActive();

        bytes memory doctorPubKey = accessControl.getPublicKey(doctor);
        if (doctorPubKey.length != 65) revert DoctorKeyNotPublished();
        if (wrappedKey.length == 0) revert InvalidWrappedKey();

        for (uint256 i = 0; i < _authorizedDoctors[reportId].length; i++) {
            if (_authorizedDoctors[reportId][i] == doctor) revert DuplicateGrant();
        }

        _wrappedKeys[reportId][doctor] = wrappedKey;
        _authorizedDoctors[reportId].push(doctor);

        emit AccessGranted(reportId, doctor, msg.sender);
    }

    function revokeAccess(
        bytes32 reportId,
        address doctor
    ) external {
        Report storage report = _reports[reportId];
        if (report.reportId == bytes32(0)) revert ReportNotFound(reportId);
        if (report.revoked) revert ReportRevokedError(reportId);
        if (msg.sender != report.patient && msg.sender != report.doctor) revert NotAuthorizedCaller();
        if (doctor == report.patient || doctor == report.doctor) revert CannotRevokeOwnerOrSubject();

        address[] storage authList = _authorizedDoctors[reportId];
        uint256 index = type(uint256).max;
        for (uint256 i = 0; i < authList.length; i++) {
            if (authList[i] == doctor) {
                index = i;
                break;
            }
        }
        if (index == type(uint256).max) return;

        authList[index] = authList[authList.length - 1];
        authList.pop();
        delete _wrappedKeys[reportId][doctor];

        emit AccessRevoked(reportId, doctor, msg.sender);
    }

    function revokeReport(bytes32 reportId) external {
        Report storage report = _reports[reportId];
        if (report.reportId == bytes32(0)) revert ReportNotFound(reportId);
        if (report.revoked) revert ReportRevokedError(reportId);
        if (msg.sender != report.doctor && !accessControl.hasRole(accessControl.DEFAULT_ADMIN_ROLE(), msg.sender)) {
            revert NotAuthorizedOrAdmin();
        }
        report.revoked = true;
        emit ReportRevoked(reportId, msg.sender, block.timestamp);
    }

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

    function getAccessList(bytes32 reportId) external view returns (address[] memory) {
        return _authorizedDoctors[reportId];
    }

    function reportExists(bytes32 reportId) external view returns (bool) {
        return _reports[reportId].reportId != bytes32(0);
    }
}
