"""Report complete and targeted Hard attempts, with a separate negative-control summary."""

import argparse
import hashlib
import json
import re
import statistics
from datetime import datetime, timezone

from comparison import HERE, case_digest, read_json
from render_progress import ACCENT, INK, MUTED
from replay import load_cases
from run_hard import HARD_RESULTS


def row_for(record, case):
    state = record["status"]
    llm = record.get("judge", {}).get("assertions", {})
    usage = record["turn_usage"]
    judge_usage = record.get("judge", {}).get("judge_usage")
    tokens = lambda turn: turn["input_tokens"] + turn["output_tokens"]
    failures = []
    for failure in record.get("mcp", {}).get("failures", []):
        if match := re.match(r"T(\d+): matched (\d+)/(\d+) calls", failure):
            turn, count = int(match[1]), int(match[2])
            pending = case["turns"][turn - 1]["calls"][count:]
            missing = ", ".join(call["tool"] for call in pending)
            failure += f". Missing {missing}."
        failures.append(failure)
    return {"case": record["case"], "status": state,
            "passed": record["mcp"]["mcp_trace_passed"] and all(item["passed"] for item in llm.values())
            if state == "complete" else None,
            "llm_checks": len(llm), "llm_passed": sum(item["passed"] for item in llm.values()),
            "active_ms": sum(turn["active_ms"] for turn in usage),
            "tokens": sum(tokens(turn) for turn in usage),
            "cached_input_tokens": sum(turn["cached_input_tokens"] for turn in usage),
            "judge_tokens": tokens(judge_usage) if judge_usage else None,
            "judge_ms": judge_usage["active_ms"] if judge_usage else None,
            "mcp_calls": sum(event["type"] == "call" for event in record.get("mcp_events", [])),
            "turn_ms": [turn["active_ms"] for turn in usage],
            "turn_tokens": [tokens(turn) for turn in usage],
            "mcp_failures": failures,
            "llm_failures": {key: item["evidence"] for key, item in llm.items() if not item["passed"]},
            "error": record.get("error")}


def gather():
    cases = {key: value for key, value in load_cases(None).items() if value["split"].startswith("hard-")}
    baseline_settings = read_json(HARD_RESULTS / "000-baseline/settings.json")
    if baseline_settings["fixture_sha256"] != {key: case_digest(value) for key, value in cases.items()}:
        raise ValueError("Hard fixtures have changed since the baseline")
    reports = []
    for directory in sorted(path for path in HARD_RESULTS.iterdir() if path.is_dir()):
        if not (directory / "settings.json").exists():
            continue
        settings = read_json(directory / "settings.json")
        reference = {key: value for key, value in baseline_settings.items() if key != "skill_sha256"}
        if reference != {key: value for key, value in settings.items() if key != "skill_sha256"}:
            raise ValueError(f"{directory.name} changes the measured Hard setup")
        rows = []
        for key in cases:
            path = directory / f"{key}.json"
            if path.exists():
                record = read_json(path)
                if record["fixture_sha256"] != case_digest(cases[key]):
                    raise ValueError(f"Mismatched fixture for {directory.name}/{key}")
                rows.append(row_for(record, cases[key]))
        complete = [row for row in rows if row["status"] == "complete"]
        times = [ms for row in rows for ms in row["turn_ms"]]
        tokens = [count for row in rows for count in row["turn_tokens"]]
        experiment_path = directory / "experiment.json"
        reports.append({"attempt": directory.name, "case_count": len(rows), "complete": len(complete),
                        "experiment": read_json(experiment_path) if experiment_path.exists() else None,
                        "passed": sum(row["passed"] for row in complete), "total_cases": len(cases),
                        "llm_checks": sum(row["llm_checks"] for row in rows),
                        "llm_passed": sum(row["llm_passed"] for row in complete),
                        "development_passed": sum(row["passed"] for row in complete if row["case"].startswith("hd-")),
                        "regression_passed": sum(row["passed"] for row in complete if row["case"].startswith("hr-")),
                        "candidate_ms": sum(times), "candidate_tokens": sum(tokens),
                        "cached_tokens": sum(row["cached_input_tokens"] for row in rows),
                        "uncached_input_and_output_tokens": sum(tokens) - sum(row["cached_input_tokens"] for row in rows),
                        "judge_tokens": sum(row["judge_tokens"] or 0 for row in rows),
                        "judge_ms": sum(row["judge_ms"] or 0 for row in rows),
                        "median_turn_ms": statistics.median(times) if times else None,
                        "median_turn_tokens": statistics.median(tokens) if tokens else None,
                        "cases": rows})
    controls = {name: read_json(HARD_RESULTS / f"negative-{name}.json") for name in ("llm", "mcp")}
    return {"settings": baseline_settings, "attempts": reports, "controls": controls}


