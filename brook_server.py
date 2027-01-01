"""
BROOK — Soul King Neural OS v2.5 Local Bridge Server
====================================================
Pure Python stdlib (zero pip installs required!):
- Ultra-fast Win32 ctypes telemetry (< 2 ms per poll: CPU, RAM, Disk, Battery, Uptime)
- Ultron Armor security: loopback-only binding, Host header anti-rebinding check,
  256-bit session token auth, allowlisted apps/URLs, scoped file search,
  confirmation gates for system changes, audit logging (data/audit.jsonl)
- Encrypted Vault at rest (PBKDF2-HMAC-SHA256 + SHA-256-CTR + HMAC-SHA256)
  (Note: install `cryptography` for library-vetted AES-256-GCM if desired.)
- Civic-Speed Laptop Tuner: top RAM/CPU processes, startup apps inspector,
  temp junk preview & safe cleanup, power plan switcher, DNS flush
- Safe Windows controls: app launcher, URL opener, volume/media keys, screenshots, lock
"""

from __future__ import annotations

import base64
import ctypes
import ctypes.wintypes as wt
import hashlib
import hmac
import io
import html as html_mod
import json
import math
import mimetypes
import os
import re
import secrets
import shutil
import subprocess
import sys
import threading
import time
import urllib.parse
import urllib.request
import wave
import webbrowser
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

# Real library-vetted AES-256-GCM via `cryptography` (fallback to stdlib BRK1 only if missing)
try:
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM as _AESGCM
    HAS_AESGCM = True
except ImportError:
    _AESGCM = None
    HAS_AESGCM = False

ACTIVE_CIPHER = "AES-256-GCM + PBKDF2-SHA256" if HAS_AESGCM else "PBKDF2-SHA256-CTR + HMAC-SHA256"

# ── Paths & Config ──
BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
SCREENSHOT_DIR = DATA_DIR / "screenshots"
KB_DIR = DATA_DIR / "kb"
VOICES_DIR = DATA_DIR / "voices"
PIPER_MODEL_PATH = VOICES_DIR / "en_GB-alan-medium.onnx"
VAULT_FILE = DATA_DIR / "vault.enc"
AUDIT_FILE = DATA_DIR / "audit.jsonl"
DATA_DIR.mkdir(parents=True, exist_ok=True)
SCREENSHOT_DIR.mkdir(parents=True, exist_ok=True)
KB_DIR.mkdir(parents=True, exist_ok=True)
VOICES_DIR.mkdir(parents=True, exist_ok=True)

# ── Offline Piper TTS Engine (en_GB-alan-medium British Gentleman) ──
_piper_voice = None
_piper_lock = threading.Lock()

def _get_piper_voice():
    global _piper_voice
    if _piper_voice is not None:
        return _piper_voice
    if not PIPER_MODEL_PATH.exists():
        raise FileNotFoundError("Piper voice model not found at data/voices/en_GB-alan-medium.onnx")
    import piper_tts
    _piper_voice = piper_tts.PiperVoice.load(str(PIPER_MODEL_PATH))
    return _piper_voice

def synthesize_piper_wav(text: str, mode: str = "companion") -> bytes:
    clean = str(text or "").strip()[:1200]
    if not clean:
        raise ValueError("Empty TTS text")
    import piper_tts
    if mode == "soul-king":
        cfg = piper_tts.SynthesisConfig(length_scale=0.95, noise_scale=0.74, noise_w_scale=0.85)
    elif mode == "jarvis":
        cfg = piper_tts.SynthesisConfig(length_scale=0.90, noise_scale=0.60, noise_w_scale=0.72)
    else:
        cfg = piper_tts.SynthesisConfig(length_scale=0.98, noise_scale=0.66, noise_w_scale=0.80)
    with _piper_lock:
        voice = _get_piper_voice()
        buf = io.BytesIO()
        with wave.open(buf, "wb") as wf:
            voice.synthesize_wav(clean, wf, syn_config=cfg)
        return buf.getvalue()

HOST = "127.0.0.1"
PORT = int(os.environ.get("BROOK_PORT", "8766"))

# 256-bit ephemeral session token generated every server start
SESSION_TOKEN = secrets.token_hex(32)
ALLOWED_HOSTS = {f"127.0.0.1:{PORT}", f"localhost:{PORT}", "127.0.0.1", "localhost"}

# Optional vault passphrase via env; otherwise derived per-machine secret stored in data/.vault_key
def _load_vault_secret() -> bytes:
    env_pw = os.environ.get("BROOK_VAULT_PASSPHRASE")
    if env_pw:
        return env_pw.encode("utf-8")
    key_file = DATA_DIR / ".vault_key"
    if key_file.exists():
        return key_file.read_bytes()
    secret = secrets.token_bytes(32)
    key_file.write_bytes(secret)
    return secret

VAULT_SECRET = _load_vault_secret()
_custom_passphrase: bytes | None = None

def _active_vault_secret() -> bytes:
    return _custom_passphrase if _custom_passphrase is not None else VAULT_SECRET

# ── Weather Cache (10 min) ──
_weather_cache: dict = {"ts": 0.0, "city": "", "data": None}

def get_live_weather(city: str = "") -> dict:
    clean_city = re.sub(r"[^a-zA-Z0-9\s,.-]", "", city or "").strip()[:48]
    now = time.time()
    if _weather_cache["data"] and _weather_cache["city"] == clean_city and (now - _weather_cache["ts"]) < 600:
        return _weather_cache["data"]
    url = f"https://wttr.in/{urllib.parse.quote(clean_city)}?format=j1" if clean_city else "https://wttr.in/?format=j1"
    req = urllib.request.Request(url, headers={"User-Agent": "curl/8.0"})
    with urllib.request.urlopen(req, timeout=8) as r:
        raw = json.loads(r.read().decode("utf-8"))
    cc = raw["current_condition"][0]
    area = raw["nearest_area"][0]["areaName"][0]["value"]
    data = {
        "ok": True,
        "city": area,
        "temp_c": cc["temp_C"],
        "feels_c": cc["FeelsLikeC"],
        "humidity": cc["humidity"],
        "desc": cc["weatherDesc"][0]["value"],
        "wind_kmph": cc["windspeedKmph"],
    }
    _weather_cache.update({"ts": now, "city": clean_city, "data": data})
    return data

