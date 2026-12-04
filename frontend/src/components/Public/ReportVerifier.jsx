import React, { useState, useEffect } from 'react';
import { verifyReport } from '../../utils/web3';
import { sha256HexOfString } from '../../utils/crypto';
import { uploadToIPFS, downloadFromIPFS } from '../../utils/ipfs';
import '../../index.css';

export function ReportVerifier() {
  const VITE_IPFS_GATEWAY = import.meta.env?.VITE_IPFS_GATEWAY || 'https://gateway.pinata.cloud/ipfs/';
  const [inputType, setInputType] = useState('hash');
  const [inputValue, setInputValue] = useState('');
  const [verification, setVerification] = useState(null);
  const [fileData, setFileData] = useState(null);
  const [fileName, setFileName] = useState('');
  const [fileHash, setFileHash] = useState('');

  const verify = async () => {
    if (!inputValue) {
      alert('Please enter a hash or upload a file');
      return;
    }
    try {
      setVerification(null);
      setFileData(null);
      let sha256Hash;
      if (inputType === 'hash') {
        sha256Hash = inputValue.startsWith('0x') ? inputValue : '0x' + inputValue;
      } else {
        const bytes = fileData;
        const hash = await crypto.subtle.digest('SHA-256', bytes);
        sha256Hash = '0x' + Array.from(new Uint8Array(hash))
          .map(b => b.toString(16).padStart(2, '0')).join('');
      }
      const result = await verifyReport(sha256Hash);
      setVerification(result);
      if (result.exists && !result.revoked && fileData) {
        const gateway = VITE_IPFS_GATEWAY || 'https://gateway.pinata.cloud/ipfs/';
        const { data: fetched } = await downloadFromIPFS(result.ipfsCid);
        if (fetched) {
          const downloadedHash = '0x' + Array.from(new Uint8Array(
            await crypto.subtle.digest('SHA-256', fetched)
          )).map(b => b.toString(16).padStart(2, '0')).join('');
          if (downloadedHash === sha256Hash) {
            setFileData(fetched);
            setFileName(fileName || 'report.pdf');
          } else {
            alert('Integrity check failed! The PDF hash does not match the on-chain record.');
          }
        }
      }
    } catch (e) {
      console.error('Verification failed:', e);
      setVerification({ exists: false, revoked: false, doctor: '0x0000000000000000000000000000000000000000', patient: '0x000000000000000000000000000000000000', title: '', issuedAt: 0 });
    }
  };

  const handleFileChange = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    setFileName(file.name);
    const reader = new FileReader();
    reader.onload = (e) => {
      const data = new Uint8Array(e.target.result);
      setFileData(data);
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
            onKeyDown={(e) => e.key === 'Enter' && verify()}
          />
        </div>
        <button onClick={verify} className="btn btn-primary w-full" title="Verify hash">
          Verify
        </button>
      </div>
      <div className="card p-4 mb-4">
        <h3 className="font-medium mb-3">Verify by PDF File</h3>
        <p className="text-sm text-gray-500 mb-3">Upload the PDF report file to verify its integrity against the on-chain record.</p>
        <input type="file" onChange={handleFileChange} className="input w-full" title="Select PDF file" />
        {fileName && <p className="text-xs text-gray-500 mb-2">Selected: {fileName}</p>}
      </div>
      {verification && (
        <div className="card p-4 mb-4">
          <h3 className="font-medium mb-3">Verification Result</h3>
          <div className={verification.exists ? 'badge badge-success mono mb-2' : 'badge badge-danger mono mb-2'}>
            {verification.exists ? 'Authentic' : 'Not Found'}
          </div>
          {verification.revoked && <div className="badge badge-danger mono mb-2">Revoked</div>}
          {verification.exists && !verification.revoked && (
            <div>
              <p className="text-sm text-gray-500 mb-2">Doctor: <code>{verification.doctor}</code></p>
              <p className="text-sm text-gray-500 mb-2">Patient: <code>{verification.patient}</code></p>
              <p className="text-sm text-gray-500 mb-2">Title: <code>{verification.title}</code></p>
              <p className="text-sm text-gray-500 mb-2">Issued: <code>{new Date(verification.issuedAt * 1000).toLocaleDateString()}</code></p>
            </div>
          )}
          {verification.exists && !verification.revoked && fileData && (
            <div>
              <p className="text-sm text-gray-500 mb-2">SHA-256 of uploaded file:</p>
              <p className="text-sm text-gray-500 mb-2"><code>loading...</code></p>
              <button
                onClick={() => window.open(VITE_IPFS_GATEWAY || 'https://gateway.pinata.cloud/ipfs/' + verification.ipfsCid, '_blank')}
                className="btn btn-secondary text-xs mono px-2 py-1"
                title="Download verified PDF"
              >
                Download PDF
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}