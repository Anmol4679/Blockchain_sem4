import React, { useEffect, useState } from 'react';
import { getSigner, getBrowserProvider, getCurrentAccount, getCurrentChainId, getReadProvider, getUserProfile, publishKey } from '../utils/web3';
import { deriveKeypairFromWallet } from '../utils/crypto';
import { formatEther, hexlify } from 'ethers';
import '../index.css';

const BADGE_VARIANTS = {
  primary: 'bg-black text-white border-black',
  secondary: 'bg-gray-100 text-black border-gray-200',
  success: 'bg-green-50 text-green-700 border-green-200',
  danger: 'bg-red-50 text-red-700 border-red-200',
  warning: 'bg-yellow-50 text-yellow-700 border-yellow-200',
};

export function WalletHeader({ account: propAccount, role: propRole, chainId: propChainId, onConnect, onTopUp, children }) {
  const [balance, setBalance] = useState('0');
  const [copied, setCopied] = useState(false);
  const [keyPublished, setKeyPublished] = useState(false);
  const [publishingKey, setPublishingKey] = useState(false);

  const account = propAccount ?? getCurrentAccount();
  const role = propRole ?? 'none';
  const rawChainId = propChainId ?? getCurrentChainId();
  const chainId = rawChainId !== null && rawChainId !== undefined ? Number(rawChainId) : null;

  useEffect(() => {
    let cancelled = false;
    async function fetchAccountState() {
      if (!account) {
        setBalance('0');
        setKeyPublished(false);
        return;
      }
      try {
        const bal = await getReadProvider().getBalance(account);
        if (!cancelled) setBalance(Number(formatEther(bal)).toFixed(4));
      } catch (e) {
        console.debug('Balance fetch skipped:', e.message);
      }

      if (role === 'doctor' || role === 'patient') {
        try {
          const profile = await getUserProfile(account);
          const hasKey = Boolean(profile?.publicKey && profile.publicKey !== '0x' && profile.publicKey.length >= 132);
          if (!cancelled) setKeyPublished(hasKey);
        } catch (e) {
          console.debug('Profile fetch skipped:', e.message);
        }
      } else {
        if (!cancelled) setKeyPublished(false);
      }
    }
    fetchAccountState();
    return () => { cancelled = true; };
  }, [account, role, chainId]);

  async function handlePublishMyKey() {
    setPublishingKey(true);
    try {
      const provider = getBrowserProvider();
      const signer = getSigner() || (provider ? await provider.getSigner() : null);
      if (!signer) throw new Error('MetaMask signer not available');
      const { publicKey } = await deriveKeypairFromWallet(signer);
      await publishKey(hexlify(publicKey));
      setKeyPublished(true);
      alert('Encryption key published on-chain!');
    } catch (e) {
      console.error('Publish key failed:', e);
      alert('Failed to publish key: ' + (e.message || e));
    } finally {
      setPublishingKey(false);
    }
  }

  function renderRoleBadge(r) {
    const labels = { admin: 'Admin', doctor: 'Doctor', patient: 'Patient', none: 'Unregistered' };
    const cls = r === 'admin' ? BADGE_VARIANTS.primary :
                r === 'doctor' ? BADGE_VARIANTS.secondary :
                r === 'patient' ? BADGE_VARIANTS.secondary : BADGE_VARIANTS.warning;
    return <span className={`badge ${cls} mono`}>{labels[r] || r}</span>;
  }

  return (
    <div className="max-w-5xl mx-auto p-4">
      <div className="card mb-4 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="text-xl font-bold">PatientChain</span>
            {account ? (
              <>
                <span className="mono text-sm" title={account}>
                  {account.substring(0, 6)}…{account.slice(-4)}
                </span>
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(account);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                  }}
                  className="btn btn-secondary text-xs mono px-2 py-1"
                  title="Copy address"
                >
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </>
            ) : (
              onConnect && (
                <button onClick={onConnect} className="btn btn-primary text-xs px-3 py-1">
                  Connect Wallet
                </button>
              )
            )}
          </div>

          <div className="flex items-center gap-2">
            <span className="text-sm text-gray-500">Chain:</span>
            {chainId !== null ? (
              <span className={`badge ${chainId === 31337 ? BADGE_VARIANTS.success : BADGE_VARIANTS.danger} mono`}>
                {chainId === 31337 ? 'Hardhat Local' : `Chain ${chainId}`}
              </span>
            ) : (
              <span className="text-sm text-gray-500">Unknown</span>
            )}

            {account && renderRoleBadge(role)}

            {account && (role === 'doctor' || role === 'patient') && (
              keyPublished ? (
                <span className={`badge ${BADGE_VARIANTS.success} mono`}>Key Published</span>
              ) : (
                <button
                  onClick={handlePublishMyKey}
                  disabled={publishingKey}
                  className="btn btn-primary text-xs px-2 py-1"
                  title="Derive and publish your P-256 encryption key"
                >
                  {publishingKey ? 'Publishing...' : 'Publish Key'}
                </button>
              )
            )}

            <span className="text-sm text-gray-500">Balance:</span>
            <span className="mono text-sm">{balance} ETH</span>

            {onTopUp && account && chainId === 31337 && (
              <button
                onClick={onTopUp}
                className="btn btn-danger text-xs px-2 py-1"
                title="Top up 100 ETH"
              >
                Top Up
              </button>
            )}
          </div>
        </div>
      </div>

      {children}
    </div>
  );
}