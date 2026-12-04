/**
 * PatientChain IPFS Utilities
 * Primary: Local Kubo (VITE_IPFS_API_URL)
 * Secondary: Pinata via JWT (from gitignored .env)
 * Fallback: IndexedDB with "local-" CID prefix + visible badge
 */

const IPFS_API_URL = import.meta.env.VITE_IPFS_API_URL || 'http://127.0.0.1:5001/api/v0';
const PINATA_JWT = import.meta.env.VITE_PINATA_JWT || '';
const IPFS_GATEWAY = import.meta.env.VITE_IPFS_GATEWAY || 'https://gateway.pinata.cloud/ipfs/';

const LOCAL_CID_PREFIX = 'local-';
const IDB_STORE_NAME = 'patientchain-ipfs';
const IDB_DB_NAME = 'PatientChainDB';

// In-memory cache for fast access
const memoryCache = new Map();

/**
 * Open IndexedDB connection
 * @returns {Promise<IDBDatabase>}
 */
function openDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(IDB_DB_NAME, 1);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(IDB_STORE_NAME)) {
        db.createObjectStore(IDB_STORE_NAME);
      }
    };
  });
}

/**
 * Store data in IndexedDB
 * @param {string} cid
 * @param {Uint8Array} data
 */
async function storeInIDB(cid, data) {
  try {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE_NAME, 'readwrite');
      tx.objectStore(IDB_STORE_NAME).put(data, cid);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (e) {
    console.warn('IndexedDB store failed:', e);
  }
}

/**
 * Retrieve data from IndexedDB
 * @param {string} cid
 * @returns {Promise<Uint8Array | null>}
 */
async function getFromIDB(cid) {
  try {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE_NAME, 'readonly');
      const request = tx.objectStore(IDB_STORE_NAME).get(cid);
      request.onsuccess = () => resolve(request.result ? new Uint8Array(request.result) : null);
      request.onerror = () => reject(request.error);
    });
  } catch (e) {
    console.warn('IndexedDB get failed:', e);
    return null;
  }
}

/**
 * Upload to local Kubo node
 * @param {Uint8Array} data
 * @param {string} fileName
 * @returns {Promise<string>} CID
 */
async function uploadToKubo(data, fileName) {
  const formData = new FormData();
  formData.append('file', new Blob([data]), fileName);

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 10000);

  try {
    const response = await fetch(`${IPFS_API_URL}/add`, {
      method: 'POST',
      body: formData,
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (!response.ok) throw new Error(`Kubo HTTP ${response.status}`);

    const result = await response.json();
    const cid = result.Hash || result.cid;
    if (!cid) throw new Error('No CID in Kubo response');
    return cid;
  } catch (e) {
    clearTimeout(timeoutId);
    throw e;
  }
}

/**
 * Upload to Pinata
 * @param {Uint8Array} data
 * @param {string} fileName
 * @returns {Promise<string>} CID
 */
async function uploadToPinata(data, fileName) {
  if (!PINATA_JWT) throw new Error('No Pinata JWT configured');

  const formData = new FormData();
  formData.append('file', new Blob([data]), fileName);

  const metadata = JSON.stringify({
    name: `PatientChain_${Date.now()}_${fileName}`,
  });
  formData.append('pinataMetadata', metadata);

  const options = JSON.stringify({ cidVersion: 1 });
  formData.append('pinataOptions', options);

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 15000);

  try {
    const response = await fetch('https://api.pinata.cloud/pinning/pinFileToIPFS', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${PINATA_JWT}` },
      body: formData,
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Pinata HTTP ${response.status}: ${errText}`);
    }

    const result = await response.json();
    return result.IpfsHash;
  } catch (e) {
    clearTimeout(timeoutId);
    throw e;
  }
}

/**
 * Generate a deterministic local CID (SHA-256 based, not retrievable from gateways)
 * Used only for offline demo mode
 * @param {Uint8Array} data
 * @returns {string} local-<sha256>
 */
async function generateLocalCID(data) {
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  const hex = hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
  return `${LOCAL_CID_PREFIX}${hex.substring(0, 52)}`;
}

/**
 * Upload binary data to IPFS with fallback chain
 * @param {Uint8Array | ArrayBuffer} data
 * @param {string} fileName
 * @returns {Promise<{ cid: string, source: 'kubo' | 'pinata' | 'local' }>}
 */
export async function uploadToIPFS(data, fileName = 'report.pdf') {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);

  // 1. Try local Kubo
  try {
    const cid = await uploadToKubo(bytes, fileName);
    memoryCache.set(cid, bytes);
    await storeInIDB(cid, bytes);
    return { cid, source: 'kubo' };
  } catch (e) {
    console.warn('Kubo upload failed:', e.message);
  }

  // 2. Try Pinata
  if (PINATA_JWT) {
    try {
      const cid = await uploadToPinata(bytes, fileName);
      memoryCache.set(cid, bytes);
      await storeInIDB(cid, bytes);
      return { cid, source: 'pinata' };
    } catch (e) {
      console.warn('Pinata upload failed:', e.message);
    }
  }

  // 3. Fallback: local deterministic CID + IndexedDB
  const cid = await generateLocalCID(bytes);
  memoryCache.set(cid, bytes);
  await storeInIDB(cid, bytes);
  return { cid, source: 'local' };
}

/**
 * Download data from IPFS with fallback chain
 * @param {string} cid
 * @returns {Promise<{ data: Uint8Array, source: 'cache' | 'gateway' | 'local' }>}
 */
export async function downloadFromIPFS(cid) {
  // 1. Memory cache
  if (memoryCache.has(cid)) {
    return { data: memoryCache.get(cid), source: 'cache' };
  }

  // 2. IndexedDB
  const idbData = await getFromIDB(cid);
  if (idbData) {
    memoryCache.set(cid, idbData);
    return { data: idbData, source: 'local' };
  }

  // 3. Public gateways (only for non-local CIDs)
  if (!cid.startsWith(LOCAL_CID_PREFIX)) {
    const gateways = [
      `${IPFS_GATEWAY}${cid}`,
      `https://ipfs.io/ipfs/${cid}`,
      `https://cloudflare-ipfs.com/ipfs/${cid}`,
      `https://dweb.link/ipfs/${cid}`,
    ];

    for (const url of gateways) {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 10000);
        const response = await fetch(url, { signal: controller.signal });
        clearTimeout(timeoutId);

        if (response.ok) {
          const arrayBuf = await response.arrayBuffer();
          const data = new Uint8Array(arrayBuf);
          memoryCache.set(cid, data);
          await storeInIDB(cid, data);
          return { data, source: 'gateway' };
        }
      } catch (e) {
        console.warn(`Gateway ${url} failed:`, e.message);
      }
    }
  }

  throw new Error(`Failed to fetch ${cid} from all sources`);
}

/**
 * Check if we're in offline demo mode (using local CIDs)
 * @param {string} cid
 * @returns {boolean}
 */
export function isLocalCID(cid) {
  return cid.startsWith(LOCAL_CID_PREFIX);
}

/**
 * Get the appropriate gateway URL for a CID
 * @param {string} cid
 * @returns {string}
 */
export function getGatewayURL(cid) {
  if (isLocalCID(cid)) return null;
  return `${IPFS_GATEWAY}${cid}`;
}

/**
 * Clear all caches (for testing/logout)
 */
export async function clearIPFSCache() {
  memoryCache.clear();
  try {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE_NAME, 'readwrite');
      tx.objectStore(IDB_STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (e) {
    console.warn('Failed to clear IndexedDB:', e);
  }
}