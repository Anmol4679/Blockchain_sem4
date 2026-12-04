import React, { useState, useEffect } from 'react';
import { createReport, getSigner, getCurrentAccount } from '../../utils/web3';
import { generateReportPDF } from '../../utils/crypto';
import { uploadToIPFS } from '../../utils/ipfs';
import '../../index.css';

export function ReportGenerator() {
  const [step, setStep] = useState(1);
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
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState(null);

  // Doctor account from MetaMask
  useEffect(() => {
    // In full impl, this would track the connected account
    // For now, assume doctor is connected via WalletHeader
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

      // 1. Generate PDF with embedded metadata
      const pdfBytes = await generateReportPDF({
        reportId,
        title: form.title,
        doctorName: 'Dr. [Doctor Name]',
        doctorAddress: getCurrentAccount() || '0x0000000000000000000000000000000000000000',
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

      // 3. Encrypt the PDF
      // In full impl, we'd need the patient's public key and derive wrapped keys
      // For now, use a placeholder - in production, use the crypto.js wrap/unwrap
      const aesKey = await crypto.subtle.generateKey(
        { name: 'AES-GCM', length: 256 },
        true,
        ['encrypt', 'decrypt']
      );
      const encrypted = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv: crypto.getRandomValues(new Uint8Array(12)) },
        aesKey,
        pdfBytes
      );

      // 4. Upload to IPFS
      const { cid } = await uploadToIPFS(new Uint8Array(encrypted), 'report.pdf');

      // 5. Create report on-chain
      const signer = await getSigner();
      const address = await signer.getAddress();

      const receipt = await createReport(
        hashHex,           // reportId (SHA-256)
        patient.address,   // patient
        form.title,        // title
        cid,               // ipfsCid
        hashHex,           // sha256Hash
        '0xdoctor-wrapped-key', // doctorWrappedKey placeholder
        '0xpatient-wrapped-key'  // patientWrappedKey placeholder
      );

      setTxHash(receipt.hash);
      setReportId(hashHex);
      setSha256Hash(hashHex);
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
        <p className="font-mono text-sm mb-2">Tx Hash: <code>{txHash}</code></p>
        <button
          onClick={() => setSuccess(false)}
          className="btn btn-primary"
        >
          Generate Another
        </button>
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
        <div className="card p-4 mb-4">
          <h3 className="font-medium mb-3">Select Patient</h3>
          <p className="text-sm text-gray-500 mb-4">
            Search for an onboarded patient who has published their public key.
          </p>
          
          <div className="mb-3">
            <label className="label">Patient</label>
            <select
              onChange={(e) => setPatient({
                ...patient,
                address: e.target.value,
                name: e.target.options[e.target.options.selectedIndex].text,
              })}
              className="input w-full mb-3"
            >
              <option value="" disabled>Select a patient...</option>
              {/* Options would be populated from on-chain getAllPatients */}
            </select>
          </div>
          
          {patient && (
            <div className="p-3 border rounded bg-red-50">
              <p className="text-sm text-red-600">
                {patient.address === '0x0000000000000000000000000000000000000000' ? 
                  'Patient has not published a public key. Ask them to click "Publish Key" in their dashboard.' : 
                  `Selected: ${patient.name}`}
              </p>
            </div>
          )}
        </div>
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
              onClick={next}
              disabled={step >= 3 || loading}
              className="btn btn-primary flex-1"
              title="Next"
            >
              {loading ? 'Generating...' : step === 2 ? 'Next' : 'Generate'}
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
            <div className="progress-bar" role="progressbar" style="width: 100%" aria-valuenow="100" aria-valuemin="0" aria-valuemax="100"></div>
          </div>
        </div>
      )}
    </div>
  );
}