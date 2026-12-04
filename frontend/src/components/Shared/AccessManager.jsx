import React, { useEffect, useState } from 'react';
import { getReportRegistryContract, getAccessList, grantAccess, revokeAccess } from '../../utils/web3';
import { sha256HexOfString } from '../../utils/crypto';
import '../../index.css';

export function AccessManager({ reportId, onRefresh }) {
  const [doctorSearch, setDoctorSearch] = useState('');
  const [grantees, setGrantees] = useState([]);
  const [loading, setLoading] = useState(true);
  const [grantPending, setGrantPending] = useState(false);
  const [account, setAccount] = useState(null);

  useEffect(() => {
    // Load access list
    async function load() {
      try {
        const list = await getAccessList(reportId);
        setGrantees(list || []);
      } catch (e) {
        console.warn('Failed to load access list:', e);
        setGrantees([]);
      } finally {
        setLoading(false);
      }
    }
    load();
    
    // Listen for account changes
    // In full impl, this would use the web3 event listeners
  }, [reportId]);

  const handleGrant = async (doctorAddress) => {
    if (!doctorAddress) return;
    
    setGrantPending(true);
    try {
      // In full impl, this would need the patient's wrapped key
      // For now, show a placeholder
      await grantAccess(reportId, doctorAddress, '0x');
      if (onRefresh) onRefresh();
      alert('Access granted to doctor');
    } catch (e) {
      console.error('Grant failed:', e);
      alert('Failed to grant access: ' + (e.message || e));
    } finally {
      setGrantPending(false);
    }
  };

  const handleRevoke = async (doctorAddress) => {
    if (!doctorAddress) return;
    
    if (confirm('Are you sure you want to revoke this doctor\'s access?')) {
      setGrantPending(true);
      try {
        await revokeAccess(reportId, doctorAddress);
        if (onRefresh) onRefresh();
        alert('Access revoked');
      } catch (e) {
        console.error('Revoke failed:', e);
        alert('Failed to revoke access: ' + (e.message || e));
      } finally {
        setGrantPending(false);
      }
    }
  };

  if (loading) return <p className="text-sm text-gray-500">Loading...</p>;

  return (
    <div className="card p-4">
      <h2 className="text-lg font-medium mb-4">Access Control</h2>
      
      <p className="text-sm text-gray-500 mb-3">Authorized doctors for this report:</p>
      
      {granteees.length === 0 ? (
        <p className="text-sm text-gray-500">No doctors have access yet.</p>
      ) : (
        <ul className="space-y-1">
          {granteees.map((doctor) => (
            <li key={doctor} className="p-2 border rounded flex items-center justify-between">
              <span className="mono text-sm">{doctor.substring(0, 6)}…{doctor.substring(-4)}</span>
              <div>
                <button
                  onClick={() => handleRevoke(doctor)}
                  className="btn btn-danger text-xs px-2 py-1"
                  title="Revoke access"
                >
                  Revoke
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-4">
        <h3 className="text-sm text-gray-700 mb-2">Grant Access to Doctor</h3>
        <div className="flex gap-2">
          <input
            type="text"
            onChange={(e) => setDoctorSearch(e.target.value)}
            value={doctorSearch}
            className="input flex-1 mono w-full"
            placeholder="Search doctor address or name"
          />
          <button
            onClick={() => handleGrant(doctorSearch || undefined)}
            disabled={grantPending || !doctorSearch}
            className="btn btn-primary"
            title="Grant access"
          >
            {grantPending ? 'Granting...' : 'Grant'}
          </button>
        </div>
      </div>
    </div>
  );
}