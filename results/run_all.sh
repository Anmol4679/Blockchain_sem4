#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

mkdir -p results/raw results/figures results/tables results/security results/paper/tables results/paper/figures

if [ -x "/c/Users/HP/AppData/Local/Python/bin/python.exe" ]; then
  PYTHON_BIN="/c/Users/HP/AppData/Local/Python/bin/python.exe"
elif command -v python3 >/dev/null 2>&1; then
  PYTHON_BIN="python3"
else
  PYTHON_BIN="python"
fi

echo "=== [1/13] Compiling Solidity contracts ==="
npx hardhat compile

echo "=== [2/13] Running Crypto Benchmark ==="
node --expose-gc bench/crypto_bench.mjs

echo "=== [3/13] Running Kubo IPFS Benchmark ==="
node bench/ipfs_bench.mjs

echo "=== [4/13] Running Resource Usage Benchmark ==="
node --expose-gc bench/resource_bench.mjs

echo "=== [5/13] Running Gas Benchmark ==="
npx hardhat run bench/gas_bench.js

echo "=== [6/13] Running Event-Indexed Gas Optimization Benchmark ==="
npx hardhat run bench/gas_optimization_bench.js

echo "=== [7/13] Running Storage Efficiency Benchmark ==="
npx hardhat run bench/storage_bench.js

echo "=== [8/13] Running Baseline Comparison Benchmark ==="
npx hardhat run bench/baseline_bench.js

echo "=== [9/13] Running Scalability Benchmark ==="
npx hardhat run bench/scalability_bench.js

echo "=== [10/13] Running Concurrency Benchmark ==="
node bench/concurrency_bench.mjs

echo "=== [11/13] Running End-to-End Latency Benchmark ==="
NODE_OPTIONS="--expose-gc" npx hardhat run bench/e2e_bench.js

echo "=== [12/13] Running Security, Unit Suites, & Slither ==="
npx hardhat test test/SecurityBench.test.js | tee results/security/security_bench_output.txt
npx hardhat test test/PatientChain.test.js | tee results/security/unit_suite_output.txt
{
  echo "=== SLITHER 0.11.6 CORE-FILTERED SCAN (--filter-paths \"node_modules|contracts/OnChainBaseline.sol|contracts/ReportRegistryEventIndexed.sol\") ==="
  "$PYTHON_BIN" -m slither . --hardhat-ignore-compile --filter-paths "node_modules|contracts/OnChainBaseline.sol|contracts/ReportRegistryEventIndexed.sol" 2>&1 || true
  echo ""
  echo "=== SLITHER 0.11.6 UNFILTERED SCAN (ALL 9 COMPILED CONTRACTS) ==="
  "$PYTHON_BIN" -m slither . --hardhat-ignore-compile 2>&1 || true
  echo ""
  echo "=== COMPILED CONTRACT SUMMARY ==="
  "$PYTHON_BIN" -m slither . --hardhat-ignore-compile --print contract-summary 2>&1 || true
} > results/security/slither_raw.txt

echo "=== [13/13] Generating All Figures/Tables & Paper-Ready Bundle ==="
"$PYTHON_BIN" bench/plot_and_tables.py

echo "=== Full evaluation suite completed successfully! ==="
