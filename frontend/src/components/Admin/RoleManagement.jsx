import React, { useEffect, useState } from 'react';
import { onboardDoctor, onboardPatient, deactivateUser, publishKey, resolveRole, getAllDoctors, getAllPatients, getUserProfile, getDoctorCount, getPatientCount } from '../../utils/web3';
import { sha256HexOfString } from '../../utils/crypto';
import '../../index.css';

export function RoleManagement() {
  const [adminAccount, setAdminAccount] = useState(null);
  const [loading, setLoading] = useState(true);
  const [showDoctorForm, setShowDoctorForm] = useState(false);
  const [showPatientForm, setShowPatientForm] = useState(false);
  const [doctorSearch, setDoctorSearch] = useState('');
  const [patientSearch, setPatientSearch] = useState('');
  const [deactivateTarget, setDeactivateTarget] = useState(null);
  const [publishTarget, setPublishTarget] = useState(null);
  const [accounts, setAccounts] = useState([]);
  const [roleFilter, setRoleFilter] = useState('all');

  useEffect(() => {
    // Initialize with current admin account
    // In full impl, this would track the connected wallet
    setLoading(false);
  }, []);

  const loadAccounts = async () => {
    try {
      const allDoctors = await getAllDoctors(0, 100);
      const allPatients = await getAllPatients(0, 100);
      setAccounts([...allDoctors.map(d => ({ ...d, type: 'doctor' })), ...allPatients.map(p => ({ ...p, type: 'patient' }))]);
    } catch (e) {
      console.warn('Failed to load accounts:', e);
      setAccounts([]);
    } finally {
      setLoading(false);
    }
  };

  const handleOnboardDoctor = async (address, name) => {
    try {
      await onboardDoctor(address, name);
      alert('Doctor onboarded successfully');
      if (loadAccounts) loadAccounts();
    } catch (e) {
      alert('Failed to onboard doctor: ' + (e.message || e));
    }
  };

  const handleOnboardPatient = async (address, name) => {
    try {
      await onboardPatient(address, name);
      alert('Patient onboarded successfully');
      if (loadAccounts) loadAccounts();
    } catch (e) {
      alert('Failed to onboard patient: ' + (e.message || e));
    }
  };

  const handlePublishKey = async (address) => {
    try {
      await publishKey('0x04' + '00'.repeat(32)); // placeholder - in full impl, user signs
      alert('Key published successfully');
    } catch (e) {
      alert('Failed to publish key: ' + (e.message || e));
    }
  };

  const handleDeactivate = async (address) => {
    if (!confirm(`Are you sure you want to deactivate ${address.substring(0, 6)}…${address.substring(-4)}?`)) return;
    try {
      await deactivateUser(address);
      alert('User deactivated successfully');
      if (loadAccounts) loadAccounts();
    } catch (e) {
      alert('Failed to deactivate user: ' + (e.message || e));
    }
  };

  if (loading) return <div className="text-sm text-gray-500">Loading...</div>;

  return (
    <div className="max-w-3xl mx-auto">
      <h2 className="text-2xl font-bold mb-6">Admin Role Management</h2>
      
      {/* Summary Stats */}
      <div className="card mb-4 p-4">
        <div className="grid grid-cols-3 gap-4">
          <div>
            <div className="text-2xl font-bold">{doctorCount || 0}</div>
            <div className="text-sm text-gray-500">Doctors</div>
          </div>
          <div>
            <div className="text-2xl font-bold">{patientCount || 0}</div>
            <div className="text-sm text-gray-500">Patients</div>
          </div>
          <div>
            <div className="text-2xl font-bold">{accounts.length}</div>
            <div className="text-sm text-gray-500">Total Users</div>
          </div>
        </div>
      </div>

      {/* Onboard Doctor Form */}
      {showDoctorForm && (
        <div className="card p-4 mb-4">
          <h3 className="font-medium mb-3">Onboard New Doctor</h3>
          <div className="mb-3">
            <label className="label">Doctor Address</label>
            <input
              ref={(el) => { if (el) el.select(); }}
              value={doctorSearch}
              onChange={(e) => setDoctorSearch(e.target.value)}
              className="input w-full mono"
              placeholder="0x..."
            />
          </div>
          <div className="mb-3">
            <label className="label">Doctor Name</label>
            <input
              value={doctorSearch}
              onChange={(e) => setDoctorSearch(e.target.value)}
              className="input w-full"
              placeholder="Dr. Smith"
            />
          </div>
          <button
            onClick={() => handleOnboardDoctor(doctorSearch.split(' ')[0], doctorSearch)}
            className="btn btn-primary w-full mt-2"
            disabled={!doctorSearch}
          >
            Onboard Doctor
          </button>
          <button onClick={() => setShowDoctorForm(false)} className="btn btn-secondary w-full mt-1">Cancel</button>
        </div>
      )}

      {/* Onboard Patient Form */}
      {showPatientForm && (
        <div className="card p-4 mb-4">
          <h3 className="font-medium mb-3">Onboard New Patient</h3>
          <div className="mb-3">
            <label className="label">Patient Address</label>
            <input
              ref={(el) => { if (el) el.select(); }}
              value={patientSearch}
              onChange={(e) => setPatientSearch(e.target.value)}
              className="input w-full mono"
              placeholder="0x..."
            />
          </div>
          <div className="mb-3">
            <label className="label">Patient Name</label>
            <input
              value={patientSearch}
              onChange={(e) => setPatientSearch(e.target.value)}
              className="input w-full"
              placeholder="Patient Smith"
            />
          </div>
          <button
            onClick={() => handleOnboardPatient(patientSearch.split(' ')[0], patientSearch)}
            className="btn btn-primary w-full mt-2"
            disabled={!patientSearch}
          >
            Onboard Patient
          </button>
          <button onClick={() => setShowPatientForm(false)} className="btn btn-secondary w-full mt-1">Cancel</button>
        </div>
      )}

      {/* User Management Table */}
      <div className="card p-4">
        <h3 className="font-medium mb-3">Users</h3>
        <p className="text-sm text-gray-500 mb-3">Filter: 
          <span className="mono ml-2" onClick={() => setRoleFilter('all')}>All</span>
          <span className={`mono ml-2 ${roleFilter === 'doctor' ? 'text-green-600' : ''}`} onClick={() => setRoleFilter('doctor')}>Doctors</span>
          <span className={`mono ml-2 ${roleFilter === 'patient' ? 'text-blue-600' : ''}`} onClick={() => setRoleFilter('patient')}>Patients</span>
        </p>
        
        {accounts.length === 0 ? (
          <p className="text-sm text-gray-500">No users found.</p>
        ) : (
          <ul className="space-y-1">
            {accounts
              .filter(a => roleFilter === 'all' || a.type === roleFilter)
              .map((user, idx) => (
                <li key={user.wallet} className="p-3 border rounded flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <span className={`mono text-sm ${user.type === 'doctor' ? 'text-green-600' : 'text-blue-600'}`}>
                      {user.type === 'doctor' ? 'Dr.' : 'Pt.'} {user.name}
                    </span>
                    <span className="mono text-xs text-gray-500">
                      {user.wallet.substring(0, 6)}…{user.wallet.substring(-4)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {user.type === 'doctor' && (
                      <button
                        onClick={() => setPublishTarget(user.wallet)}
                        className="btn btn-secondary text-xs px-2 py-1"
                        title="Publish Key"
                      >
                        Publish Key
                      </button>
                    )}
                    {user.type === 'patient' && (
                      <button
                        onClick={() => setPublishTarget(user.wallet)}
                        className="btn btn-secondary text-xs px-2 py-1"
                        title="Publish Key"
                      >
                        Publish Key
                      </button>
                    )}
                    <button
                      onClick={() => setDeactivateTarget(user.wallet)}
                      className="btn btn-danger text-xs px-2 py-1"
                      title="Deactivate"
                    >
                      Deactivate
                    </button>
                  </div>
                </li>
              ))}
          </ul>
        )}
      </div>

      {/* Modals */}
      {publishTarget && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur z-50 flex items-center justify-center">
          <div className="card p-4 max-w-sm">
            <h3 className="font-medium mb-3">Publish Public Key</h3>
            <p className="text-sm text-gray-500 mb-3">
              The user must sign a message via MetaMask to publish their P-256 public key.
            </p>
            <button
              onClick={() => handlePublishKey(publishTarget)}
              className="btn btn-primary w-full"
              title="Publish Key"
            >
              Publish Key for {publishTarget.substring(0, 6)}…
            </button>
            <button onClick={() => setPublishTarget(null)} className="btn btn-secondary w-full mt-2">Cancel</button>
          </div>
        </div>
      )}

      {deactivateTarget && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur z-50 flex items-center justify-center">
          <div className="card p-4 max-w-sm">
            <h3 className="font-medium mb-3">Deactivate User</h3>
            <p className="text-sm text-gray-500 mb-3">
              This will revoke all roles and set the user's active status to false.
            </p>
            <button
              onClick={() => handleDeactivate(deactivateTarget)}
              className="btn btn-danger w-full"
              title="Deactivate"
            >
              Deactivate {deactivateTarget.substring(0, 6)}…
            </button>
            <button onClick={() => setDeactivateTarget(null)} className="btn btn-secondary w-full mt-2">Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}