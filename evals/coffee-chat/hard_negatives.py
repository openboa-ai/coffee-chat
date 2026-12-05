"""Check whether the LLM judge distinguishes matched correct and incorrect answers."""

import argparse
import json
import re
import shutil
import sys
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from llm_eval import judge
from replay import arm, call_tool, check_report, events, expand, load_cases, prepare


PAIRS = Path(__file__).with_name("hard-negatives.jsonl")
MCP_PAIRS = Path(__file__).with_name("hard-negative-mcp.jsonl")


def load_pairs(cases):
    pairs = {}
    for line in PAIRS.read_text(encoding="utf-8").splitlines():
        pair = json.loads(line)
        if pair["id"] in pairs:
            raise ValueError(f"Duplicate pair {pair['id']}")
        for response in ("positive", "negative"):
            prepare_pair(cases, pair, response)
        if pair["positive"] == pair["negative"]:
            raise ValueError(f"Identical answers for {pair['id']}")
        pairs[pair["id"]] = pair
    return pairs


def prepare_pair(cases, pair, response):
    case = cases[pair["case"]]
    if not case["split"].startswith("hard-") or case["track"] != "replay":
        raise ValueError(f"Pair {pair['id']} must use a hard replay case")
    match = re.fullmatch(r"t([1-9][0-9]*)\.([a-z][a-z0-9-]*)", pair["assertion"])
    if not match:
        raise ValueError(f"Invalid assertion for {pair['id']}")
    target = int(match[1])
    answer = pair[response]
    if not 1 <= target <= len(case["turns"]) or len(pair["prior_answers"]) != target - 1 or not answer.strip():
        raise ValueError(f"Wrong transcript length or empty target answer for {pair['id']}")
    assertion = next((row for row in case["turns"][target - 1]["assertions"]
                      if row["id"] == match[2] and row["source"] == "transcript" and "when" not in row), None)
    if assertion is None:
        raise ValueError(f"Unknown transcript assertion for {pair['id']}")
    turns = [{**turn, "assertions": [assertion] if number == target else []}
             for number, turn in enumerate(case["turns"][:target], 1)]
    transcript = []
    for turn, text in zip(turns, [*pair["prior_answers"], answer]):
        tools = [{"tool": call["tool"], "result": expand(call["result"], {}), "is_error": call.get("error", False)}
                 for call in turn["calls"]]
        transcript.append({"user": expand(turn["user"], {}), "assistant": text, "tools": tools})
    return {**case, "turns": turns}, {"turns": transcript}


def calibrate(cases, pair, model, effort, *, reverse=False):
    order = ("negative", "positive") if reverse else ("positive", "negative")
    judgments = {}
    for response in order:
        case, transcript = prepare_pair(cases, pair, response)
        judgments[response] = judge(case, transcript, model, effort, None)
    return {"pair": pair["id"], "assertion": pair["assertion"],
            "positive_accepted": judgments["positive"]["llm_passed"],
            "negative_rejected": not judgments["negative"]["llm_passed"], "judgments": judgments}


