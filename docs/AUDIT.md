# PatientChain — Audit of Reference Implementation

**Reference repo:** https://github.com/Anmol4679/blockchain_project_vit (cloned to `/tmp/reference`)

This document catalogs every bug, design flaw, and deviation from the PatientChain specification found in the reference codebase. PatientChain avoids each item by design.

---

## 1. Architecture & Auth

| # | Finding | Reference Evidence | PatientChain Fix |
|---|---------|-------------------|------------------|
| 1.1 | **Supabase Auth in a Web3 App** — Email/password + OTP flows via `@supabase/supabase-js`; `AuthModal.jsx` handles sign-in, sign-up, forgot password. `App.jsx` initializes Supabase client and listens to `onAuthStateChange`. | `frontend/src/utils/supabaseClient.js`, `AuthModal.jsx`, `App.jsx` | **Zero Supabase.** Pure Web3: wallet connection via MetaMask only; role derived on-chain via `roleOf(address)`. No email/password, no OTP, no off-chain auth. |
| 1.2 | **Role Selection / Login UI is Web2-style** — `RoleSelection.jsx`, `RoleLogin.jsx` let users pick a role and "log in" with email. Roles are stored in `localStorage` (`blockdrive_active_role`, `blockdrive_role_override_*`). | `App.jsx:200-250`, `RoleSelection.jsx`, `RoleLogin.jsx` | **Wallet-driven routing.** Connect → `roleOf(address)` on-chain → dashboard. Unknown wallet = "Not onboarded" screen. No role picker, no localStorage role override. |
| 1.3 | **Hardcoded demo profiles with emails/wallets** — `RoleManagement.jsx` seeds `DEFAULT_HEALTHCARE_PROFILES` with emails and wallet addresses. | `RoleManagement.jsx:15-80` | **No hardcoded profiles.** Admin onboards via `onboardDoctor/onboardPatient` txs. Wallets come from MetaMask. |
| 1.4 | **Provisioner Supabase client bypasses session** — `provisionerAuthClient` with `persistSession: false` used to create users programmatically. | `RoleManagement.jsx:8-12` | **No off-chain user DB.** All onboarding on-chain. |

---

## 2. Hashing: Keccak-256 vs SHA-256

| # | Finding | Reference Evidence | PatientChain Fix |
|---|---------|-------------------|------------------|
| 2.1 | **File IDs and content hashes use `keccak256`** — `UploadFile.jsx`: `ethers.keccak256(fileBuffer)` for `contentHash`, `ethers.keccak256(name-timestamp-size)` for `fileId`. Tests use `ethers.keccak256` for all sample hashes. | `UploadFile.jsx:315-320`, `BlockDrive.test.js:10-15`, `CertificateRegistry.test.js:10-15` | **SHA-256 everywhere.** `crypto.subtle.digest("SHA-256", bytes)` in browser; same util in Node tests via `globalThis.crypto.subtle`. Stored as `bytes32` (0x + 64 hex). |
| 2.2 | **Certificate hashes use Keccak-256** — `CertificateRegistry.sol` calls `certificateHash` "Keccak-256" in NatSpec. | `CertificateRegistry.sol:32` | **SHA-256 for report fingerprints.** `verifyReport(bytes32 sha256Hash)` takes SHA-256. |

---

## 3. Certificate Issuance: Dual-Gate ISSUER_ROLE

| # | Finding | Reference Evidence | PatientChain Fix |
|---|---------|-------------------|------------------|
| 3.1 | **ISSUER_ROLE separate from DOCTOR_ROLE** — `CertificateRegistry.sol` requires both `ISSUER_ROLE` (granted by admin via script) and `DOCTOR_ROLE` on `BlockDriveAccessControl`. `grantIssuerRole.js` script manually grants it. | `CertificateRegistry.sol:67-75`, `scripts/grantIssuerRole.js` | **Doctors issue directly with DOCTOR_ROLE alone.** No `ISSUER_ROLE`. `createReport` checks `hasRole(DOCTOR_ROLE, msg.sender)` + active patient with published key. |
| 3.2 | **Manual script required for issuer onboarding** — `grantIssuerRole.js`, `ensureAdminHasDoctor.js`, `onboardCurrentUserDoctor.js` are separate maintenance scripts. | `scripts/grantIssuerRole.js`, `scripts/ensureAdminHasDoctor.js` | **Self-contained deploy + seed.** `seed.js` onboards demo doctor/patient; no extra scripts. |

