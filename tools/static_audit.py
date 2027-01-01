"""Local static security & config audit (uses Semgrep/Bandit if installed + built-in rules)."""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
from pathlib import Path
from typing import Any

from .scope import ScopeGate

SKIP_DIRS = {".git", "node_modules", ".venv", "venv", "__pycache__", "data", "dist", "build"}
SCAN_EXTS = {".py", ".js", ".ts", ".jsx", ".tsx", ".html", ".yaml", ".yml", ".json", ".env"}

BUILTIN_RULES = [
    ("CWE-78", "HIGH", "Possible OS command injection (shell=True)", re.compile(r"subprocess\.\w+\([^)]*shell\s*=\s*True")),
    ("CWE-95", "HIGH", "Dynamic code execution (eval/exec)", re.compile(r"\b(?:eval|exec)\s*\(")),
    ("CWE-798", "HIGH", "Possible hardcoded API key or secret", re.compile(r"""(?:api[_-]?key|secret|password|token)\s*[:=]\s*["'](?:sk-[A-Za-z0-9_-]{12,}|AIza[0-9A-Za-z_-]{20,}|gsk_[A-Za-z0-9]{16,}|ghp_[A-Za-z0-9]{20,})["']""")),
    ("CWE-502", "HIGH", "Unsafe YAML load without SafeLoader", re.compile(r"\byaml\.load\s*\([^)]*\)(?!.*SafeLoader)")),
    ("CWE-295", "MEDIUM", "TLS certificate verification disabled (verify=False)", re.compile(r"verify\s*=\s*False")),
    ("CWE-89", "HIGH", "Possible SQL string interpolation in execute()", re.compile(r"""\.execute\s*\(\s*f["']|\.execute\s*\([^)]*%\s*\(""")),
    ("CWE-79", "MEDIUM", "Potential DOM XSS sink (innerHTML assignment)", re.compile(r"\.innerHTML\s*=\s*(?!['\"]\s*['\"])")),
    ("CWE-327", "LOW", "Legacy hash (MD5/SHA1) — verify not used for passwords/signatures", re.compile(r"hashlib\.(?:md5|sha1)\s*\(")),
]


def _run_external_bandit(target: Path) -> list[dict[str, Any]] | None:
    if not shutil.which("bandit"):
        return None
    try:
        proc = subprocess.run(
            ["bandit", "-r", str(target), "-f", "json", "-q"],
            capture_output=True, text=True, timeout=45,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        data = json.loads(proc.stdout or "{}")
        return [
            {
                "engine": "bandit",
                "severity": r.get("issue_severity", "MEDIUM"),
                "cwe": f"CWE-{r.get('issue_cwe', {}).get('id', '?')}",
                "file": r.get("filename"),
                "line": r.get("line_number"),
                "message": r.get("issue_text"),
            }
            for r in data.get("results", [])[:40]
        ]
    except Exception:
        return None


def static_audit(target_dir: str | Path, scope: ScopeGate | None = None, max_findings: int = 40) -> dict[str, Any]:
    """Run local static analysis on an allowlisted directory or file."""
    gate = scope or ScopeGate()
    allowed, reason = gate.check_path(target_dir)
    if not allowed:
        return {"ok": False, "blocked": True, "error": reason}

    target = Path(target_dir).expanduser().resolve()
    if not target.exists():
        return {"ok": False, "error": f"Target does not exist: {target}"}

    findings: list[dict[str, Any]] = []
    engines_used = ["builtin-rules"]

    bandit_hits = _run_external_bandit(target)
    if bandit_hits is not None:
        engines_used.append("bandit")
        findings.extend(bandit_hits)

    files_scanned = 0
    file_iter = [target] if target.is_file() else (
        Path(dp) / fn
        for dp, dns, fns in os.walk(target)
        for fn in fns
        if not (dns.__setitem__(slice(None), [d for d in dns if d not in SKIP_DIRS]) or False)
    )

    for fp in file_iter:
        if fp.suffix.lower() not in SCAN_EXTS:
            continue
        try:
            if fp.stat().st_size > 512_000:
                continue
            lines = fp.read_text(encoding="utf-8", errors="ignore").splitlines()
        except OSError:
            continue
        files_scanned += 1
        for lineno, line in enumerate(lines, 1):
            for cwe, sev, msg, pat in BUILTIN_RULES:
                if pat.search(line):
                    findings.append({
                        "engine": "builtin",
                        "severity": sev,
                        "cwe": cwe,
                        "file": str(fp.relative_to(target)) if target.is_dir() else fp.name,
                        "line": lineno,
                        "message": msg,
                        "snippet": line.strip()[:140],
                    })
                    if len(findings) >= max_findings:
                        break
            if len(findings) >= max_findings:
                break
        if len(findings) >= max_findings:
            break

    counts = {"HIGH": 0, "MEDIUM": 0, "LOW": 0}
    for f in findings:
        s = str(f.get("severity", "LOW")).upper()
        counts[s] = counts.get(s, 0) + 1

    return {
        "ok": True,
        "target": str(target),
        "engines": engines_used,
        "files_scanned": files_scanned,
        "summary": counts,
        "findings": findings[:max_findings],
    }
