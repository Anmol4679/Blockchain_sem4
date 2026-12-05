// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/**
 * @title OnChainBaseline
 * @notice Benchmark-only baseline contract that stores encrypted report payloads directly
 *         in EVM contract storage instead of off-chain IPFS. Used solely for Step 3H
 *         gas and latency comparison against PatientChain's hybrid ReportRegistry.
 */
contract OnChainBaseline {
    struct BaselineReport {
        bytes32 reportId;
        bytes32 sha256Hash;
        address doctor;
        address patient;
        string title;
        bytes encryptedPayload;
        bytes doctorWrappedKey;
        bytes patientWrappedKey;
        uint256 issuedAt;
    }

    mapping(bytes32 => BaselineReport) private _reports;

    event BaselineReportStored(bytes32 indexed reportId, address indexed doctor, address indexed patient, uint256 payloadBytes);

    function storeReport(
        bytes32 reportId,
        address patient,
        string calldata title,
        bytes calldata encryptedPayload,
        bytes32 sha256Hash,
        bytes calldata doctorWrappedKey,
        bytes calldata patientWrappedKey
    ) external {
        _reports[reportId] = BaselineReport({
            reportId: reportId,
            sha256Hash: sha256Hash,
            doctor: msg.sender,
            patient: patient,
            title: title,
            encryptedPayload: encryptedPayload,
            doctorWrappedKey: doctorWrappedKey,
            patientWrappedKey: patientWrappedKey,
            issuedAt: block.timestamp
        });

        emit BaselineReportStored(reportId, msg.sender, patient, encryptedPayload.length);
    }

    function getReportPayload(bytes32 reportId) external view returns (bytes memory) {
        return _reports[reportId].encryptedPayload;
    }
}
