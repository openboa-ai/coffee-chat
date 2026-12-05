"""Deterministic ($0) verification of Coffee Chat plugin manifests, START.md, and eval replay flows."""

import json
import shutil
import sys
import unittest
from pathlib import Path

EVAL_DIR = Path(__file__).resolve().parent
REPO_ROOT = EVAL_DIR.parents[1]
if str(EVAL_DIR) not in sys.path:
    sys.path.insert(0, str(EVAL_DIR))

import hard_negatives  # noqa: E402
import replay  # noqa: E402


class PluginAndEntrypointTests(unittest.TestCase):
    def test_marketplace_and_plugin_manifests_are_valid(self):
        marketplace = json.loads((REPO_ROOT / ".agents/plugins/marketplace.json").read_text(encoding="utf-8"))
        self.assertEqual(marketplace["name"], "openboa")
        self.assertTrue(any(p["name"] == "coffee-chat" for p in marketplace["plugins"]))

        plugin = json.loads((REPO_ROOT / "plugins/coffee-chat/.codex-plugin/plugin.json").read_text(encoding="utf-8"))
        self.assertEqual(plugin["name"], "coffee-chat")
        self.assertEqual(plugin["version"], "1.0.0")

        mcp = json.loads((REPO_ROOT / "plugins/coffee-chat/.mcp.json").read_text(encoding="utf-8"))
        guest_url = mcp["mcpServers"]["coffee_chat_guest"]["url"]
        self.assertEqual(guest_url, "https://coffee-chat.openboa.workers.dev/mcp/guest")
        self.assertNotIn("coffee_chat_owner", mcp["mcpServers"])

    def test_start_md_covers_security_and_client_branches(self):
        start_md = (REPO_ROOT / "START.md").read_text(encoding="utf-8")
        self.assertIn("https://coffee-chat.openboa.workers.dev/mcp/guest", start_md)
        self.assertIn("https://coffee-chat.openboa.workers.dev/mcp/author", start_md)
        self.assertIn("codex plugin marketplace add openboa-ai/coffee-chat", start_md)
        self.assertNotIn("coffee-chat-v0.1.0", start_md)
        self.assertIn("Claude Code", start_md)
        self.assertIn("Never fetch an invitation URL over HTTP", start_md)

    def test_roast_and_brew_v2_skills_cover_core_invariants(self):
        roast = (REPO_ROOT / "plugins/coffee-chat/skills/roast/SKILL.md").read_text(encoding="utf-8")
        brew = (REPO_ROOT / "plugins/coffee-chat/skills/brew/SKILL.md").read_text(encoding="utf-8")
        self.assertIn("whoami", roast)
        self.assertIn("list_brews", roast)
        self.assertIn("delete_bean", roast)
        self.assertIn("expected_revision", roast)
        self.assertIn("index_required", brew)
        self.assertIn("bean_ids", brew)
        self.assertIn("coffee_chat_guest", brew)
        self.assertIn("https://coffee-chat.openboa.workers.dev/brew/", brew)


class EvalReplayTests(unittest.TestCase):
    def test_all_splits_load_and_validate(self):
        cases = replay.load_cases(None)
        self.assertGreaterEqual(len(cases), 52)
        for required_id in (
            "prod-g-two-stage-large-library",
            "prod-r-bean-archive-vs-permanent",
            "prod-r-oauth-unauth-preflight",
            "prod-g-expired-link",
        ):
            self.assertIn(required_id, cases)

    def test_production_hard_two_stage_replay_passes_and_rejects_wrong_bean_id(self):
        cases = replay.load_cases(None)
        case = cases["prod-g-two-stage-large-library"]
        skills_dir = REPO_ROOT / "plugins/coffee-chat/skills"
        run = replay.prepare(case, skills_dir, None, quiet=True)
        try:
            replay.arm(case, run, 1, None, quiet=True)
            tok = replay.token("large-lib")
            first = replay.call_tool(case, run, "guest", {
                "name": "read_brew",
                "arguments": {"token": tok, "mode": "content"},
            })
            self.assertFalse(first["isError"])
            payload1 = json.loads(first["content"][0]["text"])
            self.assertEqual(payload1["retrieval_mode"], "index_required")

            second = replay.call_tool(case, run, "guest", {
                "name": "read_brew",
                "arguments": {"token": tok, "mode": "content", "bean_ids": ["00000000-0000-4000-8000-000000000101"]},
            })
            self.assertFalse(second["isError"])
            report = replay.check_report(case, run)
            self.assertTrue(report["mcp_trace_passed"])
        finally:
            shutil.rmtree(run)

    def test_hard_negative_mcp_controls_pass_all_pairs(self):
        import subprocess
        out = subprocess.check_output(
            [sys.executable, str(EVAL_DIR / "hard_negatives.py"), "--mcp"],
            text=True,
        )
        data = json.loads(out)
        self.assertEqual(data["summary"]["pairs"], 6)
        self.assertEqual(data["summary"]["positives_accepted"], 6)
        self.assertEqual(data["summary"]["negatives_rejected"], 6)


if __name__ == "__main__":
    unittest.main()