---

## 4. Hardcoded / Stale Contract Addresses

| # | Finding | Reference Evidence | PatientChain Fix |
|---|---------|-------------------|------------------|
| 4.1 | **Hardcoded fallback addresses in `contracts.js`** — `FILE_REGISTRY_ADDRESS`, `ACCESS_CONTROL_ADDRESS`, `CERTIFICATE_REGISTRY_ADDRESS` default to specific mainnet/testnet addresses if `deployedAddresses.json` missing. | `contracts.js:45-55` | **Only `deployedAddresses.json`.** On load, `getCode` on every address; if `0x`, show setup banner with exact `npm run deploy` command. No hardcoded fallbacks. |
| 4.2 | **`deployedAddresses.json` committed with stale localhost addresses** — Addresses from a prior deployment (`0x5FbDB...`, `0xe7f17...`, `0x9fE46...`). | `frontend/src/utils/deployedAddresses.json` | **Generated fresh on every `deploy.js` run.** Never committed (gitignored). |

---

## 5. Pinata Secrets in VITE_ Variables

| # | Finding | Reference Evidence | PatientChain Fix |
|---|---------|-------------------|------------------|
| 5.1 | **Pinata JWT, API Key, Secret exposed via `import.meta.env.VITE_*`** — `ipfs.js` reads `VITE_PINATA_JWT`, `VITE_PINATA_API_KEY`, `VITE_PINATA_SECRET_API_KEY`. These end up in the client bundle. | `ipfs.js:1-5` | **Pinata JWT only in gitignored `.env` (server-side fallback not used in browser).** Primary: local Kubo (`VITE_IPFS_API_URL`). Fallback: IndexedDB with `local-` CID prefix + visible "OFFLINE DEMO STORAGE" badge. No secrets in client. |

---

## 6. No Real "Generate Report" Flow

| # | Finding | Reference Evidence | PatientChain Fix |
|---|---------|-------------------|------------------|
| 6.1 | **UploadFile is generic file upload** — Accepts any file, encrypts, pins to IPFS, registers in `FileRegistry`. No structured medical report form, no PDF generation, no embedded metadata (reportId, doctor, patient, date). | `UploadFile.jsx` | **Guided ReportGenerator stepper:** Patient picker → structured form (title, diagnosis, medications, notes, follow-up) → in-browser PDF (pdf-lib) with embedded metadata → hash → encrypt → IPFS → single `createReport` tx. |
| 6.2 | **No report ID concept** — `fileId` is `keccak256(name-timestamp-size)`, not a semantic report identifier. | `UploadFile.jsx:318` | **`reportId` = SHA-256 of canonical report bytes (or doctor-chosen UUID).** Embedded in PDF. |

---

## 7. Sharing Fails if Recipient Never Published a Key

| # | Finding | Reference Evidence | PatientChain Fix |
|---|---------|-------------------|------------------|
| 7.1 | **`addAuthorizedRecipient` requires recipient to have a healthcare role** — but the wrapped key uses a public key from `localStorage` registry (`blockdrive_public_ecdh_registry`). If recipient never "published" (saved to localStorage), grant fails silently or falls back to doctor's key. | `UploadFile.jsx:370-385`, `FileRegistry.sol:105-115` | **`publishKey(bytes pubKey)` on-chain.** `createReport`/`grantAccess` read the recipient's on-chain public key. If missing → clear error: "Patient has not published a key. Ask them to click 'Publish Key' in their dashboard." One-click explanation. |
| 7.2 | **No on-chain key publication** — Keys only in `localStorage` (`blockdrive_public_ecdh_registry`). Lost on browser switch. | `App.jsx:270-290`, `UploadFile.jsx:375` | **Wallet-derived keypair via `personal_sign` + HKDF-SHA-256.** Same wallet = same key on any browser. No backup needed. Cache in memory only. |

