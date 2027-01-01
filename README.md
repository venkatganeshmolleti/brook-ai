# ☠ BROOK — Soul King Neural OS

> *"YOHOHOHOHO! Your personal local-first AI companion, PC controller, and security lab, Captain."*

A standalone, local-first AI desktop companion built with **Python stdlib**, **Vanilla JS**, **Ollama (`gemma3:4b`)**, **SQLite FTS5 RAG**, **AES-256-GCM**, and a **Flutter Android companion app**.

## ✨ Features

- **Local-First AI & Multi-Engine Streaming:** Defaults to **Local Ollama (`gemma3:4b`)** with zero token limits, plus optional Claude, Gemini, Groq, Free AI (Puter.js), and Custom OpenAI-compatible endpoints.
- **Armored PC Bridge (`brook_server.py`):**
  - Loopback-only (`127.0.0.1:8766`), 256-bit `X-Brook-Token` auth, Host check, and Approve/Cancel confirmation gates.
  - **AES-256-GCM** encrypted disk vault (`PBKDF2-HMAC-SHA256` 310k rounds) with optional master passphrase.
  - Live Win32 `ctypes` telemetry (CPU, RAM, Disk, Battery), Turbo Diagnostics, temp cleanup, DNS flush, power plans, `mss` screenshots, media/volume keys, and scoped file search.
- **Offline Voice Core:** Local **Piper TTS** (`en_GB-alan-medium`) + custom `YOHOHO!` laugh clip + Web Speech STT + `"Hey Brook"` wake word.
- **Security Lab & RAG (`tools/`, `rag/`, `prompts/`, `evals/`):**
  - Scope allowlist & resolved-IP SSRF protection (`config/scope.yaml`).
  - `cve_lookup` (NVD/OSV), `static_audit`, `artifact_parser` (Nmap XML/logs), SQLite FTS5 RAG (`knowledge/`), PDF/DOCX uploads, and Dual-Track output schema.
- **Phone ↔ Laptop:** Native Flutter companion (`mobile_flutter/`) + optional Telegram remote bridge (`brook_telegram.py`) + Android ADB helper (`tools/phone_bridge.py`).

## 🚀 Run Locally

1. Install dependencies (optional extras for PDF/DOCX/voice/AES):
   ```powershell
   pip install pyyaml cryptography pymupdf python-docx mss piper-tts
   ```
2. Start Brook:
   - Double-click **`launch_brook_app.bat`** (opens as a desktop app window), **or**
   - Run:
     ```powershell
     python brook_server.py
     ```
   Then open **http://127.0.0.1:8766**.

## 🧪 Run Evals

```powershell
python evals/run_eval.py
```

---

*YOHOHOHOHO! — BROOK*
