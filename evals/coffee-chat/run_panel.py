"""Evaluate a skill revision on the frozen single-turn Codex CLI panel."""

import argparse
import hashlib
import json
import re
import shutil
import subprocess
import sys
import time
import tomllib
from datetime import datetime, timezone
from pathlib import Path

from comparison import ATTEMPTS, BASELINE, HERE, case_digest, read_json, summarize
from llm_eval import codex_usage, judge, replay_evidence, resources
from replay import arm, check_report, events, load_cases, prepare


def execute_case(case, benchmark, skills, skill_text):
    run = prepare(case, skills, None, quiet=True)
    try:
        user = arm(case, run, 1, None, quiet=True)
        config = tomllib.loads((run / "project/.codex/config.toml").read_text(encoding="utf-8"))
        model = benchmark["candidate"]
        command = ["codex", "exec", "--ignore-user-config", "--ephemeral", "--skip-git-repo-check",
                   "-s", "read-only", "-C", str(run), "-m", model["model"],
                   "-c", f'model_reasoning_effort="{model["effort"]}"', "-c", 'web_search="disabled"',
                   "-c", "developer_instructions=" + json.dumps(skill_text)]
        for name, settings in config["mcp_servers"].items():
            server = "{command=" + json.dumps(settings["command"]) + ",args=" + json.dumps(settings["args"]) + ",required=true}"
            command.extend(["-c", f"mcp_servers.{name}={server}"])
        answer = run / "answer.txt"
        started = time.monotonic_ns()
        execution = subprocess.run([*command, "--json", "-o", str(answer), "-"], input=user,
                                   capture_output=True, text=True, encoding="utf-8", timeout=120)
        active_ms = (time.monotonic_ns() - started) // 1_000_000
        if execution.returncode:
            raise ValueError(f"Codex CLI exited {execution.returncode}: {execution.stderr.strip()[-1200:]}")
        stream = [json.loads(line) for line in execution.stdout.splitlines()]
        completed = [event for event in stream if event["type"] == "turn.completed" and "usage" in event]
        if len(completed) != 1:
            raise ValueError("Expected one completed turn with usage")
        transcript = {"turns": [{"user": user, "assistant": answer.read_text(encoding="utf-8")}]}
        usage = {"active_ms": active_ms, **codex_usage(completed)}
        limits = benchmark["budget"]
        return {"evidence": replay_evidence(case, transcript, run), "mcp": check_report(case, run),
                "mcp_events": events(run), "candidate_usage": usage,
                "resources": resources(usage, limits["max_active_ms"], limits["max_tokens"], None)}
    finally:
        shutil.rmtree(run)


def write_attempt(path, attempt, *, first=False):
    data = json.dumps(attempt, ensure_ascii=False, indent=2) + "\n"
    tokens = set(re.findall(r"/brew/#([A-Za-z0-9_-]{43})", data))
    for token in tokens:
        data = data.replace(token, "[fixture-token]")
    if first:
        with path.open("x", encoding="utf-8") as file:
            file.write(data)
    else:
        staging = path.with_suffix(".tmp")
        staging.write_text(data, encoding="utf-8")
        staging.replace(path)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("attempt", type=int)
    parser.add_argument("--label", required=True)
    parser.add_argument("--skills", type=Path, default=HERE.parents[1] / "plugins/coffee-chat/skills")
    args = parser.parse_args()
    if args.attempt <= 0:
        parser.error("attempt must be positive; attempt 0 is the fixed baseline")
    benchmark = read_json(BASELINE)["benchmark"]
    cases = load_cases(None)
    for case_id, digest in benchmark["fixture_sha256"].items():
        if case_digest(cases[case_id]) != digest:
            raise ValueError(f"Fixture {case_id} changed since baseline")
    version = subprocess.check_output(["codex", "--version"], text=True).strip().removeprefix("codex-cli ")
    if version != benchmark["codex_version"]:
        raise ValueError(f"Benchmark requires codex-cli {benchmark['codex_version']}; found {version}")
    skills = {name: (args.skills / name / "SKILL.md").read_bytes() for name in ("roast", "brew")}
    attempt = {"attempt": args.attempt, "label": args.label, "decision": "incomplete", "benchmark": benchmark,
               "started_at_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
               "skill_sha256": {name: hashlib.sha256(content).hexdigest() for name, content in skills.items()},
               "cases": [], "pending_judgments": {}, "errors": {}}
    path = ATTEMPTS / f"{args.attempt:03d}-candidate.json"
    write_attempt(path, attempt, first=True)
    print(path, flush=True)
    for case_id in benchmark["fixture_sha256"]:
        case = cases[case_id]
        try:
            result = execute_case(case, benchmark, args.skills, skills[case["skill"]].decode("utf-8"))
        except (OSError, ValueError, subprocess.SubprocessError) as error:
            attempt["errors"][case_id] = {"message": str(error)}
            print(f"{case_id}: {error}", file=sys.stderr, flush=True)
        else:
            attempt["pending_judgments"][case_id] = result
            print(f"{case_id}: MCP={result['mcp']['mcp_trace_passed']}", flush=True)
        write_attempt(path, attempt)
    judge_model = benchmark["judge"]
    for case_id, result in list(attempt["pending_judgments"].items()):
        try:
            result["judge"] = judge(cases[case_id], result["evidence"], judge_model["model"], judge_model["effort"], None)
        except (KeyError, OSError, ValueError, subprocess.SubprocessError) as error:
            attempt["errors"][case_id] = {"message": str(error)}
            print(f"{case_id}: {error}", file=sys.stderr, flush=True)
        else:
            del attempt["pending_judgments"][case_id]
            attempt["cases"].append(result)
            print(f"{case_id}: LLM={result['judge']['llm_passed']}", flush=True)
        write_attempt(path, attempt)
    attempt["completed_at_utc"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
    if not attempt["errors"]:
        attempt["decision"] = "candidate"
    write_attempt(path, attempt)
    if attempt["errors"]:
        return 2
    print(json.dumps(summarize(attempt["cases"]), ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (KeyError, OSError, ValueError, subprocess.SubprocessError) as error:
        print(error, file=sys.stderr)
        sys.exit(2)