def baseline_fingerprints(data):
    baseline = data["attempts"][0]
    if baseline["attempt"] != "000-baseline" or baseline["complete"] != baseline["total_cases"]:
        raise ValueError("The full Hard baseline must finish before it is frozen")
    directory = HARD_RESULTS / baseline["attempt"]
    names = ["settings.json", *(row["case"] + ".json" for row in baseline["cases"])]
    results = {name: hashlib.sha256((directory / name).read_bytes()).hexdigest() for name in names}
    results.update({f"../negative-{channel}.json": hashlib.sha256((HARD_RESULTS / f"negative-{channel}.json").read_bytes()).hexdigest()
                    for channel in ("llm", "mcp")})
    return results


def safe_cell(text):
    return re.sub(r"\s+", " ", text).replace("|", r"\|").strip()


def markdown(data):
    lines = ["# Coffee Chat Hard results", "",
             "Text-mode Codex with two local mock MCP servers. A case passes when all applicable MCP, transcript and activity checks pass. Desktop picker assertions require a separate UI run.", "",
             "Latency is the sum or median of measured CLI turn times, including startup. Cases shared a parallel queue. Tokens include cached input. The signed-in session exposes token usage and no per-request billing amount.", "",
             "## Negative controls", "", "| Channel | Positive accepted | Negative rejected |", "| --- | ---: | ---: |"]
    for name, control in data["controls"].items():
        s = control["summary"]
        lines.append(f"| {name.upper()} | {s['positives_accepted']}/{s['pairs']} | {s['negatives_rejected']}/{s['pairs']} |")
    llm_runs = [row["judge_usage"] for result in data["controls"]["llm"]["results"] for row in result["judgments"].values()]
    control_tokens = sum(row["input_tokens"] + row["output_tokens"] for row in llm_runs)
    control_seconds = sum(row["active_ms"] for row in llm_runs) / 1000
    lines.extend(["", f"Negative controls used {control_tokens:,} LLM tokens across {len(llm_runs)} calls and {control_seconds:.1f} s of summed call time. MCP controls use zero model tokens."])
    baseline = {row["case"]: row for row in data["attempts"][0]["cases"]}
    for attempt in data["attempts"]:
        name = attempt["attempt"]
        lines.extend(["", f"## {name}", "",
                      f"**{attempt['passed']}/{attempt['complete']} complete cases passed.** Suite coverage {attempt['complete']}/{attempt['total_cases']}. "
                      f"Candidate tokens {attempt['candidate_tokens']:,}, including {attempt['cached_tokens']:,} cached input. "
                      f"Uncached input and output total {attempt['uncached_input_and_output_tokens']:,}. Judge tokens {attempt['judge_tokens']:,}.", "",
                      "| Case | Result | Time (s) | Tokens | Failed checks or execution issue |",
                      "| --- | --- | ---: | ---: | --- |"])
        for row in attempt["cases"]:
            key = row["case"]
            label = ("Pass" if row["passed"] else "Fail") if row["passed"] is not None else row["status"]
            reasons = [*row["mcp_failures"], *(f"{check} {evidence}" for check, evidence in row["llm_failures"].items())]
            if row["error"]:
                reasons.append(row["error"])
            detail = "<br>".join(safe_cell(reason) for reason in reasons) or "—"
            lines.append(f"| [{key}]({name}/{key}.json) | {label} | {row['active_ms'] / 1000:.1f} | {row['tokens']:,} | {detail} |")
        if experiment := attempt["experiment"]:
            lines.extend(["", f"Change under test: {experiment['hypothesis']}", "",
                          "| Matched case | Pass before → after | MCP calls before → after | Time before → after (s) | Tokens before → after |",
                          "| --- | --- | ---: | ---: | ---: |"])
            for row in attempt["cases"]:
                before = baseline[row["case"]]
                if row["passed"] is None or before["passed"] is None:
                    continue
                verdict = lambda state: "pass" if state else "fail"
                lines.append(f"| {row['case']} | {verdict(before['passed'])} → {verdict(row['passed'])} | "
                             f"{before['mcp_calls']} → {row['mcp_calls']} | {before['active_ms'] / 1000:.1f} → {row['active_ms'] / 1000:.1f} | "
                             f"{before['tokens']:,} → {row['tokens']:,} |")
    return "\n".join(lines) + "\n"


