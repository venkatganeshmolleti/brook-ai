// ── BROOK Neural Memory Vault v2 ──

const STORAGE_KEY = 'brook_memory_v2';
const LEGACY_KEY = 'brook_memory';

function uid() {
  return Date.now() + Math.floor(Math.random() * 1000);
}

export const Memory = {
  _data: null,

  _default() {
    return {
      profile: {
        callsign: 'Captain',
        bio: '',
        interests: ''
      },
      facts: [],
      notes: [],
      ideas: [],
      projects: [],
      reminders: [],
      savedChats: [],
      usage: {
        totalMessages: 0,
        totalTokensEst: 0,
        lastActive: null
      }
    };
  },

  load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        this._data = { ...this._default(), ...JSON.parse(raw) };
      } else {
        // Migrate v1 memory seamlessly if present
        const legacy = localStorage.getItem(LEGACY_KEY);
        const base = this._default();
        if (legacy) {
          const old = JSON.parse(legacy);
          base.notes = Array.isArray(old.notes) ? old.notes : [];
          base.ideas = Array.isArray(old.ideas) ? old.ideas : [];
          base.projects = Array.isArray(old.projects) ? old.projects : [];
          base.savedChats = Array.isArray(old.savedChats) ? old.savedChats : [];
        }
        this._data = base;
        this.save();
      }
    } catch {
      this._data = this._default();
    }
    return this._data;
  },

  save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this._data));
    } catch (e) {
      console.warn('Memory save failed:', e);
    }
  },

  get() {
    if (!this._data) this.load();
    return this._data;
  },

  counts() {
    const m = this.get();
    return {
      facts: m.facts.length,
      notes: m.notes.length,
      ideas: m.ideas.length,
      projects: m.projects.length,
      reminders: m.reminders.filter(r => !r.done).length,
      remindersTotal: m.reminders.length,
      chats: m.savedChats.length,
      total: m.facts.length + m.notes.length + m.ideas.length + m.projects.length + m.reminders.filter(r => !r.done).length
    };
  },

  // ── Profile ──
  updateProfile(partial) {
    const m = this.get();
    m.profile = { ...m.profile, ...partial };
    this.save();
    return m.profile;
  },

  // ── Facts (AI Long-Term Memory) ──
  addFact(text, source = 'manual') {
    const clean = String(text || '').trim();
    if (!clean) return null;
    const m = this.get();
    // Avoid duplicates
    const dup = m.facts.find(f => f.text.toLowerCase() === clean.toLowerCase());
    if (dup) return dup;
    const item = { id: uid(), text: clean, source, ts: new Date().toISOString() };
    m.facts.unshift(item);
    if (m.facts.length > 100) m.facts = m.facts.slice(0, 100);
    this.save();
    return item;
  },

  deleteFact(id) {
    const m = this.get();
    m.facts = m.facts.filter(f => f.id !== id);
    this.save();
  },

  // ── Notes ──
  addNote(text, tag = '') {
    const clean = String(text || '').trim();
    if (!clean) return null;
    const item = { id: uid(), text: clean, tag: tag.trim(), ts: new Date().toISOString() };
    this.get().notes.unshift(item);
    this.save();
    return item;
  },

  deleteNote(id) {
    const m = this.get();
    m.notes = m.notes.filter(n => n.id !== id);
    this.save();
  },

  // ── Ideas ──
  addIdea(text, tag = '') {
    const clean = String(text || '').trim();
    if (!clean) return null;
    const item = { id: uid(), text: clean, tag: tag.trim(), ts: new Date().toISOString() };
    this.get().ideas.unshift(item);
    this.save();
    return item;
  },

  deleteIdea(id) {
    const m = this.get();
    m.ideas = m.ideas.filter(i => i.id !== id);
    this.save();
  },

  // ── Projects ──
  addProject(name, desc = '', status = 'active') {
    const clean = String(name || '').trim();
    if (!clean) return null;
    const item = { id: uid(), name: clean, desc: String(desc || '').trim(), status, ts: new Date().toISOString() };
    this.get().projects.unshift(item);
    this.save();
    return item;
  },

  cycleProjectStatus(id) {
    const order = ['active', 'paused', 'done'];
    const m = this.get();
    const p = m.projects.find(x => x.id === id);
    if (!p) return null;
    p.status = order[(order.indexOf(p.status || 'active') + 1) % order.length];
    this.save();
    return p;
  },

  deleteProject(id) {
    const m = this.get();
    m.projects = m.projects.filter(p => p.id !== id);
    this.save();
  },

  // ── Reminders ──
  addReminder(title, minutesFromNow = null, dueAtISO = null) {
    const clean = String(title || '').trim();
    if (!clean) return null;
    let dueAt = null;
    if (dueAtISO) {
      const parsed = new Date(dueAtISO);
      if (!isNaN(parsed.getTime())) dueAt = parsed.toISOString();
    } else if (minutesFromNow && Number(minutesFromNow) > 0) {
      dueAt = new Date(Date.now() + Number(minutesFromNow) * 60000).toISOString();
    }
    const item = { id: uid(), title: clean, dueAt, done: false, notified: false, ts: new Date().toISOString() };
    this.get().reminders.unshift(item);
    this.save();
    return item;
  },

  toggleReminder(id) {
    const m = this.get();
    const r = m.reminders.find(x => x.id === id);
    if (!r) return null;
    r.done = !r.done;
    this.save();
    return r;
  },

  deleteReminder(id) {
    const m = this.get();
    m.reminders = m.reminders.filter(r => r.id !== id);
    this.save();
  },

  getDueReminders() {
    const now = Date.now();
    const m = this.get();
    const due = m.reminders.filter(r => !r.done && !r.notified && r.dueAt && new Date(r.dueAt).getTime() <= now);
    if (due.length) {
      due.forEach(r => { r.notified = true; });
      this.save();
    }
    return due;
  },

  // ── Saved Chats ──
  saveChat(title, messages, model = 'gemini', existingId = null) {
    if (!Array.isArray(messages) || !messages.length) return null;
    const m = this.get();
    const compact = messages.slice(-60).map(msg => ({
      role: msg.role,
      content: typeof msg.content === 'string' ? msg.content : '',
      ts: msg.ts || new Date().toISOString(),
      model: msg.model || model,
      actions: msg.actions || []
    }));
    if (existingId) {
      const idx = m.savedChats.findIndex(c => c.id === existingId);
      if (idx !== -1) {
        m.savedChats[idx] = { ...m.savedChats[idx], title, messages: compact, model, ts: new Date().toISOString() };
        this.save();
        return m.savedChats[idx];
      }
    }
    const item = {
      id: uid(),
      title: String(title || 'Conversation').slice(0, 60),
      model,
      messages: compact,
      ts: new Date().toISOString()
    };
    m.savedChats.unshift(item);
    if (m.savedChats.length > 60) m.savedChats = m.savedChats.slice(0, 60);
    this.save();
    return item;
  },

  getChat(id) {
    return this.get().savedChats.find(c => c.id === id) || null;
  },

  deleteChat(id) {
    const m = this.get();
    m.savedChats = m.savedChats.filter(c => c.id !== id);
    this.save();
  },

  // ── Usage telemetry ──
  recordUsage(tokensEst = 0) {
    const m = this.get();
    m.usage.totalMessages = (m.usage.totalMessages || 0) + 1;
    m.usage.totalTokensEst = (m.usage.totalTokensEst || 0) + Math.max(0, Math.round(tokensEst));
    m.usage.lastActive = new Date().toISOString();
    this.save();
  },

  // ── Search ──
  search(query) {
    const m = this.get();
    const q = String(query || '').trim().toLowerCase();
    if (!q) return m;
    return {
      facts: m.facts.filter(f => f.text.toLowerCase().includes(q)),
      notes: m.notes.filter(n => n.text.toLowerCase().includes(q) || (n.tag || '').toLowerCase().includes(q)),
      ideas: m.ideas.filter(i => i.text.toLowerCase().includes(q) || (i.tag || '').toLowerCase().includes(q)),
      projects: m.projects.filter(p => p.name.toLowerCase().includes(q) || (p.desc || '').toLowerCase().includes(q) || (p.status || '').toLowerCase().includes(q)),
      reminders: m.reminders.filter(r => r.title.toLowerCase().includes(q)),
      savedChats: m.savedChats.filter(c => c.title.toLowerCase().includes(q) || c.messages.some(msg => (msg.content || '').toLowerCase().includes(q)))
    };
  },

  // ── Real Prompt Context Builder ──
  buildContextPrompt() {
    const m = this.get();
    const lines = [];
    if (m.profile?.callsign) lines.push(`User preferred name/callsign: ${m.profile.callsign}`);
    if (m.profile?.bio) lines.push(`User bio: ${m.profile.bio}`);
    if (m.profile?.interests) lines.push(`User interests: ${m.profile.interests}`);

    if (m.facts.length) {
      lines.push('\nKnown facts about the user:');
      m.facts.slice(0, 20).forEach(f => lines.push(`- ${f.text}`));
    }
    if (m.projects.length) {
      const active = m.projects.filter(p => p.status !== 'done').slice(0, 10);
      if (active.length) {
        lines.push('\nActive projects:');
        active.forEach(p => lines.push(`- [${p.status || 'active'}] ${p.name}${p.desc ? ': ' + p.desc : ''}`));
      }
    }
    if (m.notes.length) {
      lines.push('\nRecent saved notes:');
      m.notes.slice(0, 10).forEach(n => lines.push(`- ${n.text}`));
    }
    if (m.ideas.length) {
      lines.push('\nRecent ideas:');
      m.ideas.slice(0, 8).forEach(i => lines.push(`- ${i.text}`));
    }
    const openRem = m.reminders.filter(r => !r.done).slice(0, 8);
    if (openRem.length) {
      lines.push('\nPending reminders:');
      openRem.forEach(r => lines.push(`- ${r.title}${r.dueAt ? ' (due ' + new Date(r.dueAt).toLocaleString() + ')' : ''}`));
    }
    return lines.join('\n').trim();
  },

  // ── Export / Import ──
  exportAll() {
    const data = { app: 'BROOK Soul King AI', version: 2, exported: new Date().toISOString(), memory: this.get() };
    this._download('brook-memory-backup.json', JSON.stringify(data, null, 2), 'application/json');
  },

  exportChats(history, format = 'json') {
    if (format === 'md') {
      const md = ['# BROOK Conversation Export', `Exported: ${new Date().toLocaleString()}`, '']
        .concat(history.map(m => `### ${m.role === 'user' ? 'Captain' : 'BROOK'}\n${m.content}\n`))
        .join('\n');
      this._download('brook-chat.md', md, 'text/markdown');
      return;
    }
    const data = JSON.stringify({ exported: new Date().toISOString(), history, savedChats: this.get().savedChats }, null, 2);
    this._download('brook-chats.json', data, 'application/json');
  },

  importAll(jsonString) {
    const parsed = JSON.parse(jsonString);
    const src = parsed.memory || parsed;
    const base = this._default();
    if (src.profile) base.profile = { ...base.profile, ...src.profile };
    if (Array.isArray(src.facts)) base.facts = src.facts;
    if (Array.isArray(src.notes)) base.notes = src.notes;
    if (Array.isArray(src.ideas)) base.ideas = src.ideas;
    if (Array.isArray(src.projects)) base.projects = src.projects;
    if (Array.isArray(src.reminders)) base.reminders = src.reminders;
    if (Array.isArray(src.savedChats)) base.savedChats = src.savedChats;
    if (src.usage) base.usage = { ...base.usage, ...src.usage };
    this._data = base;
    this.save();
    return this.counts();
  },

  _download(filename, content, type) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  clearAll() {
    const keepProfile = this.get().profile;
    this._data = this._default();
    this._data.profile = keepProfile;
    this.save();
  }
};
