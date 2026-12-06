# Static Security, Re-Entrancy, and Access-Modifier Review

## 1. Automated Static Analysis (`Slither 0.11.6`)

Executed via `python -m slither . --filter-paths "node_modules|contracts/OnChainBaseline.sol|contracts/ReportRegistryEventIndexed.sol"` (`results/security/slither_raw.txt`), plus an unfiltered full-workspace pass.
- **Exact Compiled Scope (`9` contracts, `102` detectors):**
  - Core application contracts (`2`): `PatientChainAccessControl` (`contracts/PatientChainAccessControl.sol`) and `ReportRegistry` (`contracts/ReportRegistry.sol`)
  - Evaluation-only contracts (`2`): `OnChainBaseline` (`contracts/OnChainBaseline.sol`) and `ReportRegistryEventIndexed` (`contracts/ReportRegistryEventIndexed.sol`)
  - Inherited/imported OpenZeppelin `5.6.1` contracts (`5`): `AccessControl`, `IAccessControl`, `Context`, `ERC165`, `IERC165`
  *(Note: prior to adding `ReportRegistryEventIndexed.sol`, the compilation unit contained `8` contracts. In Slither, `--filter-paths` suppresses detector reporting from OpenZeppelin and the evaluation contracts while compiling the full 9-contract project.)*
- **Severity Summary (`0` High / Medium / Low across all `9` contracts):**
  - **Core-Filtered Scan (`2` Informational findings on `ReportRegistry.sol`, `0` High/Medium/Low):**
    1. `[Informational / False Positive]` `timestamp`: `ReportRegistry.reportExists(bytes32)` (`contracts/ReportRegistry.sol#479-481`) flagged because the `Report` struct contains `uint256 issuedAt`, although `reportExists` checks `_reports[reportId].reportId != bytes32(0)` and never reads `block.timestamp`.
    2. `[Informational]` `cyclomatic-complexity`: `ReportRegistry.createReport` (`contracts/ReportRegistry.sol#132-194`) has cyclomatic complexity `12` due to explicit input-validation and uniqueness guards.
  - **Unfiltered Full Scan (`8` Informational/Optimization findings across all `9` contracts, `0` High/Medium/Low):** Adds `timestamp` and `cyclomatic-complexity=12` on evaluation-only `ReportRegistryEventIndexed`, `pragma` version-constraint variance across OpenZeppelin (`>=0.4.16`, `>=0.8.4`, `^0.8.20`) and app/eval contracts (`^0.8.20`), and `solc-version` advisory for `^0.8.20`. `OnChainBaseline.sol` and `PatientChainAccessControl.sol` have `0` findings beyond `pragma`/`solc-version`.

---

## 2. Manual Code & Architecture Review (`PatientChainAccessControl.sol` & `ReportRegistry.sol`)

### Re-Entrancy Assessment — PASS (No Re-Entrancy Surface)
- Neither `PatientChainAccessControl.sol` nor `ReportRegistry.sol` contains `payable` functions, `receive()`, `fallback()`, `ETH` transfers, or low-level `call`/`delegatecall` to user-supplied addresses.
- `ReportRegistry` only makes `view` calls (`isActiveDoctor`, `isActivePatient`, `getPublicKey`, `hasRole`) to the `immutable` `accessControl` address initialized in `constructor(address accessControlAddress)` (`contracts/ReportRegistry.sol:14, 114-117`).
- All storage mutations occur before event emissions.

### Access-Modifier & Role Enforcement — PASS
- `PatientChainAccessControl.sol:63-66`: `onlyAdmin` checks `hasRole(DEFAULT_ADMIN_ROLE, msg.sender)` and gates `onboardDoctor`, `onboardPatient`, and `deactivateUser`.
- `PatientChainAccessControl.sol:133-142`: `publishKey` verifies `profile.wallet != address(0)` and `profile.active`.
- `ReportRegistry.sol:141-150`: `createReport` enforces `accessControl.isActiveDoctor(msg.sender)`, `accessControl.isActivePatient(patient)`, and `patientPubKey.length == 65`.
- `ReportRegistry.sol:216-226, 262-269`: `grantAccess` and `revokeAccess` enforce `msg.sender == report.patient || msg.sender == report.doctor`; `revokeAccess` enforces `CannotRevokeOwnerOrSubject()` (`doctor != report.patient && doctor != report.doctor`).
- `ReportRegistry.sol:316-318`: `revokeReport` enforces `msg.sender == report.doctor || accessControl.hasRole(DEFAULT_ADMIN_ROLE, msg.sender)`.

