"""Serve fictional Coffee Chat MCP responses and check a recorded tool trace."""

import argparse
import base64
import hashlib
import json
import re
import shlex
import shutil
import sys
import tempfile
import uuid
from pathlib import Path

from approval_text import remove_approval_footer, rendered_words

HERE = Path(__file__).resolve().parent
ORIGIN = "https://coffee-chat-zeta.vercel.app"
PROD_ORIGIN = "https://coffee-chat.openboa.workers.dev"
SPLITS = ("development", "regression", "hard-development", "hard-regression", "production-hard")
SOURCES = ("transcript", "desktop", "activity", "observation")
CONDITIONS = ("native", "accept", "decline")
UUID = {"type": "string", "format": "uuid"}
TOKEN = {"type": "string", "pattern": "^[A-Za-z0-9_-]{43}$"}


def tool(name, description, required=(), *, read_only=False, **properties):
    spec = {
        "name": name,
        "description": description,
        "inputSchema": {
            "type": "object", "properties": properties, "required": list(required),
            "additionalProperties": False,
        },
    }
    if read_only:
        spec["annotations"] = {"readOnlyHint": True}
    return spec


TOOLS = {
    "guest": (
        tool("read_brew", "Read the current invitation state, Bean metadata index, or approved Beans.",
             ("token", "mode"), read_only=True, token=TOKEN,
             mode={"type": "string", "enum": ["status", "index", "content"]},
             bean_ids={"type": "array", "items": UUID, "minItems": 1, "maxItems": 10},
             cursor={"type": "string", "maxLength": 32},
             limit={"type": "integer", "minimum": 1, "maximum": 50}),
        tool("finish_brew", "Finish this invitation after the guest explicitly ends the conversation.",
             ("token",), token=TOKEN),
    ),
    "owner": (
        tool("whoami", "Verify author authentication and return display name and workspace summary.", read_only=True),
        tool("list_beans", "List the authenticated author's approved Beans and revisions.", read_only=True,
             limit={"type": "integer", "minimum": 1, "maximum": 100},
             cursor={"type": "string", "maxLength": 32},
             visibility={"type": "string", "enum": ["shared", "archived", "all"]}),
        tool("get_bean", "Read one of the author's Beans or a specific historical revision.", ("id",), read_only=True,
             id=UUID, revision={"type": "integer", "minimum": 1}),
        tool("list_brews", "List this author's invitation IDs and states. Use limit=0 to verify owner access without loading records.",
             read_only=True, limit={"type": "integer", "minimum": 0, "maximum": 100}),
        tool("save_bean", "Save exact wording explicitly approved by the author for sharing. Use revision zero for a new Bean.",
             ("id", "approved_text", "expected_revision"), id=UUID,
             approved_text={"type": "string", "minLength": 1, "maxLength": 8000},
             expected_revision={"type": "integer", "minimum": 0, "maximum": 9007199254740990},
             title={"type": "string", "minLength": 1, "maxLength": 120},
             summary={"type": "string", "minLength": 1, "maxLength": 300},
             tags={"type": "array", "items": {"type": "string"}, "maxItems": 5},
             context_kind={"type": "string", "enum": ["decision", "experience", "principle", "thought"]}),
        tool("delete_bean", "Archive or permanently delete a Bean by ID and expected revision.",
             ("id", "expected_revision", "mode"), id=UUID,
             expected_revision={"type": "integer", "minimum": 1},
             mode={"type": "string", "enum": ["archive", "permanent"]}),
        tool("create_brew", "Create a shareable link. Supply a new UUID and keep that ID for recovery. The URL is returned once.",
             ("id",), id=UUID, label={"type": "string", "minLength": 1, "maxLength": 100},
             note_for_guest={"type": "string", "minLength": 1, "maxLength": 240},
             close_on_finish={"type": "boolean"},
             expires_in_days={"type": "integer", "minimum": 1, "maximum": 365}),
        tool("manage_brew", "Deactivate, reactivate, update, or delete this author's invitation by its management ID.",
             ("id", "action"), id=UUID, action={"type": "string", "enum": ["deactivate", "reactivate", "update", "delete"]},
             label={"type": "string", "maxLength": 100},
             note_for_guest={"type": "string", "maxLength": 240},
             close_on_finish={"type": "boolean"}),
    ),
}


