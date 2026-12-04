/**
 * PatientChain Web3 Utilities - Bulletproof MetaMask Layer
 * - EIP-6963 provider discovery (prefers MetaMask)
 * - Network management (Hardhat localhost: chainId 31337 / 0x7a69)
 * - Dual provider: JsonRpcProvider for reads, BrowserProvider + Signer for writes
 * - Transaction queue (serialized, no nonce collisions)
 * - StaticCall simulation before MetaMask popup
 * - Gas estimation with 20% buffer
 * - Custom error decoding
 * - Auto-fund on local chain
 * - accountsChanged / chainChanged handlers (no reload on account switch)
 */

import { ethers } from 'ethers';
import deployedConfig from './deployedAddresses.json';

const TARGET_CHAIN_ID = 31337;
const TARGET_CHAIN_HEX = '0x7a69';
const LOCAL_RPC_URL = 'http://127.0.0.1:8545';
const FUND_AMOUNT_ETH = '100.0';
const LOW_BALANCE_THRESHOLD = ethers.parseEther('1.0');

// Contract addresses and ABIs from deployedAddresses.json
export const CONTRACT_ADDRESSES = {
  accessControl: deployedConfig.accessControlAddress,
  reportRegistry: deployedConfig.reportRegistryAddress,
};

export const ACCESS_CONTROL_ABI = [
  'function DEFAULT_ADMIN_ROLE() view returns (bytes32)',
  'function DOCTOR_ROLE() view returns (bytes32)',
  'function PATIENT_ROLE() view returns (bytes32)',
  'function hasRole(bytes32 role, address account) view returns (bool)',
  'function getRoleAdmin(bytes32 role) view returns (bytes32)',
  'function grantRole(bytes32 role, address account) external',
  'function revokeRole(bytes32 role, address account) external',
  'function onboardDoctor(address doctor, string name) external',
  'function onboardPatient(address patient, string name) external',
  'function deactivateUser(address user) external',
  'function publishKey(bytes pubKey) external',
  'function getUser(address user) view returns (tuple(address wallet, string name, bytes publicKey, bool active))',
  'function getAllDoctors(uint256 offset, uint256 limit) view returns (tuple(address wallet, string name, bytes publicKey, bool active)[])',
  'function getAllPatients(uint256 offset, uint256 limit) view returns (tuple(address wallet, string name, bytes publicKey, bool active)[])',
  'function getDoctorCount() view returns (uint256)',
  'function getPatientCount() view returns (uint256)',
  'function roleOf(address account) view returns (string)',
  'function isActiveDoctor(address account) view returns (bool)',
  'function isActivePatient(address account) view returns (bool)',
  'function getPublicKey(address user) view returns (bytes)',
  'event DoctorOnboarded(address indexed doctor, string name, address indexed onboardedBy)',
  'event PatientOnboarded(address indexed patient, string name, address indexed onboardedBy)',
  'event UserDeactivated(address indexed user, address indexed deactivatedBy)',
  'event KeyPublished(address indexed user, bytes publicKey)',
];

export const REPORT_REGISTRY_ABI = [
  'function createReport(bytes32 reportId, address patient, string title, string ipfsCid, bytes32 sha256Hash, bytes doctorWrappedKey, bytes patientWrappedKey) external',
  'function grantAccess(bytes32 reportId, address doctor, bytes wrappedKey) external',
  'function revokeAccess(bytes32 reportId, address doctor) external',
  'function revokeReport(bytes32 reportId) external',
  'function getReportForCaller(bytes32 reportId) view returns (string ipfsCid, bytes wrappedKey, address doctor, address patient, string title, uint256 issuedAt, bool revoked, bytes32 sha256Hash)',
  'function verifyReport(bytes32 sha256Hash) view returns (bool exists, bool revoked, address doctor, address patient, string title, uint256 issuedAt)',
  'function getReportsByPatient(address patient, uint256 offset, uint256 limit) view returns (bytes32[])',
  'function getReportsByDoctor(address doctor, uint256 offset, uint256 limit) view returns (bytes32[])',
  'function getReportsSharedWith(address doctor, uint256 offset, uint256 limit) view returns (bytes32[])',
  'function getAccessList(bytes32 reportId) view returns (address[])',
  'function reportExists(bytes32 reportId) view returns (bool)',
  'event ReportCreated(bytes32 indexed reportId, bytes32 indexed sha256Hash, address indexed doctor, address patient, string title, string ipfsCid, uint256 issuedAt)',
  'event AccessGranted(bytes32 indexed reportId, address indexed doctor, address indexed grantedBy)',
  'event AccessRevoked(bytes32 indexed reportId, address indexed doctor, address indexed revokedBy)',
  'event ReportRevoked(bytes32 indexed reportId, address indexed revokedBy, uint256 revokedAt)',
];