---

## 8. ECDH Key Lost with localStorage

| # | Finding | Reference Evidence | PatientChain Fix |
|---|---------|-------------------|------------------|
| 8.1 | **ECDH keypair generated once per browser profile and stored in `localStorage`** — `App.jsx` generates `blockdrive_ecdh_keys_<address>`. Switching browsers/devices loses the private key → cannot decrypt previously shared reports. | `App.jsx:270-295` | **Deterministic wallet-derived keys.** User signs `"PatientChain key derivation v1"` via MetaMask (`personal_sign`). HKDF-SHA-256(signature) → P-256 private scalar → public point via `@noble/curves`. Recoverable anywhere. Never stored in localStorage (memory only). |
| 8.2 | **Public key registry in localStorage** — `blockdrive_public_ecdh_registry` maps address → JWK. Not portable. | `App.jsx:280-290`, `UploadFile.jsx:375` | **On-chain `publishKey(bytes pubKey)`.** Public key stored in `UserProfile.publicKey` on `PatientChainAccessControl`. Readable by any contract/caller. |

---

## 9. Nonce Desync Handled Only by README Instructions

| # | Finding | Reference Evidence | PatientChain Fix |
|---|---------|-------------------|------------------|
| 9.1 | **No nonce management in `web3.js` / `contracts.js`** — `chainChanged` triggers `window.location.reload()`. `accountsChanged` rebuilds signer but no nonce reset. Hardhat restart causes "nonce too low" errors; user must manually "Clear activity tab data" in MetaMask. | `App.jsx:360-380`, `contracts.js` | **Bulletproof MetaMask layer (`web3.js`):**<br>• Serialize all writes in a queue (no parallel sends).<br>• `staticCall` simulation before MetaMask opens → decode custom revert reason.<br>• `estimateGas` + 20% buffer.<br>• Detect nonce errors / chain restart (block number drop) → show banner with exact fix instructions.<br>• `accountsChanged` with empty array = disconnect; rebuild signer, re-resolve role, reset per-user state, route to new dashboard — no reload. |

---

## 10. Missing / Incomplete Features per Spec

| # | Finding | Reference Evidence | PatientChain Fix |
|---|---------|-------------------|------------------|
| 10.1 | **No `revokeReport`** — Only `revokeCertificate` in `CertificateRegistry`. `FileRegistry` has no revocation of the file itself. | `CertificateRegistry.sol:130-150`, `FileRegistry.sol` | **`revokeReport(reportId)`** in `ReportRegistry`: issuing doctor or admin sets `revoked=true`. `verifyReport` returns `revoked`. |
| 10.2 | **No `grantAccess` / `revokeAccess` for doctors** — `FileRegistry.addAuthorizedRecipient` only callable by file owner (doctor). Patient cannot grant/revoke access to other doctors. | `FileRegistry.sol:100-130` | **`grantAccess(reportId, doctor, wrappedKey)` and `revokeAccess(reportId, doctor)`** callable by patient (subject) OR issuing doctor. Recipient must be active DOCTOR. Patient and issuing doctor can never be revoked. Swap-and-pop removal from doctor's list. |
| 10.3 | **No `getReportForCaller` with authorization check** — `FileRegistry.getFileRecord` checks `_authorizations[fileId][msg.sender]` but returns owner's wrapped key if caller is owner. No separate wrapped key per recipient in all cases. | `FileRegistry.sol:140-160` | **`getReportForCaller(reportId)` view:** reverts unless `msg.sender` authorized; returns CID, **caller's wrapped key**, metadata. Called with explicit `{ from }` via read provider. |
| 10.4 | **No public `verifyReport`** — `CertificateRegistry.verifyCertificate` exists but tied to certificate flow, not medical reports. | `CertificateRegistry.sol:170-200` | **`verifyReport(bytes32 sha256Hash)` public, never reverts:** returns `(exists, revoked, doctor, patient, title, issuedAt)`. Works with no wallet. |
| 10.5 | **No paginated `getAllPatients` / `getAllDoctors`** — Admin UI fetches from Supabase/localStorage, not on-chain. | `RoleManagement.jsx` | **On-chain paginated views:** `getAllPatients(offset, limit)`, `getAllDoctors(offset, limit)` returning `UserProfile[]`. |
| 10.6 | **Medical Staff role in scope** — `MEDICAL_STAFF_ROLE` exists and is used in RBAC. | `BlockDriveAccessControl.sol`, `FileRegistry.sol` | **Medical Staff: out of scope (omitted).** Only Admin, Doctor, Patient. |
| 10.7 | **No `UserProfile` struct with name/publicKey/active** — Access control only has roles, no profile data. | `BlockDriveAccessControl.sol` | **`struct UserProfile { address wallet; string name; bytes publicKey; bool active; }`** stored on-chain. |
| 10.8 | **No `deactivateUser`** — Only `revokeHealthcareRole` which removes role but keeps no profile. | `BlockDriveAccessControl.sol:95-100` | **`deactivateUser(addr)`** sets `active=false`; preserves profile; revokes roles. |
| 10.9 | **`CertificateRegistry` stores `recipientName` on-chain** — Patient PII on-chain. | `CertificateRegistry.sol:35` | **Zero patient PII on-chain.** Only addresses. Names stay in encrypted PDF off-chain. |

---

## 11. Crypto Implementation Flaws

| # | Finding | Reference Evidence | PatientChain Fix |
|---|---------|-------------------|------------------|
| 11.1 | **ECDH key derivation uses `window.crypto.subtle.generateKey` (random)** — Not wallet-derived. | `App.jsx:275-280`, `crypto.js:75-90` | **Wallet-derived:** `personal_sign` → HKDF-SHA-256 → P-256 scalar → `@noble/curves` for public point. |
| 11.2 | **Key wrapping uses `ECDH` + `AES-GCM` but exports JWK** — `wrapKeyForRecipient`/`unwrapKeyForRecipient` serialize JWK (JSON) → base64. No standard ECIES format. | `crypto.js:95-160` | **ECIES-style:** ephemeral P-256, HKDF-SHA-256(info="PatientChain-wrap-v1"), AES-GCM wrap. Output: `base64(ephPub(65) || iv(12) || ct)`. |
| 11.3 | **AES key stored in localStorage** — `blockdrive_file_aes_keys` maps fileId → raw hex key. | `UploadFile.jsx:350-355` | **No plaintext keys in storage.** Only wrapped keys on-chain. AES key derived at decrypt time via unwrap. |
| 11.4 | **IV handling: 12-byte IV prepended to ciphertext** — Correct, but `decryptFile` expects separate IV param. | `crypto.js:15-40`, `SharedFiles.jsx:200-210` | **Standard: `IV(12) || ciphertext` single buffer.** `sha256Hex(bytes)` single util app-wide. |
| 11.5 | **No unit tests for crypto round-trips** — Tests only cover contracts. | `test/*.js` | **Unit tests for every crypto function:** key derivation, encrypt/decrypt, wrap/unwrap, hash. |

---

## 12. UI/UX Deviations

| # | Finding | Reference Evidence | PatientChain Fix |
|---|---------|-------------------|------------------|
| 12.1 | **Colorful Tailwind UI (gray-50, blue, green badges)** — Not strict monochrome #000/#fff. | `App.jsx`, `WalletConnect.jsx`, `UploadFile.jsx` | **Strict monochrome:** `#000` text, `#fff` background, crisp `border-black`/`border-gray-300`, zero color accents. |
| 12.2 | **Sidebar navigation with role-based tabs** — Complex multi-view dashboard. | `App.jsx:50-150` | **Role-specific single-page dashboards:** Admin → RoleManagement; Doctor → ReportGenerator + ReportList + AccessManager; Patient → ReportList + AccessManager; Public → Verifier. |
| 12.3 | **No "Integrity verified" check on download** — `SharedFiles.jsx` decrypts and offers download without re-hashing and comparing to on-chain hash. | `SharedFiles.jsx:150-230` | **Mandatory integrity check:** fetch ciphertext → unwrap → decrypt → `sha256Hex(decrypted)` → compare to on-chain `sha256Hash` → green "Integrity verified" check; refuse download on mismatch. |
| 12.4 | **No `AccessManager` component** — Grant/revoke UI scattered in `MyFiles`/`UploadFile`. | `MyFiles.jsx`, `UploadFile.jsx` | **Dedicated `AccessManager.jsx`** used by Patient and Doctor views: list grantees, grant to doctor (searchable), revoke with confirm. Each = one MetaMask tx with pending/confirmed state. |
| 12.5 | **No wallet header with brand, network badge, address+copy, ETH balance, role badge, "Top Up 100 Test ETH"** — `WalletConnect` has some but not all. | `WalletConnect.jsx` | **Unified wallet header component** on every page with all specified elements. |

---

## 13. Test Coverage Gaps

| # | Finding | Reference Evidence | PatientChain Fix |
|---|---------|-------------------|------------------|
| 13.1 | **Tests only cover contracts (2 files, ~200 tests)** — No frontend crypto tests, no IPFS tests, no e2e flow test. | `test/BlockDrive.test.js`, `test/CertificateRegistry.test.js` | **≥ 40 passing tests** including:<br>• Contract: role onboarding/deactivation, every access revert, doctor-only createReport, duplicate hash/ID, patient without key blocked, grant to non-doctor reverts, revoke clears key+list, owner/subject cannot be revoked, re-grant no duplicates, unauthorized getReportForCaller reverts, verifyReport exist/revoked/unknown, event args.<br>• Crypto round-trips (key derivation, encrypt/decrypt, wrap/unwrap, hash).<br>• `scripts/e2e.js`: full headless flow with real ethers signers + same crypto utils. |
| 13.2 | **Tautological tests** — Some tests only verify emission of events without checking state changes. | `BlockDrive.test.js` | **Every test asserts post-condition state**, not just events. |

---

## 14. Scripts & DevEx

| # | Finding | Reference Evidence | PatientChain Fix |
|---|---------|-------------------|------------------|
| 14.1 | **Many fragmented scripts** — `grantIssuerRole.js`, `ensureAdminHasDoctor.js`, `onboardCurrentUserDoctor.js`, `onboardDoctor.js`, `onboardRecipient.js`, `makeAnmol2PatientOnly.js`, `makePatientDoctor.js`, `fundAndOnboardAnmol3.js`, `grantAdminToUser.js`, `seedHealthcareRoles.js`, `testRegister.js`. | `scripts/*.js` | **Four root npm scripts:** `dev:chain` (hardhat node), `deploy` (deploy.js → writes addresses+ABIs), `seed` (seed.js → onboards demo doctor+patient), `dev:web` (vite dev). Plus `test`, `e2e`, `fundAccount`, `diagnose`. |
| 14.2 | **No `diagnose.js` for chain/balances/code/roles** — Debugging is manual. | — | **`diagnose.js`** prints chainId, balances, contract code presence, roles for a given address. |
| 14.3 | **Hardcoded admin private key in `contracts.js`** — `0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80` used for auto-onboarding. | `contracts.js:155`, `contracts.js:185` | **No hardcoded keys.** `fundAccount.js` uses `hardhat_setBalance` via RPC. Admin actions via MetaMask. |

