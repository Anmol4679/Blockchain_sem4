import React, { useEffect, useState } from 'react';
import { ethers } from 'ethers';
import {
  getReportsByPatient,
  getReportForCaller,
  getReportMetadata,
  getUserProfile,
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

export function PatientMedicalHistory({ patient, refreshKey = 0 }) {
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(false);
  const [downloadingId, setDownloadingId] = useState(null);

  useEffect(() => {
    if (!patient?.address) {
      setHistory([]);
      return;
    }
    loadHistory();
  }, [patient?.address, refreshKey]);

  async function loadHistory() {
    setLoading(true);
    try {
      const doctorAddress = getCurrentAccount();
      const reportIds = await getReportsByPatient(patient.address, 0, 50);

      const doctorNameCache = new Map();
      async function resolveDoctorName(addr) {
        if (!addr) return 'Unknown Doctor';
        const key = addr.toLowerCase();
        if (doctorNameCache.has(key)) return doctorNameCache.get(key);
        try {
          const profile = await getUserProfile(addr);
          const name = profile?.name || `${addr.slice(0, 6)}…${addr.slice(-4)}`;
          doctorNameCache.set(key, name);
          return name;
        } catch {
          return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
        }
      }

      const items = await Promise.all(
        (reportIds || []).map(async (reportId) => {
          // Try authorized read first (issuing doctor or granted access)
          if (doctorAddress) {
            try {
              const res = await getReportForCaller(reportId, doctorAddress);
              const doctor = res.doctor ?? res[2];
              const title = res.title ?? res[4];
              const issuedAt = Number(res.issuedAt ?? res[5] ?? 0);
              const revoked = Boolean(res.revoked ?? res[6]);
              const sha256Hash = res.sha256Hash ?? res[7];
              const doctorName = await resolveDoctorName(doctor);
              return {
                reportId,
                title: title || 'Medical Report',
                doctor,
                doctorName,
                issuedAt,
                revoked,
                sha256Hash,
                hasAccess: true,
              };
            } catch {
              // Not authorized for full payload; fall back to public metadata
            }
          }

          const meta = await getReportMetadata(reportId);
          if (meta) {
            const doctorName = await resolveDoctorName(meta.doctor);
            return {
              reportId,
              title: meta.title || 'Medical Report',
              doctor: meta.doctor,
              doctorName,
              issuedAt: Number(meta.issuedAt || 0),
              revoked: Boolean(meta.revoked),
              sha256Hash: reportId,
              hasAccess: false,
            };
          }

          return {
            reportId,
            title: 'Medical Report',
            doctor: null,
            doctorName: 'Unknown Doctor',
            issuedAt: 0,
            revoked: false,
            sha256Hash: reportId,
            hasAccess: false,
          };
        })
      );

      // Sort newest first
      items.sort((a, b) => b.issuedAt - a.issuedAt);
      setHistory(items);
    } catch (e) {
      console.warn('Failed to load medical history:', e);
      setHistory([]);
    } finally {
      setLoading(false);
    }
  }

  async function handleDownload(item) {
    setDownloadingId(item.reportId);
    try {
      const provider = getBrowserProvider();
      const signer = getSigner() || (provider ? await provider.getSigner() : null);
      if (!signer) throw new Error('MetaMask signer not available');
      const callerAddr = await signer.getAddress();

      const res = await getReportForCaller(item.reportId, callerAddr);
      const ipfsCid = res.ipfsCid ?? res[0];
      const wrappedKey = res.wrappedKey ?? res[1];
      const onChainHash = res.sha256Hash ?? res[7];

      const { data: encryptedBytes } = await downloadFromIPFS(ipfsCid);
      const { privateKey } = await deriveKeypairFromWallet(signer);
      const aesKey = await unwrapKey(ethers.getBytes(wrappedKey), privateKey);
      const pdfBytes = await decryptAES(encryptedBytes, aesKey);

      const computedHash = sha256Hex(pdfBytes);
      if (computedHash.toLowerCase() !== onChainHash.toLowerCase()) {
        alert('Integrity verification failed! The decrypted PDF hash does not match the on-chain record.');
        return;
      }

      const blob = new Blob([pdfBytes], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `medical-report-${item.reportId.slice(0, 10)}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      console.error('Medical history download failed:', e);
      alert('Failed to decrypt & download report: ' + (e.message || e));
    } finally {
      setDownloadingId(null);
    }
  }

  if (!patient?.address) return null;

  return (
    <div className="card p-4 mt-4">
      <div className="flex items-center justify-between mb-3">
        <div>
          <h3 className="font-medium">Medical History — {patient.name}</h3>
          <p className="text-xs text-gray-500 mono">{patient.address}</p>
        </div>
        <button onClick={loadHistory} disabled={loading} className="btn btn-secondary text-xs px-2 py-1">
          {loading ? 'Loading...' : 'Refresh'}
        </button>
      </div>

      {loading ? (
        <p className="text-sm text-gray-500">Loading patient medical history...</p>
      ) : history.length === 0 ? (
        <p className="text-sm text-gray-500">No prior medical reports on-chain for this patient.</p>
      ) : (
        <ul className="space-y-2">
          {history.map((item) => (
            <li key={item.reportId} className="p-3 border rounded flex items-center justify-between gap-3">
              <div>
                <div className="font-medium text-sm flex items-center gap-2">
                  <span>{item.title}</span>
                  {item.revoked && (
                    <span className="badge bg-red-50 text-red-700 border-red-200 text-xs">Revoked</span>
                  )}
                  {!item.hasAccess && (
                    <span className="badge bg-yellow-50 text-yellow-700 border-yellow-200 text-xs">
                      Access Not Granted
                    </span>
                  )}
                </div>
                <div className="text-xs text-gray-500">
                  Issued by <span className="font-medium">{item.doctorName}</span>
                  {item.issuedAt ? ` • ${new Date(item.issuedAt * 1000).toLocaleString()}` : ''}
                </div>
                <div className="text-xs text-gray-400 mono">ID: {item.reportId.slice(0, 18)}…</div>
              </div>

              {item.hasAccess && (
                <button
                  onClick={() => handleDownload(item)}
                  disabled={downloadingId === item.reportId}
                  className="btn btn-primary text-xs px-3 py-1.5 shrink-0"
                >
                  {downloadingId === item.reportId ? 'Decrypting...' : 'Verify & Download'}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
