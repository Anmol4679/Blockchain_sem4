import React, { useState, useEffect } from 'react';
import { ethers } from 'ethers';
import { createReport, getSigner, getCurrentAccount, getAllPatients, getUserProfile } from '../../utils/web3';
import { generateReportPDF, wrapKey } from '../../utils/crypto';
import { uploadToIPFS } from '../../utils/ipfs';
import { PatientMedicalHistory } from './PatientMedicalHistory';
import '../../index.css';

export function ReportGenerator() {
  const [step, setStep] = useState(1);
  const [patients, setPatients] = useState([]);
  const [patientsLoading, setPatientsLoading] = useState(true);
  const [patient, setPatient] = useState(null);
  const [form, setForm] = useState({
    title: '',
    diagnosis: '',
    medications: '',
    notes: '',
    followUpDate: '',
  });
  const [loading, setLoading] = useState(false);
  const [txHash, setTxHash] = useState(null);
  const [reportId, setReportId] = useState(null);
  const [sha256Hash, setSha256Hash] = useState(null);
  const [generatedPdfBytes, setGeneratedPdfBytes] = useState(null);
  const [historyRefreshKey, setHistoryRefreshKey] = useState(0);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    async function loadPatients() {
      try {
        const list = await getAllPatients(0, 100);
        if (!cancelled) {
          setPatients(
            list
              .filter(p => p.active)
              .map(p => ({
                address: p.wallet,
                name: p.name,
                publicKey: p.publicKey,
                hasKey: Boolean(p.publicKey && p.publicKey !== '0x' && p.publicKey.length >= 132),
              }))
          );
        }
      } catch (e) {
        console.warn('Failed to load patients:', e);
      } finally {
        if (!cancelled) setPatientsLoading(false);
      }
    }
    loadPatients();
    return () => { cancelled = true; };
  }, []);

  const next = async () => {
    if (step === 1) {
      // Step 1: Patient selected
      if (!patient) {
        alert('Please select a patient first');
        return;
      }
    }
    setStep(step + 1);
  };

  const prev = () => setStep(step - 1);

  const handleGenerate = async () => {
    try {
      setLoading(true);
      setError(null);

      setStep(3);

      // 1. Generate PDF with embedded metadata
      const doctorAddress = getCurrentAccount() || '0x0000000000000000000000000000000000000000';
      const doctorProfile = await getUserProfile(doctorAddress);
      const pdfBytes = await generateReportPDF({
        reportId: 'Pending',
        title: form.title,
        doctorName: doctorProfile?.name || 'Doctor',
        doctorAddress,
        patientName: patient.name || 'Patient',
        patientAddress: patient.address || '0x0000000000000000000000000000000000000000',
        diagnosis: form.diagnosis,
        medications: form.medications,
        notes: form.notes,
        followUpDate: form.followUpDate,
        issuedAt: Math.floor(Date.now() / 1000),
      });

      // 2. Hash the final bytes
      const hash = await crypto.subtle.digest('SHA-256', pdfBytes);
      const hashHex = '0x' + Array.from(new Uint8Array(hash))
        .map(b => b.toString(16).padStart(2, '0'))
        .join('');

      // 3. Encrypt the PDF and wrap AES key for doctor & patient
      const aesKey = await crypto.subtle.generateKey(
        { name: 'AES-GCM', length: 256 },
        true,
        ['encrypt', 'decrypt']
      );
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const encryptedBuf = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv },
        aesKey,
        pdfBytes
      );
      const encryptedBytes = new Uint8Array(12 + encryptedBuf.byteLength);
      encryptedBytes.set(iv, 0);
      encryptedBytes.set(new Uint8Array(encryptedBuf), 12);

      const patientWrappedKey = patient.hasKey
        ? ethers.hexlify(await wrapKey(aesKey, ethers.getBytes(patient.publicKey)))
        : '0x01';
      const doctorHasKey = Boolean(doctorProfile?.publicKey && doctorProfile.publicKey !== '0x' && doctorProfile.publicKey.length >= 132);
      const doctorWrappedKey = doctorHasKey
        ? ethers.hexlify(await wrapKey(aesKey, ethers.getBytes(doctorProfile.publicKey)))
        : '0x01';

      // 4. Upload to IPFS
      const { cid } = await uploadToIPFS(encryptedBytes, 'report.pdf');

      // 5. Create report on-chain
      const receipt = await createReport(
        hashHex,
        patient.address,
        form.title,
        cid,
        hashHex,
        doctorWrappedKey,
        patientWrappedKey
      );

      setTxHash(receipt.hash);
      setReportId(hashHex);
      setSha256Hash(hashHex);
      setGeneratedPdfBytes(pdfBytes);
      setHistoryRefreshKey(k => k + 1);
      setSuccess(true);
      setStep(1);
    } catch (e) {
      console.error('Report generation failed:', e);
      setError('Report generation failed: ' + (e.message || e));
    } finally {
      setLoading(false);
    }
  };

  if (success) {
    return (
      <div className="card p-6 text-center">
        <h2 className="text-2xl font-bold mb-4">Report Created!</h2>
        <p className="text-gray-600 mb-4">Your medical report has been published on-chain.</p>
        <p className="font-mono text-sm mb-2">SHA-256: <code>{sha256Hash}</code></p>
        <p className="font-mono text-sm mb-4">Tx Hash: <code>{txHash}</code></p>
        <div className="flex justify-center gap-3">
          {generatedPdfBytes && (
            <button
              onClick={() => {
                const blob = new Blob([generatedPdfBytes], { type: 'application/pdf' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `medical-report-${(sha256Hash || 'report').slice(0, 10)}.pdf`;
                a.click();
                URL.revokeObjectURL(url);
              }}
              className="btn btn-primary"
            >
              Download PDF
            </button>
          )}
          <button
            onClick={() => {
              setSuccess(false);
              setGeneratedPdfBytes(null);
            }}
            className="btn btn-secondary"
          >
            Generate Another
          </button>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="card p-6">
        <h2 className="text-2xl font-bold mb-4">Error</h2>
        <p className="text-red-600">{error}</p>
        <button className="btn btn-primary mt-4">Try Again</button>
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto">
      <h2 className="text-2xl font-bold mb-6 text-center">Generate Medical Report</h2>
      
      {/* Step 1: Patient Selection */}
      {step === 1 && (
        <>
          <div className="card p-4 mb-4">
          <h3 className="font-medium mb-3">Select Patient</h3>
          <p className="text-sm text-gray-500 mb-4">
            Search for an onboarded patient who has published their public key.
          </p>
          
          <div className="mb-3">
            <label className="label">Patient</label>
            {patientsLoading ? (
              <p className="text-sm text-gray-500">Loading patients...</p>
            ) : (
              <select
                value={patient?.address || ''}
                onChange={(e) => {
                  const selected = patients.find(p => p.address.toLowerCase() === e.target.value.toLowerCase());
                  setPatient(selected || null);
                }}
                className="input w-full mb-3"
              >
                <option value="" disabled>Select a patient...</option>
                {patients.map(p => (
                  <option key={p.address} value={p.address}>
                    {p.name} ({p.address.slice(0, 6)}…{p.address.slice(-4)}) {p.hasKey ? '— Key Ready' : '— Key Pending'}
                  </option>
                ))}
              </select>
            )}
          </div>

          {patient && (
            <div className={`p-3 border rounded mb-3 ${patient.hasKey ? 'bg-green-50 border-green-200' : 'bg-yellow-50 border-yellow-200'}`}>
              <p className={`text-sm ${patient.hasKey ? 'text-green-700' : 'text-yellow-700'}`}>
                {patient.hasKey
                  ? `Selected: ${patient.name} (${patient.address.slice(0, 6)}…${patient.address.slice(-4)}) — Key Published`
                  : `Selected: ${patient.name} has not published a public key yet. Ask them to click "Publish Key" in their header.`}
              </p>
            </div>
          )}

          <button
            onClick={next}
            disabled={!patient || !patient.hasKey}
            className="btn btn-primary w-full"
          >
            Next
          </button>
          </div>
          <PatientMedicalHistory patient={patient} refreshKey={historyRefreshKey} />
        </>
      )}

      {/* Step 2: Form */}
      {step === 2 && (
        <div className="card p-4">
          <h3 className="font-medium mb-3">Report Details</h3>
          
          <div className="mb-3">
            <label className="label">Title</label>
            <input
              value={form.title}
              onChange={(e) => 
                setForm({ ...form, title: e.target.value }) }
              className="input w-full"
              placeholder="e.g., Annual Checkup Report"
            />
          </div>
          
          <div className="mb-3">
            <label className="label">Diagnosis</label>
            <textarea
              value={form.diagnosis}
              onChange={(e) => 
                setForm({ ...form, diagnosis: e.target.value }) }
              className="input w-full h-32"
              rows={3}
              placeholder="Diagnosis"
            />
          </div>
          
          <div className="mb-3">
            <label className="label">Medications</label>
            <textarea
              value={form.medications}
              onChange={(e) => 
                setForm({ ...form, medications: e.target.value }) }
              className="input w-full h-32"
              rows={3}
              placeholder="Medications"
            />
          </div>
          
          <div className="mb-3">
            <label className="label">Notes</label>
            <textarea
              value={form.notes}
              onChange={(e) => 
                setForm({ ...form, notes: e.target.value }) }
              className="input w-full h-32"
              rows={3}
              placeholder="Notes"
            />
          </div>
          
          <div className="mb-3">
            <label className="label">Follow-up Date</label>
            <input
              type="date"
              value={form.followUpDate}
              onChange={(e) => 
                setForm({ ...form, followUpDate: e.target.value }) }
              className="input w-full"
            />
          </div>
          
          <div className="flex gap-2">
            <button
              onClick={prev}
              disabled={step <= 1}
              className="btn btn-secondary flex-1"
              title="Previous"
            >
              Previous
            </button>
            <button
              onClick={handleGenerate}
              disabled={!form.title || loading}
              className="btn btn-primary flex-1"
              title="Generate Report"
            >
              {loading ? 'Generating...' : 'Generate Report'}
            </button>
          </div>
        </div>
      )}

      {/* Step 3: Confirmation */}
      {step === 3 && loading && (
        <div className="card p-4">
          <h3 className="font-medium mb-3">Generating Report</h3>
          <p className="text-gray-500">Please wait while your report is generated and uploaded...</p>
          <div className="progress progress-sm mt-3">
            <div className="progress-bar" role="progressbar" style={{ width: '100%' }} aria-valuenow="100" aria-valuemin="0" aria-valuemax="100"></div>
          </div>
        </div>
      )}
    </div>
  );
}