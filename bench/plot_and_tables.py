import csv
import os
from collections import defaultdict
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

RAW_DIR = os.path.join("results", "raw")
FIG_DIR = os.path.join("results", "figures")
TBL_DIR = os.path.join("results", "tables")

os.makedirs(FIG_DIR, exist_ok=True)
os.makedirs(TBL_DIR, exist_ok=True)

COLORS = {
    "navy": "#1B365D",
    "teal": "#008080",
    "amber": "#D97706",
    "crimson": "#B91C1C",
    "slate": "#475569",
    "purple": "#6D28D9",
    "olive": "#4D7C0F",
}

plt.rcParams.update({
    "font.family": "sans-serif",
    "font.size": 9,
    "axes.labelsize": 10,
    "xtick.labelsize": 8.5,
    "ytick.labelsize": 8.5,
    "legend.fontsize": 8.5,
    "axes.grid": True,
    "grid.alpha": 0.3,
    "grid.linestyle": "--",
    "axes.spines.top": False,
    "axes.spines.right": False,
})


def read_csv(filename):
    path = os.path.join(RAW_DIR, filename)
    with open(path, "r", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def write_csv_and_tex(stem, headers, rows, caption, label):
    csv_path = os.path.join(TBL_DIR, f"{stem}.csv")
    tex_path = os.path.join(TBL_DIR, f"{stem}.tex")

    with open(csv_path, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(headers)
        for r in rows:
            w.writerow(r)

    def tex_esc(s):
        s = str(s)
        for ch, rep in [
            ("\\", "\\textbackslash{}"),
            ("_", "\\_"),
            ("%", "\\%"),
            ("&", "\\&"),
            ("#", "\\#"),
            ("$", "\\$"),
        ]:
            s = s.replace(ch, rep)
        return s

    col_spec = "l" + "r" * (len(headers) - 1) if len(headers) > 1 else "l"
    lines = [
        "\\begin{table}[htbp]",
        "\\centering",
        f"\\caption{{{tex_esc(caption)}}}",
        f"\\label{{{label}}}",
        f"\\begin{{tabular}}{{{col_spec}}}",
        "\\hline",
        " & ".join(f"\\textbf{{{tex_esc(h)}}}" for h in headers) + " \\\\",
        "\\hline",
    ]
    for r in rows:
        lines.append(" & ".join(tex_esc(c) for c in r) + " \\\\")
    lines.extend([
        "\\hline",
        "\\end{tabular}",
        "\\end{table}",
    ])
    with open(tex_path, "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")


def save_fig(fig, stem):
    fig.tight_layout()
    fig.savefig(os.path.join(FIG_DIR, f"{stem}.png"), dpi=300, bbox_inches="tight")
    fig.savefig(os.path.join(FIG_DIR, f"{stem}.pdf"), bbox_inches="tight")
    plt.close(fig)


def stats(vals):
    arr = np.array(vals, dtype=float)
    return {
        "runs": len(arr),
        "mean": float(np.mean(arr)),
        "std": float(np.std(arr, ddof=1)) if len(arr) > 1 else 0.0,
        "median": float(np.median(arr)),
        "p95": float(np.percentile(arr, 95)),
    }


def main():
    sizes = [0.1, 1.0, 5.0, 10.0, 50.0]

    # =========================================================================
    # T1: Experimental Setup
    # =========================================================================
    ipfs_sum = read_csv("ipfs_bench_summary.csv")
    kubo_ver = ipfs_sum[0].get("kubo_version", "0.43.1") if ipfs_sum else "0.43.1"
    t1_rows = [
        ["OS", "Windows 11 Pro (10.0.26300 x64)"],
        ["CPU", "11th Gen Intel Core i7-1185G7 @ 3.00GHz (8 logical cores)"],
        ["RAM", "15.69 GiB"],
        ["Node.js / npm", "v24.20.0 / 11.19.0"],
        ["Python / matplotlib", "3.14.7 / 3.11.2"],
        ["Blockchain EVM", "Hardhat 2.30.0 (Local EVM & JSON-RPC, Chain ID 31337)"],
        ["Solidity / Optimizer", "0.8.20+commit.a1b79de6 (enabled, runs=200, viaIR=true)"],
        ["Contract & Web3 Libs", "OpenZeppelin 5.6.1, ethers 6.17.0"],
        ["Crypto Libs", "@noble/curves 1.9.7, @noble/hashes 1.8.0, Web Crypto API"],
        ["IPFS Storage", f"Kubo {kubo_ver} (local daemon on 127.0.0.1:5001, offline profile)"],
        ["Static Analyzer", "Slither 0.11.6 (102 detectors)"],
    ]
    write_csv_and_tex(
        "T1_experimental_setup",
        ["Component", "Specification"],
        t1_rows,
        "Experimental Hardware and Software Setup",
        "tab:setup",
    )

    # =========================================================================
    # Fig 1 & T3: Crypto Timings
    # =========================================================================
    crypto_sum = read_csv("crypto_bench_summary.csv")
    t3_rows = []
    by_op = defaultdict(dict)
    for row in crypto_sum:
        op = row["operation"]
        sz = float(row["size_mb"])
        by_op[op][sz] = row
        t3_rows.append([
            op,
            "Key (32 B)" if sz == 0 else f"{sz:g} MB",
            row["runs"],
            f"{float(row['mean_ms']):.3f}",
            f"{float(row['std_ms']):.3f}",
            f"{float(row['median_ms']):.3f}",
            f"{float(row['p95_ms']):.3f}",
            row["mean_throughput_mb_s"] if row["mean_throughput_mb_s"] == "NA" else f"{float(row['mean_throughput_mb_s']):.2f}",
        ])
    write_csv_and_tex(
        "T3_crypto_timings",
        ["Operation", "Size", "Runs", "Mean (ms)", "Std (ms)", "Median (ms)", "p95 (ms)", "Throughput (MB/s)"],
        t3_rows,
        "Client-Side Cryptographic Operation Timings and Throughput (30 Runs after 3 Warm-Ups)",
        "tab:crypto",
    )

    fig, ax = plt.subplots(figsize=(6.4, 4.0))
    for op, label, color, marker in [
        ("sha256", "SHA-256 (@noble/hashes)", COLORS["crimson"], "o"),
        ("aes_gcm_encrypt", "AES-256-GCM Encrypt (Web Crypto)", COLORS["navy"], "s"),
        ("aes_gcm_decrypt", "AES-256-GCM Decrypt (Web Crypto)", COLORS["teal"], "^"),
    ]:
        means = [float(by_op[op][s]["mean_ms"]) for s in sizes]
        stds = [float(by_op[op][s]["std_ms"]) for s in sizes]
        ax.errorbar(sizes, means, yerr=stds, label=label, color=color, marker=marker, capsize=3, linewidth=1.8)
    ax.set_xscale("log")
    ax.set_xlabel("Payload Size (MB)")
    ax.set_ylabel("Execution Time (ms)")
    ax.set_xticks(sizes)
    ax.set_xticklabels(["0.1", "1", "5", "10", "50"])
    ax.minorticks_off()
    ax.legend(frameon=False, loc="upper left")
    save_fig(fig, "fig1_crypto_time_vs_size")

    # =========================================================================
    # Fig 2 & T4: IPFS Kubo Timings
    # =========================================================================
    t4_rows = []
    ipfs_by_op = defaultdict(dict)
    for row in ipfs_sum:
        sz = float(row["size_mb"])
        ipfs_by_op[row["operation"]][sz] = row
        t4_rows.append([
            row["operation"],
            f"{sz:g} MB",
            row["runs"],
            f"{float(row['mean_ms']):.3f}",
            f"{float(row['std_ms']):.3f}",
            f"{float(row['median_ms']):.3f}",
            f"{float(row['p95_ms']):.3f}",
            f"{float(row['mean_throughput_mb_s']):.2f}",
        ])
    write_csv_and_tex(
        "T4_ipfs_timings",
        ["Op", "Size", "Runs", "Mean (ms)", "Std (ms)", "Median (ms)", "p95 (ms)", "Throughput (MB/s)"],
        t4_rows,
        f"Local Kubo ({kubo_ver}) IPFS Add and Cat Latency (20 Runs, Fresh Random Bytes)",
        "tab:ipfs",
    )

    fig, ax = plt.subplots(figsize=(6.4, 4.0))
    for op, label, color, marker in [
        ("add", "IPFS add (/api/v0/add)", COLORS["navy"], "o"),
        ("cat", "IPFS cat (/api/v0/cat)", COLORS["teal"], "s"),
    ]:
        means = [float(ipfs_by_op[op][s]["mean_ms"]) for s in sizes]
        stds = [float(ipfs_by_op[op][s]["std_ms"]) for s in sizes]
        ax.errorbar(sizes, means, yerr=stds, label=label, color=color, marker=marker, capsize=3, linewidth=1.8)
    ax.set_xscale("log")
    ax.set_xlabel("Payload Size (MB)")
    ax.set_ylabel("Latency (ms)")
    ax.set_xticks(sizes)
    ax.set_xticklabels(["0.1", "1", "5", "10", "50"])
    ax.minorticks_off()
    ax.set_ylim(bottom=0)
    ax.legend(frameon=False, loc="upper left")
    save_fig(fig, "fig2_ipfs_time_vs_size")

    # =========================================================================
    # Fig 3, Fig 4, & T2: Gas Benchmarks
    # =========================================================================
    gas_dep = read_csv("gas_deployment_raw.csv")
    gas_fn = read_csv("gas_functions_raw.csv")
    gas_sz = read_csv("gas_vs_input_size_raw.csv")

    dep_grp = defaultdict(list)
    dep_meta = {}
    for r in gas_dep:
        dep_grp[r["contract"]].append(float(r["gas_used"]))
        dep_meta[r["contract"]] = r

    fn_grp = defaultdict(list)
    fn_contract = {}
    for r in gas_fn:
        key = r["function_name"]
        fn_grp[key].append(float(r["gas_used"]))
        fn_contract[key] = r["contract"]

    t2_rows = []
    for cname, vals in dep_grp.items():
        s = stats(vals)
        eth = s["mean"] * 20 * 1e-9
        usd = eth * 3000
        t2_rows.append([
            cname,
            "deploy (constructor)",
            f"{s['mean']:.0f}",
            f"{s['std']:.1f}",
            f"{eth:.6f}",
            f"{usd:.2f}",
            f"{dep_meta[cname]['runtime_bytecode_bytes']} B runtime",
        ])

    bar_labels = []
    bar_means = []
    bar_stds = []
    for fname, vals in fn_grp.items():
        s = stats(vals)
        eth = s["mean"] * 20 * 1e-9
        usd = eth * 3000
        t2_rows.append([
            fn_contract[fname],
            fname,
            f"{s['mean']:.0f}",
            f"{s['std']:.1f}",
            f"{eth:.6f}",
            f"{usd:.2f}",
            "3 runs",
        ])
        bar_labels.append(fname)
        bar_means.append(s["mean"])
        bar_stds.append(s["std"])

    write_csv_and_tex(
        "T2_gas_per_function",
        ["Contract", "Operation", "Mean Gas", "Std Gas", "Est. ETH (20 gwei)", "Est. USD ($3000/ETH)", "Notes"],
        t2_rows,
        "Smart Contract Deployment and Per-Function Gas Consumption (Assumed: 20 gwei, $3,000/ETH)",
        "tab:gas_fn",
    )

    order = np.argsort(bar_means)
    sorted_labels = [bar_labels[i] for i in order]
    sorted_means = [bar_means[i] / 1000.0 for i in order]
    sorted_stds = [bar_stds[i] / 1000.0 for i in order]

    fig, ax = plt.subplots(figsize=(6.8, 4.4))
    y_pos = np.arange(len(sorted_labels))
    ax.barh(y_pos, sorted_means, xerr=sorted_stds, color=COLORS["navy"], alpha=0.9, capsize=3)
    ax.set_yticks(y_pos)
    ax.set_yticklabels(sorted_labels)
    ax.set_xlabel("Gas Used (thousands)")
    for idx, val in enumerate(sorted_means):
        ax.text(val + 10, idx, f"{val:.1f}k", va="center", fontsize=8)
    ax.set_xlim(0, max(sorted_means) * 1.15)
    save_fig(fig, "fig3_gas_per_function")

    sz_grp = defaultdict(lambda: defaultdict(list))
    for r in gas_sz:
        sz_grp[r["function_name"]][int(r["input_length_bytes"])].append(float(r["gas_used"]))

    fig, ax = plt.subplots(figsize=(6.4, 4.0))
    lengths = sorted({int(r["input_length_bytes"]) for r in gas_sz})
    for fname, color, marker in [
        ("createReport(title)", COLORS["navy"], "o"),
        ("onboardDoctor(name)", COLORS["teal"], "s"),
    ]:
        means = [stats(sz_grp[fname][L])["mean"] / 1000.0 for L in lengths]
        stds = [stats(sz_grp[fname][L])["std"] / 1000.0 for L in lengths]
        ax.errorbar(lengths, means, yerr=stds, label=fname, color=color, marker=marker, capsize=3, linewidth=1.8)
    ax.set_xlabel("String Input Length (bytes)")
    ax.set_ylabel("Gas Used (thousands)")
    ax.set_xticks(lengths)
    ax.legend(frameon=False, loc="upper left")
    save_fig(fig, "fig4_gas_vs_input_length")

    # =========================================================================
    # Fig 5 & T5: End-to-End Staged Latency (Crypto + Real IPFS + Chain)
    # =========================================================================
    up_raw = read_csv("e2e_upload_raw.csv")
    ret_raw = read_csv("e2e_retrieval_raw.csv")

    up_by_sz = defaultdict(list)
    ret_by_sz = defaultdict(list)
    for r in up_raw:
        up_by_sz[float(r["size_mb"])].append(r)
    for r in ret_raw:
        ret_by_sz[float(r["size_mb"])].append(r)

    t5_rows = []
    up_stages = {k: [] for k in ["sha256_ms", "encrypt_aes_ms", "ecies_wrap_ms", "ipfs_add_ms", "onchain_tx_ms"]}
    ret_stages = {k: [] for k in ["perm_check_ms", "chain_read_ms", "ipfs_cat_ms", "ecies_unwrap_ms", "decrypt_aes_ms", "sha256_verify_ms"]}

    for sz in sizes:
        ur = up_by_sz[sz]
        rr = ret_by_sz[sz]
        u_tot = stats([float(x["total_measured_ms"]) for x in ur])
        r_tot = stats([float(x["total_measured_ms"]) for x in rr])

        u_s = {k: stats([float(x[k]) for x in ur])["mean"] for k in up_stages}
        r_s = {k: stats([float(x[k]) for x in rr])["mean"] for k in ret_stages}
        for k in up_stages:
            up_stages[k].append(u_s[k])
        for k in ret_stages:
            ret_stages[k].append(r_s[k])

        t5_rows.append([
            f"Upload ({sz:g} MB)",
            f"{u_s['sha256_ms']:.2f}",
            f"{u_s['encrypt_aes_ms']:.2f}",
            f"{u_s['ecies_wrap_ms']:.2f}",
            f"{u_s['ipfs_add_ms']:.2f}",
            f"{u_s['onchain_tx_ms']:.2f}",
            f"{u_tot['mean']:.2f}",
            f"{u_tot['p95']:.2f}",
        ])
        t5_rows.append([
            f"Retrieval ({sz:g} MB)",
            f"{r_s['sha256_verify_ms']:.2f}",
            f"{r_s['decrypt_aes_ms']:.2f}",
            f"{r_s['ecies_unwrap_ms']:.2f}",
            f"{r_s['ipfs_cat_ms']:.2f}",
            f"{(r_s['perm_check_ms'] + r_s['chain_read_ms']):.2f}",
            f"{r_tot['mean']:.2f}",
            f"{r_tot['p95']:.2f}",
        ])

    write_csv_and_tex(
        "T5_e2e_latency",
        ["Flow & Size", "SHA-256 (ms)", "AES-GCM (ms)", "ECIES (ms)", "IPFS Kubo (ms)", "Chain Op (ms)", "Mean Total (ms)", "p95 Total (ms)"],
        t5_rows,
        "End-to-End Staged Upload and Retrieval Latency Breakdown (30 Runs/Size; Client Crypto + Kubo IPFS + Hardhat EVM)",
        "tab:e2e",
    )

    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(9.6, 4.1), sharey=True)
    x = np.arange(len(sizes))
    w = 0.55

    b = np.zeros(len(sizes))
    for key, lbl, col in [
        ("sha256_ms", "SHA-256 Hash", COLORS["crimson"]),
        ("encrypt_aes_ms", "AES-256-GCM Encrypt", COLORS["navy"]),
        ("ecies_wrap_ms", "ECIES Key Wrap (x2)", COLORS["amber"]),
        ("ipfs_add_ms", "IPFS Add (Kubo)", COLORS["olive"]),
        ("onchain_tx_ms", "On-Chain createReport Tx", COLORS["teal"]),
    ]:
        vals = np.array(up_stages[key])
        ax1.bar(x, vals, w, bottom=b, label=lbl, color=col)
        b += vals
    ax1.set_xticks(x)
    ax1.set_xticklabels([f"{s:g}" for s in sizes])
    ax1.set_xlabel("Upload Payload Size (MB)")
    ax1.set_ylabel("Mean Latency (ms)")
    ax1.legend(frameon=False, loc="upper left", fontsize=7.5)

    b2 = np.zeros(len(sizes))
    for key, lbl, col in [
        ("sha256_verify_ms", "SHA-256 Verify", COLORS["crimson"]),
        ("decrypt_aes_ms", "AES-256-GCM Decrypt", COLORS["navy"]),
        ("ecies_unwrap_ms", "ECIES Key Unwrap", COLORS["amber"]),
        ("ipfs_cat_ms", "IPFS Cat (Kubo)", COLORS["olive"]),
        ("chain_read_ms", "Chain Read (getReportForCaller)", COLORS["teal"]),
        ("perm_check_ms", "Permission Check (getAccessList)", COLORS["purple"]),
    ]:
        vals = np.array(ret_stages[key])
        ax2.bar(x, vals, w, bottom=b2, label=lbl, color=col)
        b2 += vals
    ax2.set_xticks(x)
    ax2.set_xticklabels([f"{s:g}" for s in sizes])
    ax2.set_xlabel("Retrieval Payload Size (MB)")
    ax2.legend(frameon=False, loc="upper left", fontsize=7.5)

    save_fig(fig, "fig5_e2e_latency_stacked")

    # =========================================================================
    # Fig 6 & T6: Scalability with Data Volume
    # =========================================================================
    sc_rep = read_csv("scalability_reports_raw.csv")
    sc_doc = read_csv("scalability_doctors_raw.csv")

    t6_rows = []
    for r in sc_rep:
        t6_rows.append([
            "Patient Reports (N)",
            r["num_reports"],
            r["create_report_gas"],
            r["read_paginated_50_gas"],
            r["read_full_gas"],
            r["read_paginated_50_ms"],
        ])
    for r in sc_doc:
        t6_rows.append([
            "Authorized Grantees (K)",
            r["authorized_grantees_k"],
            r["grant_access_gas"],
            r["revoke_first_grantee_gas"],
            r["revoke_last_grantee_gas"],
            r["get_report_last_ms"],
        ])
    write_csv_and_tex(
        "T6_scalability",
        ["Dimension", "Count", "Write Gas (create/grant)", "Bounded Op Gas (pag50/revFirst)", "Linear Scan Gas (full/revLast)", "Read Latency (ms)"],
        t6_rows,
        "Contract Gas and Read Latency Scalability Across Report Volume (N) and Grantees (K)",
        "tab:scalability",
    )

    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(9.6, 3.8))
    ns = [int(r["num_reports"]) for r in sc_rep]
    ax1.plot(ns, [int(r["create_report_gas"]) / 1e3 for r in sc_rep], marker="o", color=COLORS["navy"], label="createReport Gas", linewidth=1.8)
    ax1.plot(ns, [int(r["read_paginated_50_gas"]) / 1e3 for r in sc_rep], marker="s", color=COLORS["teal"], label="Paginated Read (limit=50)", linewidth=1.8)
    ax1.plot(ns, [int(r["read_full_gas"]) / 1e3 for r in sc_rep], marker="^", color=COLORS["crimson"], label="Unbounded Read (limit=N)", linewidth=1.8)
    ax1.set_xlabel("Reports per Patient (N)")
    ax1.set_ylabel("Gas Used (thousands)")
    ax1.set_xticks(ns)
    ax1.set_ylim(0, max(int(r["read_full_gas"]) / 1e3 for r in sc_rep) * 1.15)
    ax1.legend(frameon=False, loc="upper left", fontsize=7.5)

    ks = [int(r["authorized_grantees_k"]) for r in sc_doc]
    ax2.plot(ks, [int(r["grant_access_gas"]) / 1e3 for r in sc_doc], marker="o", color=COLORS["navy"], label="grantAccess Gas", linewidth=1.8)
    ax2.plot(ks, [int(r["get_report_last_gas"]) / 1e3 for r in sc_doc], marker="^", color=COLORS["amber"], label="getReportForCaller (last K)", linewidth=1.8)
    ax2.plot(ks, [int(r["revoke_last_grantee_gas"]) / 1e3 for r in sc_doc], marker="D", color=COLORS["crimson"], label="revokeAccess (last K)", linewidth=1.8)
    ax2.plot(ks, [int(r["revoke_first_grantee_gas"]) / 1e3 for r in sc_doc], marker="s", color=COLORS["teal"], label="revokeAccess (first K)", linewidth=1.8)
    ax2.set_xlabel("Authorized Grantees per Report (K)")
    ax2.set_ylabel("Gas Used (thousands)")
    ax2.set_xticks(ks)
    ax2.legend(frameon=False, loc="upper left", fontsize=7.5)

    save_fig(fig, "fig6_scalability")

    # =========================================================================
    # Fig 7 & T7: Hardhat JSON-RPC Concurrency
    # =========================================================================
    conc_rows = read_csv("concurrency_bench_raw.csv")
    t7_rows = [
        [
            r["op_type"],
            r["concurrency"],
            r["success_count"],
            f"{float(r['success_rate_pct']):.1f}%",
            f"{float(r['total_wall_ms']):.2f}",
            f"{float(r['throughput_ops_s']):.2f}",
            f"{float(r['mean_latency_ms']):.2f}",
            f"{float(r['p95_latency_ms']):.2f}",
        ]
        for r in conc_rows
    ]
    write_csv_and_tex(
        "T7_concurrency",
        ["Workload", "Concurrency", "Success", "Rate", "Wall (ms)", "Throughput (ops/s)", "Mean (ms)", "p95 (ms)"],
        t7_rows,
        "Concurrent Hardhat JSON-RPC Transactions and Reads (10, 50, 100 Simultaneous Requests)",
        "tab:concurrency",
    )

    w_rows = [r for r in conc_rows if r["op_type"] == "write_createReport"]
    r_rows = [r for r in conc_rows if r["op_type"] == "read_verifyReport"]
    c_levels = [int(r["concurrency"]) for r in w_rows]

    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(9.4, 3.8))
    ax1.plot(c_levels, [float(r["mean_latency_ms"]) for r in w_rows], marker="o", color=COLORS["navy"], label="Write mean (createReport)", linewidth=1.8)
    ax1.plot(c_levels, [float(r["p95_latency_ms"]) for r in w_rows], marker="s", linestyle="--", color=COLORS["crimson"], label="Write p95 (createReport)", linewidth=1.6)
    ax1.plot(c_levels, [float(r["mean_latency_ms"]) for r in r_rows], marker="^", color=COLORS["teal"], label="Read mean (verifyReport)", linewidth=1.8)
    ax1.set_xlabel("Concurrent Requests (N)")
    ax1.set_ylabel("Latency (ms)")
    ax1.set_xticks(c_levels)
    ax1.legend(frameon=False, loc="upper left", fontsize=8)

    ax2.plot(c_levels, [float(r["throughput_ops_s"]) for r in w_rows], marker="o", color=COLORS["navy"], label="Write TPS (createReport)", linewidth=1.8)
    ax2.plot(c_levels, [float(r["throughput_ops_s"]) for r in r_rows], marker="^", color=COLORS["teal"], label="Read RPS (verifyReport)", linewidth=1.8)
    ax2.set_xlabel("Concurrent Requests (N)")
    ax2.set_ylabel("Throughput (ops/s)")
    ax2.set_xticks(c_levels)
    ax2.legend(frameon=False, loc="center right", fontsize=8)

    save_fig(fig, "fig7_concurrency")

    # =========================================================================
    # T8: Security Tests & Slither
    # =========================================================================
    sec_rows = read_csv("security_tests_summary.csv")
    t8_rows = [
        [r["test_id"], r["property"], r["status"], r["evidence"]]
        for r in sec_rows
    ]
    write_csv_and_tex(
        "T8_security_tests",
        ["ID", "Security Property / Analyzer", "Status", "Evidence"],
        t8_rows,
        "Automated Security Verification and Slither Static Analysis Summary",
        "tab:security",
    )

    # =========================================================================
    # T9: Storage Efficiency
    # =========================================================================
    stor_rows = read_csv("storage_efficiency.csv")
    t9_rows = [
        [
            f"{float(r['size_mb']):g} MB",
            f"{int(r['file_bytes']):,}",
            r["onchain_total_bytes"],
            f"{float(r['storage_reduction_pct']):.4f}%",
            f"{int(r['hybrid_measured_gas']):,}",
            f"{int(r['est_full_onchain_gas']):,}",
            f"${float(r['hybrid_est_usd']):.2f}",
            f"${float(r['est_full_onchain_usd']):,.2f}",
        ]
        for r in stor_rows
    ]
    write_csv_and_tex(
        "T9_storage_efficiency",
        ["File Size", "File Bytes", "On-Chain B", "Reduction", "Hybrid Gas", "Est. Full On-Chain Gas*", "Hybrid USD*", "Est. On-Chain USD*"],
        t9_rows,
        "On-Chain Storage Efficiency (*Estimated baseline using 20,000 gas/32B SSTORE + 16 gas/byte at 20 gwei, $3,000/ETH)",
        "tab:storage",
    )

    # =========================================================================
    # T10: Related Work & Architecture Comparison
    # =========================================================================
    t10_rows = [
        ["Traditional Centralized EHR", "Web2 SQL/NoSQL", "No (Server ACL)", "No", "No", "Server-side", "N/A (Central)", "N/A", "N/A"],
        ["Naive On-Chain Baseline", "OnChainBaseline.sol", "No", "No (On-chain)", "No", "None", "None", "Yes (OOG >= 24 KB)", "Baseline only"],
        ["Reference Hybrid (AUDIT.md)", "Supabase + EVM", "Partial (localStorage override)", "Yes (IPFS)", "JWK / localStorage", "Owner-only file grant", "None", "Not reported", "Contract-only"],
        ["PatientChain (Ours)", "Pure-Web3 EVM + Kubo", "Yes (On-chain RBAC)", "Yes (Kubo + IDB)", "Yes (P-256 ECIES)", "Patient & Doctor (69.6k gas)", "Length + 0x04 prefix*", "Yes (T2, T6, T9)", "7/7 Sec + 64/64 Unit + Slither"],
    ]
    write_csv_and_tex(
        "T10_related_work_comparison",
        ["System", "Architecture", "RBAC", "IPFS", "ECIES Keys", "Revocation", "Key Validation", "Gas Reported", "Security Tests"],
        t10_rows,
        "Architectural and Feature Comparison (*On-chain curve membership check noted as limitation)",
        "tab:related_work",
    )

    # =========================================================================
    # Fig 8: Hybrid vs On-Chain Baseline
    # =========================================================================
    base_raw = read_csv("baseline_comparison_raw.csv")
    base_grp = defaultdict(lambda: defaultdict(list))
    fail_sizes = set()
    for r in base_raw:
        pb = int(r["payload_bytes"])
        if r["status"] == "MEASURED":
            base_grp[r["design"]][pb].append((float(r["gas_used"]), float(r["latency_ms"])))
        else:
            fail_sizes.add(pb)

    hyb_sizes = sorted(base_grp["hybrid_patientchain"].keys())
    on_sizes = sorted(base_grp["onchain_baseline"].keys())

    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(9.4, 3.8))

    hyb_gas_m = [stats([x[0] for x in base_grp["hybrid_patientchain"][s]])["mean"] / 1e6 for s in hyb_sizes]
    hyb_gas_s = [stats([x[0] for x in base_grp["hybrid_patientchain"][s]])["std"] / 1e6 for s in hyb_sizes]
    on_gas_m = [stats([x[0] for x in base_grp["onchain_baseline"][s]])["mean"] / 1e6 for s in on_sizes]
    on_gas_s = [stats([x[0] for x in base_grp["onchain_baseline"][s]])["std"] / 1e6 for s in on_sizes]

    ax1.errorbar([s / 1024 for s in hyb_sizes], hyb_gas_m, yerr=hyb_gas_s, label="Hybrid (ReportRegistry)", color=COLORS["navy"], marker="o", capsize=3, linewidth=1.8)
    ax1.errorbar([s / 1024 for s in on_sizes], on_gas_m, yerr=on_gas_s, label="On-Chain Baseline", color=COLORS["crimson"], marker="s", capsize=3, linewidth=1.8)
    if fail_sizes:
        min_fail_kb = min(fail_sizes) / 1024
        ax1.axvline(min_fail_kb, color=COLORS["amber"], linestyle="--", linewidth=1.3, label=f"Baseline OOG >= {min_fail_kb:g} KB")
    ax1.set_xlabel("Payload Size (KB)")
    ax1.set_ylabel("Gas Used (Millions)")
    ax1.set_ylim(0, max(on_gas_m) * 1.28)
    ax1.legend(frameon=False, loc="upper left", fontsize=8)

    hyb_lat_m = [stats([x[1] for x in base_grp["hybrid_patientchain"][s]])["mean"] for s in hyb_sizes]
    hyb_lat_s = [stats([x[1] for x in base_grp["hybrid_patientchain"][s]])["std"] for s in hyb_sizes]
    on_lat_m = [stats([x[1] for x in base_grp["onchain_baseline"][s]])["mean"] for s in on_sizes]
    on_lat_s = [stats([x[1] for x in base_grp["onchain_baseline"][s]])["std"] for s in on_sizes]

    ax2.errorbar([s / 1024 for s in hyb_sizes], hyb_lat_m, yerr=hyb_lat_s, label="Hybrid (Crypto + Chain Tx)", color=COLORS["navy"], marker="o", capsize=3, linewidth=1.8)
    ax2.errorbar([s / 1024 for s in on_sizes], on_lat_m, yerr=on_lat_s, label="On-Chain Baseline", color=COLORS["crimson"], marker="s", capsize=3, linewidth=1.8)
    if fail_sizes:
        min_fail_kb = min(fail_sizes) / 1024
        ax2.axvline(min_fail_kb, color=COLORS["amber"], linestyle="--", linewidth=1.3, label=f"Baseline OOG >= {min_fail_kb:g} KB")
    ax2.set_xlabel("Payload Size (KB)")
    ax2.set_ylabel("Transaction Latency (ms)")
    ax2.set_ylim(0, max(on_lat_m) * 1.32)
    ax2.legend(frameon=False, loc="upper left", fontsize=8)

    save_fig(fig, "fig8_hybrid_vs_baseline")

    print("Generated 8 figures (PNG+PDF) and 10 tables (CSV+TEX) successfully.")


if __name__ == "__main__":
    main()