// ============================================================================
// Provider Discovery (EIP-6963)
// ============================================================================

let eip6963Providers = [];
let eip6963ListenerAttached = false;

function setupEIP6963Listener() {
  if (eip6963ListenerAttached) return;
  eip6963ListenerAttached = true;

  window.addEventListener('eip6963:announceProvider', (event) => {
    const { detail } = event;
    eip6963Providers.push(detail);
  });

  window.dispatchEvent(new Event('eip6963:requestProvider'));
}

function getMetaMaskProvider() {
  // 1. EIP-6963: prefer MetaMask (rdns: io.metamask)
  const metamaskProvider = eip6963Providers.find(p => p.info.rdns === 'io.metamask');
  if (metamaskProvider) return metamaskProvider.provider;

  // 2. window.ethereum.providers array (MetaMask + Brave, etc.)
  if (window.ethereum?.providers?.length) {
    const metamask = window.ethereum.providers.find(p => p.isMetaMask && !p.isBraveWallet);
    if (metamask) return metamask;
  }

  // 3. window.ethereum (legacy)
  if (window.ethereum?.isMetaMask && !window.ethereum.isBraveWallet) {
    return window.ethereum;
  }

  return null;
}

// ============================================================================
// Network Management
// ============================================================================

export async function ensureNetwork(provider) {
  const chainId = await provider.send('eth_chainId', []);
  const currentChainId = parseInt(chainId, 16);

  if (currentChainId === TARGET_CHAIN_ID) return true;

  // Try switch
  try {
    await provider.request({
      method: 'wallet_switchEthereumChain',
      params: [{ chainId: TARGET_CHAIN_HEX }],
    });
    return true;
  } catch (switchError) {
    // Chain not added (4902) - try to add it
    if (switchError.code === 4902 || (switchError.data?.originalError?.code === 4902)) {
      try {
        await provider.request({
          method: 'wallet_addEthereumChain',
          params: [{
            chainId: TARGET_CHAIN_HEX,
            chainName: 'Hardhat Localhost',
            rpcUrls: [LOCAL_RPC_URL],
            nativeCurrency: { name: 'ETH', symbol: 'ETH', decimals: 18 },
            blockExplorerUrls: [],
          }],
        });
        return true;
      } catch (addError) {
        console.error('Failed to add Hardhat network:', addError);
        throw new Error('Please add Hardhat Localhost network manually in MetaMask');
      }
    }
    throw switchError;
  }
}

// ============================================================================
// Dual Provider Setup
// ============================================================================

let readProvider = null;
let browserProvider = null;
let signer = null;
let currentAccount = null;
let currentChainId = null;
let networkBannerCallback = null;

export function getReadProvider() {
  if (!readProvider) {
    readProvider = new ethers.JsonRpcProvider(LOCAL_RPC_URL);
  }
  return readProvider;
}

export function getBrowserProvider() {
  if (!browserProvider && window.ethereum) {
    browserProvider = new ethers.BrowserProvider(window.ethereum);
  }
  return browserProvider;
}

export function getSigner() {
  return signer;
}

export function getCurrentAccount() {
  return currentAccount;
}

export function getCurrentChainId() {
  return currentChainId;
}

export function setNetworkBannerCallback(cb) {
  networkBannerCallback = cb;
}

function showNetworkBanner(show) {
  if (networkBannerCallback) networkBannerCallback(show);
}

// ============================================================================
// Auto-fund on Local Chain
// ============================================================================

async function maybeFundAccount(address) {
  try {
    const provider = getReadProvider();
    const balance = await provider.getBalance(address);
    if (balance < LOW_BALANCE_THRESHOLD) {
      await fetch(LOCAL_RPC_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          method: 'hardhat_setBalance',
          params: [address, '0x' + ethers.parseEther(FUND_AMOUNT_ETH).toString(16)],
          id: Date.now(),
        }),
      });
      console.log(`Auto-funded ${address} with ${FUND_AMOUNT_ETH} ETH`);
    }
  } catch (e) {
    console.debug('Auto-fund skipped:', e.message);
  }
}

// ============================================================================
// Transaction Queue (serialized, no nonce collisions)
// ============================================================================

const txQueue = [];
let txQueueProcessing = false;