### Findings & Suggested Fixes (Reported Without Modification)

1. **[Medium] Off-curve or zero P-256 public keys accepted by `publishKey`**
   - *Location*: `contracts/PatientChainAccessControl.sol:133-142`
   - *Observation*: `publishKey` validates `pubKey.length == 65` and `pubKey[0] == 0x04`, but does not check whether the $(x, y)$ coordinates are non-zero or lie on the NIST P-256 curve (e.g., `0x04` + 64 zero bytes is accepted, as used by mock fixtures in `test/PatientChain.test.js:42`). If a user submits an invalid point, downstream client `wrapKey` ECDH calls fail.
   - *Suggested Fix*: Add on-chain NIST P-256 curve-equation validation ($y^2 \equiv x^3 - 3x + b \pmod p$, rejecting $(0,0)$) or leverage EIP-7212 `P256` verification once deployed on target EVM chains.

2. **[Low] `eth_call` `from` spoofing exposes `ipfsCid` and `title` on public RPC nodes**
   - *Location*: `contracts/ReportRegistry.sol:339-375` (`getReportForCaller`) & `frontend/src/utils/web3.js:581-587`
   - *Observation*: `getReportForCaller` is a `view` function relying on `msg.sender`. On an unauthenticated JSON-RPC endpoint, anyone can issue an `eth_call` setting `from: authorizedAddress` to read `ipfsCid`, `title`, and `wrappedKey`. Confidentiality of the PDF remains intact because `wrappedKey` requires `authorizedAddress`'s private key to unwrap and AES-256-GCM decrypt, and `ipfsCid` points only to ciphertext.
   - *Suggested Fix*: Move `ipfsCid` into the encrypted envelope or require wallet-signed EIP-712 read tokens if hiding CIDs/titles from RPC observers is required.

3. **[Low] Linear $O(k)$ authorization scans in `_authorizedDoctors`**
   - *Location*: `contracts/ReportRegistry.sol:231-235, 274-279, 357-362`
   - *Observation*: Duplicate checks and membership checks iterate over `address[] _authorizedDoctors[reportId]`. Empirical scalability tests (`T6`, `fig6`) confirm gas scales linearly (`+2.6k` gas per extra grantee on `grantAccess`).
   - *Suggested Fix*: Maintain an auxiliary `mapping(bytes32 => mapping(address => bool)) private _isAuthorized` for $O(1)$ membership lookups alongside the enumerable array.

4. **[Low] Deactivated users cannot be re-onboarded**
   - *Location*: `contracts/PatientChainAccessControl.sol:76, 98, 116-126`
   - *Observation*: `deactivateUser` sets `active = false` while leaving `_profiles[user].wallet != address(0)`. Calling `onboardDoctor` or `onboardPatient` again on that address reverts with `UserAlreadyExists`, and no `reactivateUser` method exists.
   - *Suggested Fix*: Add an admin-only `reactivateUser(address user, bool asDoctor)` function or clear `wallet` if permanent removal is desired.

5. **[Informational] Direct `AccessControl.grantRole` creates role without `UserProfile`**
   - *Location*: Inherited `AccessControl.grantRole` in `PatientChainAccessControl.sol:12`
   - *Observation*: Calling `grantRole(DOCTOR_ROLE, addr)` directly does not populate `_profiles[addr]`. However, `isActiveDoctor` safely returns `false` because `_profiles[addr].active` remains `false`, preventing unauthorized report creation.
   - *Suggested Fix*: Override `grantRole` to revert for `DOCTOR_ROLE`/`PATIENT_ROLE` so onboarding goes exclusively through `onboardDoctor`/`onboardPatient`.
