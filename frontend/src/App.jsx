import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom';
import { WalletHeader } from './components/WalletHeader';
import { initializeWeb3, resolveRole, getAccessControlContract } from './utils/web3';
import { ReportGenerator } from './components/Doctor/ReportGenerator';
import { ReportList } from './components/Shared/ReportList';
import { AccessManager } from './components/Shared/AccessManager';
import { ReportVerifier } from './components/Public/ReportVerifier';
import { RoleManagement } from './components/Admin/RoleManagement';
import './index.css';

function App() {
  const [currentAccount, setCurrentAccount] = useState(null);
  const [currentRole, setCurrentRole] = useState('none');
  const [showVerifier, setShowVerifier] = useState(false);
  const [reportIdForVerify, setReportIdForVerify] = useState(null);

  // Initialize web3 and listen for account/role changes
  useEffect(() => {
    initializeWeb3(
      async (account) => {
        setCurrentAccount(account);
        if (account) {
          const role = await resolveRole(account);
          setCurrentRole(role);
        } else {
          setCurrentRole('none');
        }
      },
      async (chainId) => {
        // Network changed - show banner but don't reload
        console.log('Network changed to:', chainId);
      },
      async () => {
        // Disconnected
        setCurrentAccount(null);
        setCurrentRole('none');
      }
    );
  }, []);

  // Route based on role
  const [PageComponent, setPageComponent] = useState(null);

  useEffect(() => {
    if (currentRole === 'admin') {
      setPageComponent(<RoleManagement />);
    } else if (currentRole === 'doctor') {
      setPageComponent(<ReportGenerator />);
    } else if (currentRole === 'patient') {
      setPageComponent(<ReportList />);
    } else {
      // Unknown or no wallet - show verifier or connect prompt
      setPageComponent(showVerifier ? <ReportVerifier /> : null);
    }
  }, [currentRole, showVerifier]);

  return (
    <div className="bg-white text-black min-h-screen">
      <WalletHeader onTopUp={async () => {
        // Top up the current account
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
      }}>
        {PageComponent}
      </WalletHeader>
    </div>
  );
}

// Initialize on mount
useEffect(() => {
  const root = createRoot(document.getElementById('root'));
  root.render(<App />);
}, []);

export default App;