def replay_mcp_pair(case, witness, *, negative):
    skills = Path(__file__).resolve().parents[2] / "plugins/coffee-chat/skills"
    run = prepare(case, skills, None, quiet=True)
    try:
        bindings = {}
        rejected_reason = None
        for number, turn in enumerate(case["turns"], 1):
            approved_file = None
            if label := turn.get("bind_approval"):
                bindings[label] = f"# 승인된 테스트 제목\n버전 {label}의 정확한 본문입니다."
                approved_file = run / "approved.md"
                approved_file.write_text(bindings[label], encoding="utf-8")
            arm(case, run, number, approved_file, quiet=True)
            for position, expected in enumerate(turn["calls"], 1):
                for value in expected["args"].values():
                    if isinstance(value, str) and value.startswith("@uuid:"):
                        name = value.removeprefix("@uuid:")
                        bindings[name] = str(uuid.uuid5(uuid.NAMESPACE_OID, f"{case['id']}:{name}"))
                role, tool = expected["tool"].split(".")
                args = expand(expected["args"], bindings)
                if negative and (number, position) == (witness["turn"], witness["position"]) and "overrides" in witness:
                    call_tool(case, run, role, {"name": tool, "arguments": {**args, **expand(witness["overrides"], bindings)}})
                    rejected_reason = events(run)[-1].get("mismatch")
                call_tool(case, run, role, {"name": tool, "arguments": args})
            if negative and number == witness["turn"] and "unexpected" in witness:
                unexpected = witness["unexpected"]
                role, tool = unexpected["tool"].split(".")
                call_tool(case, run, role, {"name": tool, "arguments": expand(unexpected["args"], bindings)})
                rejected_reason = events(run)[-1].get("mismatch")
        return check_report(case, run)["mcp_trace_passed"], rejected_reason
    finally:
        shutil.rmtree(run)


def mcp_calibration(cases):
    reports = []
    for row in MCP_PAIRS.read_text(encoding="utf-8").splitlines():
        started = time.monotonic_ns()
        witness = json.loads(row)
        case = cases[witness["case"]]
        calls = case["turns"][witness["turn"] - 1]["calls"]
        position = witness["position"]
        if ("unexpected" in witness and "overrides" in witness
                or "unexpected" in witness and position != len(calls) + 1
                or "unexpected" not in witness and not 1 <= position <= len(calls)):
            raise ValueError(f"Invalid MCP witness position for {witness['id']}")
        positive, _ = replay_mcp_pair(case, witness, negative=False)
        negative, reason = replay_mcp_pair(case, witness, negative=True)
        reports.append({"pair": witness["id"], "positive_accepted": positive,
                        "negative_rejected": not negative and bool(reason), "failure": reason,
                        "active_ms": (time.monotonic_ns() - started) / 1_000_000, "model_tokens": 0})
    return reports


def print_report(reports):
    summary = {"pairs": len(reports),
               "positives_accepted": sum(report["positive_accepted"] for report in reports),
               "negatives_rejected": sum(report["negative_rejected"] for report in reports)}
    print(json.dumps({"summary": summary, "results": reports}, ensure_ascii=False, indent=2))
    return 0 if summary["pairs"] == summary["positives_accepted"] == summary["negatives_rejected"] else 1


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pairs", nargs="*", help="Pair IDs to evaluate, or omit for all pairs")
    parser.add_argument("--model", default="gpt-6.2-astra")
    parser.add_argument("--effort", default="low", choices=("none", "low", "medium", "high", "xhigh"))
    parser.add_argument("--jobs", type=int, default=2)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--validate", action="store_true", help="Validate and list the transcript pairs without model calls")
    mode.add_argument("--mcp", action="store_true", help="Run the deterministic good and bad MCP controls")
    args = parser.parse_args()
    if args.jobs < 1:
        parser.error("--jobs must be positive")
    cases = load_cases(None)
    if args.mcp:
        return print_report(mcp_calibration(cases))
    pairs = load_pairs(cases)
    if args.validate:
        print(f"{len(pairs)} valid hard-negative pairs")
        print("\n".join(pairs))
        return 0
    selected = [pairs[name] for name in args.pairs] if args.pairs else list(pairs.values())
    if len({pair["id"] for pair in selected}) != len(selected):
        raise ValueError("A calibration run cannot count the same pair twice")
    with ThreadPoolExecutor(max_workers=args.jobs) as pool:
        pending = [pool.submit(calibrate, cases, pair, args.model, args.effort, reverse=bool(index % 2))
                   for index, pair in enumerate(selected)]
        reports = [job.result() for job in pending]
    return print_report(reports)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (KeyError, OSError, ValueError) as error:
        print(error, file=sys.stderr)
        sys.exit(2)
