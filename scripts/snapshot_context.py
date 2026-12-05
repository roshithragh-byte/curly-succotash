#!/usr/bin/env python3
import json
import os
import subprocess
from pathlib import Path


def run_cmd(cmd: list[str]) -> str:
    try:
        res = subprocess.run(
            cmd, capture_output=True, text=True, timeout=3, check=False
        )
        return res.stdout.strip()
    except Exception:
        return ""


def main() -> None:
    cwd = Path.cwd()
    git_branch = run_cmd(["git", "rev-parse", "--abbrev-ref", "HEAD"])
    git_dirty = run_cmd(["git", "status", "--short"])

    snapshot = {
        "cwd": str(cwd),
        "git_branch": git_branch or "not a git repo",
        "modified_files": git_dirty.splitlines()[:15] if git_dirty else [],
        "top_level_entries": sorted([p.name for p in cwd.iterdir()])[:25],
    }
    print(json.dumps(snapshot, indent=2))


if __name__ == "__main__":
    main()
