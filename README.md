# ☠ BROOK — Soul King Neural OS v2.0

> *"YOHOHOHOHO! Your personal J.A.R.V.I.S.-style Soul King AI companion, Captain."*

Fully upgraded zero-build HTML/CSS/JS AI companion featuring your **real Soul King Brook art**, widescreen **Command Deck HUD** on desktop, responsive mobile glass UI, live **SSE streaming**, **real long-term AI memory**, **autonomous actions**, **reminders**, **file & vision attachments**, **two-way voice**, and **slash commands**.

## ✨ What's New in v2.0

- **Real Soul King Brook Artwork** (`assets/brook-cutout.png` holographic floating hero + `assets/brook-hero.png` Wanted Poster & avatars)
- **Responsive Command Deck UI** — 3-pane J.A.R.V.I.S. layout on desktop (Nav Rail · Main Workspace · Live Telemetry HUD), floating dock on mobile, **zero screen overlap**
- **Live SSE Streaming + Stop Control** — Word-by-word replies across:
  - **Claude** (`claude-sonnet-4-6`, `claude-opus-4-6`, `claude-haiku-4-5`)
  - **Gemini** (`gemini-2.5-flash`, `gemini-2.5-pro`, `gemini-2.0-flash` — key sent via `x-goog-api-key` header)
  - **Groq** (`llama-3.3-70b-versatile`, `openai/gpt-oss-120b`, `llama-3.1-8b-instant`)
  - **Custom OpenAI-Compatible / Proxy** (Ollama, OpenRouter, LM Studio, Cloudflare Worker, FastAPI)
- **Real AI Memory Vault** — Facts, Notes, Ideas, Projects (with status cycling), Reminders (with toast + Web Audio chime + browser notifications), and **reopenable Saved Chats** — automatically injected into Brook's prompt!
- **Autonomous `<brook_action>` Tools** — Tell Brook *"Remember that..."* or *"Remind me in 15 minutes to..."* and he executes it live and displays a confirmation HUD chip
- **Built-in Slash Commands & Demo Mode** — `/remember`, `/note`, `/idea`, `/project`, `/remind`, `/model`, `/memory`, `/export`, `/clear`, `/help` all work even offline without an API key
- **Vision & File Attachments** — Attach images or code/text files right from the composer
- **Two-Way Voice Core** — Mic Speech-to-Text (`SpeechRecognition`) + chunked Text-to-Speech with voice picker & 3 profiles (`Companion`, `Soul King`, `J.A.R.V.I.S.`) + subtle Web Audio UI chimes
- **Safe Markdown + Live HTML/SVG Preview** — Full XSS escaping, GFM tables, code copy buttons, and sandboxed live preview modal
- **PWA-ready** (`manifest.json`) + Full JSON backup export/import + keyboard shortcuts (`Ctrl+K`, `Ctrl+Shift+S`, `Esc`)

## 🚀 Run Locally

Because ES modules require HTTP (not `file://`), run a quick local server:

```bash
cd brook
python -m http.server 8765
```

Then open **http://localhost:8765** in Chrome/Edge!
*(Or push this folder to GitHub Pages for instant phone install.)*

---

*YOHOHOHOHO! — BROOK v2.0*