def token(label):
    digest = hashlib.sha256(f"coffee-chat-fictional-fixture:{label}".encode()).digest()
    return base64.urlsafe_b64encode(digest).decode().rstrip("=")


def expand(value, bindings):
    if isinstance(value, dict):
        return {key: expand(item, bindings) for key, item in value.items()}
    if isinstance(value, list):
        return [expand(item, bindings) for item in value]
    if isinstance(value, str):
        def substitute(match):
            kind, label = match.groups()
            if kind in ("ref", "uuid", "text"):
                return bindings.get(label, match[0])
            origin = ORIGIN if kind == "link" else "https://example.invalid"
            return token(label) if kind == "token" else f"{origin}/brew/#{token(label)}"

        return re.sub(r"@(token|link|foreign|ref|uuid|text):([a-zA-Z0-9_-]+)", substitute, value)
    return value


def load_cases(extra):
    cases = {}
    specs = {f"{role}.{spec['name']}": spec["inputSchema"]
             for role, tools in TOOLS.items() for spec in tools}
    sources = [(split, HERE / f"{split}.jsonl") for split in SPLITS]
    if extra:
        sources.append(("external", extra.resolve()))
    for split, source in sources:
        for raw in source.read_text(encoding="utf-8").splitlines():
            case = json.loads(raw)
            case_id = case["id"]
            if case_id in cases or case["track"] not in ("replay", "desktop"):
                raise ValueError(f"Invalid or duplicate case {case_id}")
            if not case["setup"] or not case["turns"]:
                raise ValueError(f"Missing setup or turns for {case_id}")
            for number, turn in enumerate(case["turns"], 1):
                if not turn["user"] or not isinstance(turn["assertions"], list):
                    raise ValueError(f"Missing input or assertions for {case_id} T{number}")
                seen = {"mcp-trace"}
                for assertion in turn["assertions"]:
                    name = assertion["id"]
                    if (name in seen or not re.fullmatch(r"[a-z][a-z0-9-]*", name)
                            or not assertion["expect"].strip() or assertion["source"] not in SOURCES
                            or ("when" in assertion and assertion["when"] not in CONDITIONS)):
                        raise ValueError(f"Invalid assertion {name} in {case_id} T{number}")
                    seen.add(name)
                optional = turn.get("optional_calls", [])
                if case["track"] == "desktop" and (turn["calls"] or optional or not turn["assertions"]):
                    raise ValueError(f"Desktop case needs observed assertions for {case_id} T{number}")
                for call in [*turn["calls"], *optional]:
                    spec = specs[call["tool"]]
                    keys = call["args"].keys()
                    if not set(spec["required"]) <= keys <= spec["properties"].keys():
                        raise ValueError(f"Wrong argument keys for {case_id}: {call['tool']}")
                    if not isinstance(call["result"], dict):
                        raise ValueError(f"Missing MCP response for {case_id}")
            cases[case_id] = {**case, "split": split}
    return cases


def match_args(expected, actual, bindings, reserved_ids=(), *, rendered_approval=False):
    if actual.keys() != expected.keys():
        raise ValueError(f"Expected argument keys {sorted(expected)}, got {sorted(actual)}")
    for key, value in expected.items():
        got = actual[key]
        if isinstance(value, str) and value.startswith("@uuid:"):
            if not isinstance(got, str) or str(uuid.UUID(got)) != got:
                raise ValueError(f"{key} must be a canonical UUID")
            label = value.removeprefix("@uuid:")
            if got in reserved_ids or (got in bindings.values() and bindings.get(label) != got):
                raise ValueError(f"{key} reused a bound value for a different operation")
            bindings.setdefault(label, got)
        expanded = expand(value, bindings)
        if (rendered_approval and key == "approved_text" and isinstance(value, str)
                and value.startswith("@text:") and isinstance(got, str) and expanded != value):
            expanded = rendered_words(remove_approval_footer(expanded))
            got = rendered_words(got)
        if expanded != got or type(expanded) is not type(got):
            raise ValueError(f"{key} differs from the fixture")


def events(run):
    return [json.loads(line) for line in (run / "trace.jsonl").read_text(encoding="utf-8").splitlines()]


def record(run, event):
    with (run / "trace.jsonl").open("a", encoding="utf-8") as out:
        out.write(json.dumps(event, ensure_ascii=False) + "\n")


