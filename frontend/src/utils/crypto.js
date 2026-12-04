/**
 * PatientChain Crypto Utilities
 * Pure Web Crypto API + @noble/curves for P-256 operations
 * All hashing uses SHA-256 (never keccak256 for app-level hashing)
 */

import { p256 } from '@noble/curves/p256';
import { sha256 } from '@noble/hashes/sha256';
import { hkdf } from '@noble/hashes/hkdf';

// ============================================================================
// Hashing
// ============================================================================

/**
 * Compute SHA-256 hash of bytes, return as 0x-prefixed hex string (bytes32)
 * @param {Uint8Array | ArrayBuffer} data
 * @returns {string} 0x + 64 hex chars
 */
export function sha256Hex(data) {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const hash = sha256(bytes);
  return '0x' + Buffer.from(hash).toString('hex');
}

/**
 * Compute SHA-256 hash, return raw Uint8Array (32 bytes)
 * @param {Uint8Array | ArrayBuffer} data
 * @returns {Uint8Array}
 */
export function sha256Raw(data) {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  return new Uint8Array(sha256(bytes));
}

/**
 * Compute SHA-256 hash of a string, return hex string
 * @param {string} str
 * @returns {string} 0x + 64 hex chars
 */
export function sha256HexOfString(str) {
  const bytes = new TextEncoder().encode(str);
  const hash = sha256(bytes);
  return '0x' + Buffer.from(hash).toString('hex');
}

// ============================================================================
// Wallet-Derived Keypair (deterministic, recoverable via MetaMask)
// ============================================================================

const KEY_DERIVATION_MESSAGE = 'PatientChain key derivation v1';
const HKDF_SALT = new Uint8Array(32); // zero salt
const HKDF_INFO = new TextEncoder().encode('PatientChain P-256 key v1');

/**
 * Derive P-256 keypair from wallet signature
 * User signs a fixed message via MetaMask (personal_sign)
 * HKDF-SHA-256(signature) -> 32-byte scalar -> P-256 private key
 * @param {ethers.Signer} signer - Connected MetaMask signer
 * @returns {Promise<{ privateKey: Uint8Array, publicKey: Uint8Array }>}
 */
export async function deriveKeypairFromWallet(signer) {
  const address = await signer.getAddress();
  const signature = await signer.signMessage(KEY_DERIVATION_MESSAGE);
  const sigBytes = ethers.getBytes(signature);

  // HKDF-SHA-256 to derive uniform 32-byte scalar
  const prk = hkdf(sha256, HKDF_SALT, sigBytes, HKDF_INFO, 32);
  const privateScalar = new Uint8Array(prk);

  // Ensure scalar is valid for P-256 (reduce modulo n)
  // @noble/curves handles this in getPublicKey, but we clamp for safety
  const privateKey = p256.utils.normPrivateKeyToScalar(privateScalar);

  // Derive public key (uncompressed: 0x04 || x || y = 65 bytes)
  const publicKey = p256.getPublicKey(privateKey, false); // false = uncompressed

  return { privateKey, publicKey };
}

/**
 * Get the cached keypair for current session (memory only, never localStorage)
 * @param {Map<string, {privateKey: Uint8Array, publicKey: Uint8Array}>} cache
 * @param {string} address
 * @param {ethers.Signer} signer
 * @returns {Promise<{ privateKey: Uint8Array, publicKey: Uint8Array }>}
 */
export async function getOrCreateKeypair(cache, address, signer) {
  if (cache.has(address)) {
    return cache.get(address);
  }
  const keypair = await deriveKeypairFromWallet(signer);
  cache.set(address, keypair);
  return keypair;
}

// ============================================================================
// AES-256-GCM Encryption
// ============================================================================

/**
 * Generate a random AES-256-GCM key
 * @returns {Promise<CryptoKey>}
 */
export async function generateAESKey() {
  return await crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt']
  );
}

/**
 * Export CryptoKey to raw Uint8Array
 * @param {CryptoKey} key
 * @returns {Promise<Uint8Array>}
 */
export async function exportAESKey(key) {
  const raw = await crypto.subtle.exportKey('raw', key);
  return new Uint8Array(raw);
}

/**
 * Import raw bytes as AES-256-GCM CryptoKey
 * @param {Uint8Array | ArrayBuffer} rawKey
 * @returns {Promise<CryptoKey>}
 */
