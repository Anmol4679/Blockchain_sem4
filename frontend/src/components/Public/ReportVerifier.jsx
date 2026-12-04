import React, { useState } from 'react';
import { verifyReport } from '../../utils/web3';
import { sha256Hex } from '../../utils/crypto';
import '../../index.css';

export function ReportVerifier() {
  const [inputValue, setInputValue] = useState('');
  const [verification, setVerification] = useState(null);
  const [verifying, setVerifying] = useState(false);
  const [fileName, setFileName] = useState('');
  const [fileHash, setFileHash] = useState('');

  const runVerify = async (sha256Hash) => {
    setVerifying(true);
    setVerification(null);
    try {
      const result = await verifyReport(sha256Hash);
      setVerification({
        exists: Boolean(result.exists ?? result[0]),
        revoked: Boolean(result.revoked ?? result[1]),
        doctor: result.doctor ?? result[2],
        patient: result.patient ?? result[3],
        title: result.title ?? result[4],
        issuedAt: Number(result.issuedAt ?? result[5] ?? 0),
        hash: sha256Hash,
      });
    } catch (e) {
      console.error('Verification failed:', e);
      setVerification({
        exists: false,
        revoked: false,
        doctor: '0x0000000000000000000000000000000000000000',
        patient: '0x0000000000000000000000000000000000000000',
        title: '',
        issuedAt: 0,
        hash: sha256Hash,
      });
    } finally {
      setVerifying(false);
    }
  };

  const verifyByHash = async () => {
    const trimmed = inputValue.trim();
    if (!trimmed) {
      alert('Please enter a SHA-256 hash');
      return;
    }
    setFileHash('');
    const sha256Hash = trimmed.startsWith('0x') ? trimmed : '0x' + trimmed;
    await runVerify(sha256Hash);
  };

  const handleFileChange = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    setFileName(file.name);
    const reader = new FileReader();
    reader.onload = async (ev) => {
      const data = new Uint8Array(ev.target.result);
      const hash = sha256Hex(data);
      setFileHash(hash);
      await runVerify(hash);
    };
    reader.readAsArrayBuffer(file);
  };

  return (
    <div className="max-w-2xl mx-auto">
      <h2 className="text-2xl font-bold mb-6 text-center">Verify Medical Report</h2>
      <div className="card p-4 mb-4">
        <h3 className="font-medium mb-3">Verify by SHA-256 Hash</h3>
        <p className="text-sm text-gray-500 mb-3">Paste the SHA-256 hash from the on-chain record or from the PDF verification badge.</p>
        <div className="mb-3">
          <label className="label">Hash</label>
          <input
            type="text"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            className="input mono w-full"
            placeholder="0x... or paste hash here"
            onKeyDown={(e) => e.key === 'Enter' && verifyByHash()}
          />
        </div>
        <button onClick={verifyByHash} disabled={verifying} className="btn btn-primary w-full" title="Verify hash">
          {verifying ? 'Verifying...' : 'Verify'}
        </button>
      </div>
      <div className="card p-4 mb-4">
        <h3 className="font-medium mb-3">Verify by PDF File</h3>
        <p className="text-sm text-gray-500 mb-3">Upload the PDF report file to verify its integrity against the on-chain record.</p>
        <input type="file" accept="application/pdf,.pdf" onChange={handleFileChange} className="input w-full" title="Select PDF file" />
        {fileName && (
          <p className="text-xs text-gray-500 mt-2">
            Selected: {fileName} {fileHash && <span className="mono">({fileHash.slice(0, 18)}…)</span>}
          </p>
        )}
      </div>
      {verification && (
        <div className="card p-4 mb-4">
          <h3 className="font-medium mb-3">Verification Result</h3>
          <div className="flex items-center gap-2 mb-3">
            <span className={`badge mono ${verification.exists && !verification.revoked ? 'bg-green-50 text-green-700 border-green-200' : 'bg-red-50 text-red-700 border-red-200'}`}>
              {verification.exists ? (verification.revoked ? 'Revoked' : 'Authentic') : 'Not Found'}
            </span>
          </div>
          <p className="text-xs text-gray-500 mb-2">
            SHA-256: <code className="mono">{verification.hash}</code>
          </p>
          {verification.exists && (
            <div className="space-y-1 text-sm text-gray-600">
              <p>Title: <span className="font-medium text-black">{verification.title}</span></p>
              <p>Doctor: <code className="mono text-xs">{verification.doctor}</code></p>
              <p>Patient: <code className="mono text-xs">{verification.patient}</code></p>
              <p>Issued: <span>{new Date(verification.issuedAt * 1000).toLocaleString()}</span></p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