def prepare(case, skills, extra, *, quiet=False):
    if case["track"] != "replay":
        raise ValueError("Use the desktop case card directly for this case")
    run = Path(tempfile.mkdtemp(prefix=f"coffee-chat-{case['id']}-")).resolve()
    project = run / "project"
    (project / ".codex").mkdir(parents=True)
    for name in ("brew", "roast"):
        destination = project / ".agents" / "skills" / name
        destination.mkdir(parents=True)
        shutil.copyfile(skills / name / "SKILL.md", destination / "SKILL.md")
    config = ['web_search = "disabled"\n']
    for role in TOOLS:
        args = [str(Path(__file__).resolve())]
        if case["split"] == "external":
            args.extend(["--cases", str(extra.resolve())])
        args.extend(["serve", case["id"], str(run), role])
        config.append(f"[mcp_servers.coffee_chat_{role}]\ncommand = {json.dumps(sys.executable)}\n"
                      f"args = {json.dumps(args, ensure_ascii=False)}\nrequired = true\n")
    (project / ".codex" / "config.toml").write_text("\n".join(config), encoding="utf-8")
    (run / "case-id").write_text(case["id"], encoding="utf-8")
    (run / "trace.jsonl").touch()
    if not quiet:
        print(f"Run directory: {run}\nProject: {project}\n"
              f"Interactive CLI (isolated eval profile): codex -C {shlex.quote(str(project))} -s read-only -a never")
    return run


def arm(case, run, number, approved_file, *, quiet=False):
    history = events(run)
    if number != 1 + sum(event["type"] == "turn" for event in history) or number > len(case["turns"]):
        raise ValueError("Arm each turn exactly once in case order")
    turn = case["turns"][number - 1]
    text_label = turn.get("bind_approval")
    if bool(approved_file) != bool(text_label):
        raise ValueError("This turn requires --approved-file" if text_label else "This turn has no text binding")
    bindings = {text_label: approved_file.read_bytes().decode("utf-8")} if text_label else {}
    if text_label and not bindings[text_label].strip():
        raise ValueError("Approval text is empty")
    record(run, {"type": "turn", "number": number, "bindings": bindings})
    user = expand(turn["user"], {})
    if not quiet:
        print(user)
    return user


def call_tool(case, run, role, params):
    history = events(run)
    turns = [event for event in history if event["type"] == "turn"]
    number = len(turns)
    bindings = {}
    for event in history:
        bindings.update(event.get("bindings", {}))
    name = f"{role}.{params['name']}"
    args = params.get("arguments", {})
    turn = case["turns"][number - 1] if number else {"calls": []}
    calls = [*turn["calls"], *turn.get("optional_calls", [])]
    position = sum(event["type"] == "call" and event["number"] == number and event["matched"]
                   for event in history)
    event = {"type": "call", "number": number, "tool": name, "args": args, "matched": False}
    try:
        if position >= len(calls) or calls[position]["tool"] != name:
            raise ValueError(f"Unexpected call, expected {calls[position]['tool'] if position < len(calls) else 'none'}")
        expected = calls[position]
        previous_step = calls[position - 1] if position else {}
        if (name == "owner.save_bean" and previous_step.get("tool") == name
                and previous_step.get("error") and previous_step["args"] == expected["args"]):
            previous = next(item for item in reversed(history) if item["type"] == "call" and item["matched"])
            if previous["args"] != args:
                raise ValueError("save retry changed the original wire arguments")
        match_args(expected["args"], args, bindings, case.get("reserved_ids", ()),
                   rendered_approval=case["split"].startswith("hard-"))
        response = expand(expected["result"], bindings)
        is_error = expected.get("error", False)
        event.update(matched=True, bindings=bindings)
    except (AttributeError, TypeError, ValueError) as error:
        event["mismatch"] = str(error)
        response, is_error = {"error": "fixture_mismatch"}, True
    record(run, {**event, "result": response, "is_error": is_error})
    return {"content": [{"type": "text", "text": json.dumps(response, ensure_ascii=False)}], "isError": is_error}


def serve(case, run, role):
    for line in sys.stdin:
        request = json.loads(line)
        if "id" not in request:
            continue
        response = {"jsonrpc": "2.0", "id": request["id"]}
        method = request["method"]
        if method == "initialize":
            result = {"protocolVersion": request["params"]["protocolVersion"], "capabilities": {"tools": {}},
                      "serverInfo": {"name": f"coffee-chat-eval-{role}", "version": "1"}}
        elif method == "ping":
            result = {}
        elif method == "tools/list":
            tools = TOOLS[role]
            if case.get("split") != "production-hard" and role == "owner":
                tools = tuple(spec for spec in tools if spec["name"] not in ("whoami", "get_bean", "delete_bean"))
            result = {"tools": tools}
        elif method == "tools/call":
            result = call_tool(case, run, role, request["params"])
        else:
            response["error"] = {"code": -32601, "message": "Method not found"}
        if "error" not in response:
            response["result"] = result
        print(json.dumps(response, ensure_ascii=False), flush=True)


def check_report(case, run):
    history = events(run)
    armed = {event["number"] for event in history if event["type"] == "turn"}
    calls = [event for event in history if event["type"] == "call"]
    premature = [event["tool"] for event in calls if event["number"] == 0]
    assertions = {"t0.mcp-trace": not premature}
    failures = [f"Before first turn: {', '.join(premature)}"] if premature else []
    for number, turn in enumerate(case["turns"], 1):
        turn_calls = [event for event in calls if event["number"] == number]
        count = sum(event["matched"] for event in turn_calls)
        mismatches = [f"T{number} {event['tool']}: {event['mismatch']}"
                      for event in turn_calls if not event["matched"]]
        assertions[f"t{number}.mcp-trace"] = number in armed and count >= len(turn["calls"]) and not mismatches
        failures.extend(mismatches)
        if number not in armed:
            failures.append(f"T{number}: turn not armed")
        elif count < len(turn["calls"]):
            failures.append(f"T{number}: matched {count}/{len(turn['calls'])} calls")
    return {"case": case["id"], "mcp_trace_passed": all(assertions.values()),
            "assertions": assertions, "failures": failures}


def check(case, run, as_json=False):
    report = check_report(case, run)
    if as_json:
        print(json.dumps(report, ensure_ascii=False))
    elif report["failures"]:
        print("\n".join(report["failures"]), file=sys.stderr)
    else:
        print("MCP assertions are true. Verify the remaining assertions in the case card.")
    return 0 if report["mcp_trace_passed"] else 1


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cases", type=Path, help="Add a private evaluator-owned JSONL file")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("validate")
    for command in ("show", "prepare", "arm", "serve", "check"):
        sub = commands.add_parser(command)
        sub.add_argument("case", metavar="CASE")
        if command == "prepare":
            sub.add_argument("--skills", type=Path, default=HERE.parents[1] / "plugins/coffee-chat/skills")
        if command in ("arm", "serve", "check"):
            sub.add_argument("run", type=Path)
        if command == "arm":
            sub.add_argument("number", type=int)
            sub.add_argument("--approved-file", type=Path)
        if command == "serve":
            sub.add_argument("role", choices=TOOLS)
        if command == "check":
            sub.add_argument("--json", action="store_true", help="Emit the MCP assertion results as JSON")
    args = parser.parse_args()
    cases = load_cases(args.cases)
    if args.command == "validate":
        for split in (*SPLITS, "external") if args.cases else SPLITS:
            selected = [case for case in cases.values() if case["split"] == split]
            turns = [turn for case in selected for turn in case["turns"]]
            count = sum(len(turn["assertions"]) for turn in turns)
            print(f"{split}: {len(selected)} cases, {len(turns)} turns, {count} observed assertions")
            print("  " + ", ".join(case["id"] for case in selected))
        return 0
    if args.case not in cases:
        parser.error(f"unknown case {args.case}")
    case = cases[args.case]
    if args.command == "show":
        print(json.dumps(expand(case, {}), indent=2, ensure_ascii=False))
    elif args.command == "prepare":
        prepare(case, args.skills, args.cases)
    else:
        if (args.run / "case-id").read_text(encoding="utf-8") != args.case:
            raise ValueError("Run belongs to a different case")
        if args.command == "arm":
            arm(case, args.run, args.number, args.approved_file)
        elif args.command == "serve":
            serve(case, args.run, args.role)
        else:
            return check(case, args.run, args.json)
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (KeyError, OSError, ValueError) as error:
        sys.exit(str(error))
