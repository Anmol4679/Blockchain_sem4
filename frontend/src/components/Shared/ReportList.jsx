import React, { useEffect, useState } from 'react';
import { ethers } from 'ethers';
import {
  getReportsByPatient,
  getReportsByDoctor,
  getReportMetadata,
  getReportForCaller,
  getCurrentAccount,
  getSigner,
  getBrowserProvider,
} from '../../utils/web3';
import {
  sha256Hex,
  deriveKeypairFromWallet,
  unwrapKey,
  decryptAES,
} from '../../utils/crypto';
import { downloadFromIPFS } from '../../utils/ipfs';
import '../../index.css';

export function ReportList({ patientMode = true }) {
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);
  const [downloadingId, setDownloadingId] = useState(null);
  const account = getCurrentAccount();

  useEffect(() => {
    loadReports();
  }, [account, patientMode]);

  async function loadReports() {
    if (!account) {
      setReports([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const reportIds = patientMode
        ? await getReportsByPatient(account, 0, 50)
        : await getReportsByDoctor(account, 0, 50);

      const items = await Promise.all(
        (reportIds || []).map(async (id) => {
          try {
            const meta = await getReportMetadata(id);
            return {
              reportId: id,
              title: meta.title || 'Medical Report',
              ipfsCid: meta.ipfsCid,
              sha256Hash: meta.sha256Hash,
              doctor: meta.doctor,
              patient: meta.patient,
              issuedAt: Number(meta.issuedAt || 0),
              revoked: Boolean(meta.revoked),
            };
          } catch {
            return { reportId: id, title: 'Medical Report' };
          }
        })
      );
      setReports(items);
    } catch (e) {
      console.warn('Failed to load reports:', e);
      setReports([]);
    } finally {
      setLoading(false);
    }
  }

  async function verifyAndDownload(reportId) {
    setDownloadingId(reportId);
    try {
      const provider = getBrowserProvider();
      const signer = getSigner() || (provider ? await provider.getSigner() : null);
      if (!signer) throw new Error('MetaMask signer not available');
      const callerAddr = await signer.getAddress();

      // 1. Fetch CID, wrapped key, and hash from chain
      const res = await getReportForCaller(reportId, callerAddr);
      const ipfsCid = res.ipfsCid ?? res[0];
      const wrappedKey = res.wrappedKey ?? res[1];
      const onChainHash = res.sha256Hash ?? res[7];

      // 2. Download encrypted bytes from IPFS / IndexedDB
      const { data: encryptedBytes } = await downloadFromIPFS(ipfsCid);

      // 3. Derive P-256 private key, unwrap AES key, and decrypt PDF
      const { privateKey } = await deriveKeypairFromWallet(signer);
      const aesKey = await unwrapKey(ethers.getBytes(wrappedKey), privateKey);
      const pdfBytes = await decryptAES(encryptedBytes, aesKey);

      // 4. Verify SHA-256 integrity
      const computedHash = sha256Hex(pdfBytes);
      if (computedHash.toLowerCase() !== onChainHash.toLowerCase()) {
        alert('Integrity verification failed! The decrypted PDF hash does not match the on-chain record.');
        return;
      }

      // 5. Trigger PDF download
      const blob = new Blob([pdfBytes], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `medical-report-${reportId.slice(0, 10)}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      console.error('Download failed:', e);
      alert('Failed to verify & download report: ' + (e.message || e));
    } finally {
      setDownloadingId(null);
    }
  }

  return (
    <div className="card p-4">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-lg font-medium">My Reports</h2>
        <button onClick={loadReports} className="btn btn-secondary text-xs px-2 py-1">
          Refresh
        </button>
      </div>
      {loading ? (
        <p className="text-sm text-gray-500">Loading reports...</p>
      ) : reports.length === 0 ? (
        <p className="text-sm text-gray-500">
          No reports found.{(patientMode ? ' Ask the doctor to generate a report for you.' : ' Create your first report.')}
        </p>
      ) : (
        <ul className="space-y-2">
          {reports.map((item) => (
            <li key={item.reportId} className="p-3 border rounded hover:bg-gray-50 transition-colors">
              <div className="flex justify-between items-center gap-3">
                <div>
                  <div className="font-medium text-black">
                    {item.title}{' '}
                    {item.revoked && <span className="badge bg-red-50 text-red-700 border-red-200 text-xs">Revoked</span>}
                  </div>
                  <div className="text-xs text-gray-500 mono">
                    ID: {item.reportId.substring(0, 18)}…
                    {item.issuedAt ? ` • ${new Date(item.issuedAt * 1000).toLocaleString()}` : ''}
                  </div>
                </div>
                <button
                  onClick={() => verifyAndDownload(item.reportId)}
                  disabled={downloadingId === item.reportId}
                  className="btn btn-primary text-xs px-3 py-1.5 shrink-0"
                >
                  {downloadingId === item.reportId ? 'Decrypting...' : 'Verify & Download PDF'}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}