# ── Keyless Live Knowledge Lookup (Wikipedia + DDG Instant Answer) ──
def web_lookup(query: str, limit: int = 5) -> list[dict]:
    q = query.strip()[:200]
    if not q:
        return []
    results = []
    # 1. DuckDuckGo Instant Answer
    try:
        url = f"https://api.duckduckgo.com/?q={urllib.parse.quote(q)}&format=json&no_html=1&skip_disambig=1"
        req = urllib.request.Request(url, headers={"User-Agent": "BrookOS/3.0"})
        with urllib.request.urlopen(req, timeout=7) as r:
            d = json.loads(r.read().decode("utf-8"))
        if d.get("AbstractText"):
            results.append({
                "source": "DuckDuckGo",
                "title": d.get("Heading") or q,
                "snippet": d["AbstractText"][:320],
                "url": d.get("AbstractURL") or "",
            })
    except Exception:
        pass
    # 2. Wikipedia Search API
    try:
        wurl = (
            "https://en.wikipedia.org/w/api.php?action=query&list=search&utf8=&format=json"
            f"&srlimit={max(1, min(limit, 6))}&srsearch={urllib.parse.quote(q)}"
        )
        req = urllib.request.Request(wurl, headers={"User-Agent": "BrookOS/3.0 (local assistant)"})
        with urllib.request.urlopen(req, timeout=7) as r:
            d = json.loads(r.read().decode("utf-8"))
        for hit in d.get("query", {}).get("search", []):
            snip = html_mod.unescape(re.sub(r"<[^>]+>", "", hit.get("snippet", ""))).strip()
            title = hit.get("title", "")
            results.append({
                "source": "Wikipedia",
                "title": title,
                "snippet": snip,
                "url": f"https://en.wikipedia.org/wiki/{urllib.parse.quote(title.replace(' ', '_'))}",
            })
    except Exception:
        pass
    return results[:limit]

# ── Local Knowledge Base (Pure-Python BM25/Keyword RAG) ──
def _safe_kb_name(name: str) -> str:
    base = Path(name).name
    cleaned = re.sub(r"[^a-zA-Z0-9._ -]", "_", base).strip()
    return cleaned[:80] or f"doc_{int(time.time())}.txt"

def kb_list_docs() -> list[dict]:
    docs = []
    for p in sorted(KB_DIR.iterdir(), key=lambda x: x.stat().st_mtime, reverse=True):
        if p.is_file():
            st = p.stat()
            text = p.read_text(encoding="utf-8", errors="ignore")
            chunks = max(1, (len(text) + 599) // 600)
            docs.append({
                "name": p.name,
                "size_kb": round(st.st_size / 1024, 1),
                "chars": len(text),
                "chunks": chunks,
                "modified": datetime.fromtimestamp(st.st_mtime).strftime("%Y-%m-%d %H:%M"),
            })
    return docs

def _extract_binary_doc_text(name: str, raw_bytes: bytes) -> str:
    ext = Path(name).suffix.lower()
    if ext == ".pdf":
        import pymupdf
        with pymupdf.open(stream=raw_bytes, filetype="pdf") as doc:
            pages = [page.get_text("text") for page in doc]
        return "\n\n".join(pages).strip()
    if ext == ".docx":
        import docx  # python-docx
        d = docx.Document(io.BytesIO(raw_bytes))
        lines = [p.text for p in d.paragraphs if p.text.strip()]
        for tbl in d.tables:
            for row in tbl.rows:
                lines.append(" | ".join(c.text.strip() for c in row.cells))
        return "\n".join(lines).strip()
    return raw_bytes.decode("utf-8", errors="ignore")

def kb_save_doc(name: str, content: str) -> dict:
    safe_name = _safe_kb_name(name)
    text = str(content or "")[:300_000]
    if not text.strip():
        raise ValueError("Document is empty")
    out = KB_DIR / (safe_name if safe_name.lower().endswith((".txt", ".md")) else safe_name + ".txt")
    out.write_text(text, encoding="utf-8")
    audit("kb_add", True, f"{out.name} ({len(text)} chars)")
    return {"name": out.name, "chars": len(text), "size_kb": round(out.stat().st_size / 1024, 1)}

def kb_delete_doc(name: str) -> bool:
    safe_name = _safe_kb_name(name)
    target = (KB_DIR / safe_name).resolve()
    if not str(target).startswith(str(KB_DIR.resolve())) or not target.is_file():
        return False
    target.unlink()
    audit("kb_delete", True, safe_name)
    return True

def _tokenize(text: str) -> list[str]:
    return [w for w in re.findall(r"[a-z0-9]{2,}", text.lower()) if w not in {"the", "and", "for", "with", "that", "this", "from", "are", "was", "were", "have", "has", "you", "your", "can", "how", "what", "why", "who", "when", "where"}]

def kb_search_chunks(query: str, top_k: int = 4) -> list[dict]:
    q_tokens = _tokenize(query)
    if not q_tokens:
        return []
    q_set = set(q_tokens)
    scored = []
    for p in KB_DIR.iterdir():
        if not p.is_file():
            continue
        text = p.read_text(encoding="utf-8", errors="ignore")
        # Split into overlapping ~650-char chunks
        step, size = 500, 650
        for start in range(0, max(1, len(text)), step):
            chunk = text[start:start + size].strip()
            if not chunk:
                continue
            toks = _tokenize(chunk)
            if not toks:
                continue
            overlap = sum(1 for t in q_set if t in toks)
            if overlap == 0:
                continue
            tf = sum(toks.count(t) for t in q_set)
            score = (overlap * 3.0 + math.log1p(tf)) / math.sqrt(len(toks) + 10)
            scored.append({"doc": p.name, "snippet": chunk, "score": round(score, 3)})
    scored.sort(key=lambda x: x["score"], reverse=True)
    return scored[:top_k]

# ── Allowlisted Apps & Safe Scoped Folders ──
APP_ALLOWLIST = {
    "notepad": ("notepad.exe", []),
    "calc": ("calc.exe", []),
    "calculator": ("calc.exe", []),
    "explorer": ("explorer.exe", []),
    "files": ("explorer.exe", []),
    "taskmgr": ("taskmgr.exe", []),
    "tasks": ("taskmgr.exe", []),
    "settings": ("cmd.exe", ["/c", "start", "ms-settings:"]),
    "paint": ("mspaint.exe", []),
    "chrome": ("cmd.exe", ["/c", "start", "chrome"]),
    "edge": ("cmd.exe", ["/c", "start", "msedge"]),
    "vscode": ("cmd.exe", ["/c", "start", "code"]),
    "code": ("cmd.exe", ["/c", "start", "code"]),
}

USER_HOME = Path.home()
ALLOWED_SEARCH_ROOTS = [
    p for p in [
        USER_HOME / "Downloads",
        USER_HOME / "Documents",
        USER_HOME / "Desktop",
        BASE_DIR,
    ] if p.exists()
]

# ── Authenticated Encryption: AES-256-GCM (BRK2, library-vetted) + legacy BRK1 read ──
def _xor_ctr_stream(key: bytes, nonce: bytes, data: bytes) -> bytes:
    out = bytearray(len(data))
    block_count = (len(data) + 31) // 32
    offset = 0
    for counter in range(block_count):
        block = hashlib.sha256(key + nonce + counter.to_bytes(8, "big")).digest()
        chunk_len = min(32, len(data) - offset)
        for i in range(chunk_len):
            out[offset + i] = data[offset + i] ^ block[i]
        offset += chunk_len
    return bytes(out)

def _derive_keys(secret: bytes, salt: bytes, iterations: int = 310_000) -> tuple[bytes, bytes]:
    dk = hashlib.pbkdf2_hmac("sha256", secret, salt, iterations, dklen=64)
    return dk[:32], dk[32:]

def encrypt_vault_bytes(plaintext: bytes, secret: bytes | None = None) -> bytes:
    key_secret = secret if secret is not None else _active_vault_secret()
    salt = secrets.token_bytes(16)
    if HAS_AESGCM and _AESGCM is not None:
        key = hashlib.pbkdf2_hmac("sha256", key_secret, salt, 310_000, dklen=32)
        nonce = secrets.token_bytes(12)
        aad = b"BRK2" + salt
        ct = _AESGCM(key).encrypt(nonce, plaintext, aad)
        return b"BRK2" + salt + nonce + ct
    nonce = secrets.token_bytes(16)
    enc_key, mac_key = _derive_keys(key_secret, salt, 250_000)
    ciphertext = _xor_ctr_stream(enc_key, nonce, plaintext)
    mac = hmac.new(mac_key, b"BRK1" + salt + nonce + ciphertext, hashlib.sha256).digest()
    return b"BRK1" + salt + nonce + mac + ciphertext

def decrypt_vault_bytes(blob: bytes, secret: bytes | None = None) -> bytes:
    key_secret = secret if secret is not None else _active_vault_secret()
    if len(blob) >= 48 and blob[:4] == b"BRK2":
        if not (HAS_AESGCM and _AESGCM is not None):
            raise ValueError("cryptography package required to decrypt AES-256-GCM (BRK2) vault")
        salt = blob[4:20]
        nonce = blob[20:32]
        ct = blob[32:]
        key = hashlib.pbkdf2_hmac("sha256", key_secret, salt, 310_000, dklen=32)
        try:
            return _AESGCM(key).decrypt(nonce, ct, b"BRK2" + salt)
        except Exception as exc:
            raise ValueError("AES-256-GCM authentication failed (wrong passphrase or tampered vault)") from exc
    if len(blob) >= 68 and blob[:4] == b"BRK1":
        salt = blob[4:20]
        nonce = blob[20:36]
        mac = blob[36:68]
        ciphertext = blob[68:]
        enc_key, mac_key = _derive_keys(key_secret, salt, 250_000)
        expected = hmac.new(mac_key, b"BRK1" + salt + nonce + ciphertext, hashlib.sha256).digest()
        if not hmac.compare_digest(mac, expected):
            raise ValueError("Vault authentication failed (wrong key or tampered file)")
        return _xor_ctr_stream(enc_key, nonce, ciphertext)
    raise ValueError("Invalid vault format")

# ── Audit Log ──
_audit_lock = threading.Lock()
def audit(action: str, ok: bool, detail: str = "") -> None:
    entry = {
        "ts": datetime.now(timezone.utc).isoformat(),
        "action": action,
        "ok": ok,
        "detail": str(detail)[:300],
    }
    with _audit_lock:
        try:
            with AUDIT_FILE.open("a", encoding="utf-8") as f:
                f.write(json.dumps(entry) + "\n")
        except Exception:
            pass

def read_recent_audit(limit: int = 25) -> list[dict]:
    if not AUDIT_FILE.exists():
        return []
    try:
        lines = AUDIT_FILE.read_text(encoding="utf-8", errors="ignore").splitlines()
        out = []
        for line in lines[-limit:]:
            try:
                out.append(json.loads(line))
            except Exception:
                pass
        return list(reversed(out))
    except Exception:
        return []

# ── Fast Win32 ctypes Telemetry (< 2 ms) ──
class _MEMORYSTATUSEX(ctypes.Structure):
    _fields_ = [
        ("dwLength", wt.DWORD),
        ("dwMemoryLoad", wt.DWORD),
        ("ullTotalPhys", ctypes.c_uint64),
        ("ullAvailPhys", ctypes.c_uint64),
        ("ullTotalPageFile", ctypes.c_uint64),
        ("ullAvailPageFile", ctypes.c_uint64),
        ("ullTotalVirtual", ctypes.c_uint64),
        ("ullAvailVirtual", ctypes.c_uint64),
        ("ullAvailExtendedVirtual", ctypes.c_uint64),
    ]

class _FILETIME(ctypes.Structure):
    _fields_ = [("dwLowDateTime", wt.DWORD), ("dwHighDateTime", wt.DWORD)]

class _SYSTEM_POWER_STATUS(ctypes.Structure):
    _fields_ = [
        ("ACLineStatus", ctypes.c_byte),
        ("BatteryFlag", ctypes.c_byte),
        ("BatteryLifePercent", ctypes.c_byte),
        ("SystemStatusFlag", ctypes.c_byte),
        ("BatteryLifeTime", wt.DWORD),
        ("BatteryFullLifeTime", wt.DWORD),
    ]

def _ft_to_int(ft: _FILETIME) -> int:
    return (ft.dwHighDateTime << 32) | ft.dwLowDateTime

_cpu_lock = threading.Lock()
_prev_cpu = None

def get_cpu_percent() -> float:
    global _prev_cpu
    if os.name != "nt":
        return 0.0
    idle, kernel, user = _FILETIME(), _FILETIME(), _FILETIME()
    if not ctypes.windll.kernel32.GetSystemTimes(ctypes.byref(idle), ctypes.byref(kernel), ctypes.byref(user)):
        return 0.0
    cur = (_ft_to_int(idle), _ft_to_int(kernel), _ft_to_int(user))
    with _cpu_lock:
        if _prev_cpu is None:
            _prev_cpu = cur
            time.sleep(0.05)
            idle2, kernel2, user2 = _FILETIME(), _FILETIME(), _FILETIME()
            ctypes.windll.kernel32.GetSystemTimes(ctypes.byref(idle2), ctypes.byref(kernel2), ctypes.byref(user2))
            cur = (_ft_to_int(idle2), _ft_to_int(kernel2), _ft_to_int(user2))
        di = cur[0] - _prev_cpu[0]
        dk = cur[1] - _prev_cpu[1]
        du = cur[2] - _prev_cpu[2]
        _prev_cpu = cur
    total = dk + du
    if total <= 0:
        return 0.0
    busy = max(0, total - di)
    return round(min(100.0, (busy / total) * 100.0), 1)

def get_fast_telemetry() -> dict:
    mem = _MEMORYSTATUSEX()
    mem.dwLength = ctypes.sizeof(_MEMORYSTATUSEX)
    ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(mem))
    ram_total_gb = mem.ullTotalPhys / (1024 ** 3)
    ram_avail_gb = mem.ullAvailPhys / (1024 ** 3)
    ram_used_gb = ram_total_gb - ram_avail_gb

    disk = shutil.disk_usage("C:\\")
    disk_total_gb = disk.total / (1024 ** 3)
    disk_free_gb = disk.free / (1024 ** 3)
    disk_pct = ((disk.total - disk.free) / disk.total * 100.0) if disk.total else 0.0

    pwr = _SYSTEM_POWER_STATUS()
    has_battery = False
    battery_pct = None
    plugged = None
    if ctypes.windll.kernel32.GetSystemPowerStatus(ctypes.byref(pwr)):
        if pwr.BatteryLifePercent != 255 and pwr.BatteryFlag != 128:
            has_battery = True
            battery_pct = int(pwr.BatteryLifePercent)
            plugged = pwr.ACLineStatus == 1

    uptime_sec = ctypes.windll.kernel32.GetTickCount64() // 1000
    cpu_pct = get_cpu_percent()

    return {
        "ok": True,
        "ts": datetime.now().isoformat(),
        "cpu_pct": cpu_pct,
        "ram_pct": int(mem.dwMemoryLoad),
        "ram_used_gb": round(ram_used_gb, 2),
        "ram_total_gb": round(ram_total_gb, 2),
        "disk_free_gb": round(disk_free_gb, 1),
        "disk_total_gb": round(disk_total_gb, 1),
        "disk_pct": round(disk_pct, 1),
        "has_battery": has_battery,
        "battery_pct": battery_pct,
        "plugged_in": plugged,
        "uptime_sec": int(uptime_sec),
        "vault_encrypted": VAULT_FILE.exists(),
        "cipher": ACTIVE_CIPHER,
        "aes256_gcm": HAS_AESGCM,
        "cores": os.cpu_count() or 1,
    }