async function processTxQueue() {
  if (txQueueProcessing || txQueue.length === 0) return;
  txQueueProcessing = true;

  while (txQueue.length > 0) {
    const { resolve, reject, txFn } = txQueue.shift();
    try {
      const result = await txFn();
      resolve(result);
    } catch (e) {
      reject(e);
    }
  }

  txQueueProcessing = false;
}

function enqueueTransaction(txFn) {
  return new Promise((resolve, reject) => {
    txQueue.push({ resolve, reject, txFn });
    processTxQueue();
  });
}

// ============================================================================
// Error Parsing
// ============================================================================

const CUSTOM_ERRORS = {
  // AccessControl
  'OnlyAdmin()': 'Only admin can perform this action',
  'InvalidAddress()': 'Invalid address (zero address)',
  'InvalidName()': 'Name cannot be empty',
  'InvalidPublicKey()': 'Public key must be 65-byte uncompressed (0x04 prefix)',
  'UserNotFound(address)': 'User not found on-chain',
  'UserNotActive(address)': 'User is deactivated',
  'UserAlreadyExists(address)': 'User already onboarded',
  'OnlyActiveDoctor()': 'Caller must be an active doctor',
  'OnlyActivePatient()': 'Caller must be an active patient',
  // ReportRegistry
  'InvalidReportId()': 'Invalid report ID',
  'InvalidHash()': 'Invalid hash (zero)',
  'InvalidTitle()': 'Title cannot be empty',
  'InvalidCID()': 'IPFS CID cannot be empty',
  'InvalidWrappedKey()': 'Wrapped key cannot be empty',
  'ReportAlreadyExists(bytes32)': 'Report ID already exists',
  'HashAlreadyExists(bytes32)': 'Report with this content hash already exists',
  'ReportNotFound(bytes32)': 'Report not found',
  'ReportRevokedError(bytes32)': 'Report has been revoked',
  'NotAuthorizedDoctor()': 'Only active doctors can create reports',
  'NotAuthorizedPatient()': 'Patient not authorized',
  'NotAuthorizedCaller()': 'Caller not authorized for this report',
  'PatientNotActive()': 'Patient is not active',
  'DoctorNotActive()': 'Doctor is not active',
  'PatientKeyNotPublished()': 'Patient has not published a public key',
  'DoctorKeyNotPublished()': 'Doctor has not published a public key',
  'CannotRevokeOwnerOrSubject()': 'Cannot revoke access from the patient or issuing doctor',
  'DuplicateGrant()': 'Doctor already has access to this report',
  'NotAuthorizedOrAdmin()': 'Only issuing doctor or admin can revoke report',
};

export function parseWeb3Error(error) {
  // MetaMask user rejection
  if (error.code === 4001 || error.code === 'ACTION_REJECTED' ||
      error.message?.includes('user rejected') || error.message?.includes('User denied')) {
    return 'Transaction cancelled in MetaMask';
  }

  // Nonce errors / chain restart
  if (error.message?.includes('nonce') ||
      error.message?.includes('replacement transaction underpriced') ||
      error.message?.includes('already known')) {
    return 'Local blockchain was restarted. MetaMask → Settings → Advanced → Clear activity tab data, then retry.';
  }

  // Gas estimation failed - often means revert
  if (error.message?.includes('gas estimation failed') || error.message?.includes('execution reverted')) {
    // Try to decode custom error from message
    for (const [sig, msg] of Object.entries(CUSTOM_ERRORS)) {
      if (error.message.includes(sig.split('(')[0])) {
        return msg;
      }
    }
    return 'Transaction would revert. Check contract requirements.';
  }

  // Network error
  if (error.message?.includes('could not coalesce') ||
      error.message?.includes('Failed to fetch') ||
      error.message?.includes('ECONNREFUSED') ||
      error.message?.includes('network')) {
    return 'Cannot connect to local blockchain. Ensure Hardhat node is running on http://127.0.0.1:8545';
  }

  // Try to extract revert reason from error data
  if (error.data?.message) {
    for (const [sig, msg] of Object.entries(CUSTOM_ERRORS)) {
      if (error.data.message.includes(sig.split('(')[0])) {
        return msg;
      }
    }
    return error.data.message;
  }

  return error.shortMessage || error.reason || error.message || 'Unknown error';
}

// ============================================================================
// Core Transaction Helper (used by ALL writes)
// ============================================================================

