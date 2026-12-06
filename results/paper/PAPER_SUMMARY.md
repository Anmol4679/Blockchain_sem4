# IEEE Paper Figure & Table Selection Summary

This folder (`results/paper/`) packages the recommended **6 tables** and **5 figures** for a 6–8 page IEEE conference manuscript, generated deterministically by `bench/plot_and_tables.py` from `results/run_all.sh`.

## Selected Paper Elements

### Tables (`results/paper/tables/`, `.csv` + `.tex`)
1. **`P1_experimental_setup`** (`T1`): Hardware, OS, Node.js, Hardhat `2.30.0`, Solidity `0.8.20` (`viaIR`), libraries, Kubo `0.43.1`, and Slither `0.11.6`.
2. **`P2_gas_main_and_opt`** (trimmed `T2` + event-indexed optimization): Main deployment and workflow operations (`onboardDoctor`, `onboardPatient`, `publishKey`, `createReport` first & steady, `grantAccess`, `revokeAccess`, `revokeReport`, `deactivateUser`), paired with the before/after event-indexed array-removal optimization (`ReportRegistryEventIndexed.sol`).
3. **`P3_crypto_ipfs_merged`** (`T3` + `T4` merged): Key derivation (`1.030 ms`), ECIES wrap (`4.650 ms`), ECIES unwrap (`3.773 ms`), and `SHA-256`, `AES-256-GCM`, `Kubo add`, `Kubo cat` across **1, 10, and 50 MB**.
4. **`P4_scalability`** (`T6`): Gas and read latency scaling across `N = 10..500` patient reports (paginated vs. unbounded read) and `K = 1..100` authorized grantees.
5. **`P5_security_and_threat_model`** (`T8` + Threat Model): Unified matrix pairing threats (`Confidentiality`, `Ciphertext Tamper`, `Plaintext Alteration`, `Unauthorized Access`, `Revocation`, `RBAC`, `Replay/Duplicates`, `Re-Entrancy`, `Slither 0.11.6`, `Key Membership Gap`) with observed `SEC-1`–`SEC-8` and `SLITHER-1` results.
6. **`P6_related_work_comparison`** (Rebuilt `T10`): Feature and empirical comparison against **8 primary-read papers** (`Azaria et al. 2016`, `Nguyen et al. 2019`, `Shahnaz et al. 2019`, `Sun et al. 2020`, `Siam et al. 2025`, `Romel et al. 2025`, `Prasad & Rao 2026`, `Rao & Selvan 2026`); DOIs in [VERIFIED_REFERENCES.md](VERIFIED_REFERENCES.md).

### Figures (`results/paper/figures/`, 300 DPI PNG + vector PDF)
1. **`figP1_architecture_and_sequences`**: System architecture (`Browser Client`, `Crypto Engine`, `Off-Chain Storage`, `PatientChainAccessControl`, `ReportRegistry`) paired with the upload, access-grant, retrieval, and revocation protocol sequence from `ARCHITECTURE_SUMMARY.md`.
2. **`figP2_crypto_and_ipfs_two_panel`**: Combined two-panel plot of `fig1` (`(a)` Crypto time vs. payload size) and `fig2` (`(b)` Local Kubo IPFS add/cat latency vs. payload size).
3. **`figP3_e2e_latency_stacked`** (`fig5`): End-to-end Upload and Retrieval stacked stage breakdown (`0.1`–`50 MB`).
4. **`figP4_scalability`** (`fig6`): Report volume (`N = 10..500`) and grantee count (`K = 1..100`) gas scaling.
5. **`figP5_hybrid_vs_baseline`** (`fig8`): Hybrid `ReportRegistry` vs. naive `OnChainBaseline` gas and latency (`1–64 KB`), showing the baseline exceeding the block gas limit at `>= 24 KB`.

---

## Concise Prose Summaries for Remaining Repo Metrics

Use these 1–2 sentence summaries in the text (pointing readers to `results/` in the public repository reproduced by `bash results/run_all.sh`):

- **Concurrency (`T7`, `fig7`):** Under simultaneous Hardhat JSON-RPC load (`N = 10, 50, 100` concurrent wallets), `createReport` writes achieved `100.0%` completion at `95.28–151.07 TPS` (`mean = 102.58–643.45 ms`), while concurrent `verifyReport` reads scaled to `1,075.81 RPS` at `N = 50` and `1,061.34 RPS` at `N = 100`.
- **Resource Usage (`resource_usage_raw.csv`):** Processing `50 MB` SHA-256 + AES-256-GCM encrypt + decrypt in Node.js v24 averaged `420.60 ms` wall time, `464.76 MB` mean RSS (`515.38 MB` max), `10.42 MB` mean V8 heap (`10.57 MB` max), and `122.23%` single-core-normalized CPU.
- **String Length Scaling (`fig4`, `gas_vs_input_size_raw.csv`):** Varying string inputs from `32 B` to `1,024 B` increases `onboardDoctor(name)` gas linearly from `171,776` to `883,920` gas and `createReport(title)` from `741,774` to `1,437,094` gas.
- **On-Chain Storage Reduction (`T9`):** Anchoring `624 B` of logical on-chain state (`204 B` struct + `250 B` wrapped keys + `170 B` index entries) reduces on-chain bytes by `99.4049%` (`0.1 MB`) to `99.9988%` (`50 MB`) relative to raw payload size (`estimated` full on-chain gas `68.0M`–`33.6B`).
- **Event-Indexed Gas Optimization (`gas_optimization_summary.csv`):** Removing the three on-chain enumeration arrays (`_reportsByPatient`, `_reportsByDoctor`, `_reportsSharedWith`) in `ReportRegistryEventIndexed.sol` in favor of indexed `PatientReportIndexed` events cuts `createReport (first)` by `17.52%` (`753,575` → `621,523` gas), `createReport (steady)` by `11.50%` (`702,267` → `621,523` gas), `grantAccess` by `18.52%` (`241,193` → `196,524` gas), `revokeAccess` by `13.57%` (`69,561` → `60,120` gas), and Registry deployment by `14.27%` (`1,609,883` → `1,380,118` gas), trading direct Solidity view pagination for off-chain `eth_getLogs` queries.
