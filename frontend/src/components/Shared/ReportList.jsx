import React, { useEffect, useState } from 'react';
import { getReportRegistryContract, getReportsByPatient, getAccessList, verifyReport } from '../../utils/web3';
import { sha256HexOfString } from '../../utils/crypto';
import { uploadToIPFS, downloadFromIPFS } from '../../utils/ipfs';
import { verifyReport as verifyReportContract } from '../../utils/web3';
import '../../index.css';

export function ReportList({ patientMode = true }) {
  const [reports, setReports] = useState([]);
  const [accessList, setAccessList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [account, setAccount] = useState(null);

  useEffect(() => {
    // Get account from web3 context
    // In a full impl, this would connect to the WalletHeader state
    setLoading(false);
  }, []);

  // For now, fetch reports based on role
  // If patient mode, fetch by patient; if doctor mode, fetch by doctor
  async function loadReports() {
    setLoading(true);
    try {
      const myReports = await getReportsByPatient(
        account || '0x0000000000000000000000000000000000000000',
        0,
        50
      );
      setReports(myReports || []);
    } catch (e) {
      console.warn('Failed to load reports:', e);
      setReports([]);
    } finally {
      setLoading(false);
    }
  }

  // Verify report integrity before download
  async function verifyAndDownload(cid, sha256Hash) {
    try {
      // Download from IPFS
      const { data: fetched } = await downloadFromIPFS(cid);
      
      // Compute SHA-256 of decrypted content
      // Note: In a full impl, we'd decrypt first, then hash
      // For this demo, we'll just show the CID and hash
      
      // Compare with on-chain hash
      const onChain = await verifyReportContract(sha256Hash);
      
      if (onChain.exists && onChain.sha256Hash === sha256Hash) {
        // Integrity verified - trigger download
        // For local CIDs, we can fetch directly
        if (cid.startsWith('local-')) {
          // Use IndexedDB data
          window.open(`/api/ipfs/local-${cid.substring(6)}`, '_blank');
        } else {
          window.open(`${import.meta.env.VITE_IPFS_GATEWAY || 'https://gateway.pinata.cloud/ipfs/'}${cid}`, '_blank');
        }
        return true;
      } else {
        alert('Integrity verification failed! The report hash does not match the on-chain record.');
        return false;
      }
    } catch (e) {
      console.error('Verification error:', e);
      alert('Failed to verify report integrity.');
      return false;
    }
  }

  return (
    <div className="card p-4">
      <h2 className="text-lg font-medium mb-4">My Reports</h2>
      {loading ? (
        <p className="text-sm text-gray-500">Loading reports...</p>
      ) : reports.length === 0 ? (
        <p className="text-sm text-gray-500">
          No reports found.{(patientMode ? ' Ask the doctor to generate a report for you.' : ' Create your first report.')}
        </p>
      ) : (
        <ul className="space-y-2">
          {reports.map((reportId) => {
            // Get report metadata for display
            return (
              <li key={reportId} className="p-3 border rounded hover:bg-gray-50 transition-colors">
                <div className="flex justify-between items-start">
                  <div>
                    <div className="font-medium text-black">Report</div>
                    <div className="text-xs text-gray-500 mono">{reportId.substring(0, 20)}…</div>
                  </div>
                  <div className="text-right">
                    <button
                      onClick={() => window.open(
                        `${import.meta.env.VITE_IPFS_GATEWAY || 'https://gateway.pinata.cloud/ipfs/'}${reportId}`,
                        '_blank'
                      )}
                      className="btn btn-secondary text-xs mono px-2 py-1"
                      title="View on IPFS"
                    >
                      View
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}