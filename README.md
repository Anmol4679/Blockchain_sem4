# PatientChain: Pure-Web3 Medical Report dApp

## Overview

PatientChain is a decentralized application where **DOCTORS** generate tamper-proof medical reports, **PATIENTS** download and verify them, and access is granted/revoked on-chain — all flowing through MetaMask with zero errors during a live demo.

The entire stack is pure Web3: no Supabase, no database, no email/password. Just MetaMask, IPFS, and on-chain smart contracts.

---

## Stack

- **Hardhat** (local EVM, chainId 31337)
- **Solidity ^0.8.20** + **OpenZeppelin v5**
- **ethers v6**
- **React 18** + **Vite** + **Tailwind CSS**
- **MetaMask** + **IPFS** + **Web Crypto API**

---

## Key Design Decisions

| Decision | Detail |
|---|---|
| **SHA-256 EVERYWHERE** | Report fingerprints, fileId, key derivation (HKDF-SHA-256). Never keccak256 for app-level hashing. |
| **Pure Web3** | No Supabase, no database, no email/password. MetaMask only. |
| **IPFS** | Primary: local Kubo (`VITE_IPFS_API_URL`). Secondary: Pinata via JWT in gitignored `.env`. Fallback: IndexedDB with `local-` CID prefix + visible "OFFLINE DEMO STORAGE" badge. No Pinata secrets in client bundle. |
| **Role rules enforced ON-CHAIN** | UI hiding is cosmetic only. Admin onboards doctors/patients, revokes roles. |
| **Doctor** | ONLY role that can generate a report. |
| **Patient** | Can download/verify reports and grant/revoke access. |
| **Verify** | Public, no wallet needed. `verifyReport` never reverts, works for anyone. |

---

## Completed Work

### Contracts

| Contract | Key Features |
|---|---|
| `PatientChainAccessControl.sol` | AccessControl with `DOCTOR_ROLE`, `PATIENT_ROLE`. `UserProfile` struct with wallet/name/publicKey/active. `onboardDoctor`, `onboardPatient`, `deactivateUser`, `publishKey`. |
| `ReportRegistry.sol` | Takes AccessControl address. `createReport`, `grantAccess`, `revokeAccess`, `revokeReport`, `getReportForCaller`, `verifyReport`. Paginated lists, custom errors, NatSpec, events on every state change. |

**All 64 hardhat tests pass** covering: role onboarding/deactivation, every access revert, doctor-only report creation, duplicate hash/ID, patient without key blocked, grant to non-doctor reverts, revoke clears key and list, owner/subject cannot be revoked, re-grant without duplicates, unauthorized `getReportForCaller` reverts, `verifyReport` exist/revoked/unknown, event args, crypto round-trips.

### Frontend Utilities

| Utility | Description |
|---|---|
| `crypto.js` | SHA-256 hashing (synchronous, `@noble/hashes/sha256`), wallet-derived keypair (user signs `"PatientChain key derivation v1"` via MetaMask `personal_sign`), HKDF-SHA-256, AES-256-GCM encryption/decryption, ECIES-style key wrap/unwrap, PDF generation. |
| `ipfs.js` | Primary: local Kubo. Secondary: Pinata via JWT in gitignored `.env`. Fallback: IndexedDB with `local-` CID prefix + visible "OFFLINE DEMO STORAGE" badge. No Pinata secrets in client bundle. |
| `web3.js` | Bulletproof MetaMask layer: EIP-6963 provider discovery, `ensureNetwork` for chainId 31337, dual `JsonRpcProvider`/`BrowserProvider`, serialized tx queue (no nonce collisions), `estimateGas` + 20% buffer, `parseWeb3Error` with custom error decoding, `accountsChanged`/`chainChanged` listeners (no reload on account switch). |

### Frontend Components

| Component | Description |
|---|---|
| `WalletHeader.jsx` | Wallet address copy, chain badge (Hardhat Local = green), role badge, ETH balance, Top Up button (auto-fund on local chain). |
| `ReportGenerator.jsx` | Doctor flow stepper: patient picker → form → PDF generation → SHA-256 hash → encrypt → IPFS upload → `createReport` tx. |
| `ReportList.jsx` | Patient report list with mandatory "Integrity verified" SHA-256 check before download. |
| `AccessManager.jsx` | Grant/revoke access to doctors, list grantees, swap-and-pop removal from doctor's list, pending/confirmed state. Patient/subject/issuing doctor cannot be revoked. |
| `ReportVerifier.jsx` | Public verification (no wallet needed): drag-drop PDF or paste hash → `verifyReport` → Authentic/Revoked/Not Found badge. Works with no wallet. |
| `RoleManagement.jsx` | Admin role management: onboarding/deactivation, paginated on-chain lists, key publication. |

### Scripts

| Script | Description |
|---|---|
| `deploy.js` | Deploys contracts, writes addresses/ABIs to `frontend/src/utils/deployedAddresses.json`. |
| `seed.js` | Onboards demo doctor+patient on local chain. |
| `diagnose.js` | Prints chain, balances, code, roles. |
| `e2e.js` | Full headless flow with real signers. |

### Build Status

| Check | Status |
|---|---|
| **64 hardhat tests passing** | ✅ |
| **Frontend production build** (`npm run build`) | ✅ Succeeds |
| **Dev mode** (`npm run dev`) | ✅ Starts at http://localhost:5173 |
| **Zero "supabase"** in frontend source | ✅ Confirmed via grep |
| **Zero "keccak"** in app code | ✅ Only in `crypto.js` doc comment explaining what was avoided |

---

## How to Run

### Backend (Hardhat)

```bash
# Start local blockchain
npx hardhat node

# Deploy contracts
npm run deploy

# Onboard demo doctor + patient
npm run seed

# Check chain state
npm run diagnose
```

