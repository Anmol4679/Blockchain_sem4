import csv
import os
from collections import defaultdict
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

from matplotlib.patches import FancyBboxPatch

RAW_DIR = os.path.join("results", "raw")
FIG_DIR = os.path.join("results", "figures")
TBL_DIR = os.path.join("results", "tables")
PAPER_FIG_DIR = os.path.join("results", "paper", "figures")
PAPER_TBL_DIR = os.path.join("results", "paper", "tables")

os.makedirs(FIG_DIR, exist_ok=True)
os.makedirs(TBL_DIR, exist_ok=True)
os.makedirs(PAPER_FIG_DIR, exist_ok=True)
os.makedirs(PAPER_TBL_DIR, exist_ok=True)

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


def write_csv_and_tex(stem, headers, rows, caption, label, out_dir=TBL_DIR):
    csv_path = os.path.join(out_dir, f"{stem}.csv")
    tex_path = os.path.join(out_dir, f"{stem}.tex")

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


def save_fig(fig, stem, extra_dir=None, extra_stem=None):
    fig.tight_layout()
    fig.savefig(os.path.join(FIG_DIR, f"{stem}.png"), dpi=300, bbox_inches="tight")
    fig.savefig(os.path.join(FIG_DIR, f"{stem}.pdf"), bbox_inches="tight")
    if extra_dir:
        es = extra_stem or stem
        fig.savefig(os.path.join(extra_dir, f"{es}.png"), dpi=300, bbox_inches="tight")
        fig.savefig(os.path.join(extra_dir, f"{es}.pdf"), bbox_inches="tight")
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

    save_fig(fig, "fig5_e2e_latency_stacked", PAPER_FIG_DIR, "figP3_e2e_latency_stacked")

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

    save_fig(fig, "fig6_scalability", PAPER_FIG_DIR, "figP4_scalability")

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
    # T10: Related Work & Architecture Comparison (8 Real Papers + PatientChain)
    # =========================================================================
    t10_headers = [
        "Paper",
        "RBAC",
        "IPFS",
        "ECIES/ECC",
        "Per-User Revocation",
        "Key Validation",
        "Gas Reported",
        "Security Analysis",
        "Tests",
    ]
    t10_rows = [
        ["Azaria et al. (2016) [MedRec]", "No (PPR+Reg.)", "No (SQL DB)", "No (Sig-only)", "Yes (PPR perm.)", "No", "No", "Conceptual", "Prototype only"],
        ["Nguyen et al. (2019)", "Partial (Admin)", "Yes (AWS IPFS)", "No (RSA)", "Admin-only", "No", "No", "Yes (Thm. 1-2)", "AWS + Android"],
        ["Shahnaz et al. (2019)", "Yes (OZ Roles)", "Yes (IPFS)", "No", "No (Del rec.)", "No", "Formula only", "Qualitative", "JMeter load"],
        ["Sun et al. (2020)", "No (CP-ABE)", "Yes (IPFS)", "No (Pairing)", "No (Fut. work)", "No", "Yes (Table 5)", "Yes (IND-CPA)", "PBC + Gas sim"],
        ["Siam et al. (2025)", "Yes (4 roles+PIN)", "No (SQL DB)", "No (AES-CBC)", "No (Validator)", "No", "Yes (Table 3)", "Yes (Scyther)", "Ganache + load"],
        ["Romel et al. (2025)", "No (1-pat/ctr)", "Yes (IPFS/S3)", "Yes (secp256k1)", "Yes (31.2k gas)", "Registry (ver.)", "Yes (L1+L2)", "Yes (Proofs)", "Sepolia + IPFS"],
        ["Prasad & Rao (2026)", "Yes (RBAC+cons.)", "Yes (IPFS)", "No (RSA-2048)", "Tabulated (est. 45k)", "No", "Yes (Table 3)", "Threat+sim atk", "Ganache (30 req)"],
        ["Rao & Selvan (2026)", "Yes (Fabric RBAC)", "Yes (IPFS)", "Yes (ECDHE)", "Session clear", "No (MSP cert)", "N/A (Fabric)", "Conceptual", "Fabric sim"],
        ["PatientChain (Ours)", "Yes (OZ RBAC)", "Yes (Kubo+IDB)", "Yes (P-256)", "Yes (69.6k gas)", "Len + 0x04*", "Yes (T2,T6,Opt)", "Slither+Review", "7 Sec + 64 Unit"],
    ]
    write_csv_and_tex(
        "T10_related_work_comparison",
        t10_headers,
        t10_rows,
        "Comparison Against Published Blockchain EHR Systems (*publishKey checks 65 B length and 0x04 prefix; curve check noted as limitation)",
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
        ax1.axvline(min_fail_kb, color=COLORS["amber"], linestyle="--", linewidth=1.3, label=f"Exceeds block gas limit >= {min_fail_kb:g} KB")
    ax1.set_xlabel("Payload Size (KB)")
    ax1.set_ylabel("Gas Used (Millions)")
    ax1.set_ylim(0, max(on_gas_m) * 1.28)
    ax1.legend(frameon=False, loc="upper left", fontsize=7.5)

    hyb_lat_m = [stats([x[1] for x in base_grp["hybrid_patientchain"][s]])["mean"] for s in hyb_sizes]
    hyb_lat_s = [stats([x[1] for x in base_grp["hybrid_patientchain"][s]])["std"] for s in hyb_sizes]
    on_lat_m = [stats([x[1] for x in base_grp["onchain_baseline"][s]])["mean"] for s in on_sizes]
    on_lat_s = [stats([x[1] for x in base_grp["onchain_baseline"][s]])["std"] for s in on_sizes]

    ax2.errorbar([s / 1024 for s in hyb_sizes], hyb_lat_m, yerr=hyb_lat_s, label="Hybrid (Crypto + Chain Tx)", color=COLORS["navy"], marker="o", capsize=3, linewidth=1.8)
    ax2.errorbar([s / 1024 for s in on_sizes], on_lat_m, yerr=on_lat_s, label="On-Chain Baseline", color=COLORS["crimson"], marker="s", capsize=3, linewidth=1.8)
    if fail_sizes:
        min_fail_kb = min(fail_sizes) / 1024
        ax2.axvline(min_fail_kb, color=COLORS["amber"], linestyle="--", linewidth=1.3, label=f"Exceeds block gas limit >= {min_fail_kb:g} KB")
    ax2.set_xlabel("Payload Size (KB)")
    ax2.set_ylabel("Transaction Latency (ms)")
    ax2.set_ylim(0, max(on_lat_m) * 1.32)
    ax2.legend(frameon=False, loc="upper left", fontsize=7.5)

    save_fig(fig, "fig8_hybrid_vs_baseline", PAPER_FIG_DIR, "figP5_hybrid_vs_baseline")

    # =========================================================================
    # PAPER-READY SELECTION (results/paper/: 6 Tables + 5 Figures)
    # =========================================================================

    # P1: Experimental Setup (= T1)
    write_csv_and_tex(
        "P1_experimental_setup",
        ["Component", "Specification"],
        t1_rows,
        "Experimental Hardware and Software Setup",
        "tab:paper_setup",
        out_dir=PAPER_TBL_DIR,
    )

    # P2: Trimmed Gas per Main Function + Event-Indexed Optimization (Before vs. After)
    opt_rows = read_csv("gas_optimization_summary.csv")
    opt_by_op = {r["operation"]: r for r in opt_rows}
    main_ops = {
        ("PatientChainAccessControl", "deploy (constructor)"),
        ("PatientChainAccessControl", "onboardDoctor"),
        ("PatientChainAccessControl", "onboardPatient"),
        ("PatientChainAccessControl", "publishKey"),
        ("PatientChainAccessControl", "deactivateUser"),
        ("ReportRegistry", "deploy (constructor)"),
        ("ReportRegistry", "createReport (first)"),
        ("ReportRegistry", "createReport (steady)"),
        ("ReportRegistry", "grantAccess"),
        ("ReportRegistry", "revokeAccess"),
        ("ReportRegistry", "revokeReport"),
    }
    p2_rows = []
    for row in t2_rows:
        c_name, op_name, mean_g, std_g, _eth, usd_g, _notes = row
        if (c_name, op_name) not in main_ops:
            continue
        opt_key = "deploy (Registry)" if (c_name == "ReportRegistry" and op_name == "deploy (constructor)") else op_name
        o = opt_by_op.get(opt_key)
        if o:
            p2_rows.append([
                c_name,
                op_name,
                f"{int(round(float(mean_g))):,} ({float(std_g):.1f})",
                f"${usd_g}",
                f"{int(round(float(o['after_mean_gas']))):,} ({float(o['after_std_gas']):.1f})",
                f"-{int(o['gas_saved']):,} (-{float(o['reduction_pct']):.2f}%)",
                f"${o['after_usd']}",
            ])
        else:
            p2_rows.append([
                c_name,
                op_name,
                f"{int(round(float(mean_g))):,} ({float(std_g):.1f})",
                f"${usd_g}",
                "-",
                "-",
                "-",
            ])
    write_csv_and_tex(
        "P2_gas_main_and_opt",
        ["Contract", "Operation", "Gas Mean (Std)", "Est. USD*", "Event-Idx Gas (Std)", "Saved (%)", "Opt. USD*"],
        p2_rows,
        "Main Function Gas Consumption and Event-Indexed Optimization (*Assumed 20 gwei, $3,000/ETH; ReportRegistry paired opt baseline within 4-12 calldata zero-byte gas)",
        "tab:paper_gas",
        out_dir=PAPER_TBL_DIR,
    )

    # P3: Merged Crypto (T3) + Kubo IPFS (T4) across Key Ops & 3 Sizes (1, 10, 50 MB)
    p3_rows = []
    for op_name, lbl in [
        ("wallet_derive_keypair", "P-256 Derive Keypair"),
        ("ecies_wrap", "ECIES Wrap Key"),
        ("ecies_unwrap", "ECIES Unwrap Key"),
    ]:
        r = by_op[op_name][0.0]
        p3_rows.append([
            lbl, "32 B Key", r["runs"],
            f"{float(r['mean_ms']):.3f}", f"{float(r['std_ms']):.3f}",
            f"{float(r['median_ms']):.3f}", f"{float(r['p95_ms']):.3f}", "NA",
        ])
    for sz in [1.0, 10.0, 50.0]:
        for src, op_name, lbl in [
            (by_op, "sha256", "SHA-256 (@noble)"),
            (by_op, "aes_gcm_encrypt", "AES-256-GCM Encrypt"),
            (by_op, "aes_gcm_decrypt", "AES-256-GCM Decrypt"),
            (ipfs_by_op, "add", "IPFS add (Kubo)"),
            (ipfs_by_op, "cat", "IPFS cat (Kubo)"),
        ]:
            r = src[op_name][sz]
            p3_rows.append([
                lbl, f"{sz:g} MB", r["runs"],
                f"{float(r['mean_ms']):.3f}", f"{float(r['std_ms']):.3f}",
                f"{float(r['median_ms']):.3f}", f"{float(r['p95_ms']):.3f}",
                f"{float(r['mean_throughput_mb_s']):.2f}",
            ])
    write_csv_and_tex(
        "P3_crypto_ipfs_merged",
        ["Operation", "Size", "Runs", "Mean (ms)", "Std (ms)", "Median (ms)", "p95 (ms)", "Throughput (MB/s)"],
        p3_rows,
        "Client Cryptographic and Local Kubo IPFS Timings (Key Wrapping and 1, 10, 50 MB Payloads)",
        "tab:paper_crypto_ipfs",
        out_dir=PAPER_TBL_DIR,
    )

    # P4: Scalability (= T6)
    write_csv_and_tex(
        "P4_scalability",
        ["Dimension", "Count", "Write Gas (create/grant)", "Bounded Op Gas (pag50/revFirst)", "Linear Scan Gas (full/revLast)", "Read Latency (ms)"],
        t6_rows,
        "Contract Gas and Read Latency Scalability Across Report Volume (N) and Grantees (K)",
        "tab:paper_scalability",
        out_dir=PAPER_TBL_DIR,
    )

    # P5: Security Tests (T8) + Threat Model Combined
    p5_rows = [
        ["Confidentiality (IPFS/Wrong Key)", "SEC-7", "AES-256-GCM payload + P-256 ECIES key wrap", "Wrong-key unwrapKey threw auth tag error", "PASS"],
        ["Ciphertext Integrity (Tamper)", "SEC-4", "AES-256-GCM 128-bit auth tag", "1-bit flip at byte 20 rejected on decrypt", "PASS"],
        ["Plaintext Integrity (Alteration)", "SEC-5", "On-chain SHA-256 digest + verifyReport", "1-byte PDF change returns exists=false", "PASS"],
        ["Unauthorized Record Access", "SEC-1", "_authorizedDoctors check in getReportForCaller", "Attacker & ungranted doctor revert (NotAuthorizedCaller)", "PASS"],
        ["Revocation & Deactivation", "SEC-2", "revokeAccess swap-and-pop + delete _wrappedKeys; deactivateUser", "Revoked/deactivated calls revert immediately", "PASS"],
        ["Role Governance (RBAC)", "SEC-3", "OpenZeppelin AccessControl + active profile gates", "Non-role callers revert across 5 restricted methods", "PASS"],
        ["Replay / Duplicate Prevention", "SEC-6", "_reportIdUsed, _hashUsed, DuplicateGrant guards", "Duplicate ID/hash/grant/onboard/revoke revert", "PASS"],
        ["Manual Re-Entrancy Audit", "SEC-8", "No payable/ETH transfers or external untrusted calls", "Zero re-entrancy surface; 5 design notes logged", "PASS_WITH_FINDINGS"],
        ["Static Analysis (Slither 0.11.6)", "SLITHER-1", "102 detectors across 9 contracts (app + eval + 5 OZ 5.6.1)", "0 High/Med/Low; 2 Info on ReportRegistry (8 Info unfiltered)", "PASS_WITH_INFO"],
        ["Key Curve Membership (Known Gap)", "Audit F1", "publishKey checks 65 B length & 0x04 prefix", "Off-curve key check deferred (EIP-7212 future work)", "LIMITATION"],
    ]
    write_csv_and_tex(
        "P5_security_and_threat_model",
        ["Threat / Security Property", "Verification ID", "Mechanism / Control", "Observed Result", "Status"],
        p5_rows,
        "Threat Model Mitigation, Security Test Suite, and Slither Static Analysis Summary",
        "tab:paper_security",
        out_dir=PAPER_TBL_DIR,
    )

    # P6: Related Work Comparison (= Rebuilt T10)
    write_csv_and_tex(
        "P6_related_work_comparison",
        t10_headers,
        t10_rows,
        "Related-Work Architectural, Cryptographic, and Empirical Comparison (*publishKey checks 65 B length and 0x04 prefix)",
        "tab:paper_related_work",
        out_dir=PAPER_TBL_DIR,
    )

    # Fig P2: Combined Two-Panel Crypto (fig1) and IPFS (fig2) vs. Payload Size
    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(9.6, 3.8))
    for op, label, color, marker in [
        ("sha256", "SHA-256 (@noble/hashes)", COLORS["crimson"], "o"),
        ("aes_gcm_encrypt", "AES-256-GCM Encrypt (Web Crypto)", COLORS["navy"], "s"),
        ("aes_gcm_decrypt", "AES-256-GCM Decrypt (Web Crypto)", COLORS["teal"], "^"),
    ]:
        means = [float(by_op[op][s]["mean_ms"]) for s in sizes]
        stds = [float(by_op[op][s]["std_ms"]) for s in sizes]
        ax1.errorbar(sizes, means, yerr=stds, label=label, color=color, marker=marker, capsize=3, linewidth=1.8)
    ax1.set_xscale("log")
    ax1.set_xlabel("Payload Size (MB)")
    ax1.set_ylabel("Execution Time (ms)")
    ax1.set_title("(a) Client-Side Cryptographic Operations", fontsize=9.5)
    ax1.set_xticks(sizes)
    ax1.set_xticklabels(["0.1", "1", "5", "10", "50"])
    ax1.minorticks_off()
    ax1.set_ylim(bottom=0)
    ax1.legend(frameon=False, loc="upper left", fontsize=7.5)

    for op, label, color, marker in [
        ("add", "IPFS add (/api/v0/add)", COLORS["navy"], "o"),
        ("cat", "IPFS cat (/api/v0/cat)", COLORS["teal"], "s"),
    ]:
        means = [float(ipfs_by_op[op][s]["mean_ms"]) for s in sizes]
        stds = [float(ipfs_by_op[op][s]["std_ms"]) for s in sizes]
        ax2.errorbar(sizes, means, yerr=stds, label=label, color=color, marker=marker, capsize=3, linewidth=1.8)
    ax2.set_xscale("log")
    ax2.set_xlabel("Payload Size (MB)")
    ax2.set_ylabel("Latency (ms)")
    ax2.set_title(f"(b) Local Kubo IPFS ({kubo_ver}) Transfer", fontsize=9.5)
    ax2.set_xticks(sizes)
    ax2.set_xticklabels(["0.1", "1", "5", "10", "50"])
    ax2.minorticks_off()
    ax2.set_ylim(bottom=0)
    ax2.legend(frameon=False, loc="upper left", fontsize=7.5)

    fig.tight_layout()
    fig.savefig(os.path.join(PAPER_FIG_DIR, "figP2_crypto_and_ipfs_two_panel.png"), dpi=300, bbox_inches="tight")
    fig.savefig(os.path.join(PAPER_FIG_DIR, "figP2_crypto_and_ipfs_two_panel.pdf"), bbox_inches="tight")
    plt.close(fig)

    # Fig P1: Architecture & Upload/Access Sequence Diagram (from ARCHITECTURE_SUMMARY.md)
    fig, (ax_arch, ax_seq) = plt.subplots(2, 1, figsize=(10.2, 8.0), gridspec_kw={"height_ratios": [1.05, 1.3]})
    for ax in (ax_arch, ax_seq):
        ax.set_xlim(0, 100)
        ax.set_ylim(0, 100)
        ax.axis("off")

    def draw_box(ax, x, y, w, h, title, subtitle="", fc="#F8FAFC", ec="#1B365D", lw=1.4):
        box = FancyBboxPatch((x, y), w, h, boxstyle="round,pad=0.6,rounding_size=1.5", facecolor=fc, edgecolor=ec, linewidth=lw, zorder=2)
        ax.add_patch(box)
        if subtitle:
            ax.text(x + w / 2, y + h * 0.68, title, ha="center", va="center", fontsize=8.5, fontweight="bold", color="#0F172A", zorder=3)
            ax.text(x + w / 2, y + h * 0.30, subtitle, ha="center", va="center", fontsize=7.1, color="#334155", zorder=3)
        else:
            ax.text(x + w / 2, y + h / 2, title, ha="center", va="center", fontsize=8.5, fontweight="bold", color="#0F172A", zorder=3)

    def draw_arrow(ax, x1, y1, x2, y2, label="", lx=None, ly=None, color="#1B365D", rad=0.0):
        ax.annotate(
            "", xy=(x2, y2), xytext=(x1, y1),
            arrowprops=dict(arrowstyle="-|>", color=color, lw=1.25, connectionstyle=f"arc3,rad={rad}"),
            zorder=4,
        )
        if label:
            tx = lx if lx is not None else (x1 + x2) / 2
            ty = ly if ly is not None else (y1 + y2) / 2
            ax.text(tx, ty, label, ha="center", va="center", fontsize=7.0, color=color,
                    bbox=dict(boxstyle="round,pad=0.16", facecolor="white", edgecolor="none", alpha=0.95), zorder=5)

    def draw_polyline_arrow(ax, pts, label="", lx=None, ly=None, color="#1B365D"):
        xs = [p[0] for p in pts]
        ys = [p[1] for p in pts]
        ax.plot(xs[:-1], ys[:-1], color=color, lw=1.25, zorder=4)
        ax.annotate(
            "", xy=pts[-1], xytext=pts[-2],
            arrowprops=dict(arrowstyle="-|>", color=color, lw=1.25),
            zorder=4,
        )
        if label and lx is not None and ly is not None:
            ax.text(lx, ly, label, ha="center", va="center", fontsize=7.0, color=color,
                    bbox=dict(boxstyle="round,pad=0.16", facecolor="white", edgecolor="none", alpha=0.95), zorder=5)

    # Panel (a): System Architecture (orthogonal non-overlapping routing)
    ax_arch.text(50, 96, "(a) PatientChain Pure-Web3 Hybrid Architecture (Zero Backend)", ha="center", va="center", fontsize=9.8, fontweight="bold", color="#0F172A")
    draw_box(ax_arch, 2, 36, 22, 28, "Browser Client (React 18)", "MetaMask EIP-6963 (personal_sign)\nZero backend; in-memory P-256 key", fc="#EFF6FF", ec=COLORS["navy"])
    draw_box(ax_arch, 35, 56, 26, 23, "Crypto Engine (crypto.js)", "HKDF P-256, AES-256-GCM,\nSHA-256, ECIES wrap/unwrap", fc="#F0FDFA", ec=COLORS["teal"])
    draw_box(ax_arch, 35, 20, 26, 23, "Off-Chain Storage (ipfs.js)", "1. Kubo IPFS (:5001)  2. Pinata\n3. IndexedDB fallback (IV || CT)", fc="#FFFBEB", ec=COLORS["amber"])
    draw_box(ax_arch, 73, 56, 25, 23, "PatientChainAccessControl", "OpenZeppelin RBAC (Admin/Doc/Pat)\nUserProfile + 65 B P-256 PubKeys", fc="#F8FAFC", ec=COLORS["slate"])
    draw_box(ax_arch, 73, 20, 25, 23, "ReportRegistry Contract", "624 B Metadata, sha256Hash,\nipfsCid, _wrappedKeys, indexes", fc="#F8FAFC", ec=COLORS["navy"])

    draw_arrow(ax_arch, 24.6, 55, 34.4, 67, "PDF / Sign", lx=29.2, ly=64, color=COLORS["teal"])
    draw_arrow(ax_arch, 48, 55.4, 48, 43.6, "Ciphertext (IV || CT)", lx=48, ly=49.5, color=COLORS["amber"])
    draw_arrow(ax_arch, 61.6, 31.5, 72.4, 31.5, "ipfsCid +\nwrappedKeys", lx=67.0, ly=31.5, color=COLORS["navy"])
    draw_arrow(ax_arch, 85.5, 43.6, 85.5, 55.4, "isActiveRole /\ngetPublicKey", lx=85.5, ly=49.5, color=COLORS["slate"])
    draw_polyline_arrow(ax_arch, [(13, 64.8), (13, 87), (85.5, 87), (85.5, 79.8)], "MetaMask Tx: onboardDoctor/Patient, publishKey(pubKey)", lx=49, ly=87, color=COLORS["slate"])
    draw_polyline_arrow(ax_arch, [(13, 35.2), (13, 10), (85.5, 10), (85.5, 19.2)], "MetaMask Tx & Calls: createReport, grantAccess, revokeAccess, verifyReport", lx=49, ly=10, color=COLORS["navy"])

    # Panel (b): Upload, Access Grant, Retrieval & Revocation Sequence
    ax_seq.text(50, 96, "(b) Upload, Access-Grant, Retrieval, and Revocation Protocol Sequence", ha="center", va="center", fontsize=9.8, fontweight="bold", color="#0F172A")
    actors = [
        (11, "Client\n(Doc / Pat)"),
        (37, "Crypto\n(crypto.js)"),
        (63, "IPFS\n(Kubo)"),
        (89, "Smart Contracts\n(Access + Registry)"),
    ]
    for ax_x, title in actors:
        draw_box(ax_seq, ax_x - 9.5, 80, 19, 11, title, fc="#F1F5F9", ec=COLORS["navy"], lw=1.2)
        ax_seq.plot([ax_x, ax_x], [4, 79.4], linestyle=":", color="#94A3B8", linewidth=1.1, zorder=1)

    seq_steps = [
        (73, 11, 37, "1. Build PDF -> SHA-256 -> AES-GCM Enc -> 2x ECIES Wrap (Doc, Pat)", COLORS["teal"]),
        (64, 37, 63, "2. Upload ciphertext (IV || CT) -> return ipfsCid", COLORS["amber"]),
        (55, 11, 89, "3. createReport(id, patient, title, cid, sha256, docWrap, patWrap)", COLORS["navy"]),
        (46, 11, 89, "4. Access Grant: getReport -> unwrap -> wrap(doc2) -> grantAccess", COLORS["slate"]),
        (37, 11, 89, "5. Retrieval: getReportForCaller(id) -> (cid, wrappedKey, sha256Hash)", COLORS["navy"]),
        (28, 11, 63, "6. IPFS download(cid) -> fetch ciphertext -> unwrapKey -> decryptAES", COLORS["amber"]),
        (19, 11, 37, "7. Verify SHA-256(decrypted PDF) == on-chain sha256Hash", COLORS["teal"]),
        (10, 11, 89, "8. Revoke: revokeAccess(id, doc2) swap-and-pop + delete wrappedKey", COLORS["crimson"]),
    ]
    for y_pos, x_src, x_dst, txt, col in seq_steps:
        ax_seq.annotate(
            "", xy=(x_dst, y_pos), xytext=(x_src, y_pos),
            arrowprops=dict(arrowstyle="-|>", color=col, lw=1.3), zorder=3,
        )
        mid = (x_src + x_dst) / 2
        ax_seq.text(mid, y_pos + 2.7, txt, ha="center", va="center", fontsize=7.2, color="#0F172A",
                    bbox=dict(boxstyle="round,pad=0.14", facecolor="white", edgecolor="none", alpha=0.92), zorder=4)

    fig.tight_layout()
    fig.savefig(os.path.join(PAPER_FIG_DIR, "figP1_architecture_and_sequences.png"), dpi=300, bbox_inches="tight")
    fig.savefig(os.path.join(PAPER_FIG_DIR, "figP1_architecture_and_sequences.pdf"), bbox_inches="tight")
    plt.close(fig)

    print("Generated 8 full figures, 10 full tables, and results/paper/ (6 tables + 5 figures) successfully.")


if __name__ == "__main__":
    main()
