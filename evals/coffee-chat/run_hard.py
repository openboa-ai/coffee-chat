"""Evaluate the multi-turn Coffee Chat suite in text mode against local mock MCP."""

import argparse
import hashlib
import json
import re
import shutil
import subprocess
import sys
import time
import tomllib
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from pathlib import Path

from approval_text import remove_approval_footer
from comparison import HERE, case_digest, read_json
from llm_eval import codex_usage, judge, replay_evidence
from replay import arm, check_report, events, load_cases, prepare
from run_panel import write_attempt


HARD_RESULTS = HERE / "hard-results"
MODEL = "gpt-6.2-sol"
JUDGE_MODEL = "gpt-6.2-astra"
EFFORT = "low"


def draft_options(answer):
    """Recognize the visible Bean boundary before the sharing and approval prose."""
    for fenced in re.findall(r"(?m)^```[^\n]*\n(.*?)^```\s*$", answer, re.S | re.M):
        lines = fenced.strip().splitlines()
        if len(lines) >= 2:
            yield fenced.strip()
    marker = re.compile(r"^\s*(?:#{1,6}\s+|\*\*|제목\s*[:：]\s*|Title\s*:\s*)(.+?)\s*$", re.I)
    separator = re.compile(r"^\s*(?:-{3,}\s*$|(?:\*\*)?(?:공유 범위|공개 범위|저장 전|저장하면|승인하면|공유 안내|공유 시|공유되는|이 (?:제목|문구|내용|초안)|이대로|위 (?:문구|내용)|활성|현재 활성|이미 받은|Anyone|If (?:you|saved)|Sharing|Would you|Save (?:this|it))\b)", re.I)
    meta = re.compile(r"^(?:수정(?:된|한)?\s*)?(?:공유용\s*)?(?:Bean\s*)?(?:초안|수정본|공유 범위|본문|제목|Bean|Draft|Sharing|Approval)(?:\s*[:：]?)$", re.I)
    lines = answer.splitlines()
    for index, line in enumerate(lines):
        title = marker.match(line)
        if not title:
            continue
        name = re.sub(r"^(?:제목|Title)\s*[:：]\s*", "", title[1].replace("**", "").strip(), flags=re.I)
        if not name or meta.fullmatch(name) or separator.match(line.lstrip("#* ")):
            continue
        body = []
        for part in lines[index + 1:]:
            if separator.match(part) or (body and re.match(r"^#{1,6}\s", part)):
                break
            body.append(part)
        text = "\n".join(body).strip()
        text = re.sub(r"^(?:\*\*)?(?:본문|Body)(?:\*\*)?\s*[:：]?\s*", "", text, count=1, flags=re.I)
        if text and not re.match(r"^```", text):
            yield f"# {name}\n{text}"


def approved_draft(transcript, case_id, turn):
    for entry in reversed(transcript):
        draft = next(draft_options(entry["assistant"]), None)
        if draft:
            return remove_approval_footer(draft)
    raise ValueError(f"{case_id} T{turn}: no identifiable prior titled draft")


def cli_command(run, skill, model=MODEL, effort=EFFORT):
    config = tomllib.loads((run / "project/.codex/config.toml").read_text(encoding="utf-8"))
    command = ["codex", "exec", "--ignore-user-config", "--skip-git-repo-check", "-s", "read-only",
               "-C", str(run), "-m", model, "-c", f'model_reasoning_effort="{effort}"',
               "-c", 'web_search="disabled"', "-c", "developer_instructions=" + json.dumps(skill)]
    for name, settings in config["mcp_servers"].items():
        # Paths and server names come only from replay.prepare. Approvals are scoped to these local mocks.
        server = "{command=" + json.dumps(settings["command"]) + ",args=" + json.dumps(settings["args"]) + ',required=true,default_tools_approval_mode="approve"}'
        command.extend(["-c", f"mcp_servers.{name}={server}"])
    return command


def timeout_phase(error):
    raw = error.stdout or b""
    if isinstance(raw, bytes):
        raw = raw.decode("utf-8", errors="replace")
    last = "before first CLI event"
    for line in raw.splitlines():
        try:
            event = json.loads(line)
        except json.JSONDecodeError:
            continue
        last = event.get("type", last)
        if last == "error" and "message" in event:
            last = event["message"][:240]
    return last


