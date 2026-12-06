# Security Test, Static Analysis, & Threat Model Report

See [../security_tests.md](../security_tests.md), [static_review.md](static_review.md), [slither_raw.txt](slither_raw.txt), [security_bench_output.txt](security_bench_output.txt), and [unit_suite_output.txt](unit_suite_output.txt).

- `test/SecurityBench.test.js`: **7 passing (1s)** (`SEC-1`–`SEC-7`)
- `test/PatientChain.test.js`: **64 passing (2s)**
- `Slither 0.11.6`: **9 compiled contracts** (`PatientChainAccessControl`, `ReportRegistry`, `OnChainBaseline`, `ReportRegistryEventIndexed`, and 5 OpenZeppelin 5.6.1 contracts `AccessControl`/`IAccessControl`/`Context`/`ERC165`/`IERC165`), `102` detectors: **0 High/Medium/Low** findings (`2` Informational on filtered core contracts; `8` Informational unfiltered) (`slither_raw.txt`)
- Manual Review (`SEC-8`) & Threat Model: [static_review.md](static_review.md) & [../security_tests.md](../security_tests.md)