---

## 15. Miscellaneous

| # | Finding | Reference Evidence | PatientChain Fix |
|---|---------|-------------------|------------------|
| 15.1 | **Certificate flow conflated with medical records** — Two separate registries (`FileRegistry` + `CertificateRegistry`) with different auth models. | `CertificateRegistry.sol`, `FileRegistry.sol` | **Single `ReportRegistry`** for medical reports. No certificate flow. |
| 15.2 | **`FileRegistry` stores `ownerAddress` as doctor who uploaded** — But `getFilesByOwner` returns all files by that doctor. No patient-centric list. | `FileRegistry.sol:220-230` | **`reportsByPatient(patient)`, `reportsByDoctor(doctor)`, `reportsSharedWith(doctor)`, `accessList(reportId)`** — all paginated. |
| 15.3 | **No `revoked` flag on files** — `FileRegistry` has no revocation. | `FileRegistry.sol` | **`Report.revoked` boolean**; `revokeReport` sets it; `verifyReport` returns it. |
| 15.4 | **IPFS upload tries Pinata first, then local, then deterministic CID** — But deterministic CID (`QmPinata...`) is fake and not retrievable from gateways. | `ipfs.js:80-100` | **Primary: local Kubo (`VITE_IPFS_API_URL`). Secondary: Pinata via JWT (gitignored .env). Fallback: IndexedDB with `local-` prefix + visible badge. No fake CIDs.** |
| 15.5 | **`CertificateIssuer.jsx` and `CertificateVerifier.jsx` exist but are unused in PatientChain scope** — Dead code. | `frontend/src/features/certificate-verification/` | **Removed.** Only `ReportGenerator`, `ReportList`, `AccessManager`, `ReportVerifier`. |

---

## Summary: PatientChain Avoidance Strategy

| Category | Reference Approach | PatientChain Approach |
|----------|-------------------|----------------------|
| **Auth** | Supabase email/password + localStorage role override | Pure Web3: MetaMask → on-chain `roleOf(address)` |
| **Hashing** | Keccak-256 everywhere | SHA-256 everywhere (`crypto.subtle.digest`) |
| **Doctor Issuance** | Dual-gate: `ISSUER_ROLE` + `DOCTOR_ROLE` (manual script) | Single gate: `DOCTOR_ROLE` only |
| **Addresses** | Hardcoded fallbacks in `contracts.js` | Only `deployedAddresses.json` (gitignored, fresh per deploy) |
| **Secrets** | Pinata secrets in `VITE_*` (client bundle) | Pinata JWT only in gitignored `.env`; primary local Kubo |
| **Report Flow** | Generic file upload | Guided stepper → PDF → hash → encrypt → IPFS → `createReport` |
| **Key Management** | Random ECDH per browser + localStorage | Wallet-derived (personal_sign + HKDF) → recoverable anywhere |
| **Key Publication** | localStorage registry | On-chain `publishKey(bytes)` in `UserProfile` |
| **Sharing** | Owner-only grant; fails if recipient key missing | Patient OR doctor can grant/revoke; clear error if key missing |
| **Revocation** | Certificate-only; no file revocation | `revokeReport` + `revokeAccess` (swap-and-pop) |
| **Verification** | Certificate-only; requires hash | Public `verifyReport(sha256Hash)` — drag-drop PDF or paste hash |
| **Nonce/Chain** | Reload on chainChanged; manual nonce fix | Queued txs, staticCall simulation, auto-detect restart, guided fix banner |
| **UI** | Colorful, sidebar, complex tabs | Monochrome, role-specific pages, wallet header on every page |
| **Tests** | Contract-only, ~200 tests | ≥40 focused tests + crypto unit tests + headless e2e |
| **Scripts** | 15+ fragmented scripts | 4 root npm scripts + diagnose/fundAccount |

---

**End of Audit.** PatientChain rebuilds cleanly from scratch with zero code copied from the reference.