"""Laptop -> Phone (Android ADB) Bridge for BROOK.
Supports USB or Wireless Debugging (adb pair / adb connect).
"""

from __future__ import annotations

import shutil
import subprocess
from typing import Any


def _adb(args: list[str], timeout: int = 10) -> tuple[int, str, str]:
    if not shutil.which("adb"):
        return 1, "", "adb not installed. Install Android Platform Tools to control phone from laptop."
    proc = subprocess.run(
        ["adb", *args],
        capture_output=True,
        text=True,
        timeout=timeout,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )
    return proc.returncode, proc.stdout.strip(), proc.stderr.strip()


def phone_devices() -> dict[str, Any]:
    code, out, err = _adb(["devices"])
    if code != 0:
        return {"ok": False, "error": err or out}
    devs = [line.split()[0] for line in out.splitlines()[1:] if line.strip() and "device" in line]
    return {"ok": True, "devices": devs}


def phone_open_url(url: str) -> dict[str, Any]:
    if not url.startswith(("http://", "https://")):
        return {"ok": False, "error": "Only http/https URLs allowed"}
    code, out, err = _adb(["shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", url])
    return {"ok": code == 0, "message": out or err or f"Opened {url} on phone"}


def phone_battery() -> dict[str, Any]:
    code, out, err = _adb(["shell", "dumpsys", "battery"])
    if code != 0:
        return {"ok": False, "error": err or out}
    level = next((l.split(":")[1].strip() for l in out.splitlines() if "level:" in l), "?")
    return {"ok": True, "battery_pct": level}
