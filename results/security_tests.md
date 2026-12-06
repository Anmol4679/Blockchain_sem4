# Security Test, Static Analysis, & Threat Model Report

## 1. Automated Security Verification Suite (`test/SecurityBench.test.js`)

Executed via `npx hardhat test test/SecurityBench.test.js` (`7 passing (1s)`) alongside the existing unit suite `npx hardhat test test/PatientChain.test.js` (`64 passing (2s)`). Raw outputs: `results/security/security_bench_output.txt`, `results/security/unit_suite_output.txt`, and `results/security/slither_raw.txt`.

| ID | Security Property Tested | Observed Outcome & Evidence | Status |
|---|---|---|---|
| **SEC-1** | Unauthorized address cannot read or access a record | `getReportForCaller(reportId)` called from `attacker` and ungranted `doctor2` both reverted with `NotAuthorizedCaller`. | **PASS** |
| **SEC-2** | Revoked user loses access and contract reverts | After `revokeAccess(reportId, doctor2)`, `doctor2`'s `getReportForCaller` reverted with `NotAuthorizedCaller` and `_wrappedKeys` was cleared. After `deactivateUser(doctor1)`, `isActiveDoctor` returned `false` and `createReport` reverted with `NotAuthorizedDoctor`. | **PASS** |
| **SEC-3** | User without proper role cannot call restricted functions | Non-admin calls to `onboardDoctor`/`onboardPatient`/`deactivateUser` reverted with `OnlyAdmin`; non-onboarded `publishKey` reverted with `UserNotFound`; patient `createReport` reverted with `NotAuthorizedDoctor`; attacker `grantAccess`/`revokeAccess` reverted with `NotAuthorizedCaller`; patient `revokeReport` reverted with `NotAuthorizedOrAdmin`. | **PASS** |
| **SEC-4** | One flipped byte in ciphertext is rejected by AES-GCM | Flipping bit `0x01` at byte index `20` of `encryptAES` output caused `decryptAES` to throw an authentication tag failure. | **PASS** |
| **SEC-5** | Modified file no longer matches on-chain SHA-256 hash | Changing 1 byte in the document (`payload` → `payloaX`) changed the SHA-256 digest; `verifyReport(modifiedHash)` returned `exists = false`. | **PASS** |
| **SEC-6** | Replayed / duplicate transaction behavior | Duplicate `reportId` reverted with `ReportAlreadyExists`; new `reportId` with duplicate `sha256Hash` reverted with `HashAlreadyExists`; duplicate `grantAccess` reverted with `DuplicateGrant`; duplicate `onboardDoctor` reverted with `UserAlreadyExists`; double `revokeReport` reverted with `ReportRevokedError`. **Note:** double `revokeAccess` returns cleanly as an idempotent no-op (`ReportRegistry.sol:282`). | **PASS** |
| **SEC-7** | Wrong private key cannot unwrap ECIES key | Calling `unwrapKey(wrappedForPatient, attackerPrivateKey)` threw an AES-GCM authentication error because ECDH shared secrets mismatch. | **PASS** |
| **SEC-8** | Re-entrancy & access-modifier manual review | Zero ETH handling or untrusted external calls; 5 design observations documented in `results/security/static_review.md`. | **PASS_WITH_FINDINGS** |
| **SLITHER-1** | Automated Slither `0.11.6` static scan | `9` compiled contracts (`PatientChainAccessControl`, `ReportRegistry`, eval `OnChainBaseline` & `ReportRegistryEventIndexed`, plus 5 OpenZeppelin 5.6.1 contracts `AccessControl`/`IAccessControl`/`Context`/`ERC165`/`IERC165`), `102` detectors: `0` High/Medium/Low findings; `2` Info on core `ReportRegistry.sol` (`timestamp` false positive on `reportExists`; `cyclomatic-complexity=12` on `createReport`), `8` Info unfiltered | **PASS_WITH_INFO** |

---

## 2. Threat Model Table

| Asset | Threat / Attacker | Attack Vector | System Mitigation & Verified Evidence |
|---|---|---|---|
| **Patient Medical Report PDF (Confidentiality)** | Curious IPFS node, public gateway, or ungranted blockchain user | Download ciphertext via `ipfsCid` from chain or IPFS network; attempt brute-force/wrong-key unwrap | PDF encrypted off-chain via `AES-256-GCM` (`256`-bit random `K_doc`); `K_doc` wrapped per authorized address with P-256 ECDH ECIES (`SEC-7` PASS). |
| **Report Integrity & Authenticity** | Malicious actor or corrupted storage provider | Flip bits in encrypted payload (`SEC-4`) or substitute altered PDF (`SEC-5`) | `AES-256-GCM` 128-bit auth tag rejects modified ciphertext (`SEC-4` PASS); `SHA-256` digest anchored on-chain rejects altered PDFs (`SEC-5` PASS). |
| **On-Chain Access Control & Role Governance** | Unauthorized wallet, deactivated doctor, or revoked doctor | Call `onboardDoctor`, `createReport`, `grantAccess`, `revokeReport`, or `getReportForCaller` after revocation | On-chain OpenZeppelin `AccessControl` + `active` flag + `_authorizedDoctors` guards revert unauthorized calls (`SEC-1`, `SEC-2`, `SEC-3` PASS). |
| **Patient / Issuing Doctor Ownership** | Malicious grantee or third party | Attempt to revoke subject patient or issuing doctor from report | `revokeAccess` enforces `CannotRevokeOwnerOrSubject()` (`PatientChain.test.js` verified). |
| **Registry Uniqueness (Replay/Overwrite)** | Replayed transaction or colliding report submission | Resubmit `createReport` with same `reportId`/`sha256Hash` or duplicate `grantAccess` | `_reportIdUsed`, `_hashUsed`, and duplicate check revert (`SEC-6` PASS). |
| **User Encryption Key Integrity (Known Gap)** | Misconfigured/malicious client | Publish `0x04` + invalid/zero P-256 point via `publishKey` | Length (`65`) & `0x04` prefix checked on-chain; full curve-membership check noted as a limitation (`static_review.md` Finding 1). |
