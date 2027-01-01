"""Parse Nmap XML/JSON outputs or security/server log files into structured summaries."""

from __future__ import annotations

import json
import re
import xml.etree.ElementTree as ET
from collections import Counter
from pathlib import Path
from typing import Any

from .scope import ScopeGate


def _parse_nmap_xml(raw: str) -> dict[str, Any]:
    root = ET.fromstring(raw)
    hosts = []
    for host in root.findall("host"):
        status_el = host.find("status")
        state = status_el.attrib.get("state", "unknown") if status_el is not None else "unknown"
        addrs = [a.attrib.get("addr", "") for a in host.findall("address") if a.attrib.get("addr")]
        ports = []
        ports_el = host.find("ports")
        if ports_el is not None:
            for p in ports_el.findall("port"):
                st = p.find("state")
                if st is None or st.attrib.get("state") != "open":
                    continue
                svc = p.find("service")
                ports.append({
                    "port": int(p.attrib.get("portid", 0)),
                    "proto": p.attrib.get("protocol", "tcp"),
                    "service": svc.attrib.get("name", "") if svc is not None else "",
                    "product": svc.attrib.get("product", "") if svc is not None else "",
                    "version": svc.attrib.get("version", "") if svc is not None else "",
                })
        hosts.append({"addresses": addrs, "state": state, "open_ports": ports})
    return {"ok": True, "format": "nmap_xml", "host_count": len(hosts), "hosts": hosts}


def _parse_log_text(raw: str) -> dict[str, Any]:
    lines = raw.splitlines()
    levels = Counter()
    ips = Counter()
    sample_errors = []
    ip_re = re.compile(r"\b(?:\d{1,3}\.){3}\d{1,3}\b")
    for line in lines:
        low = line.lower()
        if "error" in low or "exception" in low or "critical" in low:
            levels["ERROR"] += 1
            if len(sample_errors) < 8:
                sample_errors.append(line[:200])
        elif "warn" in low:
            levels["WARN"] += 1
        elif "401" in low or "403" in low or "denied" in low or "unauthorized" in low:
            levels["AUTH_DENIED"] += 1
        for m in ip_re.findall(line):
            ips[m] += 1
    return {
        "ok": True,
        "format": "log",
        "total_lines": len(lines),
        "counts": dict(levels),
        "top_ips": ips.most_common(8),
        "sample_errors": sample_errors,
    }


def artifact_parser(file_path: str | Path, scope: ScopeGate | None = None) -> dict[str, Any]:
    """Parse an allowlisted Nmap XML/JSON or log artifact into a structured summary."""
    gate = scope or ScopeGate()
    allowed, reason = gate.check_path(file_path)
    if not allowed:
        return {"ok": False, "blocked": True, "error": reason}

    p = Path(file_path).expanduser().resolve()
    if not p.is_file():
        return {"ok": False, "error": f"File not found: {p}"}
    if p.stat().st_size > 10 * 1024 * 1024:
        return {"ok": False, "error": "Artifact exceeds 10 MB limit"}

    raw = p.read_text(encoding="utf-8", errors="ignore")
    stripped = raw.lstrip()
    if p.suffix.lower() == ".xml" or stripped.startswith("<"):
        try:
            res = _parse_nmap_xml(raw)
            res["file"] = p.name
            return res
        except ET.ParseError as exc:
            return {"ok": False, "error": f"Invalid XML: {exc}"}

    if p.suffix.lower() == ".json" or stripped.startswith("{") or stripped.startswith("["):
        try:
            parsed = json.loads(raw)
            return {"ok": True, "format": "json", "file": p.name, "keys": list(parsed.keys())[:20] if isinstance(parsed, dict) else f"array[{len(parsed)}]", "preview": parsed if len(raw) < 2000 else None}
        except json.JSONDecodeError:
            pass

    res = _parse_log_text(raw)
    res["file"] = p.name
    return res