### Frontend

```bash
# Start dev server (http://localhost:5173)
npm run dev

# Build for production
npm run build
```

### Demo Flow

1. **Connect MetaMask** with chainId 31337 (Hardhat Localhost)
2. **As admin**: onboard doctors/patients via `RoleManagement`
3. **As doctor**: generate report via `ReportGenerator` (patient picker → form → PDF → hash → encrypt → IPFS → tx)
4. **As patient**: view reports in `ReportList`, download with "Integrity verified" badge
5. **Grant/revoke access** via `AccessManager` (patient/subject/issuing doctor cannot be revoked)
6. **Verify reports publicly** via `ReportVerifier` (no wallet needed)
7. **Doctor revokes access** → `verifyReport` shows Revoked badge

---

## Project Structure

```
PatientChain/
├── contracts/              # Solidity source files
├── hardhat.config.js       # Hardhat configuration
├── scripts/                # Deployment & utility scripts
├── test/                   # 64 hardhat test scenarios
├── frontend/               # React + Vite + Tailwind app
│   ├── src/
│   │   ├── components/     # All UI components
│   │   ├── utils/          # crypto.js, ipfs.js, web3.js
│   │   ├── App.jsx         # Role-driven routing
│   │   ├── main.jsx        # Entry point
│   │   └── index.css       # Tailwind base styles
│   ├── package.json
│   ├── vite.config.js
│   └── tailwind.config.js
├── PROJECT_SUMMARY.md      # Detailed architecture documentation
└── README.md               # This file
```

---

## Technical Deep Cuts

### Crypto: Wallet-Derived Keypair

1. User signs `"PatientChain key derivation v1"` via MetaMask (`personal_sign`)
2. HKDF-SHA-256(signature) → 32-byte scalar
3. Scalar → P-256 private key via `@noble/curves`
4. Public key → 65-byte uncompressed point (`0x04` || x || y)
5. Derived keys never stored in localStorage — only in memory during the session

### IPFS Flow

```
Data → uploadToIPFS() → Try Kubo → Try Pinata → Fallback: generateLocalCID() + IndexedDB
                              ↓                      ↓                      ↓
                        {cid, source:'kubo'}   {cid, source:'pinata'}  {cid, source:'local'}
                                              ↓
                                    "local-" CID prefix + "OFFLINE DEMO STORAGE" badge
```

### Web3: Bulletproof MetaMask Layer

- **Provider discovery**: EIP-6963 (`io.metamask`) → `window.ethereum.providers` → legacy `window.ethereum`
- **Network management**: `ensureNetwork()` uses `wallet_switchEthereumChain 0x7a69`; on code 4902 uses `wallet_addEthereumChain`
- **Tx queue**: Serialized queue, no parallel sends, no nonce collisions, buttons disabled while pending
- **StaticCall simulation**: Decode reverts *before* MetaMask popup opens
- **Gas estimation**: `estimateGas` + 20% buffer; fallback to 500k if estimation fails
- **Error parsing**: `parseWeb3Error` decodes custom errors (e.g., `OnlyAdmin()`, `ReportAlreadyExists()`), handles MetaMask rejection (4001), nonce errors, network errors
- **Auto-fund**: Local chain auto-funds accounts below 1 ETH threshold via `hardhat_setBalance`
- **No reload on account/chain switch**: `accountsChanged`/`chainChanged` handlers update state reactively

---

## Resolved Issues

| File | Issue | Fix |
|---|---|---|
| `ReportVerifier.jsx` | Template literal closing brace, `await` in non-async context, `useEnvironment` → `import.meta.env` | Fixed |
| `ReportGenerator.jsx` | Incorrect textarea closing tags (`</textarea>` → self-closing) | Fixed |
| `WalletHeader.jsx` | CSS import path resolution (`./index.css` → `../index.css` for subdirectory components) | Fixed |
| Subdirectory components | Utility import paths (`../utils/` → `../../utils/`) | Fixed |
| `ipfs.js` | `generateLocalCID` function made `async` | Fixed |

---

## Contract Interfaces (Summary)

### PatientChainAccessControl.sol

- `roleOf(address)` → returns role string
- `onboardDoctor(address, string name)`
- `onboardPatient(address, string name)`
- `deactivateUser(address)`
- `publishKey(bytes)`
- `getUser(address)` → `(wallet, name, publicKey, active)`
- `getAllDoctors(uint256, uint256)` / `getAllPatients(uint256, uint256)`

### ReportRegistry.sol

- `createReport(bytes32 reportId, address patient, string title, string ipfsCid, bytes32 sha256Hash, bytes doctorWrappedKey, bytes patientWrappedKey)`
- `grantAccess(bytes32 reportId, address doctor, bytes wrappedKey)`
- `revokeAccess(bytes32 reportId, address doctor)`
- `revokeReport(bytes32 reportId)`
- `verifyReport(bytes32 sha256Hash)` → `(bool exists, bool revoked, address doctor, address patient, string title, uint256 issuedAt)` — **never reverts, public**
- `getReportForCaller(bytes32 reportId)` → view, requires authorization
- `getReportsByPatient(address, uint256, uint256)` / `getReportsByDoctor(address, uint256, uint256)` / `getReportsSharedWith(address, uint256, uint256)`
- `getAccessList(bytes32 reportId)` → `address[]`

---

## Credits

Built with ❤️ using Hardhat, Solidity, OpenZeppelin, React, Vite, Tailwind, MetaMask, IPFS, and Web Crypto API.

All 64 tests pass. Production build succeeds. Zero Supabase. Zero keccak in app code.

*(Generated with Codebuff 🤖)*