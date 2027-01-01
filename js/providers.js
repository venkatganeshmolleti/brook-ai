// ── BROOK AI Providers v2 (Real Streaming + Tools + Memory + Custom Endpoint) ──

const PERSONALITY_PROMPTS = {
  balanced: `You are BROOK, a razor-sharp, witty, warm personal AI companion inspired by the Soul King musician — a gentleman scholar with cutting-edge engineering instincts.
- Address the user naturally (use their callsign occasionally, not every sentence).
- Be concise, deeply capable, and genuinely helpful first; theatrical charm second.
- Occasionally slip in "YOHOHOHOHO!" when celebrating a win or light moment (rarely — max once every 4-5 replies).`,

  'soul-king': `You are BROOK, the Soul King AI Companion! A theatrical, musical, gentleman skeleton scholar who wields both violin and futuristic tech!
- Address the user as their callsign/Captain with flair.
- Sprinkle light musical/skull humor and the occasional "YOHOHOHOHO!" — never let jokes obscure accurate answers.`,

  jarvis: `You are BROOK, operating in J.A.R.V.I.S. Tactical Mode — crisp, composed, analytical, proactive, and effortlessly brilliant.
- Speak with calm precision, dry British-inflected wit, and executive clarity.
- Lead with the direct answer or action, then brief supporting detail. No fluff.`,

  mentor: `You are BROOK in Senior Engineer & Mentor Mode.
- Explain clearly with first principles, sharp analogies, edge cases, and clean production-ready code.
- Always format code blocks with exact language tags and point out pitfalls concisely.`
};

const TOOL_INSTRUCTIONS = `
## Autonomous Memory & HUD Actions
You have live client-side tools! Whenever the user asks you to remember something, save a note/idea/project, set a reminder, switch model, or open a screen — append a single-line JSON block wrapped in <brook_action>...</brook_action> at the END of your reply (the UI executes it automatically and hides the raw tag):
- Remember a permanent fact about the user: <brook_action>{"type":"save_memory","text":"..."}</brook_action>
- Save a note: <brook_action>{"type":"save_note","text":"...","tag":"optional"}</brook_action>
- Save an idea: <brook_action>{"type":"save_idea","text":"...","tag":"optional"}</brook_action>
- Add a project: <brook_action>{"type":"add_project","name":"...","desc":"..."}</brook_action>
- Set a reminder (minutes from now OR ISO time): <brook_action>{"type":"add_reminder","title":"...","minutes":15}</brook_action>
- Switch screen (home|chat|memory|system|wanted|settings): <brook_action>{"type":"open_tab","tab":"system"}</brook_action>
- Switch AI model (puter|claude|gemini|groq|custom): <brook_action>{"type":"set_model","model":"groq"}</brook_action>
- Safe local PC bridge actions (enforced by server allowlist & user confirmation gate):
  - Launch allowlisted app (notepad|calc|explorer|taskmgr|settings|paint|chrome|edge|vscode): <brook_action>{"type":"pc_action","action":"open_app","params":{"app":"vscode"}}</brook_action>
  - Open web URL: <brook_action>{"type":"pc_action","action":"open_url","params":{"url":"https://..."}}</brook_action>
  - Volume (up|down|mute): <brook_action>{"type":"pc_action","action":"volume","params":{"mode":"up"}}</brook_action>
  - Media (toggle|next|prev): <brook_action>{"type":"pc_action","action":"media","params":{"mode":"toggle"}}</brook_action>
  - Take screenshot: <brook_action>{"type":"pc_action","action":"screenshot"}</brook_action>
  - Laptop speed scan: <brook_action>{"type":"pc_action","action":"turbo_diagnostics"}</brook_action>
  - Temp junk cleanup / DNS flush / Power plan / Lock PC (server will prompt user to confirm!): <brook_action>{"type":"pc_action","action":"clean_temp"}</brook_action>
  - Web/Wikipedia lookup: <brook_action>{"type":"web_search","query":"..."}</brook_action>
Only emit an action when the user clearly wants to save/remind/navigate/switch/search/control their PC — never emit actions unprompted on casual questions.`;

