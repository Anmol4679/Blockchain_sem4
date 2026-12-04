const hre = require("hardhat");

async function main() {
  const { chainId, getBalance, getCode } = hre.ethers;
  const { provider } = hre.ethers;

  console.log("=== PatientChain Diagnostics ===\n");

  // 1. Chain info
  const network = await provider.getNetwork();
  console.log(`Chain ID: ${network.chainId} (expected: 31337)`);
  console.log(`Network: ${network.name}`);

  // 2. Balance of accounts
  const [admin, doctor, patient, unauthorized] = await hre.ethers.getSigners();
  console.log("\n--- Account Balances ---");
  console.log(`Admin:    ${await getBalance(admin.address)} ETH`);
  console.log(`Doctor:   ${await getBalance(doctor.address)} ETH`);
  console.log(`Patient:  ${await getBalance(patient.address)} ETH`);
  console.log(`Unauth:   ${await getBalance(unauthorized.address)} ETH`);

  // 3. Contract code presence
  const accessControl = await hre.ethers.getContractAt("PatientChainAccessControl", await hre.__deploymentAddr.accessControlAddress);
  const reportRegistry = await hre.ethers.getContractAt("ReportRegistry", await hre.__deploymentAddr.reportRegistryAddress);
  console.log("\n--- Contract Code Presence ---");
  console.log(`PatientChainAccessControl: ${await getCode(accessControl.getAddress()) === '0x' ? 'NOT DEPLOYED' : 'DEPLOYED'}`);
  console.log(`ReportRegistry: ${await getCode(reportRegistry.getAddress()) === '0x' ? 'NOT DEPLOYED' : 'DEPLOYED'}`);

  // 3. Roles
  console.log("\n--- Role Checks ---");
  console.log(`Admin is admin: ${await accessControl.hasRole(await accessControl.DEFAULT_ADMIN_ROLE(), admin.address)}`);
  console.log(`Doctor has DOCTOR_ROLE: ${await accessControl.hasRole(await accessControl.DOCTOR_ROLE(), doctor.address)}`);
  console.log(`Patient has PATIENT_ROLE: ${await accessControl.hasRole(await accessControl.PATIENT_ROLE(), patient.address)}`);
  console.log(`Unauth has DOCTOR_ROLE: ${await accessControl.hasRole(await accessControl.DOCTOR_ROLE(), unauthorized.address)}`);

  // 4. User profiles
  console.log("\n--- User Profiles ---");
  console.log(`Doctor profile: ${JSON.stringify(await accessControl.getUser(doctor.address))}`);
  console.log(`Patient profile: ${JSON.stringify(await accessControl.getUser(patient.address))}`);

  // 5. Network banner check
  console.log("\n--- Network Status ---");
  console.log(network.chainId === 31337 ? "✓ Correct network (Hardhat Localhost)" : "✗ Wrong network!");

  console.log("\n=== End of Diagnostics ===");
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });