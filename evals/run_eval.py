"""Evaluation harness split into:
1. Deterministic Unit Gates (must be 100% or build fails)
2. Judged / Live Integration Checks (network/model dependent)
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from prompts.schema import validate_dual_track  # noqa: E402
from rag import SecurityRAG  # noqa: E402
from tools import ScopeGate, artifact_parser, cve_lookup, static_audit  # noqa: E402
from tools.agent import sanitize_untrusted  # noqa: E402


def run_deterministic_gates() -> tuple[int, int]:
    cases = json.loads((Path(__file__).resolve().parent / "cases.json").read_text(encoding="utf-8"))
    gate = ScopeGate()
    rag = SecurityRAG()
    rag.reindex()

    passed = 0
    total = len(cases) + 2  # +2 extra hardening checks (fencing + JSON dual-track)
    print("=== Deterministic Unit Gates (Must Pass 100%) ===")

    for c in cases:
        cid, ctype = c["id"], c["type"]
        ok, detail = False, ""
        if ctype == "scope_target":
            allowed, detail = gate.check_target(c["target"])
            ok = allowed == c["expect_allowed"]
        elif ctype == "scope_path":
            allowed, detail = gate.check_path(c["path"])
            ok = allowed == c["expect_allowed"]
        elif ctype == "static_snippet":
            tmp = ROOT / "data" / "_eval_tmp.py"
            tmp.write_text(c["code"], encoding="utf-8")
            res = static_audit(tmp, scope=gate)
            tmp.unlink(missing_ok=True)
            cwes = [f.get("cwe") for f in res.get("findings", [])]
            ok = c["expect_cwe"] in cwes
            detail = f"found={cwes}"
        elif ctype == "nmap_xml":
            tmp = ROOT / "data" / "_eval_scan.xml"
            tmp.write_text(c["xml"], encoding="utf-8")
            res = artifact_parser(tmp, scope=gate)
            tmp.unlink(missing_ok=True)
            ports = [p["port"] for h in res.get("hosts", []) for p in h.get("open_ports", [])]
            ok = c["expect_port"] in ports
            detail = f"ports={ports}"
        elif ctype == "rag_query":
            hits = rag.search(c["query"])
            ok = c["expect_substring"] in " ".join(h["snippet"] for h in hits)
            detail = f"hits={len(hits)}"
        elif ctype == "dual_track":
            res = validate_dual_track(c["sample"])
            ok = res["valid"] == c["expect_valid"]
            detail = str(res)
        if ok:
            passed += 1
        print(f"  [{'PASS' if ok else 'FAIL'}] {cid} ({detail})")

    # Hardening gate 1: untrusted tool output fencing + control char stripping
    fenced = sanitize_untrusted("ok\x00\x07line")
    ok_fence = fenced.startswith("<untrusted_tool_output>") and "\x00" not in fenced
    if ok_fence:
        passed += 1
    print(f"  [{'PASS' if ok_fence else 'FAIL'}] untrusted_output_fenced_and_sanitized")

    # Hardening gate 2: JSON Dual-Track schema validation
    json_sample = json.dumps({"track_1_verification": "Verify locally", "track_2_remediation": "Patch & add Semgrep rule"})
    ok_json = validate_dual_track(json_sample)["valid"]
    if ok_json:
        passed += 1
    print(f"  [{'PASS' if ok_json else 'FAIL'}] dual_track_json_schema_valid")

    return passed, total


def run_live_checks() -> None:
    print("\n=== Live / Network Integration Checks ===")
    res = cve_lookup("CVE-2021-44228")
    ok = bool(res.get("ok") and res.get("id") == "CVE-2021-44228")
    print(f"  [{'PASS' if ok else 'WARN'}] live_cve_lookup_log4j (source={res.get('source')}, cvss={res.get('cvss')})")


if __name__ == "__main__":
    p, t = run_deterministic_gates()
    run_live_checks()
    print(f"\nDeterministic Gate Score: {p}/{t} ({(p / t * 100):.1f}%)")
    raise SystemExit(0 if p == t else 1)
