#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

mkdir -p results/raw results/figures results/tables results/security

if [ -x "/c/Users/HP/AppData/Local/Python/bin/python.exe" ]; then
  PYTHON_BIN="/c/Users/HP/AppData/Local/Python/bin/python.exe"
elif command -v python3 >/dev/null 2>&1; then
  PYTHON_BIN="python3"
else
  PYTHON_BIN="python"
fi

echo "=== [1/12] Compiling Solidity contracts ==="
npx hardhat compile

echo "=== [2/12] Running Crypto Benchmark ==="
node --expose-gc bench/crypto_bench.mjs

echo "=== [3/12] Running Kubo IPFS Benchmark ==="
node bench/ipfs_bench.mjs

echo "=== [4/12] Running Resource Usage Benchmark ==="
node --expose-gc bench/resource_bench.mjs

echo "=== [5/12] Running Gas Benchmark ==="
npx hardhat run bench/gas_bench.js

echo "=== [6/12] Running Storage Efficiency Benchmark ==="
npx hardhat run bench/storage_bench.js

echo "=== [7/12] Running Baseline Comparison Benchmark ==="
npx hardhat run bench/baseline_bench.js

echo "=== [8/12] Running Scalability Benchmark ==="
npx hardhat run bench/scalability_bench.js

echo "=== [9/12] Running Concurrency Benchmark ==="
node bench/concurrency_bench.mjs

echo "=== [10/12] Running End-to-End Latency Benchmark ==="
NODE_OPTIONS="--expose-gc" npx hardhat run bench/e2e_bench.js

echo "=== [11/12] Running Security, Unit Suites, & Slither ==="
npx hardhat test test/SecurityBench.test.js | tee results/security/security_bench_output.txt
npx hardhat test test/PatientChain.test.js | tee results/security/unit_suite_output.txt
"$PYTHON_BIN" -m slither . --filter-paths "node_modules|contracts/OnChainBaseline.sol" > results/security/slither_raw.txt 2>&1 || true

echo "=== [12/12] Generating Figures (fig1-fig8) & LaTeX Tables (T1-T10) ==="
"$PYTHON_BIN" bench/plot_and_tables.py

echo "=== Full evaluation suite completed successfully! ==="
