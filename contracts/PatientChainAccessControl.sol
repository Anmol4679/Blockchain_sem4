// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/access/AccessControl.sol";

/**
 * @title PatientChainAccessControl
 * @notice Role-Based Access Control for PatientChain medical report system.
 * @dev Governs ADMIN, DOCTOR, and PATIENT roles. Doctors can issue reports directly with DOCTOR_ROLE alone.
 *      No separate ISSUER_ROLE. Users have on-chain profiles with name, public key, and active status.
 */
contract PatientChainAccessControl is AccessControl {
    bytes32 public constant DOCTOR_ROLE = keccak256("DOCTOR_ROLE");
    bytes32 public constant PATIENT_ROLE = keccak256("PATIENT_ROLE");

    /// @notice User profile stored on-chain
    struct UserProfile {
        address wallet;
        string name;
        bytes publicKey;   // 65-byte uncompressed P-256 public key (0x04 || x || y)
        bool active;
    }

    mapping(address => UserProfile) private _profiles;
    address[] private _allDoctors;
    address[] private _allPatients;

    /// @notice Emitted when a doctor is onboarded
    event DoctorOnboarded(address indexed doctor, string name, address indexed onboardedBy);

    /// @notice Emitted when a patient is onboarded
    event PatientOnboarded(address indexed patient, string name, address indexed onboardedBy);

    /// @notice Emitted when a user is deactivated
    event UserDeactivated(address indexed user, address indexed deactivatedBy);

    /// @notice Emitted when a user publishes their public key
    event KeyPublished(address indexed user, bytes publicKey);

    /// @notice Custom errors
    error InvalidAddress();
    error InvalidName();
    error InvalidPublicKey();
    error UserNotFound(address user);
    error UserNotActive(address user);
    error UserAlreadyExists(address user);
    error OnlyAdmin();
    error OnlyActiveDoctor();
    error OnlyActivePatient();

    /**
     * @notice Initializes the access control contract with a default admin.
     * @param defaultAdmin Address of the system administrator.
     */
    constructor(address defaultAdmin) {
        if (defaultAdmin == address(0)) revert InvalidAddress();
        _grantRole(DEFAULT_ADMIN_ROLE, defaultAdmin);
    }

    /**
     * @notice Internal helper to check admin role
     */
    modifier onlyAdmin() {
        if (!hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) revert OnlyAdmin();
        _;
    }

    /**
     * @notice Onboard a new doctor. Only callable by admin.
     * @param doctor Wallet address of the doctor.
     * @param name Full name of the doctor.
     */
    function onboardDoctor(address doctor, string calldata name) external onlyAdmin {
        if (doctor == address(0)) revert InvalidAddress();
        if (bytes(name).length == 0) revert InvalidName();
        if (_profiles[doctor].wallet != address(0)) revert UserAlreadyExists(doctor);

        _grantRole(DOCTOR_ROLE, doctor);
        _profiles[doctor] = UserProfile({
            wallet: doctor,
            name: name,
            publicKey: bytes(""),
            active: true
        });
        _allDoctors.push(doctor);

        emit DoctorOnboarded(doctor, name, msg.sender);
    }

    /**
     * @notice Onboard a new patient. Only callable by admin.
     * @param patient Wallet address of the patient.
     * @param name Full name of the patient.
     */
    function onboardPatient(address patient, string calldata name) external onlyAdmin {
        if (patient == address(0)) revert InvalidAddress();
        if (bytes(name).length == 0) revert InvalidName();
        if (_profiles[patient].wallet != address(0)) revert UserAlreadyExists(patient);

        _grantRole(PATIENT_ROLE, patient);
        _profiles[patient] = UserProfile({
            wallet: patient,
            name: name,
            publicKey: bytes(""),
            active: true
        });
        _allPatients.push(patient);

        emit PatientOnboarded(patient, name, msg.sender);
    }

    /**
     * @notice Deactivate a user (revokes roles, preserves profile). Only callable by admin.
     * @param user Wallet address to deactivate.
     */
    function deactivateUser(address user) external onlyAdmin {
        if (user == address(0)) revert InvalidAddress();
        if (_profiles[user].wallet == address(0)) revert UserNotFound(user);
        if (!_profiles[user].active) revert UserNotActive(user); // Already deactivated

        _revokeRole(DOCTOR_ROLE, user);
        _revokeRole(PATIENT_ROLE, user);
        _profiles[user].active = false;

        emit UserDeactivated(user, msg.sender);
    }

    /**
     * @notice Publish a user's P-256 public key (65 bytes uncompressed: 0x04 || x || y).
     *        Callable by any onboarded, active user for themselves.
     * @param pubKey 65-byte uncompressed P-256 public key.
     */
    function publishKey(bytes calldata pubKey) external {
        if (pubKey.length != 65) revert InvalidPublicKey();
        if (pubKey[0] != 0x04) revert InvalidPublicKey(); // Must be uncompressed
        UserProfile storage profile = _profiles[msg.sender];
        if (profile.wallet == address(0)) revert UserNotFound(msg.sender);
        if (!profile.active) revert UserNotActive(msg.sender);

        profile.publicKey = pubKey;
        emit KeyPublished(msg.sender, pubKey);
    }

    /**
     * @notice Get a user's profile. Returns zeroed struct if not found.
     * @param user Wallet address to query.
     */
    function getUser(address user) external view returns (UserProfile memory) {
        return _profiles[user];
    }

    /**
     * @notice Get paginated list of all patients.
     * @param offset Starting index.
     * @param limit Maximum number of results.
     */
    function getAllPatients(uint256 offset, uint256 limit) external view returns (UserProfile[] memory) {
        uint256 start = offset < _allPatients.length ? offset : _allPatients.length;
        uint256 end = (start + limit < _allPatients.length) ? start + limit : _allPatients.length;
        uint256 count = end - start;
        UserProfile[] memory result = new UserProfile[](count);
        for (uint256 i = 0; i < count; i++) {
            result[i] = _profiles[_allPatients[start + i]];
        }
        return result;
    }

    /**
     * @notice Get paginated list of all doctors.
     * @param offset Starting index.
     * @param limit Maximum number of results.
     */
    function getAllDoctors(uint256 offset, uint256 limit) external view returns (UserProfile[] memory) {
        uint256 start = offset < _allDoctors.length ? offset : _allDoctors.length;
        uint256 end = (start + limit < _allDoctors.length) ? start + limit : _allDoctors.length;
        uint256 count = end - start;
        UserProfile[] memory result = new UserProfile[](count);
        for (uint256 i = 0; i < count; i++) {
            result[i] = _profiles[_allDoctors[start + i]];
        }
        return result;
    }

    /**
     * @notice Get the role of an address (for routing).
     * @param account Address to check.
     * @return role String: "admin", "doctor", "patient", or "none".
     */
    function roleOf(address account) external view returns (string memory) {
        if (hasRole(DEFAULT_ADMIN_ROLE, account)) {
            return "admin";
        }
        if (hasRole(DOCTOR_ROLE, account)) {
            return "doctor";
        }
        if (hasRole(PATIENT_ROLE, account)) {
            return "patient";
        }
        return "none";
    }

    /**
     * @notice Check if an address is an active doctor.
     * @param account Address to check.
     */
    function isActiveDoctor(address account) external view returns (bool) {
        return hasRole(DOCTOR_ROLE, account) && _profiles[account].active;
    }

    /**
     * @notice Check if an address is an active patient.
     * @param account Address to check.
     */
    function isActivePatient(address account) external view returns (bool) {
        return hasRole(PATIENT_ROLE, account) && _profiles[account].active;
    }

    /**
     * @notice Get a user's public key.
     * @param user Wallet address.
     */
    function getPublicKey(address user) external view returns (bytes memory) {
        return _profiles[user].publicKey;
    }

    /**
     * @notice Get total count of doctors.
     */
    function getDoctorCount() external view returns (uint256) {
        return _allDoctors.length;
    }

    /**
     * @notice Get total count of patients.
     */
    function getPatientCount() external view returns (uint256) {
        return _allPatients.length;
    }
}