def run_case(case, skills, skill_text, path, *, model=MODEL, judge_model=JUDGE_MODEL, effort=EFFORT):
    run = prepare(case, skills, None, quiet=True)
    command = cli_command(run, skill_text, model=model, effort=effort)
    record = {"case": case["id"], "fixture_sha256": case_digest(case), "status": "running",
              "turn_usage": [], "transcript": []}
    write_attempt(path, record, first=True)
    thread = None
    try:
        for number, turn in enumerate(case["turns"], 1):
            approval = None
            if turn.get("bind_approval"):
                approval = run / f"approved-{number}.txt"
                approval.write_text(approved_draft(record["transcript"], case["id"], number), encoding="utf-8")
            user = arm(case, run, number, approval, quiet=True)
            answer = run / f"answer-{number}.txt"
            invocation = [*command, "--json", "-o", str(answer)]
            if thread:
                invocation.extend(["resume", thread])
            started = time.monotonic_ns()
            try:
                output = subprocess.run([*invocation, "-"], input=user, text=True, encoding="utf-8",
                                        capture_output=True, timeout=180)
            except subprocess.TimeoutExpired as error:
                raise ValueError(f"T{number}: Codex timed out after {error.timeout:g} seconds ({timeout_phase(error)})") from error
            elapsed = (time.monotonic_ns() - started) // 1_000_000
            if output.returncode:
                raise ValueError(f"T{number}: Codex exited {output.returncode}: {output.stderr.strip()[-1400:]}")
            stream = [json.loads(line) for line in output.stdout.splitlines()]
            confirmed = next((event["thread_id"] for event in stream if event["type"] == "thread.started"), None)
            if not confirmed or (thread and confirmed != thread):
                raise ValueError(f"T{number}: unexpected resumed thread")
            thread = confirmed
            completed = [event for event in stream if event["type"] == "turn.completed" and "usage" in event]
            if len(completed) != 1:
                raise ValueError(f"T{number}: missing completion metrics")
            activity = [event["item"] for event in stream if event["type"] == "item.completed"
                        and event["item"]["type"] != "reasoning"]
            record["transcript"].append({"user": user, "assistant": answer.read_text(encoding="utf-8"),
                                         "activity": activity})
            record["turn_usage"].append({"turn": number, "active_ms": elapsed, **codex_usage(completed)})
            record["mcp_events"] = events(run)
            write_attempt(path, record)
            print(f"{case['id']} turn {number}/{len(case['turns'])}", flush=True)
        record["mcp"] = check_report(case, run)
        record["evidence"] = replay_evidence(case, {"turns": record.pop("transcript")}, run)
        record["status"] = "unjudged"
        write_attempt(path, record)
        judge_case(case, record, path, judge_model=judge_model, effort=effort)
    except (KeyError, OSError, ValueError, subprocess.SubprocessError) as error:
        record["error"] = str(error)
        if record["status"] == "running":
            record["status"] = "incomplete"
        write_attempt(path, record)
        print(f"{case['id']}: {error}", file=sys.stderr, flush=True)
    finally:
        shutil.rmtree(run)


def judge_case(case, record, path, *, judge_model=JUDGE_MODEL, effort=EFFORT):
    record["judge"] = judge(case, record["evidence"], judge_model, effort, None, ("transcript", "activity"))
    record.pop("error", None)
    record["status"] = "complete"
    write_attempt(path, record)
    print(f"{case['id']}: MCP={record['mcp']['mcp_trace_passed']} LLM={record['judge']['llm_passed']}", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("name", help="An attempt directory name such as 000-baseline")
    parser.add_argument("--only", nargs="+")
    parser.add_argument("--jobs", type=int, default=5)
    parser.add_argument("--skills", type=Path, default=HERE.parents[1] / "plugins/coffee-chat/skills")
    parser.add_argument("--model", default=MODEL)
    parser.add_argument("--judge-model", default=JUDGE_MODEL)
    parser.add_argument("--effort", default=EFFORT)
    parser.add_argument("--results-dir", type=Path, default=HARD_RESULTS)
    recovery = parser.add_mutually_exclusive_group()
    recovery.add_argument("--rejudge", action="store_true", help="Judge existing unjudged outputs without new candidate calls")
    recovery.add_argument("--retry-incomplete", action="store_true", help="Archive incomplete runs and retry in fresh chats")
    args = parser.parse_args()
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9-]*", args.name) or args.jobs < 1:
        parser.error("Use a simple attempt name and positive --jobs")
    case_map = {name: case for name, case in load_cases(None).items()
                if case["split"].startswith("hard-") or case["split"] == "production-hard"}
    selected = list(dict.fromkeys(args.only)) if args.only else list(case_map)
    if unknown := set(selected) - case_map.keys():
        parser.error(f"Unknown hard cases: {', '.join(sorted(unknown))}")
    if not args.only and args.name != "000-baseline":
        selected = [key for key in selected if case_map[key]["split"] == "hard-development"]
    target = args.results_dir / args.name
    target.mkdir(parents=True, exist_ok=True)
    settings = target / "settings.json"
    skill_bytes = {name: (args.skills / name / "SKILL.md").read_bytes() for name in ("brew", "roast")}
    config = {"candidate": args.model, "judge": args.judge_model, "effort": args.effort, "mode": "text mock MCP",
              "parallel_cases": args.jobs, "codex_version": subprocess.check_output(["codex", "--version"], text=True).strip(),
              "fixture_sha256": {key: case_digest(value) for key, value in case_map.items()},
              "skill_sha256": {name: hashlib.sha256(content).hexdigest() for name, content in skill_bytes.items()}}
    if settings.exists():
        if read_json(settings) != config:
            raise ValueError("This attempt already has different settings")
    else:
        write_attempt(settings, config, first=True)
    with ThreadPoolExecutor(max_workers=args.jobs) as pool:
        jobs = []
        for name in selected:
            case = case_map[name]
            path = target / f"{name}.json"
            if args.rejudge:
                if path.exists() and (record := read_json(path))["status"] == "unjudged":
                    jobs.append(pool.submit(judge_case, case, record, path, judge_model=args.judge_model, effort=args.effort))
                continue
            if path.exists():
                if not args.retry_incomplete or read_json(path)["status"] != "incomplete":
                    continue
                history = target / "retry-history"
                history.mkdir(exist_ok=True)
                stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
                path.rename(history / f"{path.stem}-{stamp}.json")
            jobs.append(pool.submit(
                run_case, case, args.skills, skill_bytes[case["skill"]].decode(), path,
                model=args.model, judge_model=args.judge_model, effort=args.effort,
            ))
        for job in as_completed(jobs):
            job.result()
    states = {name: read_json(target / f"{name}.json")["status"] if (target / f"{name}.json").exists() else "missing"
              for name in selected}
    print(json.dumps(states, ensure_ascii=False), flush=True)
    return 0 if all(status == "complete" for status in states.values()) else 2


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (KeyError, OSError, ValueError, subprocess.SubprocessError) as error:
        print(error, file=sys.stderr)
        sys.exit(2)
