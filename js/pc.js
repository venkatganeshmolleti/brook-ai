// ── BROOK Local PC Bridge Client (Ultron Armor v2.5) ──

export const PCBridge = {
  connected: false,
  token: '',
  version: '',
  cipher: '',
  allowedApps: [],
  telemetry: null,
  _pollTimer: null,
  onTelemetry: null,
  onStatus: null,

  async connect() {
    try {
      const res = await fetch('/api/session', { cache: 'no-store' });
      if (!res.ok) throw new Error('Bridge unavailable');
      const data = await res.json();
      if (!data.ok || !data.token) throw new Error('Bad session response');
      this.token = data.token;
      this.version = data.version || '2.5';
      this.cipher = data.cipher || 'AES-256-GCM + PBKDF2-SHA256';
      this.allowedApps = Array.isArray(data.allowed_apps) ? data.allowed_apps : [];
      this.connected = true;
      this.onStatus?.(true, data);
      await this.pollTelemetry();
      this.startPolling();
      return true;
    } catch {
      this.connected = false;
      this.onStatus?.(false, null);
      return false;
    }
  },

  _headers(isJson = false) {
    const h = { 'X-Brook-Token': this.token };
    if (isJson) h['Content-Type'] = 'application/json';
    return h;
  },

  async pollTelemetry() {
    if (!this.connected) return null;
    try {
      const res = await fetch('/api/telemetry', { headers: this._headers(), cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data.ok) {
        this.telemetry = data;
        this.onTelemetry?.(data);
        return data;
      }
    } catch {
      // Keep quiet on single transient drop
    }
    return null;
  },

  startPolling(intervalMs = 2500) {
    clearInterval(this._pollTimer);
    this._pollTimer = setInterval(() => this.pollTelemetry(), intervalMs);
  },

  stopPolling() {
    clearInterval(this._pollTimer);
    this._pollTimer = null;
  },

  async getProcesses() {
    if (!this.connected) return [];
    const res = await fetch('/api/processes', { headers: this._headers(), cache: 'no-store' });
    const data = await res.json();
    return data.ok ? data.processes : [];
  },

  async getStartup() {
    if (!this.connected) return [];
    const res = await fetch('/api/startup', { headers: this._headers(), cache: 'no-store' });
    const data = await res.json();
    return data.ok ? data.startup : [];
  },

  async getAudit() {
    if (!this.connected) return [];
    const res = await fetch('/api/audit', { headers: this._headers(), cache: 'no-store' });
    const data = await res.json();
    return data.ok ? data.entries : [];
  },

  async action(action, params = {}, confirm = false) {
    if (!this.connected) {
      return { ok: false, error: 'Local bridge offline. Run start_brook.bat or python brook_server.py.' };
    }
    const res = await fetch('/api/action', {
      method: 'POST',
      headers: this._headers(true),
      body: JSON.stringify({ action, params, confirm })
    });
    return res.json();
  },

  async loadVault() {
    if (!this.connected) return null;
    const res = await fetch('/api/vault', { headers: this._headers(), cache: 'no-store' });
    const data = await res.json();
    return data.ok && data.exists ? data.data : null;
  },

  async saveVault(payload) {
    if (!this.connected) return { ok: false, error: 'Bridge offline' };
    const res = await fetch('/api/vault', {
      method: 'POST',
      headers: this._headers(true),
      body: JSON.stringify({ data: payload })
    });
    return res.json();
  },

  async setPassphrase(passphrase) {
    if (!this.connected) return { ok: false, error: 'Bridge offline' };
    const res = await fetch('/api/vault/passphrase', {
      method: 'POST',
      headers: this._headers(true),
      body: JSON.stringify({ passphrase })
    });
    return res.json();
  },

  async getWeather(city = '') {
    if (!this.connected) return { ok: false, error: 'Bridge offline' };
    const q = city ? `?city=${encodeURIComponent(city)}` : '';
    const res = await fetch(`/api/weather${q}`, { headers: this._headers(), cache: 'no-store' });
    return res.json();
  },

  async webSearch(query) {
    if (!this.connected) return { ok: false, results: [] };
    const res = await fetch(`/api/search?q=${encodeURIComponent(query)}`, { headers: this._headers(), cache: 'no-store' });
    return res.json();
  },

  async kbList() {
    if (!this.connected) return [];
    const res = await fetch('/api/kb', { headers: this._headers(), cache: 'no-store' });
    const data = await res.json();
    return data.ok ? data.docs : [];
  },

  async kbAdd(name, content) {
    if (!this.connected) return { ok: false, error: 'Bridge offline' };
    const res = await fetch('/api/kb', {
      method: 'POST',
      headers: this._headers(true),
      body: JSON.stringify({ name, content })
    });
    return res.json();
  },

  async kbUploadBinary(name, base64Data) {
    if (!this.connected) return { ok: false, error: 'Bridge offline' };
    const res = await fetch('/api/kb/upload', {
      method: 'POST',
      headers: this._headers(true),
      body: JSON.stringify({ name, base64: base64Data })
    });
    return res.json();
  },

  async kbDelete(name) {
    if (!this.connected) return { ok: false };
    const res = await fetch('/api/kb/delete', {
      method: 'POST',
      headers: this._headers(true),
      body: JSON.stringify({ name })
    });
    return res.json();
  },

  async kbSearch(query) {
    if (!this.connected) return [];
    const res = await fetch(`/api/kb/search?q=${encodeURIComponent(query)}`, { headers: this._headers(), cache: 'no-store' });
    const data = await res.json();
    return data.ok ? data.chunks : [];
  },

  async secTool(tool, args = {}) {
    if (!this.connected) return { ok: false, error: 'Bridge offline' };
    const res = await fetch('/api/sec/tool', {
      method: 'POST',
      headers: this._headers(true),
      body: JSON.stringify({ tool, args })
    });
    return res.json();
  },

  async secChat(prompt, { model = 'llama3:latest', think = false } = {}) {
    if (!this.connected) return { ok: false, error: 'Bridge offline' };
    const res = await fetch('/api/sec/chat', {
      method: 'POST',
      headers: this._headers(true),
      body: JSON.stringify({ prompt, model, think })
    });
    return res.json();
  },

  formatUptime(sec) {
    const s = Number(sec || 0);
    const d = Math.floor(s / 86400);
    const h = Math.floor((s % 86400) / 3600);
    const m = Math.floor((s % 3600) / 60);
    if (d > 0) return `${d}d ${h}h`;
    if (h > 0) return `${h}h ${m}m`;
    return `${m}m`;
  }
};
