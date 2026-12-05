# PatientChain

A pure-Web3, zero-backend medical report management dApp where **Doctors** issue encrypted, tamper-proof PDF medical reports, **Patients** decrypt, verify, and manage access to their records, **Admins** govern on-chain roles, and **anyone** can publicly verify report authenticity without a wallet.

---

## Table of Contents

- [Features](#features)
- [Tech Stack](#tech-stack)
- [On-Chain Schema](#on-chain-schema)
- [Cryptographic Algorithms](#cryptographic-algorithms)
- [Storage Architecture (IPFS + Fallback)](#storage-architecture-ipfs--fallback)
- [Project Structure](#project-structure)
- [Getting Started](#getting-started)
- [Testing](#testing)

---

## Features

- **Pure-Web3 Authentication & Role Routing**: No traditional database, backend server, or email/password login. MetaMask (`EIP-6963`) connects directly to smart contracts on Hardhat Localhost (`chainId 31337`), automatically routing users to **Admin**, **Doctor**, **Patient**, or **Public Verifier** views based on on-chain roles.
- **Admin Role Management (`RoleManagement`)**:
  - Onboard Doctors and Patients (`onboardDoctor`, `onboardPatient`).
  - Deactivate users (`deactivateUser`), revoking their on-chain roles and hiding them from active admin lists and counts.
  - Monitor real-time key publication status (`Key Published` / `Key Pending`).
- **Self-Service Encryption Key Publishing (`WalletHeader`)**:
  - Doctors and Patients deterministically derive a P-256 keypair from a MetaMask `personal_sign` signature and publish their 65-byte uncompressed public key on-chain (`publishKey`).
- **Doctor Report Generation (`ReportGenerator`)**:
  - Guided stepper: select an onboarded patient with a published key → fill clinical details (title, diagnosis, medications, notes, follow-up date) → generate a formatted PDF (`pdf-lib`) → compute SHA-256 → encrypt with AES-256-GCM → wrap keys for both Doctor and Patient → upload to IPFS → record metadata on-chain (`createReport`).
  - Instant **Download PDF** on completion.
- **Patient Medical History for Doctors (`PatientMedicalHistory`)**:
  - Selecting a patient displays their chronological on-chain medical history.
  - Reports authored by or shared with the calling doctor can be decrypted, SHA-256 verified, and downloaded directly. Reports from other doctors without granted access display metadata with an `Access Not Granted` badge.
- **Patient Report Vault (`ReportList`)**:
  - Lists all reports issued to the connected patient.
  - Clicking **Verify & Download PDF** fetches the encrypted payload, unwraps the AES key with the patient's wallet-derived private key, decrypts the PDF, verifies its SHA-256 hash matches the on-chain record, and downloads the file.
- **Public Verification (`ReportVerifier`)**:
  - Requires **no wallet**. Anyone can paste a SHA-256 hash or upload a `.pdf` file to verify whether a report is **Authentic**, **Revoked**, or **Not Found** against `ReportRegistry.verifyReport`.

---

## Tech Stack

| Layer | Technology |
|---|---|
| **Blockchain / Local EVM** | Hardhat `^2.22.0` (Chain ID `31337`) |
| **Smart Contracts** | Solidity `^0.8.20`, OpenZeppelin Contracts `^5.0.2` (`AccessControl`) |
| **Web3 Client** | `ethers` `^6.12.0` (EIP-6963 discovery, serialized tx queue, `staticCall` preflight, +20% gas buffer) |
| **Frontend** | React `^18.2.0`, Vite `^5.1.0`, Tailwind CSS `^3.4.1` |
| **Cryptography** | `@noble/curves` `^1.4.0` (P-256 ECDH), `@noble/hashes` (SHA-256, HKDF-SHA-256), Web Crypto API (AES-256-GCM) |
| **PDF Generation** | `pdf-lib` `^1.17.1` |
| **Decentralized Storage** | Local Kubo IPFS (`http://127.0.0.1:5001`), Pinata (`VITE_PINATA_JWT`), Browser IndexedDB fallback |
| **Testing** | Hardhat Toolbox `^5.0.0`, Chai `^4.4.1`, Vitest `^1.3.0` |

---

## On-Chain Schema

### 1. `PatientChainAccessControl.sol`

Inherits OpenZeppelin `AccessControl` with roles `DEFAULT_ADMIN_ROLE`, `DOCTOR_ROLE`, and `PATIENT_ROLE`.

```solidity
struct UserProfile {
    address wallet;     // User's Ethereum address
    string  name;       // Display name (e.g., "Dr. Anmol")
    bytes   publicKey;  // 65-byte uncompressed P-256 public key (0x04 || x || y)
    bool    active;     // True while onboarded; false after deactivateUser()
}
```

| State Variable | Type | Purpose |
|---|---|---|
| `_profiles` | `mapping(address => UserProfile)` | Stores each user's profile and P-256 public key |
| `_allDoctors` | `address[]` | Paginated registry of onboarded doctor addresses |
| `_allPatients` | `address[]` | Paginated registry of onboarded patient addresses |

---

### 2. `ReportRegistry.sol`

Stores tamper-proof report metadata, per-recipient wrapped keys, and lookup indexes. Zero plaintext medical data or PII is stored on-chain.

```solidity
struct Report {
    bytes32 reportId;    // Unique ID (SHA-256 of final PDF bytes)
    bytes32 sha256Hash;  // SHA-256 digest used for public verification
    address doctor;      // Issuing doctor address
    address patient;     // Subject patient address
    string  title;       // Report title
    string  ipfsCid;     // IPFS CID (or local- CID) of encrypted PDF
    uint256 issuedAt;    // Block timestamp when created
    bool    revoked;     // True if revoked by issuing doctor or admin
}
```

| State Variable | Type | Purpose |
|---|---|---|
| `_reports` | `mapping(bytes32 => Report)` | Primary report metadata by `reportId` |
| `_wrappedKeys` | `mapping(bytes32 => mapping(address => bytes))` | Per-recipient ECIES-wrapped AES-256 key (`ephemeralPubKey(65) \|\| iv(12) \|\| wrappedKey`) |
| `_authorizedDoctors` | `mapping(bytes32 => address[])` | Authorized addresses for a report |
| `_reportsByPatient` | `mapping(address => bytes32[])` | All `reportId`s belonging to a patient |
| `_reportsByDoctor` | `mapping(address => bytes32[])` | All `reportId`s authored by a doctor |
| `_reportsSharedWith` | `mapping(address => bytes32[])` | All `reportId`s shared with a grantee doctor |
| `_hashToReportId` | `mapping(bytes32 => bytes32)` | Maps `sha256Hash` → `reportId` for `verifyReport()` |
| `_reportIdUsed` / `_hashUsed` | `mapping(bytes32 => bool)` | Prevents duplicate report IDs and duplicate content hashes |

---

## Cryptographic Algorithms

All application-level hashing uses **SHA-256** (never `keccak256`).

### 1. Deterministic Wallet-Derived Keypair (P-256)
Users never manage separate encryption seed phrases—their P-256 keypair is deterministically derived from MetaMask:
1. User signs a fixed domain message (`"PatientChain key derivation v1"`) via `personal_sign`.
2. `HKDF-SHA-256(salt = 0x00*32, ikm = signatureBytes, info = "PatientChain P-256 key v1", len = 32)` derives a 32-byte scalar.
3. `p256.utils.normPrivateKeyToScalar` clamps the scalar to a valid P-256 private key.
4. `p256.getPublicKey(privateKey, false)` produces the 65-byte uncompressed public key (`0x04 || x || y`), published on-chain via `publishKey()`.

### 2. Document Encryption (AES-256-GCM)
1. Generate a PDF document in-memory via `pdf-lib`.
2. Compute `sha256Hash = SHA-256(pdfBytes)` (used as both `reportId` and integrity fingerprint).
3. Generate a random 256-bit AES-GCM key (`K_doc`) and a random 12-byte IV.
4. Encrypt: `payload = iv (12 bytes) || AES-256-GCM(K_doc, iv, pdfBytes)`.
5. Upload `payload` to IPFS and store the resulting `ipfsCid` on-chain.

### 3. ECIES-Style Key Wrapping (`wrapKey` / `unwrapKey`)
Each authorized recipient (issuing Doctor, Patient, and any Doctor granted access) receives an independent wrapped copy of `K_doc`:
1. Generate an ephemeral P-256 keypair `(ephPriv, ephPub)`.
2. Compute ECDH shared secret: `S = p256.getSharedSecret(ephPriv, recipientPubKey)`.
3. Derive a 256-bit wrapping key: `K_wrap = HKDF-SHA-256(salt = 0x00*32, ikm = S, info = "PatientChain-wrap-v1", len = 32)`.
4. Encrypt `K_doc` with AES-256-GCM using `K_wrap` and a random 12-byte `wrapIv`.
5. Store `ephPub (65 bytes) || wrapIv (12 bytes) || wrappedKey` on-chain in `_wrappedKeys[reportId][recipient]`.

### 4. Decryption & Integrity Verification
1. Caller fetches `(ipfsCid, wrappedKey, sha256Hash)` via `getReportForCaller(reportId)`.
2. Downloads `payload` from IPFS/IndexedDB.
3. Re-derives `privateKey` from MetaMask signature, runs ECDH + HKDF-SHA-256 to unwrap `K_doc`, and decrypts `payload` to `pdfBytes`.
4. Computes `SHA-256(pdfBytes)` and verifies it strictly equals `sha256Hash` on-chain before saving the PDF.

---

## Storage Architecture (IPFS + Fallback)

`frontend/src/utils/ipfs.js` uses a 3-tier upload/download strategy with zero secrets bundled in client code:

1. **Local Kubo Node (Primary)**: `POST http://127.0.0.1:5001/api/v0/add` (configurable via `VITE_IPFS_API_URL`).
2. **Pinata Cloud (Secondary)**: `POST https://api.pinata.cloud/pinning/pinFileToIPFS` if `VITE_PINATA_JWT` is set in `frontend/.env`.
3. **Browser IndexedDB (Fallback)**: Stores encrypted bytes locally in `PatientChainDB` (`patientchain-ipfs` object store) with a deterministic `local-<sha256>` CID for offline/local demos.

---

## Project Structure

```text
├── contracts/
│   ├── PatientChainAccessControl.sol   # Role & public key registry
│   └── ReportRegistry.sol              # Encrypted report & access registry
├── scripts/
│   ├── deploy.js                       # Deploys contracts & writes ABIs/addresses to frontend
│   ├── seed.js                         # Onboards demo doctor & patient
│   ├── diagnose.js                     # Prints chain state, balances, and roles
│   └── e2e.js                          # End-to-end headless flow
├── test/
│   └── PatientChain.test.js            # 64 Hardhat unit & integration tests
└── frontend/
    └── src/
        ├── App.jsx                     # Role-based routing & ErrorBoundary
        ├── index.css                   # Monochrome black-and-white Tailwind styling
        ├── components/
        │   ├── WalletHeader.jsx        # Wallet info, balance, role badge, Publish Key
        │   ├── Admin/RoleManagement.jsx
        │   ├── Doctor/
        │   │   ├── ReportGenerator.jsx
        │   │   └── PatientMedicalHistory.jsx
        │   ├── Public/ReportVerifier.jsx
        │   └── Shared/
        │       ├── ReportList.jsx
        │       └── AccessManager.jsx
        └── utils/
            ├── web3.js                 # MetaMask, EIP-6963, tx queue, contract wrappers
            ├── crypto.js               # SHA-256, P-256 key derivation, AES-GCM, PDF gen
            └── ipfs.js                 # Kubo / Pinata / IndexedDB storage
```

---

## Getting Started

### 1. Install Dependencies

```bash
npm install
cd frontend && npm install && cd ..
```

### 2. Start Local Blockchain & Deploy Contracts

```bash
# Terminal 1: Start local Hardhat EVM (http://127.0.0.1:8545, chainId 31337)
npx hardhat node

# Terminal 2: Deploy contracts and seed demo accounts
npm run deploy
npm run seed
```

### 3. (Optional) Configure Pinata IPFS

Create `frontend/.env` (gitignored):

```env
VITE_PINATA_JWT=your_pinata_jwt_here
VITE_IPFS_GATEWAY=https://gateway.pinata.cloud/ipfs/
```

### 4. Start Frontend

```bash
npm run dev:web
```

Open `http://localhost:5173` and connect MetaMask to **Hardhat Localhost** (`http://127.0.0.1:8545`, Chain ID `31337`).

---

## Testing

```bash
# Smart contract test suite (64 tests)
npm test

# Production frontend build
npm run build:web
```
