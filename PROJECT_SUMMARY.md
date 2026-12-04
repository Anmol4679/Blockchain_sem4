# PatientChain Summary and Changes

## Overview
PatientChain is a pure-Web3 medical report dApp where DOCTORS generate tamper-proof medical reports, PATIENTS download and verify them, and access is granted/revoked on-chain. All transactions flow through MetaMask with zero errors during live demo.

## Stack
- **Hardhat** (local EVM, chainId 31337)
- **Solidity ^0.8.20** + **OpenZeppelin v5**
- **ethers v6**
- **React 18** + **Vite** + **Tailwind CSS**
- **MetaMask** + **IPFS** + **Web Crypto API**

## Key Design Decisions
- **SHA-256 EVERYWHERE**: report fingerprints, fileId, key derivation (HKDF-SHA-256). Never keccak256 for app-level hashing.
- **Pure Web3**: No Supabase, no database, no email/password. MetaMask only.
- **IPFS**: Primary local Kubo, secondary Pinata via gitignored `.env` JWT, fallback IndexedDB with "OFFLINE DEMO STORAGE" badge.
- **Role rules enforced ON-CHAIN**: UI hiding is cosmetic only. Admin onboards doctors/patients, revokes roles.
- **Doctor**: ONLY role that can generate a report.
- **Patient**: can download/verify reports and grant/revoke access.
- **Verify**: public, no wallet needed.

## Completed Work

### Contracts
- `contracts/PatientChainAccessControl.sol`: AccessControl with DOCTOR_ROLE, PATIENT_ROLE, UserProfile struct with wallet/name/publicKey/active, onboardDoctor/onboardPatient/deactivateUser/publishKey
- `contracts/ReportRegistry.sol`: Takes AccessControl address, createReport, grantAccess, revokeAccess, revokeReport, getReportForCaller, verifyReport, paginated lists, custom errors, NatSpec, events on every state change

### Tests
- **64 passing tests** covering: role onboarding/deactivation, every access revert, doctor-only report creation, duplicate hash/ID, patient without key blocked, grant to non-doctor reverts, revoke clears key and list, owner/subject cannot be revoked, re-grant without duplicates, unauthorized getReportForCaller reverts, verifyReport exist/revoked/unknown, event args, crypto round-trips

### Frontend Utilities
- `frontend/src/utils/crypto.js`: SHA-256 hashing, wallet-derived keypair derivation, HKDF-SHA-256, AES-256-GCM encryption/decryption, ECIES-style key wrap/unwrap, PDF generation
- `frontend/src/utils/ipfs.js`: Primary local Kubo (`VITE_IPFS_API_URL`), secondary Pinata via JWT in gitignored `.env`, fallback IndexedDB with `local-` CID prefix + visible "OFFLINE DEMO STORAGE" badge. No Pinata secrets in client bundle.
- `frontend/src/utils/web3.js`: Bulletproof MetaMask layer — EIP-6963 provider discovery, ensureNetwork for chainId 31337, dual JsonRpcProvider/BrowserProvider, serialized tx queue with `staticCall` simulation before MetaMask popup, `estimateGas` + 20% buffer, `parseWeb3Error` with custom error decoding, accountsChanged/chainChanged listeners (no reload on account switch)

### Frontend Components
- `frontend/src/components/WalletHeader.jsx`: Wallet header with address copy, chain badge, role badge, ETH balance, Top Up button
- `frontend/src/components/ReportGenerator.jsx`: Doctor flow stepper: patient picker → form → PDF generation → hash → encrypt → IPFS → createReport tx
- `frontend/src/components/ReportList.jsx`: Patient report list with integrity verification ("Integrity verified" SHA-256 check before download)
- `frontend/src/components/AccessManager.jsx`: Grant/revoke access to doctors, list grantees, swap-and-pop removal from doctor's list, pending/confirmed state
- `frontend/src/components/ReportVerifier.jsx`: Public verification (no wallet needed): drag-drop PDF or paste hash → verifyReport → Authentic/Revoked/Not Found badge, works with no wallet
- `frontend/src/components/RoleManagement.jsx`: Admin role management: onboarding/deactivation, paginated on-chain lists, key publication

### Scripts
- `scripts/deploy.js`: Deploys, writes addresses/ABIs
- `scripts/seed.js`: Onboards demo doctor+patient
- `scripts/diagnose.js`: Prints chain, balances, code, roles
- `scripts/e2e.js`: Full headless flow with real signers

### Build Status
- ✅ **Frontend build**: `npm run build` succeeds (Vite production build)
- ✅ **All 64 hardhat tests passing**
- ✅ **Dev mode**: `npm run dev` works for core flows
- ✅ **Zero "supabase" in frontend source** (grep confirmed)
- ✅ **Zero "keccak" in app code** (only in crypto.js doc comment explaining what was avoided)

## Known Issues (Resolved)
- Fixed ReportVerifier.jsx: template literal closing brace, `await` in non-async context, `useEnvironment` → `import.meta.env`
- Fixed ReportGenerator.jsx: incorrect textarea closing tags (`</textarea>` → `/>`)
- Fixed WalletHeader.jsx: CSS import path resolution (`./index.css` → `../index.css` for subdirectory components, `../index.css` for root components)
- Fixed AccessManager.jsx and ReportList.jsx: utility import paths for subdirectory components (`../utils/` → `../../utils/`)
- Fixed ipfs.js: `generateLocalCID` function made `async`

## How to Run

### Backend (Hardhat)
```bash
npx hardhat node          # Start local blockchain
npm run deploy            # Deploy contracts
npm run seed              # Onboard demo doctor + patient
npm run diagnose          # Check chain state
```

### Frontend
```bash
npm run dev               # Start dev server (http://localhost:5173)
npm run build             # Build for production
```

### Demo Flow
1. Connect MetaMask with chainId 31337 (Hardhat Localhost)
2. As admin: onboard doctors/patients via RoleManagement
3. As doctor: generate report via ReportGenerator (patient picker → form → PDF → hash → encrypt → IPFS → tx)
4. As patient: view reports in ReportList, download with "Integrity verified" badge
5. Grant/revoke access via AccessManager (patient/subject/issuing doctor cannot be revoked)
6. Verify reports publicly via ReportVerifier (no wallet needed)
7. Doctor revokes access → verify shows Revoked badge