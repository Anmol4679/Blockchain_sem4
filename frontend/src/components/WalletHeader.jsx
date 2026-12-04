import React, { useEffect, useState } from 'react';
import { getSigner, getCurrentAccount, getCurrentChainId, getReadProvider, resolveRole, CONTRACT_ADDRESSES } from '../utils/web3';
import { formatEther } from 'ethers';
import '../index.css';

const BADGE_VARIANTS = {
  primary: 'bg-black text-white border-black',
  secondary: 'bg-gray-100 text-black border-gray-200',
  success: 'bg-green-50 text-green-700 border-green-200',
  danger: 'bg-red-50 text-red-700 border-red-200',
  warning: 'bg-yellow-50 text-yellow-700 border-yellow-200',
};

export function WalletHeader({ onTopUp }) {
  const [account, setAccount] = useState(null);
  const [chainId, setChainId] = useState(null);
  const [role, setRole] = useState('none');
  const [balance, setBalance] = useState('0');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    initWeb3();
  }, []);

  async function initWeb3() {
    try {
      const signer = await getSigner();
      const address = await signer.getAddress();
      setAccount(address);

      const network = await getReadProvider().getNetwork();
      setChainId(network.chainId);

      // Auto-fund on local chain
      await getSigner().getBalance(); // triggers maybeFundAccount

      // Resolve role
      const roleResult = await resolveRole(address);
      setRole(roleResult);

      // Get balance
      const bal = await getSigner().getBalance();
      setBalance(formatEther(bal));
    } catch (e) {
      console.debug('Web3 init incomplete:', e.message);
    } finally {
      setLoading(false);
    }
  }

  function formatRoleBadge(role) {
    const labels = { admin: 'Admin', doctor: 'Doctor', patient: 'Patient', none: 'Wallet' };
    const cls = role === 'admin' ? BADGE_VARIANTS.primary : 
                role === 'doctor' ? BADGE_VARIANTS.secondary :
                role === 'patient' ? BADGE_VARIANTS.secondary : BADGE_VARIANTS.warning;
    return `<span class="badge ${cls} mono">${labels[role]}</span>`;
  }

  if (loading) return <div className="text-sm text-gray-500">Initializing...</div>;

  return (
    <div className="card mb-4 p-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <span className="text-xl font-bold">PatientChain</span>
          {account && (
            <>
              <span className="mono truncate max-w-xs" title={account}>
                {account.substring(0, 6)}…{account.substring(-4)}
              </span>
              <button
                onClick={() => navigator.clipboard.writeText(account)}
                className="btn btn-secondary text-xs mono px-2 py-1"
                title="Copy address"
              >
                Copy
              </button>
            </>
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

          {role !== 'none' && formatRoleBadge(role)}

          <span className="text-sm text-gray-500">Balance:</span>
          <span className="mono">{balance} ETH</span>

          {onTopUp && chainId === 31337 && (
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
  );
}