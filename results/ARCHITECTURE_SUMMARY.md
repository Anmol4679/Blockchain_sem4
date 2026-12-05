# Architecture Summary — PatientChain

## 1. Tech Stack & Toolchain

- **Blockchain / EVM Toolchain**: **Hardhat `2.30.0`** (in-process EVM & JSON-RPC local node on `http://127.0.0.1:8545`, `chainId 31337`). No Truffle, Ganache, or Foundry is used.
- **Smart Contracts**: **Solidity `0.8.20`** (`0.8.20+commit.a1b79de6`, optimizer enabled, `runs: 200`, `viaIR: true`) + **OpenZeppelin Contracts `5.6.1`** (`AccessControl`).
- **Web3 Client**: **`ethers` `6.17.0`** (EIP-6963 provider discovery, `BrowserProvider` for MetaMask writes, `JsonRpcProvider` for reads, serialized transaction queue, `staticCall` preflight simulation, `estimateGas` + 20% buffer).
- **Frontend**: **React `18.3.1`**, **Vite `5.4.21`**, **Tailwind CSS `3.4.1`**, **`pdf-lib` `1.17.1`**.
- **Cryptography**: **`@noble/curves` `1.9.7`** (P-256 ECDH), **`@noble/hashes` `1.8.0`** (SHA-256 & HKDF-SHA-256), **Web Crypto API** (`crypto.subtle` AES-256-GCM & SHA-256).
- **Off-Chain Storage**: `frontend/src/utils/ipfs.js` implements a 3-tier strategy:
  1. Local Kubo IPFS node (`VITE_IPFS_API_URL`, default `http://127.0.0.1:5001/api/v0`)
  2. Pinata (`VITE_PINATA_JWT` via `https://api.pinata.cloud/pinning/pinFileToIPFS`)
  3. Browser IndexedDB fallback (`PatientChainDB` / `patientchain-ipfs`, `local-<sha256>` CID)

---

## 2. Backend Routes

**None.** PatientChain is a zero-backend, pure-Web3 decentralized application. There is no Express, FastAPI, Supabase, or SQL/NoSQL backend server; all reads and writes execute directly between the React client (`frontend/src/utils/web3.js`) and the EVM JSON-RPC / IPFS / IndexedDB layers.

---

## 3. Smart Contracts & Public/External Functions

### Contract 1: `PatientChainAccessControl` (`contracts/PatientChainAccessControl.sol`)
Inherits OpenZeppelin `AccessControl`. Defines `DOCTOR_ROLE`, `PATIENT_ROLE`, and `struct UserProfile { address wallet; string name; bytes publicKey; bool active; }`.

| Function | Visibility / Mutability | Description |
|---|---|---|
| `constructor(address defaultAdmin)` | `public` | Grants `DEFAULT_ADMIN_ROLE` to `defaultAdmin`. |
| `onboardDoctor(address doctor, string name)` | `external` | Admin-only; grants `DOCTOR_ROLE`, creates active `UserProfile`. |
| `onboardPatient(address patient, string name)` | `external` | Admin-only; grants `PATIENT_ROLE`, creates active `UserProfile`. |
| `deactivateUser(address user)` | `external` | Admin-only; revokes `DOCTOR_ROLE`/`PATIENT_ROLE`, sets `active = false`. |
| `publishKey(bytes pubKey)` | `external` | Active onboarded user publishes their 65-byte uncompressed P-256 key (`0x04 \|\| x \|\| y`). |
| `getUser(address user)` | `external view` | Returns `UserProfile` for `user`. |
| `getAllPatients(uint256 offset, uint256 limit)` | `external view` | Paginated `UserProfile[]` of patients. |
| `getAllDoctors(uint256 offset, uint256 limit)` | `external view` | Paginated `UserProfile[]` of doctors. |
| `roleOf(address account)` | `external view` | Returns `"admin"`, `"doctor"`, `"patient"`, or `"none"`. |
| `isActiveDoctor(address account)` | `external view` | Checks `hasRole(DOCTOR_ROLE, account) && _profiles[account].active`. |
| `isActivePatient(address account)` | `external view` | Checks `hasRole(PATIENT_ROLE, account) && _profiles[account].active`. |
| `getPublicKey(address user)` | `external view` | Returns `bytes` public key for `user`. |
| `getDoctorCount()` | `external view` | Returns `_allDoctors.length`. |
| `getPatientCount()` | `external view` | Returns `_allPatients.length`. |
| *Inherited OpenZeppelin `AccessControl`* | `public` / `view` | `hasRole`, `getRoleAdmin`, `grantRole`, `revokeRole`, `renounceRole`, `supportsInterface`, `DEFAULT_ADMIN_ROLE`, `DOCTOR_ROLE`, `PATIENT_ROLE`. |