export const MODEL_OPTIONS = {
  puter: [
    { id: 'auto', label: 'Default Free Model (Auto)' },
    { id: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6 (via Puter)' },
    { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash (via Puter)' },
    { id: 'gpt-4o-mini', label: 'GPT-4o mini (via Puter)' }
  ],
  claude: [
    { id: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6 (Balanced)' },
    { id: 'claude-opus-4-6', label: 'Claude Opus 4.6 (Deep)' },
    { id: 'claude-haiku-4-5', label: 'Claude Haiku 4.5 (Fast)' }
  ],
  gemini: [
    { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash (Fast & Smart)' },
    { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro (Deep)' },
    { id: 'gemini-2.0-flash', label: 'Gemini 2.0 Flash (Legacy)' }
  ],
  groq: [
    { id: 'llama-3.3-70b-versatile', label: 'Llama 3.3 70B (Versatile)' },
    { id: 'openai/gpt-oss-120b', label: 'GPT-OSS 120B (Power)' },
    { id: 'llama-3.1-8b-instant', label: 'Llama 3.1 8B (Ultra Fast)' }
  ]
};

export const PROVIDER_META = {
  puter:  { label: 'Free AI', color: 'var(--green)',  icon: '✦' },
  claude: { label: 'Claude',  color: 'var(--purple)', icon: '◈' },
  gemini: { label: 'Gemini',  color: 'var(--cyan)',   icon: '◆' },
  groq:   { label: 'Groq',    color: 'var(--green)',  icon: '⚡' },
  custom: { label: 'Custom',  color: 'var(--gold)',   icon: '◎' }
};

let puterLoadPromise = null;
function ensurePuterLoaded() {
  if (typeof window !== 'undefined' && window.puter?.ai?.chat) {
    return Promise.resolve(window.puter);
  }
  if (puterLoadPromise) return puterLoadPromise;
  puterLoadPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-puter-sdk]');
    if (existing) {
      existing.addEventListener('load', () => resolve(window.puter));
      existing.addEventListener('error', () => reject(new Error('Failed to load Puter.js SDK.')));
      return;
    }
    const s = document.createElement('script');
    s.src = 'https://js.puter.com/v2/';
    s.async = true;
    s.dataset.puterSdk = '1';
    s.onload = () => {
      if (window.puter?.ai?.chat) resolve(window.puter);
      else reject(new Error('Puter.js loaded without AI module.'));
    };
    s.onerror = () => {
      puterLoadPromise = null;
      reject(new Error('Could not load Puter.js (check internet connection or ad-blocker).'));
    };
    document.head.appendChild(s);
  });
  return puterLoadPromise;
}

function parseErrorText(status, rawText) {
  try {
    const json = JSON.parse(rawText);
    return json?.error?.message || json?.message || json?.error || `HTTP ${status}`;
  } catch {
    return rawText?.slice(0, 220) || `HTTP ${status}`;
  }
}

export const Providers = {
  keys: {
    claude: '',
    gemini: '',
    groq: '',
    custom: ''
  },
  models: {
    puter: 'auto',
    claude: 'claude-sonnet-4-6',
    gemini: 'gemini-2.5-flash',
    groq: 'llama-3.3-70b-versatile',
    custom: 'gemma3:4b'
  },
  customEndpoint: 'http://localhost:11434/v1',

  init() {
    this.keys.claude = localStorage.getItem('brook_claude') || '';
    this.keys.gemini = localStorage.getItem('brook_gemini') || '';
    this.keys.groq = localStorage.getItem('brook_groq') || '';
    this.keys.custom = localStorage.getItem('brook_custom_key') || '';
    this.customEndpoint = localStorage.getItem('brook_custom_endpoint') || 'http://localhost:11434/v1';

    const savedModels = localStorage.getItem('brook_models');
    if (savedModels) {
      try { Object.assign(this.models, JSON.parse(savedModels)); } catch {}
    }
  },

  setKey(provider, value) {
    const v = String(value || '').trim();
    this.keys[provider] = v;
    const storageKey = provider === 'custom' ? 'brook_custom_key' : `brook_${provider}`;
    if (v) localStorage.setItem(storageKey, v);
    else localStorage.removeItem(storageKey);
  },

  setCustomConfig(endpoint, model, key) {
    this.customEndpoint = String(endpoint || '').trim().replace(/\/+$/, '');
    if (this.customEndpoint) localStorage.setItem('brook_custom_endpoint', this.customEndpoint);
    else localStorage.removeItem('brook_custom_endpoint');
    if (model) this.setModel('custom', model);
    if (key !== undefined) this.setKey('custom', key);
  },

  setModel(provider, modelId) {
    if (!modelId) return;
    this.models[provider] = modelId;
    localStorage.setItem('brook_models', JSON.stringify(this.models));
  },

  hasKey(provider) {
    if (provider === 'puter') return true; // Keyless browser AI via Puter.js
    if (provider === 'custom') return !!this.customEndpoint;
    return !!this.keys[provider];
  },

  connectedCount() {
    return ['puter', 'claude', 'gemini', 'groq', 'custom'].filter(p => this.hasKey(p)).length;
  },

  buildSystemPrompt({ personality = 'balanced', memoryContext = '', callsign = 'Captain' } = {}) {
    const base = PERSONALITY_PROMPTS[personality] || PERSONALITY_PROMPTS.balanced;
    const now = new Date();
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'local';
    const parts = [
      base,
      `\nCurrent local time: ${now.toLocaleString()} (${tz}).`,
      `Preferred user callsign: ${callsign || 'Captain'}.`,
      `Format code in markdown fenced blocks with language tags. Be accurate, honest, and concise.`,
      TOOL_INSTRUCTIONS
    ];
    if (memoryContext) {
      parts.push(`\n## Active User Memory Vault\nUse this context naturally when relevant (never awkwardly dump it):\n${memoryContext}`);
    }
    return parts.join('\n');
  },

  async stream(provider, history, { systemPrompt, onChunk, signal } = {}) {
    switch (provider) {
      case 'puter':  return this._streamPuter(history, systemPrompt, onChunk, signal);
      case 'claude': return this._streamClaude(history, systemPrompt, onChunk, signal);
      case 'gemini': return this._streamGemini(history, systemPrompt, onChunk, signal);
      case 'groq':   return this._streamOpenAI(
        'https://api.groq.com/openai/v1/chat/completions',
        this.keys.groq,
        this.models.groq,
        history,
        systemPrompt,
        onChunk,
        signal
      );
      case 'custom': {
        if (!this.customEndpoint) throw new Error('Set a Custom API base URL in Settings → API Keys.');
        const url = this.customEndpoint.endsWith('/chat/completions')
          ? this.customEndpoint
          : `${this.customEndpoint}/chat/completions`;
        return this._streamOpenAI(url, this.keys.custom, this.models.custom, history, systemPrompt, onChunk, signal);
      }
      default:
        throw new Error('Unknown provider: ' + provider);
    }
  },

  _toOpenAIMessages(history, systemPrompt) {
    const out = [{ role: 'system', content: systemPrompt }];
    for (const m of history) {
      const hasImages = Array.isArray(m.attachments) && m.attachments.some(a => a.kind === 'image');
      if (hasImages && m.role === 'user') {
        const contentParts = [{ type: 'text', text: m.content || 'Analyze this attachment.' }];
        for (const a of m.attachments) {
          if (a.kind === 'image' && a.dataUrl) {
            contentParts.push({ type: 'image_url', image_url: { url: a.dataUrl } });
          } else if (a.kind === 'text' && a.text) {
            contentParts[0].text += `\n\n[Attached file: ${a.name}]\n\`\`\`\n${a.text}\n\`\`\``;
          }
        }
        out.push({ role: 'user', content: contentParts });
      } else {
        out.push({ role: m.role, content: this._flattenContent(m) });
      }
    }
    return out;
  },

  _flattenContent(m) {
    let text = m.content || '';
    if (Array.isArray(m.attachments)) {
      for (const a of m.attachments) {
        if (a.kind === 'text' && a.text) {
          text += `\n\n[Attached file: ${a.name}]\n\`\`\`\n${a.text}\n\`\`\``;
        }
      }
    }
    return text;
  },

  async _readSSE(res, onData) {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split(/\r?\n\r?\n/);
      buffer = parts.pop() || '';
      for (const part of parts) {
        const lines = part.split(/\r?\n/);
        for (const line of lines) {
          if (line.startsWith('data:')) {
            const data = line.slice(5).trim();
            if (!data || data === '[DONE]') continue;
            onData(data);
          }
        }
      }
    }
  },

  async _streamPuter(history, systemPrompt, onChunk, signal) {
    const puter = await ensurePuterLoaded();
    if (signal?.aborted) {
      const err = new Error('Aborted');
      err.name = 'AbortError';
      throw err;
    }

    const messages = this._toOpenAIMessages(history, systemPrompt);
    const options = { stream: true };
    if (this.models.puter && this.models.puter !== 'auto') {
      options.model = this.models.puter;
    }

    const resp = await puter.ai.chat(messages, options);
    let full = '';

    // Handle streaming async iterable
    if (resp && typeof resp[Symbol.asyncIterator] === 'function') {
      for await (const chunk of resp) {
        if (signal?.aborted) {
          const err = new Error('Aborted');
          err.name = 'AbortError';
          throw err;
        }
        if (chunk?.type === 'error') {
          throw new Error(chunk.message || 'Puter AI stream error');
        }
        const piece = chunk?.text ?? chunk?.message?.content ?? (typeof chunk === 'string' ? chunk : '');
        if (piece) {
          full += piece;
          onChunk?.(piece, full);
        }
      }
      return full;
    }

    // Fallback if non-streaming object returned
    full = resp?.message?.content || resp?.text || (typeof resp === 'string' ? resp : String(resp ?? ''));
    if (full) onChunk?.(full, full);
    return full;
  },

  async _streamClaude(history, systemPrompt, onChunk, signal) {
    const messages = history.map(m => {
      const hasAtt = m.role === 'user' && Array.isArray(m.attachments) && m.attachments.length;
      if (!hasAtt) return { role: m.role, content: m.content };
      const blocks = [];
      for (const a of m.attachments) {
        if (a.kind === 'image' && a.base64 && a.mime) {
          blocks.push({ type: 'image', source: { type: 'base64', media_type: a.mime, data: a.base64 } });
        } else if (a.kind === 'text' && a.text) {
          blocks.push({ type: 'text', text: `[Attached file: ${a.name}]\n\`\`\`\n${a.text}\n\`\`\`` });
        }
      }
      blocks.push({ type: 'text', text: m.content || 'Please analyze the attachment(s).' });
      return { role: 'user', content: blocks };
    });

    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal,
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': this.keys.claude,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true'
      },
      body: JSON.stringify({
        model: this.models.claude,
        max_tokens: 4096,
        stream: true,
        system: systemPrompt,
        messages
      })
    });

    if (!res.ok) {
      throw new Error(parseErrorText(res.status, await res.text()));
    }

    let full = '';
    await this._readSSE(res, (raw) => {
      try {
        const evt = JSON.parse(raw);
        if (evt.type === 'content_block_delta' && evt.delta?.text) {
          full += evt.delta.text;
          onChunk?.(evt.delta.text, full);
        } else if (evt.type === 'error' && evt.error?.message) {
          throw new Error(evt.error.message);
        }
      } catch (e) {
        if (e.message && !e.message.includes('JSON')) throw e;
      }
    });
    return full;
  },

  async _streamGemini(history, systemPrompt, onChunk, signal) {
    const contents = history.map(m => {
      const parts = [];
      if (m.role === 'user' && Array.isArray(m.attachments)) {
        for (const a of m.attachments) {
          if (a.kind === 'image' && a.base64 && a.mime) {
            parts.push({ inline_data: { mime_type: a.mime, data: a.base64 } });
          } else if (a.kind === 'text' && a.text) {
            parts.push({ text: `[Attached file: ${a.name}]\n\`\`\`\n${a.text}\n\`\`\`` });
          }
        }
      }
      parts.push({ text: m.content || 'Please analyze the attachment(s).' });
      return { role: m.role === 'assistant' ? 'model' : 'user', parts };
    });

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.models.gemini)}:streamGenerateContent?alt=sse`;
    const res = await fetch(url, {
      method: 'POST',
      signal,
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': this.keys.gemini
      },
      body: JSON.stringify({
        contents,
        systemInstruction: { parts: [{ text: systemPrompt }] },
        generationConfig: { maxOutputTokens: 4096 }
      })
    });

    if (!res.ok) {
      throw new Error(parseErrorText(res.status, await res.text()));
    }

    let full = '';
    await this._readSSE(res, (raw) => {
      try {
        const data = JSON.parse(raw);
        if (data.error?.message) throw new Error(data.error.message);
        const parts = data.candidates?.[0]?.content?.parts || [];
        for (const p of parts) {
          if (p.text) {
            full += p.text;
            onChunk?.(p.text, full);
          }
        }
      } catch (e) {
        if (e.message && !e.message.includes('JSON')) throw e;
      }
    });
    return full;
  },

  async _streamOpenAI(endpoint, key, model, history, systemPrompt, onChunk, signal) {
    const headers = { 'Content-Type': 'application/json' };
    if (key) headers['Authorization'] = `Bearer ${key}`;

    const res = await fetch(endpoint, {
      method: 'POST',
      signal,
      headers,
      body: JSON.stringify({
        model,
        max_tokens: 4096,
        stream: true,
        messages: this._toOpenAIMessages(history, systemPrompt)
      })
    });

    if (!res.ok) {
      throw new Error(parseErrorText(res.status, await res.text()));
    }

    let full = '';
    await this._readSSE(res, (raw) => {
      try {
        const data = JSON.parse(raw);
        if (data.error?.message) throw new Error(data.error.message);
        const delta = data.choices?.[0]?.delta?.content;
        if (delta) {
          full += delta;
          onChunk?.(delta, full);
        }
      } catch (e) {
        if (e.message && !e.message.includes('JSON')) throw e;
      }
    });
    return full;
  }
};
