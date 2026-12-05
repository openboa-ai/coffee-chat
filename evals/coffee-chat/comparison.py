"""Read and summarize the frozen Coffee Chat benchmark attempts."""

import hashlib
import json
import statistics
from pathlib import Path


HERE = Path(__file__).resolve().parent
ATTEMPTS = HERE / "results"
BASELINE = ATTEMPTS / "000-baseline.json"
DECISIONS = ("baseline", "candidate", "accepted", "rejected", "incomplete")


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def case_digest(case):
    encoded = json.dumps(case, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode()
    return "sha256:" + hashlib.sha256(encoded).hexdigest()


def assertion_keys(record):
    return set(record["judge"]["assertions"]), set(record["mcp"]["assertions"])


def summarize(records):
    llm = [assertion["passed"] for record in records for assertion in record["judge"]["assertions"].values()]
    mcp = [passed for record in records for passed in record["mcp"]["assertions"].values()]
    if not llm or not mcp or any(type(value) is not bool for value in (*llm, *mcp)):
        raise ValueError("A complete run must contain boolean LLM and MCP assertions")
    return {
        "llm": {"passed": sum(llm), "total": len(llm)},
        "mcp": {"passed": sum(mcp), "total": len(mcp)},
        "behavior_cases_passed": sum(row["judge"]["llm_passed"] and row["mcp"]["mcp_trace_passed"] for row in records),
        "speed_cases_passed": sum(row["resources"]["assertions"]["speed-within-budget"] for row in records),
        "cost_cases_passed": sum(row["resources"]["assertions"]["cost-within-budget"] for row in records),
        "all_cases_passed": sum(row["judge"]["llm_passed"] and row["mcp"]["mcp_trace_passed"]
                                and row["resources"]["resources_passed"] for row in records),
        "cases_total": len(records),
        "median_ms": statistics.median(row["candidate_usage"]["active_ms"] for row in records),
        "median_tokens": statistics.median(row["candidate_usage"]["input_tokens"] + row["candidate_usage"]["output_tokens"]
                                         for row in records),
    }


def load_attempts(directory=ATTEMPTS):
    baseline = read_json(directory / BASELINE.name)
    benchmark = baseline["benchmark"]
    panel = {row["judge"]["case"]: assertion_keys(row) for row in baseline["cases"]}
    expected = set(benchmark["fixture_sha256"])
    if baseline["attempt"] != 0 or baseline["decision"] != "baseline" or panel.keys() != expected:
        raise ValueError("Invalid baseline panel")
    attempts = sorted((read_json(path) for path in directory.glob("*.json")), key=lambda row: row["attempt"])
    seen = set()
    for attempt in attempts:
        number = attempt["attempt"]
        decision = attempt["decision"]
        if number in seen or decision not in DECISIONS or (number == 0) != (decision == "baseline"):
            raise ValueError(f"Invalid attempt or decision for #{number}")
        seen.add(number)
        if attempt["benchmark"] != benchmark:
            raise ValueError(f"Attempt #{number} changed the frozen benchmark")
        if decision == "incomplete":
            continue
        cases = {row["judge"]["case"]: assertion_keys(row) for row in attempt["cases"]}
        if cases != panel or len(attempt["cases"]) != len(panel):
            raise ValueError(f"Attempt #{number} changed the cases or assertion IDs")
    return attempts