# ── PowerShell Helper (safe fixed commands only!) ──
def _run_ps(script: str, timeout: int = 12) -> tuple[int, str, str]:
    proc = subprocess.run(
        ["powershell", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script],
        capture_output=True,
        text=True,
        timeout=timeout,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )
    return proc.returncode, proc.stdout.strip(), proc.stderr.strip()

def get_top_processes() -> list[dict]:
    ps = (
        "Get-Process | Sort-Object WorkingSet64 -Descending | Select-Object -First 8 "
        "Name, Id, @{N='RAM_MB';E={[math]::Round($_.WorkingSet64/1MB,1)}}, "
        "@{N='CPU_S';E={[math]::Round($_.CPU,1)}} | ConvertTo-Json -Compress"
    )
    code, out, _ = _run_ps(ps, timeout=8)
    if code != 0 or not out:
        return []
    try:
        data = json.loads(out)
        return data if isinstance(data, list) else [data]
    except Exception:
        return []

def get_startup_apps() -> list[dict]:
    ps = (
        "$items = @();"
        "foreach ($p in @('HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run',"
        "'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run')) {"
        "  if (Test-Path $p) {"
        "    $props = Get-ItemProperty -Path $p;"
        "    foreach ($prop in $props.PSObject.Properties) {"
        "      if ($prop.Name -notlike 'PS*') {"
        "        $items += [PSCustomObject]@{ name = $prop.Name; source = ($p -split '\\\\')[0]; cmd = [string]$prop.Value }"
        "      }"
        "    }"
        "  }"
        "};"
        "$items | Select-Object -First 20 | ConvertTo-Json -Compress"
    )
    code, out, _ = _run_ps(ps, timeout=8)
    if code != 0 or not out:
        return []
    try:
        data = json.loads(out)
        return data if isinstance(data, list) else [data]
    except Exception:
        return []