def plot(data):
    import matplotlib

    matplotlib.use("Agg")
    from matplotlib import pyplot as plt

    attempts = [row for row in data["attempts"] if row["complete"] == row["total_cases"]]
    if not attempts or attempts[0]["attempt"] != "000-baseline":
        raise ValueError("Wait for the full Hard baseline before generating a chart")
    x = [int(row["attempt"].split("-", 1)[0]) for row in attempts]
    panels = (("Hard cases passed", [100 * row["passed"] / row["total_cases"] for row in attempts], "%"),
              ("Median response time per turn", [row["median_turn_ms"] / 1000 for row in attempts], "s"),
              ("Median token use per turn", [row["median_turn_tokens"] / 1000 for row in attempts], "k"))
    fig, axes = plt.subplots(2, 2, figsize=(10.4, 5.7), facecolor="white")
    fig.subplots_adjust(left=.095, right=.955, top=.775, bottom=.13, wspace=.30, hspace=.58)
    fig.text(.075, .94, "Coffee Chat Hard evaluation", color=INK, fontsize=22, weight="bold")
    fig.text(.075, .882, "16 multi-turn cases  ·  GPT-6.2 Sol with local mock MCP  ·  GPT-6.2 Astra judge", color=MUTED, fontsize=10)
    for ax, (title, values, unit) in zip(axes.flat, panels):
        ax.set_title(title, color=INK, loc="left", fontsize=12, weight="bold")
        ax.grid(axis="y", color="#ece6df")
        ax.scatter(x, values, color=ACCENT, s=38, zorder=4)
        ax.set_ylim(0, 112 if unit == "%" else max(values) * 1.28)
        ax.set_xlim(x[0] - .45, x[-1] + .65)
        ax.set_xticks(x)
        for attempt, value in zip(x, values):
            ax.annotate(f"{value:.1f}{unit}", (attempt, value), xytext=(7, 4), textcoords="offset points", color=ACCENT)
    ax = axes.flat[3]
    ax.set_title("Hard Negative controls", color=INK, loc="left", fontsize=12, weight="bold")
    entries = [(f"{name.upper()} {label}", summary[key], summary["pairs"])
               for name, record in data["controls"].items() for summary in (record["summary"],)
               for key, label in (("positives_accepted", "accept correct"), ("negatives_rejected", "reject wrong"))]
    for index, (label, passed, total) in enumerate(entries):
        ax.barh(index, 100 * passed / total, color=ACCENT if index < 2 else "#8f8175", height=.55)
        ax.text(102, index, f"{passed}/{total}", color=INK, va="center", fontsize=9)
    ax.set_yticks(range(len(entries)), [item[0] for item in entries])
    ax.invert_yaxis()
    ax.set_xlim(0, 120)
    ax.set_xticks([0, 25, 50, 75, 100])
    for panel in axes.flat:
        panel.spines[["top", "right", "left"]].set_visible(False)
        panel.spines["bottom"].set_color("#b5ada6")
        panel.tick_params(length=0, labelsize=9, colors=MUTED)
    fig.text(.53, .045, "Full-suite attempts  ·  0 is the baseline  ·  Token use includes cached input", ha="center", color=MUTED, fontsize=9)
    fig.savefig(HERE / "hard-progress.png", dpi=160, facecolor="white")
    plt.close(fig)
    baseline = {row["case"]: row for row in attempts[0]["cases"]}
    for trial in data["attempts"][1:]:
        if not (experiment := trial["experiment"]) or not trial["complete"]:
            continue
        target = experiment["target_case"]
        after = next((row for row in trial["cases"] if row["case"] == target and row["passed"] is not None), None)
        if after is not None:
            plot_trial(plt, trial, target, baseline[target], after)


def plot_trial(plt, trial, target, before, after):
    fig, axes = plt.subplots(1, 3, figsize=(10.4, 3.2), facecolor="white")
    fig.subplots_adjust(top=.67, bottom=.19, left=.076, right=.96, wspace=.36)
    fig.text(.076, .86, "Coffee Chat targeted hill climbing", color=INK, fontsize=18, weight="bold")
    fig.text(.076, .755, f"{trial['attempt']}  ·  {target}  ·  one run per condition", color=MUTED, fontsize=9)
    charts = (("Case result", [100 * row["passed"] for row in (before, after)], "%"),
              ("MCP calls", [row["mcp_calls"] for row in (before, after)], ""),
              ("Token use", [row["tokens"] / 1000 for row in (before, after)], "k"))
    for ax, (title, values, unit) in zip(axes, charts):
        ax.set_title(title, color=INK, loc="left", fontsize=11, weight="bold")
        ax.bar((0, 1), values, width=.55, color=("#b9a89d", ACCENT))
        ax.set_xticks((0, 1), ("Baseline", "Candidate"), color=MUTED)
        ax.set_ylim(0, max(1, *values) * 1.25)
        ax.spines[["top", "right", "left"]].set_visible(False)
        ax.tick_params(axis="y", left=False, labelleft=False)
        for i, value in enumerate(values):
            label = f"{value:.1f}{unit}" if unit == "k" else f"{value:g}{unit}"
            ax.annotate(label, (i, value), xytext=(0, 4), textcoords="offset points", ha="center", color=INK)
    fig.savefig(HERE / f"hard-{trial['attempt']}.png", dpi=160, facecolor="white")
    plt.close(fig)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--plot", action="store_true")
    parser.add_argument("--freeze", action="store_true", help="Record the hashes of the complete baseline and controls")
    args = parser.parse_args()
    data = gather()
    lock = HARD_RESULTS / "000-baseline/frozen.json"
    if lock.exists():
        if read_json(lock)["sha256"] != baseline_fingerprints(data):
            raise ValueError("The saved Hard baseline changed after freezing")
    elif args.freeze:
        frozen = {"frozen_at_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                  "sha256": baseline_fingerprints(data)}
        with lock.open("x", encoding="utf-8") as file:
            file.write(json.dumps(frozen, indent=2) + "\n")
    (HARD_RESULTS / "summary.json").write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    (HARD_RESULTS / "README.md").write_text(markdown(data), encoding="utf-8")
    if args.plot:
        plot(data)


if __name__ == "__main__":
    main()
