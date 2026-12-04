import React, { useEffect, useState } from 'react';
import { WalletHeader } from './components/WalletHeader';
import { initializeWeb3, resolveRole, getCurrentChainId, getBrowserProvider } from './utils/web3';
import { ReportGenerator } from './components/Doctor/ReportGenerator';
import { ReportList } from './components/Shared/ReportList';
import { ReportVerifier } from './components/Public/ReportVerifier';
import { RoleManagement } from './components/Admin/RoleManagement';
import './index.css';

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  componentDidCatch(error, info) {
    console.error('UI render error:', error, info);
  }
  render() {
    if (this.state.error) {
      return (
        <div className="card p-4 border-red-300 bg-red-50 text-red-800">
          <h3 className="font-bold mb-1">Something went wrong</h3>
          <p className="text-sm mono">{this.state.error.message}</p>
        </div>
      );
    }
    return this.props.children;
  }
}

function App() {
  const [currentAccount, setCurrentAccount] = useState(null);
  const [currentRole, setCurrentRole] = useState('none');
  const [currentChainId, setCurrentChainId] = useState(null);
  const [initError, setInitError] = useState(null);

  // Initialize web3 and listen for account/role changes
  useEffect(() => {
    initializeWeb3(
      async (account) => {
        setCurrentAccount(account);
        setCurrentChainId(getCurrentChainId());
        if (account) {
          const role = await resolveRole(account);
          setCurrentRole(role);
        } else {
          setCurrentRole('none');
        }
      },
      async (chainId) => {
        setCurrentChainId(chainId);
      },
      async () => {
        setCurrentAccount(null);
        setCurrentRole('none');
        setCurrentChainId(null);
      }
    ).catch((err) => {
      console.error('Web3 initialization error:', err);
      setInitError(err.message);
    });
  }, []);

  const handleConnect = async () => {
    try {
      const provider = getBrowserProvider() || window.ethereum;
      if (!provider) {
        alert('MetaMask not detected. Please install MetaMask.');
        return;
      }
      const accounts = window.ethereum
        ? await window.ethereum.request({ method: 'eth_requestAccounts' })
        : await provider.send('eth_requestAccounts', []);
      if (accounts?.length > 0) {
        setCurrentAccount(accounts[0]);
        setCurrentChainId(getCurrentChainId());
        const role = await resolveRole(accounts[0]);
        setCurrentRole(role);
      }
    } catch (e) {
      console.error('Wallet connection failed:', e);
    }
  };

  let pageContent;
  if (currentRole === 'admin') {
    pageContent = <RoleManagement />;
  } else if (currentRole === 'doctor') {
    pageContent = <ReportGenerator />;
  } else if (currentRole === 'patient') {
    pageContent = <ReportList />;
  } else {
    pageContent = (
      <div className="space-y-4">
        <div className="card p-4">
          <h2 className="text-lg font-medium mb-2">
            {currentAccount ? 'Wallet Not Onboarded' : 'Connect Wallet'}
          </h2>
          {initError && (
            <p className="text-sm text-red-600 mb-2">{initError}</p>
          )}
          {currentAccount ? (
            <p className="text-sm text-gray-600">
              Connected as <span className="mono">{currentAccount}</span>, which does not have an Admin, Doctor, or Patient role on-chain. Switch to an onboarded account in MetaMask, or use the public verifier below.
            </p>
          ) : (
            <div className="flex items-center justify-between gap-4">
              <p className="text-sm text-gray-600">
                Connect your MetaMask wallet (Hardhat Localhost, chainId 31337) to access Admin, Doctor, or Patient dashboards, or verify a report below without a wallet.
              </p>
              <button onClick={handleConnect} className="btn btn-primary text-sm px-4 py-2 shrink-0">
                Connect MetaMask
              </button>
            </div>
          )}
        </div>
        <ReportVerifier />
      </div>
    );
  }

  return (
    <div className="bg-white text-black min-h-screen">
      <WalletHeader
        account={currentAccount}
        role={currentRole}
        chainId={currentChainId}
        onConnect={handleConnect}
        onTopUp={async () => {
          const provider = window.ethereum;
          if (provider && currentAccount) {
            try {
              await provider.request({
                method: 'hardhat_setBalance',
                params: [currentAccount, '0x' + (100 * 1e18).toString(16)],
              });
            } catch (e) {
              console.error('Top-up failed:', e);
            }
          }
        }}
      >
        <ErrorBoundary>{pageContent}</ErrorBoundary>
      </WalletHeader>
    </div>
  );
}

export default App;