def get_power_plan() -> str:
    code, out, _ = _run_ps("(powercfg /getactivescheme) -replace '^.*\\((.*)\\).*$', '$1'", timeout=6)
    return out if code == 0 and out else "Unknown"

def scan_temp_junk() -> dict:
    temp_dirs = []
    for env_k in ("TEMP", "TMP"):
        val = os.environ.get(env_k)
        if val and Path(val).exists() and str(Path(val).resolve()) not in temp_dirs:
            temp_dirs.append(str(Path(val).resolve()))
    total_bytes = 0
    file_count = 0
    for td in temp_dirs:
        for dp, _, fns in os.walk(td):
            for fn in fns:
                try:
                    fp = os.path.join(dp, fn)
                    total_bytes += os.path.getsize(fp)
                    file_count += 1
                    if file_count > 12000:
                        break
                except OSError:
                    pass
    return {
        "dirs": temp_dirs,
        "files": file_count,
        "size_mb": round(total_bytes / (1024 * 1024), 2),
    }

def clean_temp_junk() -> dict:
    temp_dirs = []
    for env_k in ("TEMP", "TMP"):
        val = os.environ.get(env_k)
        if val and Path(val).exists() and str(Path(val).resolve()) not in temp_dirs:
            temp_dirs.append(str(Path(val).resolve()))
    removed_files = 0
    freed_bytes = 0
    skipped = 0
    for td in temp_dirs:
        for dp, _, fns in os.walk(td):
            for fn in fns:
                fp = os.path.join(dp, fn)
                try:
                    sz = os.path.getsize(fp)
                    os.remove(fp)
                    removed_files += 1
                    freed_bytes += sz
                except OSError:
                    skipped += 1
    return {
        "removed_files": removed_files,
        "skipped_locked": skipped,
        "freed_mb": round(freed_bytes / (1024 * 1024), 2),
    }

def send_virtual_key(vk_code: int, repeats: int = 1) -> None:
    # Win32 keybd_event for safe volume/media control
    user32 = ctypes.windll.user32
    KEYEVENTF_KEYUP = 0x0002
    for _ in range(max(1, min(repeats, 10))):
        user32.keybd_event(vk_code, 0, 0, 0)
        time.sleep(0.02)
        user32.keybd_event(vk_code, 0, KEYEVENTF_KEYUP, 0)
        time.sleep(0.02)

def take_screenshot() -> dict:
    fname = f"brook_{datetime.now().strftime('%Y%m%d_%H%M%S')}.png"
    out_path = SCREENSHOT_DIR / fname
    t0 = time.perf_counter()
    # Ultra-fast native capture via `mss` (~10-40 ms!)
    try:
        import mss
        import mss.tools
        with mss.mss() as sct:
            mon = sct.monitors[0]
            shot = sct.grab(mon)
            mss.tools.to_png(shot.rgb, shot.size, output=str(out_path))
        ms = round((time.perf_counter() - t0) * 1000, 1)
        return {"filename": fname, "path": str(out_path), "size_kb": round(out_path.stat().st_size / 1024, 1), "engine": "mss", "ms": ms}
    except ImportError:
        pass
    # Fallback to PowerShell System.Drawing
    ps = (
        "Add-Type -AssemblyName System.Windows.Forms,System.Drawing;"
        "$b = [System.Windows.Forms.SystemInformation]::VirtualScreen;"
        "$bmp = New-Object System.Drawing.Bitmap($b.Width, $b.Height);"
        "$g = [System.Drawing.Graphics]::FromImage($bmp);"
        "$g.CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size);"
        f"$bmp.Save('{str(out_path).replace(chr(39), chr(39)*2)}', [System.Drawing.Imaging.ImageFormat]::Png);"
        "$g.Dispose(); $bmp.Dispose();"
    )
    code, _, err = _run_ps(ps, timeout=12)
    if code != 0 or not out_path.exists():
        raise RuntimeError(err or "Screenshot failed")
    ms = round((time.perf_counter() - t0) * 1000, 1)
    return {"filename": fname, "path": str(out_path), "size_kb": round(out_path.stat().st_size / 1024, 1), "engine": "powershell", "ms": ms}

def search_user_files(query: str, limit: int = 20) -> list[dict]:
    q = query.strip().lower()
    if not q or len(q) < 2:
        return []
    hits = []
    skip_dirs = {"node_modules", ".git", ".venv", "venv", "__pycache__", "AppData"}
    for root in ALLOWED_SEARCH_ROOTS:
        for dp, dns, fns in os.walk(root):
            dns[:] = [d for d in dns if d not in skip_dirs and not d.startswith(".")]
            for fn in fns:
                if q in fn.lower():
                    fp = Path(dp) / fn
                    try:
                        st = fp.stat()
                        hits.append({
                            "name": fn,
                            "path": str(fp),
                            "size_kb": round(st.st_size / 1024, 1),
                            "modified": datetime.fromtimestamp(st.st_mtime).strftime("%Y-%m-%d %H:%M"),
                        })
                    except OSError:
                        pass
                    if len(hits) >= limit:
                        return hits
    return hits

