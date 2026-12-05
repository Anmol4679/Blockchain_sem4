# Experimental Environment Record

All values below were captured directly via terminal commands on the test machine (`2026-12-06`).

## Hardware & Operating System

| Component | Observed Value |
|---|---|
| **OS** | `Windows_NT 10.0.26300 x64` (`Windows 11 Pro`) |
| **CPU Model** | `11th Gen Intel(R) Core(TM) i7-1185G7 @ 3.00GHz` |
| **Logical Cores** | `8` |
| **Total System RAM** | `15.69 GiB` |

## Runtime, Compiler, Storage, & Analysis Versions

| Tool / Component | Version / Setting |
|---|---|
| **Node.js** | `v24.20.0` |
| **npm** | `11.19.0` |
| **Python** | `3.14.7` (`C:\Users\HP\AppData\Local\Python\bin\python.exe`) |
| **GNU Bash** | `5.3.15(2)-release` (`x86_64-pc-cygwin`, Git for Windows) |
| **Hardhat** | `2.30.0` (Local EVM & JSON-RPC, Chain ID `31337`) |
| **Solidity Compiler (`solc`)** | `0.8.20` (`0.8.20+commit.a1b79de6`) |
| **Solidity Optimizer** | `enabled: true`, `runs: 200`, `viaIR: true` |
| **Kubo IPFS (`ipfs`)** | `0.43.1` (`0.43.1-acc53c093`, local daemon at `http://127.0.0.1:5001`, `--offline` profile) |
| **Slither Static Analyzer** | `0.11.6` (`102` detectors) |

## Libraries & Dependencies (Exact Resolved Versions)

### Smart Contract & Benchmark Libraries
- `ethers`: `6.17.0`
- `@openzeppelin/contracts`: `5.6.1`
- `@nomicfoundation/hardhat-toolbox`: `5.0.0`
- `@noble/curves`: `1.9.7`
- `@noble/hashes`: `1.8.0`
- `chai`: `4.5.0`

### Frontend Libraries
- `react`: `18.3.1`
- `vite`: `5.4.21`
- `pdf-lib`: `1.17.1`
- `vitest`: `1.6.1`

### Python Plotting & Analysis Libraries
- `matplotlib`: `3.11.2`
- `numpy`: `2.5.3`