export async function sendTx(contract, methodName, args) {
  return enqueueTransaction(async () => {
    // 1. Ensure MetaMask is connected
    const provider = getBrowserProvider();
    if (!provider) throw new Error('MetaMask not connected');

    // 2. Ensure correct network
    await ensureNetwork(getMetaMaskProvider() || window.ethereum);

    // 3. Get signer
    const currentSigner = await provider.getSigner();
    const address = await currentSigner.getAddress();

    // 4. Auto-fund if needed (local only)
    await maybeFundAccount(address);

    // 5. Connect contract with signer
    const contractWithSigner = contract.connect(currentSigner);
    const method = contractWithSigner[methodName];

    // 6. Static call simulation (decode revert BEFORE MetaMask opens)
    try {
      await method.staticCall(...args, { from: address });
    } catch (simError) {
      throw new Error(parseWeb3Error(simError));
    }

    // 7. Estimate gas with 20% buffer
    let gasLimit;
    try {
      const estimated = await method.estimateGas(...args, { from: address });
      gasLimit = (estimated * 120n) / 100n; // 20% buffer
    } catch (gasError) {
      // If estimation fails, use a reasonable default
      gasLimit = 500000n;
    }

    // 8. Send transaction
    const tx = await method(...args, { gasLimit });
    console.log('Transaction sent:', tx.hash);

    // 9. Wait for confirmation
    const receipt = await tx.wait(1);
    console.log('Transaction confirmed:', receipt.hash);

    return receipt;
  });
}

// ============================================================================
// Read Contract Helpers (use read provider)
// ============================================================================

export function getAccessControlContract(provider = getReadProvider()) {
  return new ethers.Contract(CONTRACT_ADDRESSES.accessControl, ACCESS_CONTROL_ABI, provider);
}

export function getReportRegistryContract(provider = getReadProvider()) {
  return new ethers.Contract(CONTRACT_ADDRESSES.reportRegistry, REPORT_REGISTRY_ABI, provider);
}

// ============================================================================
// Initialization & Event Handlers
// ============================================================================

let initPromise = null;

export async function initializeWeb3(onAccountChange, onChainChange, onDisconnect) {
  if (initPromise) return initPromise;

  initPromise = (async () => {
    setupEIP6963Listener();

    // Wait a bit for EIP-6963 announcements
    await new Promise(r => setTimeout(r, 300));

    const metamaskProvider = getMetaMaskProvider();
    if (!metamaskProvider) {
      throw new Error('MetaMask not detected. Please install MetaMask extension.');
    }

    // Create browser provider
    browserProvider = new ethers.BrowserProvider(metamaskProvider);

    // Set up event listeners
    metamaskProvider.on('accountsChanged', async (accounts) => {
      if (accounts.length === 0) {
        // Disconnected
        currentAccount = null;
        signer = null;
        currentChainId = null;
        onDisconnect?.();
        return;
      }

      // Account switched - rebuild signer, re-resolve role, reset state
      currentAccount = accounts[0];
      signer = await browserProvider.getSigner();
      currentChainId = (await browserProvider.getNetwork()).chainId;

      // Auto-fund
      await maybeFundAccount(currentAccount);

      // Notify app of account change (no reload!)
      onAccountChange?.(currentAccount);
    });

    metamaskProvider.on('chainChanged', async (chainIdHex) => {
      currentChainId = parseInt(chainIdHex, 16);
      showNetworkBanner(currentChainId !== TARGET_CHAIN_ID);

      if (currentChainId !== TARGET_CHAIN_ID) {
        onChainChange?.(currentChainId);
      } else {
        // Chain switched back to localhost - refresh state
        onAccountChange?.(currentAccount);
      }
    });

    // Check initial state
    try {
      const accounts = await metamaskProvider.request({ method: 'eth_accounts' });
      if (accounts.length > 0) {
        currentAccount = accounts[0];
        signer = await browserProvider.getSigner();
        const network = await browserProvider.getNetwork();
        currentChainId = network.chainId;
        showNetworkBanner(currentChainId !== TARGET_CHAIN_ID);
        await maybeFundAccount(currentAccount);
        onAccountChange?.(currentAccount);
      }
    } catch (e) {
      console.debug('Initial account check skipped:', e.message);
    }

    // Verify contract deployment
    await verifyContractsDeployed();
  })();

  return initPromise;
}

async function verifyContractsDeployed() {
  const provider = getReadProvider();
  for (const [name, address] of Object.entries(CONTRACT_ADDRESSES)) {
    const code = await provider.getCode(address);
    if (code === '0x') {
      throw new Error(`Contract ${name} not deployed at ${address}. Run: npm run deploy`);
    }
  }
}

// ============================================================================
// Role Resolution (wallet-driven routing)
// ============================================================================