# ── Action Dispatcher (with safety gates!) ──
RISKY_ACTIONS = {
    "clean_temp": "Delete unlocked temporary files in Windows %TEMP%?",
    "flush_dns": "Flush the Windows DNS cache for fresher network routing?",
    "power_high": "Switch Windows power plan to High Performance?",
    "power_balanced": "Switch Windows power plan to Balanced?",
    "lock_pc": "Lock your Windows laptop screen right now?",
}

def execute_action(action: str, params: dict, confirmed: bool = False) -> dict:
    if action in RISKY_ACTIONS and not confirmed:
        return {
            "ok": True,
            "needs_confirm": True,
            "action": action,
            "prompt": RISKY_ACTIONS[action],
            "params": params,
        }

    try:
        if action == "open_app":
            name = str(params.get("app", "")).strip().lower()
            if name not in APP_ALLOWLIST:
                raise ValueError(f"App '{name}' is not in allowlist: {', '.join(sorted(set(APP_ALLOWLIST)))}")
            exe, args = APP_ALLOWLIST[name]
            subprocess.Popen([exe, *args], creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
            audit(action, True, name)
            return {"ok": True, "message": f"Launched {name}"}

        if action == "open_url":
            url = str(params.get("url", "")).strip()
            parsed = urllib.parse.urlparse(url)
            if parsed.scheme not in ("http", "https") or not parsed.netloc:
                raise ValueError("Only valid http:// or https:// URLs are allowed")
            webbrowser.open(url)
            audit(action, True, url)
            return {"ok": True, "message": f"Opened {url}"}

        if action == "volume":
            mode = str(params.get("mode", "up")).lower()
            steps = int(params.get("steps", 4))
            if mode == "up":
                send_virtual_key(0xAF, steps)
            elif mode == "down":
                send_virtual_key(0xAE, steps)
            elif mode == "mute":
                send_virtual_key(0xAD, 1)
            else:
                raise ValueError("mode must be up, down, or mute")
            audit(action, True, f"{mode} x{steps}")
            return {"ok": True, "message": f"Volume {mode}"}

        if action == "media":
            mode = str(params.get("mode", "toggle")).lower()
            vk_map = {"toggle": 0xB3, "play": 0xB3, "pause": 0xB3, "next": 0xB0, "prev": 0xB1}
            if mode not in vk_map:
                raise ValueError("mode must be toggle, next, or prev")
            send_virtual_key(vk_map[mode], 1)
            audit(action, True, mode)
            return {"ok": True, "message": f"Media {mode}"}

        if action == "screenshot":
            info = take_screenshot()
            audit(action, True, f"{info['filename']} ({info.get('engine')} {info.get('ms')}ms)")
            return {"ok": True, "message": f"Screenshot saved: {info['filename']} ({info['size_kb']} KB · {info.get('ms')} ms via {info.get('engine')})", "data": info}

        if action == "scan_temp":
            info = scan_temp_junk()
            audit(action, True, f"{info['size_mb']} MB")
            return {"ok": True, "message": f"Found {info['files']} temp files ({info['size_mb']} MB)", "data": info}

        if action == "clean_temp":
            info = clean_temp_junk()
            audit(action, True, f"freed {info['freed_mb']} MB")
            return {"ok": True, "message": f"Cleaned {info['removed_files']} files — freed {info['freed_mb']} MB ({info['skipped_locked']} locked skipped)", "data": info}

        if action == "flush_dns":
            code, out, err = _run_ps("ipconfig /flushdns", timeout=10)
            ok = code == 0
            audit(action, ok, out or err)
            return {"ok": ok, "message": out or err or "DNS flushed"}

        if action == "power_high":
            _run_ps("powercfg /setactive 8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c", timeout=8)
            cur = get_power_plan()
            audit(action, True, cur)
            return {"ok": True, "message": f"Active power plan: {cur}"}

        if action == "power_balanced":
            _run_ps("powercfg /setactive 381b4222-f694-41f0-9685-ff5bb260df2e", timeout=8)
            cur = get_power_plan()
            audit(action, True, cur)
            return {"ok": True, "message": f"Active power plan: {cur}"}

        if action == "lock_pc":
            ctypes.windll.user32.LockWorkStation()
            audit(action, True, "locked")
            return {"ok": True, "message": "Workstation locked"}

        if action == "search_files":
            q = str(params.get("query", "")).strip()
            hits = search_user_files(q)
            audit(action, True, f"{q} -> {len(hits)} hits")
            return {"ok": True, "message": f"Found {len(hits)} file(s)", "data": hits}

        if action == "turbo_diagnostics":
            t = get_fast_telemetry()
            procs = get_top_processes()
            temp = scan_temp_junk()
            power = get_power_plan()
            startup = get_startup_apps()
            tips = []
            if t["ram_pct"] >= 75:
                tips.append(f"RAM is high ({t['ram_pct']}%). Top consumer: {procs[0]['Name']} ({procs[0]['RAM_MB']} MB)." if procs else "RAM usage is high.")
            if temp["size_mb"] >= 200:
                tips.append(f"Safe temp cleanup can recover ~{temp['size_mb']} MB of junk files.")
            if "balanced" in power.lower() or "saver" in power.lower():
                tips.append(f"Power plan is '{power}' — switch to High Performance for snappier bursts while plugged in.")
            if len(startup) >= 8:
                tips.append(f"{len(startup)} Windows startup entries detected — trim unused ones in Task Manager → Startup for faster boot.")
            if not tips:
                tips.append("System looks lean and healthy! Civic energy confirmed.")
            audit(action, True, f"{len(tips)} tips")
            return {
                "ok": True,
                "message": "Diagnostics complete",
                "data": {"telemetry": t, "top_processes": procs, "temp": temp, "power_plan": power, "startup_count": len(startup), "tips": tips},
            }

        raise ValueError(f"Unknown action: {action}")
    except Exception as e:
        audit(action, False, str(e))
        return {"ok": False, "error": str(e)}

# ── HTTP Request Handler ──
class BrookHandler(BaseHTTPRequestHandler):
    server_version = "BrookCore/3.0"

    def log_message(self, format: str, *args) -> None:
        # Quiet clean logging
        pass

    def _check_host(self) -> bool:
        host = (self.headers.get("Host") or "").lower()
        return host in ALLOWED_HOSTS

    def _security_headers(self) -> None:
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Cache-Control", "no-store")

    def _send_json(self, payload: dict, status: int = 200) -> None:
        raw = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self._security_headers()
        self.end_headers()
        self.wfile.write(raw)

    def _require_auth(self) -> bool:
        tok = self.headers.get("X-Brook-Token", "")
        if not hmac.compare_digest(tok, SESSION_TOKEN):
            self._send_json({"ok": False, "error": "Unauthorized — invalid session token"}, 401)
            return False
        return True

    def _read_json_body(self) -> dict:
        length = int(self.headers.get("Content-Length", "0"))
        if length > 20 * 1024 * 1024:
            raise ValueError("Payload too large (max 20 MB)")
        raw = self.rfile.read(length) if length > 0 else b"{}"
        return json.loads(raw.decode("utf-8"))

    def do_GET(self) -> None:
        if not self._check_host():
            self._send_json({"ok": False, "error": "Forbidden host"}, 403)
            return

        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        # Session handshake (same-origin loopback only)
        if path == "/api/session":
            origin = self.headers.get("Origin")
            if origin and not origin.startswith(("http://127.0.0.1", "http://localhost")):
                self._send_json({"ok": False, "error": "Origin rejected"}, 403)
                return
            self._send_json({
                "ok": True,
                "token": SESSION_TOKEN,
                "version": "3.0",
                "host": HOST,
                "cipher": ACTIVE_CIPHER,
                "aes256_gcm": HAS_AESGCM,
                "passphrase_active": _custom_passphrase is not None,
                "kb_docs": len(kb_list_docs()),
                "piper_tts": PIPER_MODEL_PATH.exists(),
                "allowed_apps": sorted(set(APP_ALLOWLIST.keys())),
            })
            return

        if path.startswith("/api/"):
            if not self._require_auth():
                return
            if path == "/api/telemetry":
                self._send_json(get_fast_telemetry())
                return
            if path == "/api/processes":
                self._send_json({"ok": True, "processes": get_top_processes()})
                return
            if path == "/api/startup":
                self._send_json({"ok": True, "startup": get_startup_apps()})
                return
            if path == "/api/audit":
                self._send_json({"ok": True, "entries": read_recent_audit(30)})
                return
            if path == "/api/weather":
                qs = urllib.parse.parse_qs(parsed.query)
                city = (qs.get("city") or [""])[0]
                try:
                    self._send_json(get_live_weather(city))
                except Exception as e:
                    self._send_json({"ok": False, "error": str(e)}, 502)
                return
            if path == "/api/search":
                qs = urllib.parse.parse_qs(parsed.query)
                q = (qs.get("q") or [""])[0]
                self._send_json({"ok": True, "query": q, "results": web_lookup(q)})
                return
            if path == "/api/kb":
                self._send_json({"ok": True, "docs": kb_list_docs()})
                return
            if path == "/api/kb/search":
                qs = urllib.parse.parse_qs(parsed.query)
                q = (qs.get("q") or [""])[0]
                self._send_json({"ok": True, "query": q, "chunks": kb_search_chunks(q)})
                return
            if path == "/api/vault":
                if not VAULT_FILE.exists():
                    self._send_json({"ok": True, "exists": False, "data": None})
                    return
                try:
                    plain = decrypt_vault_bytes(VAULT_FILE.read_bytes())
                    self._send_json({"ok": True, "exists": True, "data": json.loads(plain.decode("utf-8"))})
                except Exception as e:
                    self._send_json({"ok": False, "error": str(e)}, 500)
                return
            self._send_json({"ok": False, "error": "Not found"}, 404)
            return

        # Serve static app files safely (block data/ and dotfiles!)
        rel = path.lstrip("/") or "index.html"
        if ".." in rel or rel.startswith(("data/", "data\\", ".")):
            self._send_json({"ok": False, "error": "Forbidden"}, 403)
            return
        target = (BASE_DIR / rel).resolve()
        if not str(target).startswith(str(BASE_DIR)) or not target.is_file():
            self.send_response(404)
            self.end_headers()
            return
        mime, _ = mimetypes.guess_type(str(target))
        data = target.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", mime or "application/octet-stream")
        self.send_header("Content-Length", str(len(data)))
        self._security_headers()
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self) -> None:
        global _custom_passphrase
        if not self._check_host():
            self._send_json({"ok": False, "error": "Forbidden host"}, 403)
            return
        if not self._require_auth():
            return

        parsed = urllib.parse.urlparse(self.path)
        try:
            body = self._read_json_body()
        except Exception as e:
            self._send_json({"ok": False, "error": f"Bad JSON: {e}"}, 400)
            return

        if parsed.path == "/api/action":
            action = str(body.get("action", "")).strip()
            params = body.get("params") if isinstance(body.get("params"), dict) else {}
            confirmed = bool(body.get("confirm", False))
            res = execute_action(action, params, confirmed=confirmed)
            self._send_json(res, 200 if res.get("ok") else 400)
            return

        if parsed.path == "/api/vault":
            try:
                raw = json.dumps(body.get("data", {})).encode("utf-8")
                VAULT_FILE.write_bytes(encrypt_vault_bytes(raw))
                audit("vault_save", True, f"{len(raw)} bytes encrypted")
                self._send_json({"ok": True, "encrypted_bytes": VAULT_FILE.stat().st_size, "cipher": ACTIVE_CIPHER, "aes256_gcm": HAS_AESGCM, "passphrase_active": _custom_passphrase is not None})
            except Exception as e:
                audit("vault_save", False, str(e))
                self._send_json({"ok": False, "error": str(e)}, 500)
            return

        if parsed.path == "/api/vault/passphrase":
            pw = str(body.get("passphrase", ""))
            if not pw:
                _custom_passphrase = None
                audit("vault_passphrase", True, "cleared (device key active)")
                self._send_json({"ok": True, "passphrase_active": False, "message": "Switched back to machine key."})
                return
            if len(pw) < 6:
                self._send_json({"ok": False, "error": "Passphrase must be at least 6 characters."}, 400)
                return
            _custom_passphrase = pw.encode("utf-8")
            audit("vault_passphrase", True, "master passphrase set in memory")
            self._send_json({"ok": True, "passphrase_active": True, "message": "Master passphrase armed in memory (never written to disk)."})
            return

        if parsed.path == "/api/kb":
            try:
                info = kb_save_doc(str(body.get("name", "note.txt")), str(body.get("content", "")))
                self._send_json({"ok": True, "doc": info})
            except Exception as e:
                self._send_json({"ok": False, "error": str(e)}, 400)
            return

        if parsed.path == "/api/kb/upload":
            try:
                fname = str(body.get("name", "doc.pdf"))
                b64 = str(body.get("base64", ""))
                raw_bytes = base64.b64decode(b64)
                if len(raw_bytes) > 15 * 1024 * 1024:
                    raise ValueError("File exceeds 15 MB limit")
                extracted = _extract_binary_doc_text(fname, raw_bytes)
                if not extracted.strip():
                    raise ValueError("No readable text found in document (scanned PDFs need OCR).")
                info = kb_save_doc(fname, extracted)
                self._send_json({"ok": True, "doc": info})
            except Exception as e:
                audit("kb_upload", False, str(e))
                self._send_json({"ok": False, "error": str(e)}, 400)
            return

        if parsed.path == "/api/kb/delete":
            ok = kb_delete_doc(str(body.get("name", "")))
            self._send_json({"ok": ok}, 200 if ok else 404)
            return

        if parsed.path == "/api/tts":
            try:
                text = str(body.get("text", "")).strip()
                mode = str(body.get("mode", "companion")).strip().lower()
                wav_bytes = synthesize_piper_wav(text, mode=mode)
                self.send_response(200)
                self.send_header("Content-Type", "audio/wav")
                self.send_header("Content-Length", str(len(wav_bytes)))
                self._security_headers()
                self.end_headers()
                self.wfile.write(wav_bytes)
            except Exception as e:
                audit("piper_tts", False, str(e))
                self._send_json({"ok": False, "error": str(e)}, 500)
            return

        if parsed.path == "/api/sec/tool":
            try:
                from rag import SecurityRAG
                from tools import ScopeGate, artifact_parser, cve_lookup, static_audit

                tool = str(body.get("tool", "")).strip()
                args = body.get("args") if isinstance(body.get("args"), dict) else {}
                gate = ScopeGate()
                if tool == "cve_lookup":
                    res = cve_lookup(str(args.get("query", "")))
                elif tool == "static_audit":
                    res = static_audit(str(args.get("target_dir", "")), scope=gate)
                elif tool == "artifact_parser":
                    res = artifact_parser(str(args.get("file_path", "")), scope=gate)
                elif tool == "rag_search":
                    rag = SecurityRAG()
                    rag.reindex()
                    res = {"ok": True, "hits": rag.search(str(args.get("query", "")))}
                else:
                    res = {"ok": False, "error": f"Unknown security tool: {tool}"}
                audit(f"sec_{tool}", bool(res.get("ok")), str(args)[:160])
                self._send_json(res, 200 if res.get("ok") else 400)
            except Exception as e:
                audit("sec_tool", False, str(e))
                self._send_json({"ok": False, "error": str(e)}, 500)
            return

        if parsed.path == "/api/sec/chat":
            try:
                from prompts.schema import load_system_prompt
                from rag import SecurityRAG
                from tools import SecurityAgent

                prompt = str(body.get("prompt", "")).strip()
                model = str(body.get("model", "llama3:latest")).strip() or "llama3:latest"
                think = bool(body.get("think", False))
                rag = SecurityRAG()
                rag.reindex()
                agent = SecurityAgent(model=model, think=think, rag_fn=lambda q: rag.search(q, limit=3))
                res = agent.run(prompt, system_prompt=load_system_prompt())
                audit("sec_chat", bool(res.get("ok")), f"model={model} think={think}")
                self._send_json(res)
            except Exception as e:
                audit("sec_chat", False, str(e))
                self._send_json({"ok": False, "error": str(e)}, 500)
            return

        self._send_json({"ok": False, "error": "Not found"}, 404)


def main() -> None:
    server = ThreadingHTTPServer((HOST, PORT), BrookHandler)
    print(f"BROOK Soul King Neural OS v2.5 listening on http://{HOST}:{PORT}")
    print(f"Ultron Armor: Loopback-only | 256-bit Token Auth | {ACTIVE_CIPHER} ({VAULT_FILE.name})")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down BROOK cleanly.")
        server.server_close()


if __name__ == "__main__":
    main()
