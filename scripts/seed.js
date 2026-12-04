const hre = require("hardhat");

async function main() {
  const [deployer, doctor, patient] = await hre.ethers.getSigners();

  console.log(`Seeding with:`);
  console.log(`  Admin:   ${deployer.address}`);
  console.log(`  Doctor:  ${doctor.address}`);
  console.log(`  Patient: ${patient.address}`);

  // Read deployed addresses
  const deployedPath = require("path").join(__dirname, "..", "frontend", "src", "utils", "deployedAddresses.json");
  const deployed = JSON.parse(require("fs").readFileSync(deployedPath, "utf8"));

  const accessControl = await hre.ethers.getContractAt("PatientChainAccessControl", deployed.accessControlAddress);
  const reportRegistry = await hre.ethers.getContractAt("ReportRegistry", deployed.reportRegistryAddress);

  // Onboard doctor
  console.log('\n1. Onboarding doctor...');
  const tx1 = await accessControl.connect(deployer).onboardDoctor(doctor.address, "Dr. Alice Smith");
  await tx1.wait();
  console.log(`   Doctor onboarded: ${doctor.address}`);

  // Onboard patient
  console.log('\n2. Onboarding patient...');
  const tx2 = await accessControl.connect(deployer).onboardPatient(patient.address, "Patient Carol White");
  await tx2.wait();
  console.log(`   Patient onboarded: ${patient.address}`);

  // Note: Keys are NOT published here - they must be published by each user
  // via MetaMask signing in the frontend (self-service publishKey)

  console.log('\n✅ Seed complete!');
  console.log('\nNext steps for demo:');
  console.log('  1. Connect MetaMask as the doctor account');
  console.log('  2. Click "Publish Key" in dashboard');
  console.log('  3. Switch to patient account, click "Publish Key"');
  console.log('  4. Switch back to doctor, generate a report for the patient');
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });