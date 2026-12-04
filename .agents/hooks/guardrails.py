"""Deterministic PreToolUse safety and test-count guardrails for rambit."""

from __future__ import annotations

import json
import os
import re
import sys
from typing import Any

PROTECTED_PATH_PREFIXES = (
    ".github/workflows/",
    ".agents/hooks/",
)

PROTECTED_EXACT_PATHS = {
    ".agents/hooks.json",
    ".ci/test-count-baseline.txt",
    ".ci/check-test-count.mjs",
}

DENIED_PATH_SEGMENTS = ("/.ssh/", "/.aws/", "/.gnupg/")

TEST_FILE_RE = re.compile(r"\.(test|spec)\.(ts|tsx|js|jsx|mjs|cjs)$", re.IGNORECASE)
TEST_CASE_RE = re.compile(r"\b(it|test)\s*\(")

FORCE_PUSH_MAIN_RE = re.compile(
    r"\bgit\s+push\b[^\n]*?(?:--force-with-lease|--force|-f)\b", re.IGNORECASE
)
MAIN_TARGET_RE = re.compile(r"\b(?:main|master)\b", re.IGNORECASE)
HARD_RESET_RE = re.compile(r"\bgit\s+reset\s+--hard\b", re.IGNORECASE)
DELETE_MAIN_BRANCH_RE = re.compile(
    r"\bgit\s+branch\s+-D\s+(?:main|master)\b", re.IGNORECASE
)
GIT_CLEAN_FDX_RE = re.compile(r"\bgit\s+clean\s+-[a-z]*f[a-z]*d[a-z]*x\b", re.IGNORECASE)
DANGEROUS_RM_RE = re.compile(
    r"(?:rm\s+-rf\s+(?:/|~|\.\.)(?:\s|$)|Remove-Item\b[^\n]*-Recurse[^\n]*-Force[^\n]*(?:[A-Za-z]:\\|~|\.\.)(?:\s|$))",
    re.IGNORECASE,
)
CRED_ACCESS_RE = re.compile(r"(?:^|[\s/\\'\"]+)\.(?:ssh|aws|gnupg)(?:[/\\'\"]|$)", re.IGNORECASE)
NO_VERIFY_RE = re.compile(r"\bgit\s+(?:commit|push)\b[^\n]*--no-verify\b", re.IGNORECASE)
GH_BRANCH_PROTECTION_RE = re.compile(
    r"\bgh\s+api\b[^\n]*(?:protection|rulesets)\b", re.IGNORECASE
)


def _arg(args: dict[str, Any], *names: str) -> Any:
    for name in names:
        if name in args:
            return args[name]
    lower_map = {k.lower(): v for k, v in args.items()}
    for name in names:
        if name.lower() in lower_map:
            return lower_map[name.lower()]
    return None


def _normalize_path(raw_path: str, cwd: str = "") -> str:
    norm = raw_path.replace("\\", "/").strip()
    if cwd:
        cwd_norm = cwd.replace("\\", "/").rstrip("/")
        if norm.lower().startswith(cwd_norm.lower() + "/"):
            norm = norm[len(cwd_norm) + 1 :]
    if len(norm) >= 2 and norm[1] == ":":
        norm = norm[2:]
    return norm


def _count_test_cases(text: str) -> int:
    return len(TEST_CASE_RE.findall(text or ""))


def evaluate_run_command(command: str) -> dict[str, str]:
    if not command:
        return {"decision": "allow"}

    if FORCE_PUSH_MAIN_RE.search(command) and (
        MAIN_TARGET_RE.search(command) or "HEAD" in command
    ):
        return {
            "decision": "deny",
            "reason": "Blocked force-push to main/master. Open a PR on a feature branch instead.",
        }
    if HARD_RESET_RE.search(command):
        return {
            "decision": "deny",
            "reason": "Blocked `git reset --hard` to protect uncommitted work.",
        }
    if DELETE_MAIN_BRANCH_RE.search(command):
        return {
            "decision": "deny",
            "reason": "Blocked deleting main/master branch.",
        }
    if GIT_CLEAN_FDX_RE.search(command):
        return {
            "decision": "deny",
            "reason": "Blocked `git clean -fdx` because it wipes ignored local files like AGENTS.local.md and .env.",
        }
    if DANGEROUS_RM_RE.search(command):
        return {
            "decision": "deny",
            "reason": "Blocked recursive deletion targeting root, home, or parent directory.",
        }
    if CRED_ACCESS_RE.search(command):
        return {
            "decision": "deny",
            "reason": "Blocked shell access to credential directories (.ssh, .aws, .gnupg).",
        }

    if NO_VERIFY_RE.search(command):
        return {
            "decision": "force_ask",
            "reason": "Bypassing git hooks with `--no-verify` requires explicit user approval.",
        }
    if GH_BRANCH_PROTECTION_RE.search(command):
        return {
            "decision": "force_ask",
            "reason": "Modifying GitHub branch protection or rulesets requires explicit user approval.",
        }

    return {"decision": "allow"}


def evaluate_file_write(
    tool_name: str, args: dict[str, Any], cwd: str = "", disk_content: str | None = None
) -> dict[str, str]:
    raw_path = str(_arg(args, "Path", "path", "TargetFile") or "")
    if not raw_path:
        return {"decision": "allow"}

    rel_or_norm = _normalize_path(raw_path, cwd)
    lower_norm = "/" + rel_or_norm.lstrip("/").lower()

    for seg in DENIED_PATH_SEGMENTS:
        if seg in lower_norm:
            return {
                "decision": "deny",
                "reason": f"Blocked writing to sensitive credential path ({raw_path}).",
            }
    if lower_norm.endswith("/.env.production") or lower_norm == "/.env.production":
        return {
            "decision": "deny",
            "reason": "Blocked writing directly to .env.production.",
        }

    rel_clean = rel_or_norm.lower()
    while rel_clean.startswith("./"):
        rel_clean = rel_clean[2:]
    rel_clean = rel_clean.lstrip("/")

    if (
        rel_clean in PROTECTED_EXACT_PATHS
        or any(rel_clean.startswith(prefix) for prefix in PROTECTED_PATH_PREFIXES)
        or any(lower_norm.endswith("/" + exact) for exact in PROTECTED_EXACT_PATHS)
        or any(("/" + prefix) in lower_norm for prefix in PROTECTED_PATH_PREFIXES)
    ):
        return {
            "decision": "force_ask",
            "reason": f"Modifying protected harness/CI file `{rel_clean}` requires explicit user confirmation.",
        }

    if TEST_FILE_RE.search(rel_clean):
        if tool_name == "edit_file":
            edits = _arg(args, "Edits", "edits")
            if isinstance(edits, list) and edits:
                before = sum(_count_test_cases(str(e.get("Target", ""))) for e in edits if isinstance(e, dict))
                after = sum(_count_test_cases(str(e.get("Replacement", ""))) for e in edits if isinstance(e, dict))
            else:
                before = _count_test_cases(str(_arg(args, "Target", "target") or ""))
                after = _count_test_cases(str(_arg(args, "Replacement", "replacement") or ""))
            if after < before:
                return {
                    "decision": "force_ask",
                    "reason": f"Edit reduces test cases in `{rel_clean}` ({before} -> {after}). Confirm intentional test removal.",
                }
        elif tool_name == "write_file":
            existing = disk_content
            if existing is None and os.path.isfile(raw_path):
                try:
                    with open(raw_path, "r", encoding="utf-8", errors="ignore") as f:
                        existing = f.read()
                except OSError:
                    existing = None
            if existing is not None:
                before = _count_test_cases(existing)
                after = _count_test_cases(str(_arg(args, "Content", "content") or ""))
                if after < before:
                    return {
                        "decision": "force_ask",
                        "reason": f"Overwrite reduces test cases in `{rel_clean}` ({before} -> {after}). Confirm intentional test removal.",
                    }

    return {"decision": "allow"}


def evaluate_payload(payload: dict[str, Any]) -> dict[str, str]:
    tool_call = payload.get("toolCall") or {}
    tool_name = str(tool_call.get("name") or "").lower()
    args = tool_call.get("args") or {}
    cwd = str(payload.get("cwd") or "")

    if tool_name == "run_command":
        cmd = str(_arg(args, "CommandLine", "commandLine", "command") or "")
        return evaluate_run_command(cmd)
    if tool_name in ("write_file", "edit_file"):
        return evaluate_file_write(tool_name, args, cwd=cwd)
    return {"decision": "allow"}


def run_self_test() -> int:
    cwd = "c:\\Users\\james\\code\\rambit"

    assert evaluate_run_command("git push --force origin main")["decision"] == "deny"
    assert evaluate_run_command("git push -f origin main")["decision"] == "deny"
    assert evaluate_run_command("git reset --hard HEAD~1")["decision"] == "deny"
    assert evaluate_run_command("git clean -fdx")["decision"] == "deny"
    assert evaluate_run_command("cat ~/.ssh/id_rsa")["decision"] == "deny"
    assert evaluate_run_command("git commit --no-verify -m x")["decision"] == "force_ask"
    assert evaluate_run_command("gh api repos/o/r/branches/main/protection")["decision"] == "force_ask"
    assert evaluate_run_command("git push -u origin feat/x")["decision"] == "allow"
    assert evaluate_run_command("npm test")["decision"] == "allow"

    assert (
        evaluate_file_write(
            "edit_file",
            {"Path": "c:\\Users\\james\\code\\rambit\\.github\\workflows\\ci.yml"},
            cwd=cwd,
        )["decision"]
        == "force_ask"
    )
    assert (
        evaluate_file_write(
            "write_file",
            {"Path": "c:\\Users\\james\\code\\rambit\\.agents\\hooks.json"},
            cwd=cwd,
        )["decision"]
        == "force_ask"
    )
    assert (
        evaluate_file_write(
            "edit_file",
            {"Path": "c:\\Users\\james\\code\\rambit\\.ci\\test-count-baseline.txt"},
            cwd=cwd,
        )["decision"]
        == "force_ask"
    )
    assert (
        evaluate_file_write(
            "write_file",
            {"Path": "C:\\Users\\james\\.ssh\\config"},
            cwd=cwd,
        )["decision"]
        == "deny"
    )
    assert (
        evaluate_file_write(
            "edit_file",
            {
                "Path": "c:\\Users\\james\\code\\rambit\\tests\\unit\\math.test.ts",
                "Target": "it('adds', () => {});\nit('subs', () => {});",
                "Replacement": "it('adds', () => {});",
            },
            cwd=cwd,
        )["decision"]
        == "force_ask"
    )
    assert (
        evaluate_file_write(
            "edit_file",
            {
                "Path": "c:\\Users\\james\\code\\rambit\\tests\\unit\\math.test.ts",
                "Target": "it('adds', () => {});",
                "Replacement": "it('adds', () => {});\nit('muls', () => {});",
            },
            cwd=cwd,
        )["decision"]
        == "allow"
    )
    assert (
        evaluate_file_write(
            "write_file",
            {
                "Path": "c:\\Users\\james\\code\\rambit\\tests\\unit\\math.test.ts",
                "Content": "it('only one', () => {});",
            },
            cwd=cwd,
            disk_content="it('a', () => {});\ntest('b', () => {});",
        )["decision"]
        == "force_ask"
    )
    assert (
        evaluate_file_write(
            "write_file",
            {
                "Path": "c:\\Users\\james\\code\\rambit\\src\\domain\\calc.ts",
                "Content": "export const x = 1;",
            },
            cwd=cwd,
        )["decision"]
        == "allow"
    )

    print("guardrails.py self-test: 17/17 assertions passed")
    return 0


def main() -> int:
    if "--self-test" in sys.argv[1:]:
        return run_self_test()

    try:
        raw = sys.stdin.read()
        payload = json.loads(raw) if raw.strip() else {}
        result = evaluate_payload(payload)
    except Exception as exc:  # noqa: BLE001 - hook must never crash without JSON output
        result = {
            "decision": "ask",
            "reason": f"Guardrail hook parse error: {exc}",
        }

    sys.stdout.write(json.dumps(result))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