### Contract 2: `ReportRegistry` (`contracts/ReportRegistry.sol`)
References `PatientChainAccessControl public immutable accessControl`. Stores `struct Report { bytes32 reportId; bytes32 sha256Hash; address doctor; address patient; string title; string ipfsCid; uint256 issuedAt; bool revoked; }`.

| Function | Visibility / Mutability | Description |
|---|---|---|
| `constructor(address accessControlAddress)` | `public` | Binds immutable `accessControl` reference. |
| `createReport(bytes32 reportId, address patient, string title, string ipfsCid, bytes32 sha256Hash, bytes doctorWrappedKey, bytes patientWrappedKey)` | `external` | Active doctor creates report for active patient with published 65-byte key; stores wrapped keys and indexes. |
| `grantAccess(bytes32 reportId, address doctor, bytes wrappedKey)` | `external` | Patient or issuing doctor grants access to an active doctor with published key; prevents duplicates. |
| `revokeAccess(bytes32 reportId, address doctor)` | `external` | Patient or issuing doctor revokes a grantee doctor (never patient/issuing doctor); swap-and-pop removal + clears wrapped key. |
| `revokeReport(bytes32 reportId)` | `external` | Issuing doctor or admin marks report `revoked = true`. |
| `getReportForCaller(bytes32 reportId)` | `external view` | Reverts (`NotAuthorizedCaller`) unless `msg.sender` is in `_authorizedDoctors[reportId]`; returns CID, caller's wrapped key, and metadata. |
| `verifyReport(bytes32 sha256Hash)` | `external view` | Public, never reverts; returns `(exists, revoked, doctor, patient, title, issuedAt)`. |
| `getReportsByPatient(address patient, uint256 offset, uint256 limit)` | `external view` | Paginated `bytes32[]` report IDs for a patient. |
| `getReportsByDoctor(address doctor, uint256 offset, uint256 limit)` | `external view` | Paginated `bytes32[]` report IDs authored by a doctor. |
| `getReportsSharedWith(address doctor, uint256 offset, uint256 limit)` | `external view` | Paginated `bytes32[]` report IDs shared with a doctor (or patient). |
| `getAccessList(bytes32 reportId)` | `external view` | Returns `address[]` of authorized addresses for a report. |
| `reportExists(bytes32 reportId)` | `external view` | Returns `bool` whether `reportId` exists. |

---

## 4. Where Cryptography & Storage Happen

| Operation | Module / File | Mechanism |
|---|---|---|
| **Wallet Key Derivation** | `frontend/src/utils/crypto.js` (`deriveKeypairFromWallet`) | MetaMask `personal_sign("PatientChain key derivation v1")` → `HKDF-SHA-256` → P-256 scalar + 65-byte uncompressed pubkey (`@noble/curves/p256`). |
| **Hashing** | `frontend/src/utils/crypto.js` (`sha256Hex`, `sha256Raw`, `sha256HexOfString`) & `ReportGenerator.jsx` | SHA-256 via `@noble/hashes/sha256` and Web Crypto `crypto.subtle.digest("SHA-256", ...)`. Zero `keccak256` for app hashing. |
| **Symmetric Encryption** | `frontend/src/utils/crypto.js` (`encryptAES`, `decryptAES`) | Web Crypto `AES-256-GCM` with random 12-byte IV prepended (`IV(12) \|\| ciphertext`). |
| **Asymmetric Key Wrapping** | `frontend/src/utils/crypto.js` (`wrapKey`, `unwrapKey`) | ECIES-style: ephemeral P-256 ECDH + `HKDF-SHA-256(info="PatientChain-wrap-v1")` + AES-256-GCM wrap (`ephPub(65) \|\| wrapIv(12) \|\| wrappedKey`). |
| **PDF Generation** | `frontend/src/utils/crypto.js` (`generateReportPDF`) | Client-side PDF construction via `pdf-lib`. |
| **Off-Chain Storage** | `frontend/src/utils/ipfs.js` (`uploadToIPFS`, `downloadFromIPFS`) | Kubo (`/api/v0/add`, `/api/v0/cat`) → Pinata (`pinFileToIPFS`) → IndexedDB (`local-...` CID). |
| **On-Chain Persistence** | `contracts/ReportRegistry.sol` & `frontend/src/utils/web3.js` | Metadata, `sha256Hash`, `ipfsCid`, and per-recipient `wrappedKeys` stored via `sendTx` (`staticCall` + `estimateGas` + 20% buffer). |

