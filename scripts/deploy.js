const hre = require("hardhat");
const fs = require("fs");
const path = require("path");

async function main() {
  const [deployer] = await hre.ethers.getSigners();
  console.log(`Deploying contracts with account: ${deployer.address}`);
  console.log(`Account balance: ${hre.ethers.formatEther(await deployer.provider.getBalance(deployer.address))} ETH`);

  // 1. Deploy PatientChainAccessControl
  console.log('\n1. Deploying PatientChainAccessControl...');
  const AccessControlFactory = await hre.ethers.getContractFactory("PatientChainAccessControl");
  const accessControl = await AccessControlFactory.deploy(deployer.address);
  await accessControl.waitForDeployment();
  const accessControlAddress = await accessControl.getAddress();
  console.log(`   PatientChainAccessControl deployed to: ${accessControlAddress}`);

  // 2. Deploy ReportRegistry
  console.log('\n2. Deploying ReportRegistry...');
  const ReportRegistryFactory = await hre.ethers.getContractFactory("ReportRegistry");
  const reportRegistry = await ReportRegistryFactory.deploy(accessControlAddress);
  await reportRegistry.waitForDeployment();
  const reportRegistryAddress = await reportRegistry.getAddress();
  console.log(`   ReportRegistry deployed to: ${reportRegistryAddress}`);

  // 3. Export deployment artifacts for frontend consumption
  const frontendContractsDir = path.join(__dirname, "..", "frontend", "src", "utils");
  if (fs.existsSync(frontendContractsDir)) {
    const deploymentConfig = {
      network: hre.network.name,
      chainId: (await hre.ethers.provider.getNetwork()).chainId.toString(),
      accessControlAddress: accessControlAddress,
      reportRegistryAddress: reportRegistryAddress,
    };

    fs.writeFileSync(
      path.join(frontendContractsDir, "deployedAddresses.json"),
      JSON.stringify(deploymentConfig, null, 2)
    );
    console.log(`\nDeployment addresses saved to frontend/src/utils/deployedAddresses.json`);
  }

  // 4. Also copy ABIs for frontend
  const accessControlArtifact = await hre.artifacts.readArtifact("PatientChainAccessControl");
  const reportRegistryArtifact = await hre.artifacts.readArtifact("ReportRegistry");

  fs.writeFileSync(
    path.join(frontendContractsDir, "accessControlABI.json"),
    JSON.stringify(accessControlArtifact.abi, null, 2)
  );
  fs.writeFileSync(
    path.join(frontendContractsDir, "reportRegistryABI.json"),
    JSON.stringify(reportRegistryArtifact.abi, null, 2)
  );
  console.log(`ABIs saved to frontend/src/utils/`);

  console.log('\n✅ Deployment complete!');
  console.log('\nNext steps:');
  console.log('  1. Run: npm run seed (to onboard demo doctor + patient)');
  console.log('  2. Run: npm run dev:web (to start frontend)');
  console.log('  3. Connect MetaMask to Hardhat Localhost (chainId 31337)');
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });