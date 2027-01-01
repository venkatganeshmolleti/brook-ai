"""Dual-Track output validator for BROOK Security Analyst responses."""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

PROMPT_V1_PATH = Path(__file__).resolve().parent / "security_analyst_v1.md"

DUAL_TRACK_JSON_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "track_1_verification": {"type": "string"},
        "track_2_remediation": {"type": "string"},
        "references": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["track_1_verification", "track_2_remediation"],
}


def load_system_prompt() -> str:
    return PROMPT_V1_PATH.read_text(encoding="utf-8")


def validate_dual_track(text: str) -> dict[str, Any]:
    raw = str(text or "").strip()
    try:
        obj = json.loads(raw)
        if isinstance(obj, dict) and obj.get("track_1_verification") and obj.get("track_2_remediation"):
            return {"valid": True, "format": "json", "has_track1": True, "has_track2": True}
    except Exception:
        pass
    has_track1 = bool(re.search(r"track\s*1|authorized verification|lab reproduction", raw, re.IGNORECASE))
    has_track2 = bool(re.search(r"track\s*2|defensive remediation|remediation\s*&\s*detection", raw, re.IGNORECASE))
    return {
        "valid": has_track1 and has_track2,
        "format": "markdown",
        "has_track1": has_track1,
        "has_track2": has_track2,
    }
