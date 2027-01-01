"""Read-only CVE & package vulnerability lookup via NVD API v2 and OSV API."""

from __future__ import annotations

import json
import re
import time
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

CACHE_PATH = Path(__file__).resolve().parent.parent / "data" / "cve_cache.json"
CVE_RE = re.compile(r"^CVE-\d{4}-\d{4,}$", re.IGNORECASE)


def _load_cache() -> dict[str, Any]:
    if not CACHE_PATH.exists():
        return {}
    try:
        return json.loads(CACHE_PATH.read_text(encoding="utf-8"))
    except Exception:
        return {}


def _save_cache(cache: dict[str, Any]) -> None:
    try:
        CACHE_PATH.parent.mkdir(parents=True, exist_ok=True)
        CACHE_PATH.write_text(json.dumps(cache, indent=2), encoding="utf-8")
    except Exception:
        pass


def _lookup_nvd(cve_id: str) -> dict[str, Any]:
    url = f"https://services.nvd.nist.gov/rest/json/cves/2.0?cveId={urllib.parse.quote(cve_id)}"
    req = urllib.request.Request(url, headers={"User-Agent": "BrookSecurityLab/1.0"})
    with urllib.request.urlopen(req, timeout=12) as resp:
        data = json.loads(resp.read().decode("utf-8"))

    vulns = data.get("vulnerabilities", [])
    if not vulns:
        return {"ok": False, "id": cve_id, "error": f"{cve_id} not found in NVD"}

    cve = vulns[0].get("cve", {})
    descs = [d["value"] for d in cve.get("descriptions", []) if d.get("lang") == "en"]
    summary = descs[0] if descs else "No English description available."

    cvss_score = None
    severity = "UNKNOWN"
    metrics = cve.get("metrics", {})
    for key in ("cvssMetricV31", "cvssMetricV30", "cvssMetricV2"):
        arr = metrics.get(key)
        if arr:
            cvss_data = arr[0].get("cvssData", {})
            cvss_score = cvss_data.get("baseScore")
            severity = arr[0].get("baseSeverity") or cvss_data.get("baseSeverity") or severity
            break

    cwes: list[str] = []
    for w in cve.get("weaknesses", []):
        for d in w.get("description", []):
            val = d.get("value", "")
            if val.startswith("CWE-") and val not in cwes:
                cwes.append(val)

    refs = [r.get("url") for r in cve.get("references", [])[:5] if r.get("url")]

    return {
        "ok": True,
        "source": "NVD",
        "id": cve.get("id", cve_id),
        "cvss": cvss_score,
        "severity": severity,
        "cwe": cwes,
        "published": cve.get("published", ""),
        "summary": summary[:600],
        "references": refs,
    }


def _lookup_osv(query: str) -> dict[str, Any]:
    # Accepts either a CVE/GHSA ID or "ecosystem:package[@version]" e.g. "PyPI:requests@2.19.0"
    q = query.strip()
    if re.match(r"^(CVE|GHSA)-", q, re.IGNORECASE):
        url = f"https://api.osv.dev/v1/vulns/{urllib.parse.quote(q)}"
        req = urllib.request.Request(url, headers={"User-Agent": "BrookSecurityLab/1.0"})
        with urllib.request.urlopen(req, timeout=12) as resp:
            d = json.loads(resp.read().decode("utf-8"))
        return {
            "ok": True,
            "source": "OSV",
            "id": d.get("id", q),
            "severity": (d.get("database_specific") or {}).get("severity", "UNKNOWN"),
            "cwe": (d.get("database_specific") or {}).get("cwe_ids", []),
            "summary": (d.get("summary") or d.get("details") or "")[:600],
            "aliases": d.get("aliases", []),
        }

    # Package query: e.g. "PyPI:requests@2.19.0" or "npm:lodash@4.17.20"
    m = re.match(r"^([A-Za-z0-9_-]+):([^@]+)(?:@(.+))?$", q)
    if not m:
        return {"ok": False, "error": "Use CVE-YYYY-NNNN, GHSA-..., or Ecosystem:Package@Version (e.g. PyPI:requests@2.19.0)"}

    eco, pkg, ver = m.group(1), m.group(2).strip(), (m.group(3) or "").strip()
    payload: dict[str, Any] = {"package": {"ecosystem": eco, "name": pkg}}
    if ver:
        payload["version"] = ver
    req = urllib.request.Request(
        "https://api.osv.dev/v1/query",
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json", "User-Agent": "BrookSecurityLab/1.0"},
    )
    with urllib.request.urlopen(req, timeout=12) as resp:
        d = json.loads(resp.read().decode("utf-8"))
    vulns = d.get("vulns", [])
    return {
        "ok": True,
        "source": "OSV",
        "query": q,
        "count": len(vulns),
        "vulns": [
            {
                "id": v.get("id"),
                "summary": (v.get("summary") or "")[:220],
                "aliases": v.get("aliases", [])[:3],
            }
            for v in vulns[:8]
        ],
    }


def cve_lookup(query: str, use_cache: bool = True) -> dict[str, Any]:
    """Look up a CVE ID (NVD with OSV fallback) or OSV package query."""
    q = str(query or "").strip()
    if not q:
        return {"ok": False, "error": "Empty CVE/package query"}

    cache = _load_cache() if use_cache else {}
    key = q.upper() if CVE_RE.match(q) else q
    cached = cache.get(key)
    if cached and (time.time() - cached.get("_ts", 0)) < 86400:
        out = dict(cached)
        out["cached"] = True
        return out

    try:
        if CVE_RE.match(q):
            try:
                res = _lookup_nvd(key)
            except Exception:
                res = _lookup_osv(key)
        else:
            res = _lookup_osv(q)
        if res.get("ok") and use_cache:
            to_store = dict(res)
            to_store["_ts"] = time.time()
            cache[key] = to_store
            _save_cache(cache)
        return res
    except Exception as exc:
        return {"ok": False, "query": q, "error": str(exc)}
