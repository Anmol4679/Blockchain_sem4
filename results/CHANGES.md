# Repository Changes for Benchmarking

No existing smart contracts (`contracts/PatientChainAccessControl.sol`, `contracts/ReportRegistry.sol`), frontend application modules (`frontend/src/**`), or existing deployment/test scripts were modified for benchmarking.

## Additions Made for Evaluation

1. **`contracts/OnChainBaseline.sol`** *(Benchmark-only contract)*
   - Isolated naive baseline contract storing `bytes encryptedPayload` directly in EVM storage to compare gas and latency against `ReportRegistry`'s hybrid off-chain design.
2. **`contracts/ReportRegistryEventIndexed.sol`** *(Evaluation-only gas-optimization variant)*
   - Isolated evaluation contract that retains `ReportRegistry`'s access-control, wrapped-key, and hash-uniqueness semantics while replacing the three on-chain index arrays (`_reportsByPatient`, `_reportsByDoctor`, `_reportsSharedWith`) with the indexed event `PatientReportIndexed(address indexed patient, bytes32 indexed reportId, address indexed doctor)` for off-chain `eth_getLogs` retrieval.
3. **`bench/`** *(Reproducible benchmark and plotting suite)*
   - `bench/_utils.mjs` — Shared CSV writer and descriptive statistics helpers
   - `bench/crypto_bench.mjs` — Crypto timings & throughput using `frontend/src/utils/crypto.js`
   - `bench/ipfs_bench.mjs` — Local Kubo `0.43.1` `/api/v0/add` & `/api/v0/cat` benchmark with byte verification
   - `bench/gas_bench.js` — Deployment, per-function (first-write & steady-state `createReport`), and input-size scaling gas benchmarks
   - `bench/gas_optimization_bench.js` — Head-to-head gas comparison between `ReportRegistry` and `ReportRegistryEventIndexed`
   - `bench/e2e_bench.js` — Staged upload/retrieval latency benchmark (Crypto + Kubo IPFS + Hardhat EVM)
   - `bench/resource_bench.mjs` — Peak RSS memory & CPU during 50 MB encryption/decryption
   - `bench/storage_bench.js` — On-chain storage footprint & reduction calculations
   - `bench/baseline_bench.js` — Hybrid vs on-chain baseline comparison
   - `bench/scalability_bench.js` — Scalability across `N=10..500` patient reports & `K=1..100` authorized grantees
   - `bench/concurrency_bench.mjs` — Concurrent Hardhat JSON-RPC writes & reads (`10, 50, 100`)
   - `bench/plot_and_tables.py` — IEEE figure (`fig1`–`fig8`, 300 DPI PNG + PDF), CSV/LaTeX table (`T1`–`T10`), and paper-ready subset (`results/paper/` `6` tables + `5` figures) generator
4. **`test/SecurityBench.test.js`** *(Automated security verification suite)*
   - Exercises access control, revocation, AES-GCM tamper rejection, SHA-256 mismatch, duplicate/replay behavior, and ECIES wrong-key unwrapping.
5. **`results/`** *(Compiled outputs)*
   - `results/raw/` (`19` CSVs), `results/figures/` (`fig1`–`fig8`), `results/tables/` (`T1`–`T10`), `results/paper/` (consolidated IEEE paper selection: `6` tables, `5` figures, `VERIFIED_REFERENCES.md`, `PAPER_SUMMARY.md`), `results/security/`, `results/ARCHITECTURE_SUMMARY.md`, `results/environment.md`, `results/CHANGES.md`, `results/RESULTS_REPORT.md`, `results/security_tests.md`, `results/run_all.sh`.
