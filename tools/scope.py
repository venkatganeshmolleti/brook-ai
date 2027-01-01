"""Scope & Safety Gate backed by config/scope.yaml."""

from __future__ import annotations

import fnmatch
import ipaddress
import socket
import urllib.parse
from pathlib import Path
from typing import Any

import yaml

DEFAULT_SCOPE_PATH = Path(__file__).resolve().parent.parent / "config" / "scope.yaml"


class ScopeError(PermissionError):
    """Raised when a target or path violates config/scope.yaml."""


class ScopeGate:
    def __init__(self, scope_path: Path | str = DEFAULT_SCOPE_PATH) -> None:
        self.scope_path = Path(scope_path)
        self.config = self._load()

    def _load(self) -> dict[str, Any]:
        if not self.scope_path.exists():
            return {}
        data = yaml.safe_load(self.scope_path.read_text(encoding="utf-8")) or {}
        return data if isinstance(data, dict) else {}

    def reload(self) -> None:
        self.config = self._load()

    def check_path(self, target_path: str | Path) -> tuple[bool, str]:
        raw = str(target_path or "").strip()
        if not raw:
            return False, "Empty path"
        try:
            resolved = Path(raw).expanduser().resolve()
        except Exception as exc:
            return False, f"Invalid path: {exc}"

        fs = self.config.get("filesystem", {})
        blocked = fs.get("blocked_substrings", [])
        norm_str = str(resolved).lower().replace("\\", "/")
        for sub in blocked:
            if sub.lower().replace("\\", "/") in norm_str:
                return False, f"Blocked sensitive path segment: {sub}"

        allowed_roots = list(fs.get("allowed_paths", []))
        # Always allow the Brook project's own directory (cross-platform CI & local)
        allowed_roots.append(str(Path(__file__).resolve().parent.parent))
        for root in allowed_roots:
            try:
                root_res = Path(root).expanduser().resolve()
                if resolved == root_res or root_res in resolved.parents:
                    return True, f"Path within allowlisted root: {root_res}"
            except Exception:
                continue

        return False, f"Path '{resolved}' is outside config/scope.yaml allowed_paths"

    def check_target(self, target: str) -> tuple[bool, str]:
        raw = str(target or "").strip()
        if not raw:
            return False, "Empty target"

        host = raw
        if "://" in raw:
            parsed = urllib.parse.urlparse(raw)
            host = parsed.hostname or ""
        elif ":" in raw and not raw.startswith("["):
            host = raw.split(":", 1)[0]
        host = host.strip().lower()
        if not host:
            return False, "Could not parse target host"

        net = self.config.get("network", {})
        # 1. Check IP / CIDR
        try:
            ip_obj = ipaddress.ip_address(host)
            for cidr in net.get("allowed_cidrs", []):
                if ip_obj in ipaddress.ip_network(cidr, strict=False):
                    return True, f"IP {host} matched allowed CIDR {cidr}"
            return False, f"IP {host} is outside allowed_cidrs"
        except ValueError:
            pass

        # 2. Check domain / wildcard AND verify resolved IP against allowed_cidrs (prevents SSRF/rebinding)
        domain_matched = any(fnmatch.fnmatch(host, pat.lower()) for pat in net.get("allowed_domains", []))
        if not domain_matched:
            return False, f"Domain '{host}' is not in config/scope.yaml allowed_domains"

        try:
            infos = socket.getaddrinfo(host, None)
            resolved_ips = {info[4][0].split("%")[0] for info in infos if info[4]}
            cidrs = [ipaddress.ip_network(c, strict=False) for c in net.get("allowed_cidrs", [])]
            for rip in resolved_ips:
                ip_obj = ipaddress.ip_address(rip)
                if not any(ip_obj in net_c for net_c in cidrs):
                    return False, f"Domain '{host}' resolved to out-of-scope IP {rip}"
            return True, f"Domain '{host}' and resolved IPs {sorted(resolved_ips)} within scope"
        except socket.gaierror:
            return True, f"Domain '{host}' matched allowlist (DNS unresolved offline)"

    def needs_confirmation(self, tool_name: str, is_network: bool = False, is_write: bool = False) -> bool:
        conf = self.config.get("confirmation", {})
        if tool_name in set(conf.get("read_only_tools", [])):
            return False
        if is_network and conf.get("require_for_network_targets", True):
            return True
        if is_write and conf.get("require_for_file_writes", True):
            return True
        return False