---

## 5. Step-by-Step Protocol Flows

### A. Upload Flow (`Doctor`)
1. Doctor selects an onboarded, active patient whose 65-byte P-256 public key is published on `PatientChainAccessControl`.
2. Client builds the medical report PDF (`generateReportPDF`) in memory (`pdfBytes`).
3. Client computes `sha256Hash = SHA-256(pdfBytes)` (used as both `reportId` and integrity digest).
4. Client generates a fresh random 256-bit `AES-GCM` session key `K_doc` and encrypts `pdfBytes` → `iv(12) || ciphertext`.
5. Client wraps `K_doc` independently for the issuing doctor (`doctorWrappedKey`) and subject patient (`patientWrappedKey`) via `wrapKey` (ECIES P-256 ECDH + HKDF-SHA-256 + AES-GCM).
6. Client uploads the encrypted payload to IPFS (`uploadToIPFS`), obtaining `ipfsCid`.
7. Client submits `ReportRegistry.createReport(reportId, patient, title, ipfsCid, sha256Hash, doctorWrappedKey, patientWrappedKey)` via MetaMask (`sendTx`). Contract verifies `isActiveDoctor(msg.sender)`, `isActivePatient(patient)`, `patientPubKey.length == 65`, uniqueness of `reportId` and `sha256Hash`, stores metadata & wrapped keys, updates indexes, and emits `ReportCreated`.

### B. Access-Grant Flow (`Patient` or `Issuing Doctor`)
1. Grantor connects wallet and invokes `grantAccess` for a target `reportId` and recipient `doctor`.
2. Client fetches the grantor's `wrappedKey` via `getReportForCaller(reportId)` and unwraps `K_doc` using grantor's wallet-derived private key.
3. Client fetches `doctor`'s 65-byte public key via `getPublicKey(doctor)` and wraps `K_doc` for `doctor` via `wrapKey`.
4. Grantor submits `ReportRegistry.grantAccess(reportId, doctor, wrappedKeyForDoctor)`. Contract verifies report exists and is not revoked, caller is `report.patient` or `report.doctor`, `isActiveDoctor(doctor)`, `doctorPubKey.length == 65`, and `doctor` is not already in `_authorizedDoctors[reportId]`; stores key, updates `_authorizedDoctors` & `_reportsSharedWith`, and emits `AccessGranted`.

### C. Access-Revoke Flow (`Patient` or `Issuing Doctor`)
1. Grantor submits `ReportRegistry.revokeAccess(reportId, doctor)`.
2. Contract verifies report exists and is not revoked, caller is `report.patient` or `report.doctor`, and `doctor != report.patient && doctor != report.doctor` (`CannotRevokeOwnerOrSubject`).
3. Contract finds `doctor` in `_authorizedDoctors[reportId]` and removes it via $O(1)$ swap-and-pop.
4. Contract executes `delete _wrappedKeys[reportId][doctor]` and swap-and-pops `reportId` from `_reportsSharedWith[doctor]`, then emits `AccessRevoked`.

### D. Retrieval & Verification Flow (`Patient`, `Authorized Doctor`, or `Public`)
1. **Authorized Retrieval**:
   - Caller invokes `ReportRegistry.getReportForCaller(reportId)` (with `from = callerAddress`). Contract checks `_authorizedDoctors[reportId]`, reverting with `NotAuthorizedCaller` if absent; otherwise returns `(ipfsCid, wrappedKey, doctor, patient, title, issuedAt, revoked, sha256Hash)`.
   - Client downloads encrypted payload from IPFS/IndexedDB (`downloadFromIPFS(ipfsCid)`).
   - Client derives P-256 private key from MetaMask `personal_sign` signature, calls `unwrapKey(wrappedKey, privateKey)` to recover `K_doc`, and calls `decryptAES(encryptedBytes, K_doc)` to obtain `pdfBytes`.
   - Client computes `SHA-256(pdfBytes)` and enforces exact match with on-chain `sha256Hash` before exposing/downloading the PDF.