export async function resolveRole(address) {
  const contract = getAccessControlContract();
  try {
    return await contract.roleOf(address);
  } catch (e) {
    console.error('Role resolution failed:', e);
    return 'none';
  }
}

// ============================================================================
// Contract Write Wrappers (all use sendTx)
// ============================================================================

export async function onboardDoctor(doctorAddress, name) {
  const contract = getAccessControlContract(getBrowserProvider());
  return sendTx(contract, 'onboardDoctor', [doctorAddress, name]);
}

export async function onboardPatient(patientAddress, name) {
  const contract = getAccessControlContract(getBrowserProvider());
  return sendTx(contract, 'onboardPatient', [patientAddress, name]);
}

export async function deactivateUser(userAddress) {
  const contract = getAccessControlContract(getBrowserProvider());
  return sendTx(contract, 'deactivateUser', [userAddress]);
}

export async function publishKey(pubKey) {
  const contract = getAccessControlContract(getBrowserProvider());
  return sendTx(contract, 'publishKey', [pubKey]);
}

export async function createReport(reportId, patient, title, ipfsCid, sha256Hash, doctorWrappedKey, patientWrappedKey) {
  const contract = getReportRegistryContract(getBrowserProvider());
  return sendTx(contract, 'createReport', [reportId, patient, title, ipfsCid, sha256Hash, doctorWrappedKey, patientWrappedKey]);
}

export async function grantAccess(reportId, doctor, wrappedKey) {
  const contract = getReportRegistryContract(getBrowserProvider());
  return sendTx(contract, 'grantAccess', [reportId, doctor, wrappedKey]);
}

export async function revokeAccess(reportId, doctor) {
  const contract = getReportRegistryContract(getBrowserProvider());
  return sendTx(contract, 'revokeAccess', [reportId, doctor]);
}

export async function revokeReport(reportId) {
  const contract = getReportRegistryContract(getBrowserProvider());
  return sendTx(contract, 'revokeReport', [reportId]);
}

// ============================================================================
// Contract Read Wrappers (all use read provider)
// ============================================================================

export async function getUserProfile(address) {
  const contract = getAccessControlContract();
  return contract.getUser(address);
}

export async function getAllDoctors(offset = 0, limit = 50) {
  const contract = getAccessControlContract();
  return contract.getAllDoctors(offset, limit);
}

export async function getAllPatients(offset = 0, limit = 50) {
  const contract = getAccessControlContract();
  return contract.getAllPatients(offset, limit);
}

export async function getDoctorCount() {
  const contract = getAccessControlContract();
  return contract.getDoctorCount();
}

export async function getPatientCount() {
  const contract = getAccessControlContract();
  return contract.getPatientCount();
}

export async function getReportForCaller(reportId, fromAddress) {
  const contract = getReportRegistryContract();
  // Call with explicit from address
  const data = contract.interface.encodeFunctionData('getReportForCaller', [reportId]);
  const result = await provider.call({ to: CONTRACT_ADDRESSES.reportRegistry, data, from: fromAddress });
  return contract.interface.decodeFunctionResult('getReportForCaller', result);
}

export async function verifyReport(sha256Hash) {
  const contract = getReportRegistryContract();
  return contract.verifyReport(sha256Hash);
}

export async function getReportsByPatient(patient, offset = 0, limit = 50) {
  const contract = getReportRegistryContract();
  return contract.getReportsByPatient(patient, offset, limit);
}

export async function getReportsByDoctor(doctor, offset = 0, limit = 50) {
  const contract = getReportRegistryContract();
  return contract.getReportsByDoctor(doctor, offset, limit);
}

export async function getReportsSharedWith(doctor, offset = 0, limit = 50) {
  const contract = getReportRegistryContract();
  return contract.getReportsSharedWith(doctor, offset, limit);
}

export async function getAccessList(reportId) {
  const contract = getReportRegistryContract();
  return contract.getAccessList(reportId);
}

export async function getReportMetadata(reportId) {
  const contract = getReportRegistryContract();
  try {
    const res = await contract.verifyReport(reportId);
    const exists = res.exists ?? res[0];
    if (!exists) return null;
    return {
      exists,
      revoked: Boolean(res.revoked ?? res[1]),
      doctor: res.doctor ?? res[2],
      patient: res.patient ?? res[3],
      title: res.title ?? res[4],
      issuedAt: res.issuedAt ?? res[5],
      sha256Hash: reportId,
    };
  } catch {
    return null;
  }
}

// Export provider for direct calls
const provider = getReadProvider();
export { provider };