export async function importAESKey(rawKey) {
  return await crypto.subtle.importKey(
    'raw',
    rawKey,
    { name: 'AES-GCM' },
    false,
    ['encrypt', 'decrypt']
  );
}

/**
 * Encrypt data with AES-256-GCM
 * Returns IV (12 bytes) || ciphertext
 * @param {Uint8Array | ArrayBuffer} plaintext
 * @param {CryptoKey} aesKey
 * @returns {Promise<Uint8Array>} IV || ciphertext
 */
export async function encryptAES(plaintext, aesKey) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    aesKey,
    plaintext
  );
  const result = new Uint8Array(iv.length + ciphertext.byteLength);
  result.set(iv, 0);
  result.set(new Uint8Array(ciphertext), iv.length);
  return result;
}

/**
 * Decrypt AES-256-GCM data (IV || ciphertext format)
 * @param {Uint8Array | ArrayBuffer} ivAndCiphertext
 * @param {CryptoKey} aesKey
 * @returns {Promise<Uint8Array>} plaintext
 */
export async function decryptAES(ivAndCiphertext, aesKey) {
  const data = ivAndCiphertext instanceof Uint8Array ? ivAndCiphertext : new Uint8Array(ivAndCiphertext);
  const iv = data.slice(0, 12);
  const ciphertext = data.slice(12);
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv },
    aesKey,
    ciphertext
  );
  return new Uint8Array(plaintext);
}

// ============================================================================
// ECIES-style Key Wrapping (P-256 ECDH + HKDF-SHA-256 + AES-GCM)
// ============================================================================

const WRAP_HKDF_INFO = new TextEncoder().encode('PatientChain-wrap-v1');
const WRAP_HKDF_SALT = new Uint8Array(32);

/**
 * Wrap an AES key for a recipient using their P-256 public key
 * Output format: ephemeralPubKey(65) || iv(12) || wrappedKey
 * @param {CryptoKey} aesKey - AES-256-GCM key to wrap
 * @param {Uint8Array} recipientPublicKey - 65-byte uncompressed P-256 public key
 * @returns {Promise<Uint8Array>} Wrapped key package
 */
export async function wrapKey(aesKey, recipientPublicKey) {
  // Generate ephemeral keypair
  const ephemeralPrivateKey = p256.utils.randomPrivateKey();
  const ephemeralPublicKey = p256.getPublicKey(ephemeralPrivateKey, false); // 65 bytes uncompressed

  // ECDH: ephemeralPrivate * recipientPublic = shared secret
  const sharedSecret = p256.getSharedSecret(ephemeralPrivateKey, recipientPublicKey);

  // HKDF-SHA-256 to derive wrapping key
  const wrappingKeyMaterial = hkdf(sha256, WRAP_HKDF_SALT, sharedSecret, WRAP_HKDF_INFO, 32);
  const wrappingKey = await importAESKey(wrappingKeyMaterial);

  // Export AES key and wrap with AES-GCM
  const rawAESKey = await exportAESKey(aesKey);
  const wrapIv = crypto.getRandomValues(new Uint8Array(12));
  const wrappedKey = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: wrapIv },
    wrappingKey,
    rawAESKey
  );

  // Package: ephemeralPubKey(65) || wrapIv(12) || wrappedKey
  const wrappedKeyBytes = new Uint8Array(wrappedKey);
  const result = new Uint8Array(65 + 12 + wrappedKeyBytes.length);
  result.set(ephemeralPublicKey, 0);
  result.set(wrapIv, 65);
  result.set(wrappedKeyBytes, 65 + 12);

  return result;
}

/**
 * Unwrap an AES key using recipient's P-256 private key
 * @param {Uint8Array} wrappedPackage - ephemeralPubKey(65) || iv(12) || wrappedKey
 * @param {Uint8Array} recipientPrivateKey - 32-byte P-256 private scalar
 * @returns {Promise<CryptoKey>} Unwrapped AES-256-GCM key
 */
