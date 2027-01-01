"""
BROOK v3.0 — Optional Telegram Phone-to-Laptop Remote Bridge
=============================================================
Control your laptop safely from your OPPO Reno14 Pro 5G (or any phone)
WITHOUT opening any firewall/router ports!

Setup (2 minutes):
1. Create a bot with @BotFather on Telegram -> copy BOT TOKEN
2. Find your personal numeric chat ID (e.g., via @userinfobot)
3. Set environment variables (never hardcode secrets!):
     $env:BROOK_TG_TOKEN = "your_bot_token"
     $env:BROOK_TG_CHAT_ID = "your_numeric_chat_id"
4. Run:  python brook_telegram.py  (while brook_server.py is running)

Commands on Telegram:
  /status   -> Live CPU, RAM, Disk, Battery
  /boost    -> Full Civic Turbo Diagnostics
  /weather  -> Live local weather
  /lock     -> Lock Windows laptop
  /shot     -> Take screenshot (saved in data/screenshots)
"""

from __future__ import annotations

import json
import os
import time
import urllib.parse
import urllib.request

BROOK_URL = os.environ.get("BROOK_URL", "http://127.0.0.1:8766")
TG_TOKEN = os.environ.get("BROOK_TG_TOKEN", "").strip()
ALLOWED_CHAT_ID = os.environ.get("BROOK_TG_CHAT_ID", "").strip()


def tg_call(method: str, params: dict | None = None) -> dict:
    url = f"https://api.telegram.org/bot{TG_TOKEN}/{method}"
    data = urllib.parse.urlencode(params or {}).encode() if params else None
    req = urllib.request.Request(url, data=data)
    with urllib.request.urlopen(req, timeout=35) as r:
        return json.loads(r.read().decode("utf-8"))


def brook_session_token() -> str:
    with urllib.request.urlopen(f"{BROOK_URL}/api/session", timeout=5) as r:
        return json.loads(r.read().decode("utf-8"))["token"]


def brook_get(path: str, tok: str) -> dict:
    req = urllib.request.Request(f"{BROOK_URL}{path}", headers={"X-Brook-Token": tok})
    with urllib.request.urlopen(req, timeout=12) as r:
        return json.loads(r.read().decode("utf-8"))


def brook_action(action: str, tok: str, params: dict | None = None, confirm: bool = True) -> dict:
    payload = json.dumps({"action": action, "params": params or {}, "confirm": confirm}).encode()
    req = urllib.request.Request(
        f"{BROOK_URL}/api/action",
        data=payload,
        headers={"X-Brook-Token": tok, "Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=15) as r:
        return json.loads(r.read().decode("utf-8"))


def handle_command(text: str, tok: str) -> str:
    cmd = text.strip().lower().split()[0]
    if cmd == "/status":
        t = brook_get("/api/telemetry", tok)
        bat = f"{t['battery_pct']}%{' (charging)' if t['plugged_in'] else ''}" if t["has_battery"] else "AC"
        return f"⚡ BROOK PC Vitals\nCPU: {t['cpu_pct']}%\nRAM: {t['ram_pct']}% ({t['ram_used_gb']}/{t['ram_total_gb']} GB)\nC: Free: {t['disk_free_gb']} GB\nBattery: {bat}"
    if cmd == "/boost":
        res = brook_action("turbo_diagnostics", tok)
        tips = "\n".join(f"- {x}" for x in res.get("data", {}).get("tips", []))
        return f"🚀 Turbo Diagnostics\n{tips}"
    if cmd == "/weather":
        w = brook_get("/api/weather", tok)
        if not w.get("ok"):
            return "Weather unavailable right now."
        return f"🌤 {w['city']}: {w['temp_c']}°C, {w['desc']} (Humidity {w['humidity']}%)"
    if cmd == "/lock":
        res = brook_action("lock_pc", tok, confirm=True)
        return f"🔒 {res.get('message', 'Locked')}"
    if cmd == "/shot":
        res = brook_action("screenshot", tok)
        return f"📸 {res.get('message', 'Screenshot captured')}"
    return "BROOK Remote Commands:\n/status  /boost  /weather  /shot  /lock"


def main() -> None:
    if not TG_TOKEN or not ALLOWED_CHAT_ID:
        print("Set BROOK_TG_TOKEN and BROOK_TG_CHAT_ID environment variables first.")
        print("See docstring at top of brook_telegram.py for 2-minute setup.")
        return

    print(f"BROOK Telegram bridge active — locked strictly to chat ID {ALLOWED_CHAT_ID}.")
    offset = 0
    while True:
        try:
            updates = tg_call("getUpdates", {"timeout": 25, "offset": offset})
            for upd in updates.get("result", []):
                offset = upd["update_id"] + 1
                msg = upd.get("message") or {}
                chat_id = str(msg.get("chat", {}).get("id", ""))
                text = (msg.get("text") or "").strip()
                if chat_id != ALLOWED_CHAT_ID or not text:
                    continue  # Strictly ignore everyone else!
                tok = brook_session_token()
                reply = handle_command(text, tok)
                tg_call("sendMessage", {"chat_id": chat_id, "text": reply})
        except KeyboardInterrupt:
            print("\nStopped BROOK Telegram bridge.")
            return
        except Exception as e:
            print("Bridge retry:", e)
            time.sleep(3)


if __name__ == "__main__":
    main()