2. **Public Verification (Walletless)**:
   - Verifier enters a SHA-256 hash or uploads a PDF (client computes `sha256Hex(fileBytes)`).
   - Client calls read-only `ReportRegistry.verifyReport(sha256Hash)` via `JsonRpcProvider` (0 gas), returning `(exists, revoked, doctor, patient, title, issuedAt)`.

---

## 6. Architecture & Sequence Diagrams

### System Architecture

```mermaid
flowchart LR
    U["User Browser (React 18 + MetaMask)"]
    C["Crypto Engine (crypto.js: P-256 HKDF, AES-256-GCM, SHA-256)"]
    I["Off-Chain Storage (ipfs.js: Kubo / Pinata / IndexedDB)"]
    AC["PatientChainAccessControl.sol (Roles + UserProfile + P-256 PubKeys)"]
    RR["ReportRegistry.sol (Report Metadata + Wrapped Keys + Indexes)"]

    U --> C
    C -->|"Encrypted PDF (IV || CT)"| I
    U -->|"personal_sign + Transactions"| AC
    U -->|"createReport / grantAccess / revokeAccess / verifyReport"| RR
    RR -->|"isActiveDoctor / isActivePatient / getPublicKey"| AC
```

### Upload Sequence

```mermaid
sequenceDiagram
    participant Doc as Doctor Client
    participant Crypto as crypto.js
    participant IPFS as IPFS / Off-Chain
    participant RR as ReportRegistry
    Doc->>Crypto: generateReportPDF() -> pdfBytes
    Doc->>Crypto: sha256Hex(pdfBytes) -> reportId, sha256Hash
    Doc->>Crypto: encryptAES(pdfBytes, K_doc) -> iv || ct
    Doc->>Crypto: wrapKey(K_doc, docPubKey) & wrapKey(K_doc, patPubKey)
    Doc->>IPFS: uploadToIPFS(iv || ct) -> ipfsCid
    Doc->>RR: createReport(reportId, patient, title, ipfsCid, sha256Hash, docWrap, patWrap)
    RR-->>Doc: emit ReportCreated
```

### Access Grant Sequence

```mermaid
sequenceDiagram
    participant Grantor as Patient / Issuing Doctor
    participant Crypto as crypto.js
    participant AC as AccessControl
    participant RR as ReportRegistry
    Grantor->>RR: getReportForCaller(reportId) -> grantorWrappedKey
    Grantor->>Crypto: unwrapKey(grantorWrappedKey, grantorPrivKey) -> K_doc
    Grantor->>AC: getPublicKey(doc2) -> doc2PubKey
    Grantor->>Crypto: wrapKey(K_doc, doc2PubKey) -> doc2WrappedKey
    Grantor->>RR: grantAccess(reportId, doc2, doc2WrappedKey)
    RR-->>Grantor: emit AccessGranted
```

### Access Retrieval & Verification Sequence

```mermaid
sequenceDiagram
    participant User as Patient / Authorized Doctor
    participant RR as ReportRegistry
    participant IPFS as IPFS / Off-Chain
    participant Crypto as crypto.js
    User->>RR: getReportForCaller(reportId)
    RR-->>User: (ipfsCid, wrappedKey, ..., sha256Hash)
    User->>IPFS: downloadFromIPFS(ipfsCid) -> iv || ct
    User->>Crypto: unwrapKey(wrappedKey, userPrivKey) -> K_doc
    User->>Crypto: decryptAES(iv || ct, K_doc) -> pdfBytes
    User->>Crypto: sha256Hex(pdfBytes) == sha256Hash
```

### Access Revoke Sequence

```mermaid
sequenceDiagram
    participant Grantor as Patient / Issuing Doctor
    participant RR as ReportRegistry
    Grantor->>RR: revokeAccess(reportId, doc2)
    RR->>RR: Check caller is patient or issuing doctor
    RR->>RR: Guard doc2 != patient && doc2 != issuingDoctor
    RR->>RR: Swap-and-pop doc2 from _authorizedDoctors & _reportsSharedWith
    RR->>RR: delete _wrappedKeys[reportId][doc2]
    RR-->>Grantor: emit AccessRevoked
```