export async function unwrapKey(wrappedPackage, recipientPrivateKey) {
  const data = wrappedPackage instanceof Uint8Array ? wrappedPackage : new Uint8Array(wrappedPackage);

  if (data.length < 65 + 12) {
    throw new Error('Invalid wrapped key package: too short');
  }

  const ephemeralPublicKey = data.slice(0, 65);
  const wrapIv = data.slice(65, 77);
  const wrappedKeyBytes = data.slice(77);

  // ECDH: recipientPrivate * ephemeralPublic = shared secret
  const sharedSecret = p256.getSharedSecret(recipientPrivateKey, ephemeralPublicKey);

  // HKDF-SHA-256 to derive unwrapping key
  const unwrappingKeyMaterial = hkdf(sha256, WRAP_HKDF_SALT, sharedSecret, WRAP_HKDF_INFO, 32);
  const unwrappingKey = await importAESKey(unwrappingKeyMaterial);

  // Decrypt the wrapped AES key
  const rawAESKey = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: wrapIv },
    unwrappingKey,
    wrappedKeyBytes
  );

  return await importAESKey(rawAESKey);
}

// ============================================================================
// PDF Generation Helpers
// ============================================================================

/**
 * Create a standardized medical report PDF
 * Embeds reportId, doctor, patient, issue date in the PDF metadata
 * @param {Object} params
 * @param {string} params.reportId - 0x-prefixed report ID
 * @param {string} params.title - Report title
 * @param {string} params.doctorName - Doctor's name
 * @param {string} params.doctorAddress - Doctor's wallet address
 * @param {string} params.patientName - Patient's name
 * @param {string} params.patientAddress - Patient's wallet address
 * @param {string} params.diagnosis - Diagnosis text
 * @param {string} params.medications - Medications text
 * @param {string} params.notes - Notes text
 * @param {string} params.followUpDate - Follow-up date (ISO string)
 * @param {number} params.issuedAt - Unix timestamp
 * @returns {Promise<Uint8Array>} PDF bytes
 */
export async function generateReportPDF(params) {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');

  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([612, 792]); // US Letter
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const margin = 50;
  let y = 792 - margin;
  const lineHeight = 18;
  const sectionGap = 24;

  // Title
  page.drawText('PATIENTCHAIN MEDICAL REPORT', {
    x: margin, y, size: 20, font: fontBold, color: rgb(0, 0, 0),
  });
  y -= lineHeight * 2;

  // Metadata table
  const meta = [
    ['Report ID:', params.reportId],
    ['Title:', params.title],
    ['Doctor:', `${params.doctorName} (${params.doctorAddress})`],
    ['Patient:', `${params.patientName} (${params.patientAddress})`],
    ['Issued:', new Date(params.issuedAt * 1000).toLocaleString()],
  ];

  for (const [label, value] of meta) {
    page.drawText(label, { x: margin, y, size: 10, font: fontBold, color: rgb(0, 0, 0) });
    page.drawText(value, { x: margin + 120, y, size: 10, font, color: rgb(0, 0, 0) });
    y -= lineHeight;
  }

  y -= sectionGap;

  // Sections
  const sections = [
    ['DIAGNOSIS', params.diagnosis],
    ['MEDICATIONS', params.medications],
    ['NOTES', params.notes],
    ['FOLLOW-UP DATE', params.followUpDate || 'N/A'],
  ];

  for (const [heading, content] of sections) {
    page.drawText(heading, { x: margin, y, size: 12, font: fontBold, color: rgb(0, 0, 0) });
    y -= lineHeight;

    // Wrap text
    const words = content.split(' ');
    let line = '';
    for (const word of words) {
      const testLine = line + (line ? ' ' : '') + word;
      const width = font.widthOfTextAtSize(testLine, 10);
      if (width > 512 - margin * 2) {
        page.drawText(line, { x: margin, y, size: 10, font, color: rgb(0, 0, 0) });
        y -= lineHeight;
        line = word;
      } else {
        line = testLine;
      }
    }
    if (line) {
      page.drawText(line, { x: margin, y, size: 10, font, color: rgb(0, 0, 0) });
      y -= lineHeight;
    }
    y -= sectionGap / 2;
  }

  // Footer
  y = margin;
  page.drawText('This report is cryptographically signed and stored on-chain via PatientChain.', {
    x: margin, y, size: 8, font, color: rgb(0.5, 0.5, 0.5),
  });
  page.drawText(`Verification: SHA-256 hash of this PDF recorded on blockchain.`, {
    x: margin, y: y - 12, size: 8, font, color: rgb(0.5, 0.5, 0.5),
  });

  const pdfBytes = await pdfDoc.save();
  return new Uint8Array(pdfBytes);
}

// ============================================================================
// Utility: Buffer polyfill for browser
// ============================================================================

// Ensure Buffer is available (for sha256Hex)
if (typeof Buffer === 'undefined') {
  globalThis.Buffer = require('buffer').Buffer;
}