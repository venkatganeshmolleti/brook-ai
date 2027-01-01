// ── BROOK Soul King Neural OS v2 — Main Controller ──
import { Providers, MODEL_OPTIONS, PROVIDER_META } from './providers.js';
import { Memory } from './memory.js';
import { Voice } from './voice.js';
import { PCBridge } from './pc.js';
import { escapeHtml, renderMarkdown, extractBrookActions, stripPartialActionTag } from './markdown.js';

// ── State ──
const DEFAULT_SETTINGS = {
  particles: true,
  soulAura: true,
  musicNotes: true,
  soulMode: true,
  autoRead: false,
  autoSendVoice: true,
  memoryInject: true,
  showIntro: true,
  ollamaThink: false,
  personality: 'balanced'
};

let settings = { ...DEFAULT_SETTINGS };
let curScreen = 'home';
let curProvider = 'custom';
let curMemTab = 'facts';
let curSysTab = 'procs';
let pendingConfirmFn = null;
let curChatId = null;
let chatHistory = [];
let pendingAttachments = [];
let abortCtrl = null;
let busy = false;
let lastLatencyMs = null;

// Intro state
let introSubtitleTimer = null;
let lastSubtitleText = '';
const INTRO_SUBS = [
  { start: 0.0, end: 1.2, text: '♪ Tuning the Soul Core...' },
  { start: 1.2, end: 2.8, text: 'YOHOHOHOHO!' },
  { start: 2.8, end: 4.5, text: 'Greetings, Captain!' },
  { start: 4.5, end: 6.5, text: 'I am BROOK —' },
  { start: 6.5, end: 10.5, text: 'The Soul King AI! 🎻' }
];

const SLASH_COMMANDS = [
  { cmd: '/briefing', desc: 'Live weather, PC health, reminders & projects briefing' },
  { cmd: '/web ', desc: 'Live lookup via Wikipedia & DuckDuckGo' },
  { cmd: '/kb ', desc: 'Search your local Knowledge Base docs (RAG)' },
  { cmd: '/sec ', desc: 'Security Lab: cve <id> | audit <path> | parse <file> | rag <q> | analyze <q>' },
  { cmd: '/pc ', desc: 'PC control: status | boost | open <app> | vol | shot | dns | clean' },
  { cmd: '/remember ', desc: 'Save a permanent fact to AI memory' },
  { cmd: '/note ', desc: 'Add a quick note to the vault' },
  { cmd: '/idea ', desc: 'Save an idea to the vault' },
  { cmd: '/project ', desc: 'Add project: /project Name | Description' },
  { cmd: '/remind ', desc: 'Set reminder: /remind 15 Drink water' },
  { cmd: '/model ', desc: 'Switch AI: claude | gemini | groq | custom' },
  { cmd: '/memory', desc: 'Open Memory Vault summary' },
  { cmd: '/export', desc: 'Export current chat as Markdown' },
  { cmd: '/clear', desc: 'Clear current conversation' },
  { cmd: '/help', desc: 'Show available slash commands' }
];

const $ = id => document.getElementById(id);

// ── Boot ──
document.addEventListener('DOMContentLoaded', () => {
  Memory.load();
  Providers.init();
  loadSettings();
  Voice.init();

  Voice.onStateChange = ({ speaking, listening, wakeActive }) => {
    $('railOrb')?.classList.toggle('speaking', speaking);
    $('railOrb')?.classList.toggle('listening', listening);
    $('heroStage')?.classList.toggle('speaking', speaking);
    $('chatOrb')?.classList.toggle('speaking', speaking);
    $('micBtn')?.classList.toggle('listening', listening);
    $('wakeWordBtn')?.classList.toggle('wake-on', !!wakeActive);
    $('chatWakeBtn')?.classList.toggle('wake-on', !!wakeActive);
    $('orbWakeBtn')?.classList.toggle('wake-on', !!wakeActive);
    if ($('wakeWordLbl')) $('wakeWordLbl').textContent = wakeActive ? 'Hey Brook: ON' : 'Hey Brook: OFF';
    if ($('orbStatus')) {
      $('orbStatus').textContent = speaking ? 'Speaking...' : listening ? 'Listening...' : wakeActive ? 'Listening for "Hey Brook"' : 'BROOK v3 · Ready';
    }
  };
  Voice.onVoicesLoaded = populateVoices;

  // Mini-Orb Desktop Mode (?mode=orb)
  if (new URLSearchParams(window.location.search).get('mode') === 'orb') {
    document.body.classList.add('is-orb');
    $('orbModeShell')?.classList.remove('hidden');
  }

  populateModelSelects();
  populateVoices();
  loadKeyInputs();
  pickInitialProvider();
  bindEvents();
  syncSettingsUI();
  syncProviderUI();
  syncProfileUI();
  syncTelemetryUI();
  initGreeting();
  initParticles();
  initSoulDots();
  initMusicNotes();
  renderWelcomeMessage();
  renderMemoryVault();
  startClocksAndReminders();
  initPCBridge();
  handleStartupIntro();
});

// ── Settings ──
function loadSettings() {
  try {
    const raw = localStorage.getItem('brook_settings_v2');
    if (raw) settings = { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    settings = { ...DEFAULT_SETTINGS };
  }
}

function saveSettings() {
  localStorage.setItem('brook_settings_v2', JSON.stringify(settings));
}

function syncSettingsUI() {
  document.querySelectorAll('.toggle[data-setting]').forEach(btn => {
    const key = btn.dataset.setting;
    btn.classList.toggle('on', !!settings[key]);
  });

  $('voiceEnableToggle')?.classList.toggle('on', Voice.enabled);
  $('chimesToggle')?.classList.toggle('on', Voice.chimes);
  if ($('voiceModeSelect')) $('voiceModeSelect').value = Voice.mode;
  if ($('personalitySelect')) $('personalitySelect').value = settings.personality;
  if ($('settingsPersonality')) $('settingsPersonality').value = settings.personality;

  const vIcon = Voice.enabled ? '🔊' : '🔇';
  if ($('homeVoiceBtn')) {
    $('homeVoiceBtn').textContent = vIcon;
    $('homeVoiceBtn').classList.toggle('active', Voice.enabled);
  }
  if ($('chatVoiceBtn')) {
    $('chatVoiceBtn').textContent = vIcon;
    $('chatVoiceBtn').classList.toggle('active', Voice.enabled);
  }

  $('heroStage')?.classList.toggle('aura-off', !settings.soulAura);
  if ($('particleCanvas')) $('particleCanvas').style.opacity = settings.particles ? '0.72' : '0';
  if ($('memInjectStatus')) {
    $('memInjectStatus').textContent = settings.memoryInject ? 'Memory ON' : 'Memory OFF';
    $('memInjectStatus').style.color = settings.memoryInject ? 'var(--green)' : 'var(--mist)';
  }
  updateNotifDesc();
}

function updateNotifDesc() {
  const el = $('notifStatusDesc');
  if (!el) return;
  if (!('Notification' in window)) el.textContent = 'Notifications unavailable in this browser';
  else if (Notification.permission === 'granted') el.textContent = 'Enabled ✓ Desktop/mobile alerts active';
  else if (Notification.permission === 'denied') el.textContent = 'Blocked in browser site settings';
  else el.textContent = 'Allow native notifications for reminders';
}

function populateVoices() {
  const sel = $('voiceListSelect');
  if (!sel) return;
  const voices = Voice.voices || [];
  sel.innerHTML = '<option value="">Auto (Best English)</option>' +
    voices.map(v => `<option value="${escapeHtml(v.voiceURI)}">${escapeHtml(v.name)} (${escapeHtml(v.lang)})</option>`).join('');
  sel.value = Voice.voiceURI || '';
}

// ── Navigation ──
function goTo(screenId) {
  if (!$(`screen-${screenId}`)) return;
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  $(`screen-${screenId}`).classList.add('active');

  document.querySelectorAll('[data-nav]').forEach(el => {
    if (el.classList.contains('nav-item') || el.classList.contains('bnav-btn')) {
      el.classList.toggle('active', el.dataset.nav === screenId);
    }
  });

  curScreen = screenId;
  if (screenId === 'memory') renderMemoryVault();
  if (screenId === 'system') { PCBridge.pollTelemetry(); renderSysDetail(); }
  if (screenId === 'wanted') syncProfileUI();
  if (screenId === 'chat') setTimeout(() => $('msgInp')?.focus(), 80);
  syncTelemetryUI();
}

// ── Greeting & Telemetry ──
function initGreeting() {
  const h = new Date().getHours();
  const callsign = Memory.get().profile?.callsign || 'Captain';
  const part = h < 5 ? 'Late night' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  if ($('heroGreeting')) {
    $('heroGreeting').innerHTML = `${escapeHtml(part)},<br>${escapeHtml(callsign)}.`;
  }
}

function syncProfileUI() {
  const p = Memory.get().profile || {};
  if ($('profCallsign')) $('profCallsign').value = p.callsign || 'Captain';
  if ($('profBio')) $('profBio').value = p.bio || '';
  if ($('profInterests')) $('profInterests').value = p.interests || '';
  initGreeting();
}

function syncTelemetryUI() {
  const counts = Memory.counts();
  const usage = Memory.get().usage || {};
  const connected = Providers.connectedCount();
  const liveReady = Providers.hasKey(curProvider);
  const meta = PROVIDER_META[curProvider];
  const modelName = liveReady ? (Providers.models[curProvider] || curProvider) : 'local-demo';

  if ($('statProviders')) $('statProviders').textContent = `${connected}/5`;
  if ($('statMemories')) $('statMemories').textContent = String(counts.total);
  if ($('statReminders')) $('statReminders').textContent = String(counts.reminders);
  if ($('navMemBadge')) $('navMemBadge').textContent = String(counts.total);
  if ($('wStatMsgs')) $('wStatMsgs').textContent = String(usage.totalMessages || 0);
  if ($('wStatMem')) $('wStatMem').textContent = String(counts.total);
  if ($('wStatProj')) $('wStatProj').textContent = String(counts.projects);
  if ($('wStatModels')) $('wStatModels').textContent = `${connected}/5`;

  if ($('hudEngine')) $('hudEngine').textContent = liveReady ? meta.label : 'Demo Mode';
  if ($('hudModel')) $('hudModel').textContent = modelName;
  if ($('hudLatency')) $('hudLatency').textContent = lastLatencyMs ? `${lastLatencyMs} ms` : '—';
  if ($('hudVault')) $('hudVault').textContent = `${counts.total} items`;
  if ($('hudTotalMsgs')) $('hudTotalMsgs').textContent = String(usage.totalMessages || 0);

  if ($('railKeyLabel')) {
    $('railKeyLabel').textContent = connected > 1 ? `${connected}/5 Engines Ready` : 'Free AI Ready · Add Keys';
  }
  if ($('railStatusDot')) $('railStatusDot').classList.toggle('online', connected > 0);
  if ($('railSubStatus')) $('railSubStatus').textContent = connected ? `${meta.label.toUpperCase()} ONLINE` : 'DEMO CORE';
  if ($('settingsKeysSub')) {
    $('settingsKeysSub').textContent = connected
      ? `${connected} provider${connected === 1 ? '' : 's'} connected · Click to edit`
      : 'Claude, Gemini, Groq, or Custom OpenAI-compatible proxy';
  }

  // Vault tab count badges
  ['facts', 'notes', 'ideas', 'projects', 'reminders', 'chats'].forEach(t => {
    const el = $(`tc-${t}`);
    if (el) el.textContent = String(t === 'reminders' ? counts.reminders : counts[t]);
  });

  // Right HUD upcoming reminders
  const remBox = $('hudReminders');
  if (remBox) {
    const open = Memory.get().reminders.filter(r => !r.done).slice(0, 4);
    if (!open.length) {
      remBox.innerHTML = '<div class="hud-empty">No pending reminders.</div>';
    } else {
      remBox.innerHTML = open.map(r => `
        <div class="hud-rem">
          <div class="hud-rem-t">${escapeHtml(r.title)}</div>
          <div class="hud-rem-d">${r.dueAt ? formatRelativeDue(r.dueAt) : 'Anytime'}</div>
        </div>`).join('');
    }
  }
}

function formatRelativeDue(iso) {
  const diff = new Date(iso).getTime() - Date.now();
  if (diff <= 0) return 'Due now!';
  const mins = Math.round(diff / 60000);
  if (mins < 60) return `In ${mins}m`;
  const hrs = Math.round(mins / 60);
  if (hrs < 48) return `In ${hrs}h`;
  return new Date(iso).toLocaleDateString();
}

function startClocksAndReminders() {
  const tick = () => {
    const now = new Date();
    if ($('statClock')) {
      $('statClock').textContent = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }
    if ($('hudClock')) {
      $('hudClock').textContent = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    }
    const due = Memory.getDueReminders();
    if (due.length) {
      due.forEach(r => {
        Voice.chime('reminder');
        toast(`⏰ Reminder: ${r.title}`, 5000);
        if ('Notification' in window && Notification.permission === 'granted') {
          try { new Notification('BROOK Reminder', { body: r.title, icon: 'assets/brook-hero.png' }); } catch {}
        }
      });
      syncTelemetryUI();
      if (curScreen === 'memory' && curMemTab === 'reminders') renderMemoryVault();
    }
  };
  tick();
  setInterval(tick, 5000);
}

// ── Providers & Keys ──
function populateModelSelects() {
  ['puter', 'claude', 'gemini', 'groq'].forEach(p => {
    const sel = $(`m${p.charAt(0).toUpperCase() + p.slice(1)}`);
    if (!sel) return;
    sel.innerHTML = MODEL_OPTIONS[p].map(m => `<option value="${m.id}">${m.label}</option>`).join('');
    sel.value = Providers.models[p];
  });
  if ($('mCustom')) $('mCustom').value = Providers.models.custom || '';
}

function loadKeyInputs() {
  if ($('kClaude')) $('kClaude').value = Providers.keys.claude || '';
  if ($('kGemini')) $('kGemini').value = Providers.keys.gemini || '';
  if ($('kGroq')) $('kGroq').value = Providers.keys.groq || '';
  if ($('kCustom')) $('kCustom').value = Providers.keys.custom || '';
  if ($('kCustomUrl')) $('kCustomUrl').value = Providers.customEndpoint || '';
  if ($('mCustom')) $('mCustom').value = Providers.models.custom || 'gpt-4o-mini';
}

function pickInitialProvider() {
  const saved = localStorage.getItem('brook_active_provider');
  if (saved && Providers.hasKey(saved)) { curProvider = saved; return; }
  if (Providers.hasKey('custom')) curProvider = 'custom';
  else if (Providers.hasKey('gemini')) curProvider = 'gemini';
  else if (Providers.hasKey('claude')) curProvider = 'claude';
  else if (Providers.hasKey('groq')) curProvider = 'groq';
  else curProvider = 'puter';
}

function selectProvider(p, quiet = false) {
  curProvider = p;
  localStorage.setItem('brook_active_provider', p);
  syncProviderUI();
  syncTelemetryUI();
  if (!quiet) {
    if (Providers.hasKey(p)) toast(`${PROVIDER_META[p].label} active (${Providers.models[p]})`);
    else toast(`${PROVIDER_META[p].label} has no key yet — running Demo Mode until added.`);
  }
}

function syncProviderUI() {
  document.querySelectorAll('.ppill').forEach(btn => {
    const p = btn.dataset.provider;
    btn.className = 'ppill';
    if (p === curProvider) btn.classList.add(`active-${p}`);
    if (!Providers.hasKey(p)) btn.classList.add('unconfigured');
  });
  document.querySelectorAll('.cmpill').forEach(btn => {
    const p = btn.dataset.provider;
    btn.className = 'cmpill';
    if (p === curProvider) btn.classList.add(`active-${p}`);
  });

  const live = Providers.hasKey(curProvider);
  const meta = PROVIDER_META[curProvider];
  if ($('liveDot')) $('liveDot').style.background = live ? meta.color : 'var(--gold)';
  if ($('liveLabel')) {
    $('liveLabel').textContent = live ? `${meta.label} · ${Providers.models[curProvider]}` : 'Demo Mode (Add key for live AI)';
    $('liveLabel').style.color = live ? meta.color : 'var(--gold)';
  }
  if ($('chatLiveBadge')) {
    $('chatLiveBadge').textContent = live ? 'LIVE' : 'DEMO';
    $('chatLiveBadge').classList.toggle('live', live);
  }
  if ($('chatSubMeta')) {
    $('chatSubMeta').textContent = live
      ? `${meta.label} streaming · ${Memory.counts().total} vault items`
      : 'Slash commands & memory work offline · Connect a free key for AI';
  }
}

function openKeysModal() {
  loadKeyInputs();
  populateModelSelects();
  $('keysOverlay')?.classList.remove('hidden');
}

function closeKeysModal() {
  $('keysOverlay')?.classList.add('hidden');
}

function saveKeysFromModal() {
  Providers.setModel('puter', $('mPuter')?.value);
  Providers.setKey('claude', $('kClaude')?.value || '');
  Providers.setKey('gemini', $('kGemini')?.value || '');
  Providers.setKey('groq', $('kGroq')?.value || '');
  Providers.setModel('claude', $('mClaude')?.value);
  Providers.setModel('gemini', $('mGemini')?.value);
  Providers.setModel('groq', $('mGroq')?.value);
  Providers.setCustomConfig($('kCustomUrl')?.value || '', $('mCustom')?.value || 'gpt-4o-mini', $('kCustom')?.value || '');

  if (!Providers.hasKey(curProvider)) pickInitialProvider();
  syncProviderUI();
  syncTelemetryUI();
  closeKeysModal();
  Voice.chime('action');
  toast('YOHOHOHOHO! Configuration saved ✓');
}

// ── Intro Overlay ──
function handleStartupIntro() {
  const overlay = $('introOverlay');
  if (!overlay) return;
  if (!settings.showIntro) {
    overlay.classList.add('closing');
    overlay.style.display = 'none';
    return;
  }
  startIntro(false);
}

function startIntro(forceReplay = false) {
  const overlay = $('introOverlay');
  const audio = $('brookIntro');
  const subEl = $('subtitleText');
  const playBtn = $('introPlayBtn');
  if (!overlay) return;

  overlay.style.display = 'flex';
  overlay.classList.remove('closing');
  lastSubtitleText = '';
  if (subEl) { subEl.style.opacity = '1'; subEl.textContent = '♪ Tuning the Soul Core...'; }
  if (playBtn) playBtn.classList.add('hidden');

  if (!audio) {
    setTimeout(skipIntro, 2400);
    return;
  }

  audio.currentTime = 0;
  audio.volume = 0.85;
  clearInterval(introSubtitleTimer);

  const runSubs = () => {
    clearInterval(introSubtitleTimer);
    introSubtitleTimer = setInterval(() => {
      const t = audio.currentTime;
      const found = INTRO_SUBS.find(s => t >= s.start && t < s.end);
      if (found && found.text !== lastSubtitleText && subEl) {
        lastSubtitleText = found.text;
        subEl.style.opacity = '0';
        setTimeout(() => {
          subEl.textContent = found.text;
          subEl.style.opacity = '1';
        }, 160);
      }
    }, 150);
  };

  audio.onended = () => setTimeout(skipIntro, 450);

  audio.play().then(() => {
    runSubs();
  }).catch(() => {
    // Autoplay blocked — show Play button cleanly, never hang user
    if (playBtn) {
      playBtn.classList.remove('hidden');
      playBtn.onclick = () => {
        playBtn.classList.add('hidden');
        audio.play().catch(() => {});
        runSubs();
      };
    }
    if (!forceReplay && subEl) {
      subEl.textContent = 'Press Play Intro for audio, or Skip to enter.';
    }
  });
}

function skipIntro() {
  const overlay = $('introOverlay');
  const audio = $('brookIntro');
  clearInterval(introSubtitleTimer);
  if (audio) { audio.pause(); audio.currentTime = 0; }
  if (overlay) {
    overlay.classList.add('closing');
    setTimeout(() => { overlay.style.display = 'none'; }, 660);
  }
}

// ── Chat Rendering & Welcome ──
function renderWelcomeMessage() {
  const box = $('chatMessages');
  if (!box) return;
  const callsign = escapeHtml(Memory.get().profile?.callsign || 'Captain');
  const connected = Providers.connectedCount();
  const statusLine = curProvider === 'puter'
    ? `**Free AI (No API Key)** is active via Puter.js — just type and send! On your very first message, Puter opens a quick 1-click free sign-in popup (Google / Apple / Email).`
    : connected
      ? `Live AI engines ready (${connected}/5). Your Memory Vault is actively wired into my brain.`
      : `Running in **Demo Mode** — switch to **✦ Free AI** for no-key AI, or connect your own key in **🔑 API Keys**.`;

  box.innerHTML = '';
  const row = document.createElement('div');
  row.className = 'msg-row ai';
  row.innerHTML = `
    <div class="msg-av"><img src="assets/brook-hero.png" alt="BROOK"></div>
    <div class="msg-body">
      <div class="msg-meta-top"><span>☠ BROOK · SOUL CORE v2</span></div>
      <div class="msg-bubble">
        ${renderMarkdown(`YOHOHOHOHO! Welcome aboard, **${callsign}**! I am **BROOK** — upgraded with streaming replies, real long-term memory, autonomous HUD actions, reminders, attachments, and two-way voice.\n\n${statusLine}`)}
        <div class="welcome-chips">
          <button type="button" class="wchip" data-quick="/help">⚡ Slash commands</button>
          <button type="button" class="wchip" data-quick="Build a sleek glassmorphism countdown card in HTML/CSS and keep it self-contained.">💻 Code + Live Preview</button>
          <button type="button" class="wchip" data-quick="Set a reminder for 15 minutes to stretch and drink water.">⏰ Set 15m reminder</button>
          <button type="button" class="wchip" data-quick="Explain quantum computing like a musician using simple analogies.">🎻 Explain concept</button>
        </div>
      </div>
    </div>`;
  box.appendChild(row);
  bindQuickChips(row);
}

function bindQuickChips(root) {
  root.querySelectorAll('[data-quick]').forEach(btn => {
    btn.addEventListener('click', () => {
      const q = btn.dataset.quick;
      $('msgInp').value = q;
      goTo('chat');
      sendMessage();
    });
  });
}

function createMessageElement({ role, content, modelLabel = '', attachments = [], latencyMs = null, actions = [], isError = false, streaming = false }) {
  const row = document.createElement('div');
  row.className = `msg-row ${role === 'user' ? 'user' : 'ai'}`;

  const avHtml = role === 'user'
    ? escapeHtml((Memory.get().profile?.callsign || 'C')[0].toUpperCase())
    : `<img src="assets/brook-hero.png" alt="BROOK">`;

  const attHtml = attachments.length ? `<div class="msg-atts">${attachments.map(a =>
    a.kind === 'image' && a.dataUrl
      ? `<img class="msg-att-img" src="${a.dataUrl}" alt="${escapeHtml(a.name)}">`
      : `<span class="msg-att-file">📄 ${escapeHtml(a.name)}</span>`
  ).join('')}</div>` : '';

  const label = role === 'user'
    ? escapeHtml(Memory.get().profile?.callsign || 'Captain')
    : `☠ ${escapeHtml(modelLabel || 'BROOK')}`;

  row.innerHTML = `
    <div class="msg-av">${avHtml}</div>
    <div class="msg-body">
      <div class="msg-meta-top">
        <span>${label}</span>
        ${latencyMs ? `<span class="msg-latency">${latencyMs} ms</span>` : ''}
      </div>
      <div class="msg-bubble${isError ? ' error-bubble' : ''}">
        ${attHtml}
        <div class="msg-content">${role === 'user' ? escapeHtml(content).replace(/\n/g, '<br>') : (renderMarkdown(content) + (streaming ? '<span class="stream-cursor"></span>' : ''))}</div>
      </div>
      <div class="action-chips"></div>
      <div class="msg-actions"></div>
    </div>`;

  const actChips = row.querySelector('.action-chips');
  if (actions.length) renderActionChips(actChips, actions);
  decorateCodeCards(row);
  if (!streaming && role === 'ai' && !isError) attachMessageActions(row, content);
  return row;
}

function renderActionChips(container, actions) {
  if (!container) return;
  container.innerHTML = actions.map(a => `<span class="action-chip">${escapeHtml(a)}</span>`).join('');
}

function attachMessageActions(row, rawText) {
  const bar = row.querySelector('.msg-actions');
  if (!bar) return;
  bar.innerHTML = `
    <button type="button" class="ma-btn" data-act="copy">Copy</button>
    <button type="button" class="ma-btn" data-act="speak">Speak</button>
    <button type="button" class="ma-btn" data-act="note">+ Note</button>
    <button type="button" class="ma-btn" data-act="regen">Regenerate</button>`;
  bar.querySelector('[data-act="copy"]').onclick = () => copyText(rawText, 'Reply copied ✓');
  bar.querySelector('[data-act="speak"]').onclick = () => Voice.speak(rawText, true);
  bar.querySelector('[data-act="note"]').onclick = () => {
    Memory.addNote(rawText.slice(0, 600), 'chat');
    syncTelemetryUI();
    toast('Saved reply to Notes ✓');
  };
  bar.querySelector('[data-act="regen"]').onclick = () => regenerateLast();
}

function decorateCodeCards(root) {
  root.querySelectorAll('.code-card').forEach(card => {
    const codeEl = card.querySelector('pre code');
    if (codeEl && window.hljs && !codeEl.dataset.highlighted) {
      try {
        window.hljs.highlightElement(codeEl);
        codeEl.dataset.highlighted = '1';
      } catch {}
    }
    const copyBtn = card.querySelector('.copy-btn');
    if (copyBtn && !copyBtn.dataset.bound) {
      copyBtn.dataset.bound = '1';
      copyBtn.onclick = () => {
        copyText(codeEl?.textContent || '', 'Code copied ✓');
        copyBtn.textContent = 'Copied!';
        setTimeout(() => { copyBtn.textContent = 'Copy'; }, 1600);
      };
    }
    const prevBtn = card.querySelector('.preview-btn');
    if (prevBtn && !prevBtn.dataset.bound) {
      prevBtn.dataset.bound = '1';
      prevBtn.onclick = () => openCodePreview(codeEl?.textContent || '', card.dataset.lang);
    }
  });
}

function openCodePreview(code, lang) {
  const frame = $('previewFrame');
  if (!frame) return;
  if (lang === 'svg') {
    frame.srcdoc = `<!doctype html><html><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#0a0a14;">${code}</body></html>`;
  } else {
    frame.srcdoc = code;
  }
  $('previewOverlay')?.classList.remove('hidden');
}

async function copyText(text, successMsg = 'Copied ✓') {
  try {
    await navigator.clipboard.writeText(text);
    toast(successMsg);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    toast(successMsg);
  }
}

// ── Attachments ──
async function handleFilesSelected(fileList) {
  const files = Array.from(fileList || []).slice(0, 5);
  for (const file of files) {
    if (file.size > 4 * 1024 * 1024) {
      toast(`Skipped ${file.name} (max 4 MB)`);
      continue;
    }
    if (file.type.startsWith('image/')) {
      const dataUrl = await readFileAsDataURL(file);
      const [meta, base64] = dataUrl.split(',');
      const mime = (meta.match(/data:(.*?);/) || [])[1] || file.type;
      pendingAttachments.push({ kind: 'image', name: file.name, mime, base64, dataUrl });
    } else {
      const text = (await file.text()).slice(0, 24000);
      pendingAttachments.push({ kind: 'text', name: file.name, text });
    }
  }
  renderAttachTray();
}

function readFileAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = reject;
    r.readAsDataURL(file);
  });
}

function renderAttachTray() {
  const tray = $('attachTray');
  if (!tray) return;
  if (!pendingAttachments.length) {
    tray.classList.add('hidden');
    tray.innerHTML = '';
    return;
  }
  tray.classList.remove('hidden');
  tray.innerHTML = pendingAttachments.map((a, idx) => `
    <div class="att-chip">
      ${a.kind === 'image' ? `<img src="${a.dataUrl}" alt="">` : '<span>📄</span>'}
      <span>${escapeHtml(a.name.slice(0, 22))}</span>
      <button type="button" class="att-rm" data-idx="${idx}" title="Remove">✕</button>
    </div>`).join('');
  tray.querySelectorAll('.att-rm').forEach(btn => {
    btn.onclick = () => {
      pendingAttachments.splice(Number(btn.dataset.idx), 1);
      renderAttachTray();
    };
  });
}

// ── Slash Commands ──
function updateSlashMenu(val) {
  const menu = $('slashMenu');
  if (!menu) return;
  if (!val.startsWith('/') || val.includes('\n')) {
    menu.classList.add('hidden');
    return;
  }
  const q = val.toLowerCase();
  const matches = SLASH_COMMANDS.filter(c => c.cmd.toLowerCase().startsWith(q.split(' ')[0]));
  if (!matches.length || val.includes(' ')) {
    menu.classList.add('hidden');
    return;
  }
  menu.classList.remove('hidden');
  menu.innerHTML = matches.map(m => `
    <button type="button" class="slash-item" data-insert="${escapeHtml(m.cmd)}">
      <code>${escapeHtml(m.cmd.trim())}</code>
      <span>${escapeHtml(m.desc)}</span>
    </button>`).join('');
  menu.querySelectorAll('.slash-item').forEach(btn => {
    btn.onclick = () => {
      const inp = $('msgInp');
      inp.value = btn.dataset.insert;
      inp.focus();
      menu.classList.add('hidden');
    };
  });
}

function runSlashCommand(text) {
  const [rawCmd, ...rest] = text.trim().split(/\s+/);
  const cmd = rawCmd.toLowerCase();
  const arg = rest.join(' ').trim();

  if (cmd === '/briefing') {
    runBriefing(true);
    return true;
  }
  if (cmd === '/web') {
    if (!arg) { appendLocalAI('Usage: `/web <query>`'); return true; }
    runWebSearch(arg, true);
    return true;
  }
  if (cmd === '/kb') {
    if (!arg) { goTo('memory'); return true; }
    runKbSearchInChat(arg);
    return true;
  }
  if (cmd === '/sec') {
    handleSecSlashCommand(arg);
    return true;
  }
  if (cmd === '/pc') {
    handlePcSlashCommand(arg);
    return true;
  }
  if (cmd === '/help') {
    const md = '**Slash Commands (Work Online & Offline):**\n' +
      SLASH_COMMANDS.map(c => `- \`${c.cmd.trim()}\` — ${c.desc}`).join('\n');
    appendLocalAI(md, ['⚡ Command Guide']);
    return true;
  }
  if (cmd === '/remember') {
    if (!arg) { toast('Usage: /remember <fact>'); return true; }
    Memory.addFact(arg, 'command');
    syncTelemetryUI();
    appendLocalAI(`Locked into permanent AI memory, Captain:\n> ${arg}`, ['🧠 Fact saved']);
    Voice.chime('action');
    return true;
  }
  if (cmd === '/note') {
    if (!arg) { toast('Usage: /note <text>'); return true; }
    Memory.addNote(arg, 'quick');
    syncTelemetryUI();
    appendLocalAI(`Note stored in your vault:\n> ${arg}`, ['📝 Note saved']);
    Voice.chime('action');
    return true;
  }
  if (cmd === '/idea') {
    if (!arg) { toast('Usage: /idea <text>'); return true; }
    Memory.addIdea(arg, 'spark');
    syncTelemetryUI();
    appendLocalAI(`Idea captured in the vault:\n> ${arg}`, ['💡 Idea saved']);
    Voice.chime('action');
    return true;
  }
  if (cmd === '/project') {
    const [name, desc] = arg.split('|').map(s => (s || '').trim());
    if (!name) { toast('Usage: /project Name | Description'); return true; }
    Memory.addProject(name, desc || '');
    syncTelemetryUI();
    appendLocalAI(`Project added: **${name}**${desc ? ` — ${desc}` : ''}`, ['🚀 Project added']);
    Voice.chime('action');
    return true;
  }
  if (cmd === '/remind') {
    const m = arg.match(/^(\d+)\s+(.+)$/);
    if (!m) { appendLocalAI('Usage: `/remind <minutes> <message>` — e.g. `/remind 10 Check oven`'); return true; }
    const mins = Number(m[1]);
    const title = m[2].trim();
    Memory.addReminder(title, mins);
    syncTelemetryUI();
    appendLocalAI(`Reminder armed for **${mins} minute${mins === 1 ? '' : 's'}**:\n> ${title}`, [`⏰ Reminder (${mins}m)`]);
    Voice.chime('action');
    return true;
  }
  if (cmd === '/model') {
    const target = arg.toLowerCase();
    if (!PROVIDER_META[target]) {
      appendLocalAI('Available engines: `claude`, `gemini`, `groq`, `custom`.');
      return true;
    }
    selectProvider(target);
    appendLocalAI(`Switched active engine to **${PROVIDER_META[target].label}**.`, [`⚙ Switched → ${target}`]);
    return true;
  }
  if (cmd === '/memory') {
    const ctx = Memory.buildContextPrompt();
    appendLocalAI(ctx ? `**Current AI Memory Context:**\n\`\`\`text\n${ctx}\n\`\`\`` : 'Memory Vault is empty so far! Try `/remember I love One Piece`.');
    return true;
  }
  if (cmd === '/export') {
    Memory.exportChats(chatHistory, 'md');
    toast('Exported chat as Markdown ✓');
    return true;
  }
  if (cmd === '/clear') {
    clearCurrentChat();
    return true;
  }
  return false;
}

function appendLocalAI(text, chips = []) {
  const row = createMessageElement({ role: 'ai', content: text, modelLabel: 'BROOK OS', actions: chips });
  $('chatMessages').appendChild(row);
  scrollChatBottom();
}

// ── Autonomous Client-Side Action Execution ──
function executeBrookActions(actions) {
  const badges = [];
  for (const a of actions) {
    try {
      switch (a.type) {
        case 'save_memory':
        case 'remember':
          if (a.text) { Memory.addFact(a.text, 'ai'); badges.push(`🧠 Remembered: ${a.text.slice(0, 32)}`); }
          break;
        case 'save_note':
          if (a.text) { Memory.addNote(a.text, a.tag || 'ai'); badges.push(`📝 Note saved`); }
          break;
        case 'save_idea':
          if (a.text) { Memory.addIdea(a.text, a.tag || 'ai'); badges.push(`💡 Idea saved`); }
          break;
        case 'add_project':
          if (a.name) { Memory.addProject(a.name, a.desc || ''); badges.push(`🚀 Project: ${a.name}`); }
          break;
        case 'add_reminder':
          if (a.title) {
            const mins = Number(a.minutes) || 10;
            Memory.addReminder(a.title, mins, a.dueAt || null);
            badges.push(`⏰ Reminder (${mins}m): ${a.title.slice(0, 26)}`);
          }
          break;
        case 'open_tab':
          if (['home', 'chat', 'memory', 'system', 'wanted', 'settings'].includes(a.tab)) {
            goTo(a.tab);
            badges.push(`◈ Opened ${a.tab}`);
          }
          break;
        case 'pc_action':
          if (a.action) {
            runPCAction(a.action, a.params || {}, true);
            badges.push(`⚡ PC: ${a.action}`);
          }
          break;
        case 'web_search':
          if (a.query) {
            runWebSearch(a.query, true);
            badges.push(`🌐 Search: ${a.query.slice(0, 26)}`);
          }
          break;
        case 'set_model':
          if (PROVIDER_META[a.model]) {
            selectProvider(a.model, true);
            badges.push(`⚡ Engine → ${PROVIDER_META[a.model].label}`);
          }
          break;
      }
    } catch (err) {
      console.warn('Action failed:', a, err);
    }
  }
  if (badges.length) {
    Voice.chime('action');
    syncTelemetryUI();
  }
  return badges;
}

// ── Demo Mode Reply (Offline Fallback) ──
function buildDemoResponse(userText) {
  const low = userText.toLowerCase();
  const actions = [];
  let text = '';

  const remMatch = userText.match(/remind(?: me)?(?: in)?\s+(\d+)\s*(?:m|min|mins|minute|minutes)\s*(?:to)?\s+(.+)/i);
  const factMatch = userText.match(/(?:remember(?: that)?|don't forget)\s+(.+)/i);

  if (remMatch) {
    const mins = Number(remMatch[1]);
    const title = remMatch[2].replace(/[.!?]+$/, '').trim();
    actions.push({ type: 'add_reminder', title, minutes: mins });
    text = `Aye aye, Captain! Armed a **${mins}-minute reminder** for **${title}**. I'll ring the bell right on time!`;
  } else if (factMatch) {
    const fact = factMatch[1].replace(/[.!?]+$/, '').trim();
    actions.push({ type: 'save_memory', text: fact });
    text = `YOHOHOHOHO! Stored safely inside my neural vault:\n> ${fact}\n\nOnce you connect a live API key, I'll automatically know this in every future conversation!`;
  } else if (low.includes('briefing') || low.includes('memory')) {
    const ctx = Memory.buildContextPrompt();
    text = ctx
      ? `Here's your live **Memory Vault Briefing**:\n\n\`\`\`text\n${ctx}\n\`\`\``
      : `Your Memory Vault is clean right now, Captain! Try:\n- \`/remember I love One Piece\`\n- \`/note Finish portfolio hero section\`\n- \`/remind 15 Take a break\``;
  } else if (low.includes('portfolio') || low.includes('html') || low.includes('countdown')) {
    text = `Here is a self-contained **Soul King Glass Card** demo — hit **Preview** on the code block to run it live!\n\n\`\`\`html\n<!doctype html><html><body style="margin:0;height:100vh;display:grid;place-items:center;background:radial-gradient(circle at 30% 20%,#2e1065,#05050a);font-family:sans-serif;color:#fff;">\n  <div style="padding:28px 36px;border-radius:18px;border:1px solid rgba(167,139,250,.4);background:rgba(15,15,30,.75);text-align:center;box-shadow:0 0 40px rgba(103,232,249,.2);">\n    <div style="letter-spacing:4px;font-size:11px;color:#67e8f9;">SOUL KING OS v2</div>\n    <h1 style="margin:10px 0 6px;">YOHOHOHOHO!</h1>\n    <p style="margin:0;color:#c4b5fd;font-size:14px;">Live sandboxed HTML preview is active.</p>\n  </div>\n</body></html>\n\`\`\`\n\nTo unlock full **Claude / Gemini / Groq** intelligence, tap **🔑 API Keys** in the header!`;
  } else {
    text = `I'm currently in **Demo Mode** (no API key connected yet), so I can't query a live LLM right now.\n\n**You can already use:**\n- Slash commands like \`/remember\`, \`/note\`, \`/idea\`, \`/remind 10 ...\`, \`/help\`\n- Real **Memory Vault**, **Reminders**, **Wanted Poster**, and **Voice I/O**\n\n**To go fully live in 15 seconds:** tap **🔑 API Keys** and paste a free key from **Google AI Studio (Gemini)** or **Groq**!`;
  }

  return { text, actions };
}

// ── Send & Stream Message ──
async function sendMessage() {
  if (busy) return;
  const inp = $('msgInp');
  const text = inp.value.trim();
  if (!text && !pendingAttachments.length) return;

  $('slashMenu')?.classList.add('hidden');
  inp.value = '';
  inp.style.height = 'auto';

  // Slash command shortcut
  if (!pendingAttachments.length && text.startsWith('/')) {
    if (runSlashCommand(text)) return;
  }

  const atts = [...pendingAttachments];
  pendingAttachments = [];
  renderAttachTray();

  // Render user bubble
  const msgsBox = $('chatMessages');
  msgsBox.appendChild(createMessageElement({ role: 'user', content: text, attachments: atts }));
  scrollChatBottom();
  Voice.chime('send');

  const userMsg = { role: 'user', content: text, attachments: atts, ts: new Date().toISOString() };
  chatHistory.push(userMsg);

  // Offline Demo Mode if no key for selected provider
  if (!Providers.hasKey(curProvider)) {
    const start = performance.now();
    const demo = buildDemoResponse(text);
    const badges = executeBrookActions(demo.actions);
    const lat = Math.round(performance.now() - start);
    chatHistory.push({ role: 'assistant', content: demo.text, model: 'demo', actions: badges, ts: new Date().toISOString() });
    const aiRow = createMessageElement({ role: 'ai', content: demo.text, modelLabel: 'BROOK DEMO', latencyMs: lat, actions: badges });
    msgsBox.appendChild(aiRow);
    scrollChatBottom();
    if (settings.autoRead) Voice.speak(demo.text);
    Memory.recordUsage(demo.text.length / 4);
    syncTelemetryUI();
    return;
  }

  await streamAIReply();
}

async function streamAIReply() {
  const msgsBox = $('chatMessages');
  const meta = PROVIDER_META[curProvider];
  const modelName = `${meta.label} · ${Providers.models[curProvider]}`;
  const startTime = performance.now();

  const aiRow = createMessageElement({ role: 'ai', content: '', modelLabel: modelName, streaming: true });
  msgsBox.appendChild(aiRow);
  const contentEl = aiRow.querySelector('.msg-content');
  const latSlot = aiRow.querySelector('.msg-meta-top');
  scrollChatBottom();

  setBusy(true);
  abortCtrl = new AbortController();

  let memCtx = settings.memoryInject ? Memory.buildContextPrompt() : '';
  const ragBadges = [];
  if (settings.memoryInject && PCBridge.connected) {
    const lastUser = chatHistory.at(-1)?.content || '';
    if (lastUser.length >= 4) {
      try {
        const chunks = await PCBridge.kbSearch(lastUser);
        if (chunks.length) {
          memCtx += '\n\n## Retrieved Knowledge Base Snippets\n' +
            chunks.map(c => `[Source: ${c.doc}]\n${c.snippet}`).join('\n---\n');
          const uniqueDocs = [...new Set(chunks.map(c => c.doc))];
          uniqueDocs.forEach(d => ragBadges.push(`📚 ${d}`));
        }
      } catch {}
    }
  }
  const systemPrompt = Providers.buildSystemPrompt({
    personality: settings.personality,
    memoryContext: memCtx,
    callsign: Memory.get().profile?.callsign || 'Captain'
  });

  let rawFull = '';
  try {
    let rafPending = false;
    await Providers.stream(curProvider, chatHistory, {
      systemPrompt,
      signal: abortCtrl.signal,
      onChunk: (_, full) => {
        rawFull = full;
        if (!rafPending) {
          rafPending = true;
          requestAnimationFrame(() => {
            const visible = stripPartialActionTag(rawFull);
            contentEl.innerHTML = renderMarkdown(visible) + '<span class="stream-cursor"></span>';
            decorateCodeCards(aiRow);
            scrollChatBottom();
            rafPending = false;
          });
        }
      }
    });

    const elapsed = Math.round(performance.now() - startTime);
    lastLatencyMs = elapsed;

    const { text: cleanText, actions } = extractBrookActions(rawFull);
    const badges = [...ragBadges, ...executeBrookActions(actions)];

    contentEl.innerHTML = renderMarkdown(cleanText || '*(Empty response)*');
    decorateCodeCards(aiRow);
    renderActionChips(aiRow.querySelector('.action-chips'), badges);
    attachMessageActions(aiRow, cleanText);

    if (latSlot) {
      const span = document.createElement('span');
      span.className = 'msg-latency';
      span.textContent = `${elapsed} ms`;
      latSlot.appendChild(span);
    }
    if ($('chatLatencyPill')) $('chatLatencyPill').textContent = `${elapsed} ms`;

    chatHistory.push({
      role: 'assistant',
      content: cleanText,
      model: curProvider,
      actions: badges,
      ts: new Date().toISOString()
    });

    Memory.recordUsage((rawFull.length + (chatHistory.at(-2)?.content?.length || 0)) / 4);
    syncTelemetryUI();
    Voice.chime('done');
    if (settings.autoRead) Voice.speak(cleanText);
  } catch (err) {
    const aborted = err.name === 'AbortError';
    if (aborted) {
      const visible = extractBrookActions(rawFull).text || '*(Generation stopped)*';
      contentEl.innerHTML = renderMarkdown(visible);
      decorateCodeCards(aiRow);
      attachMessageActions(aiRow, visible);
      if (rawFull) chatHistory.push({ role: 'assistant', content: visible, model: curProvider, ts: new Date().toISOString() });
      toast('Stopped generation');
    } else {
      aiRow.querySelector('.msg-bubble')?.classList.add('error-bubble');
      contentEl.innerHTML = `<strong>Connection error:</strong> ${escapeHtml(err.message)}`;
      if ($('chatLatencyPill')) $('chatLatencyPill').textContent = 'ERR';
    }
  } finally {
    abortCtrl = null;
    setBusy(false);
    scrollChatBottom();
  }
}

function regenerateLast() {
  if (busy || !chatHistory.length) return;
  if (chatHistory.at(-1)?.role === 'assistant') {
    chatHistory.pop();
    const rows = $('chatMessages')?.querySelectorAll('.msg-row.ai');
    if (rows?.length) rows[rows.length - 1].remove();
  }
  if (!chatHistory.length || chatHistory.at(-1)?.role !== 'user') return;
  if (!Providers.hasKey(curProvider)) {
    toast('Connect an API key to regenerate with live AI.');
    return;
  }
  streamAIReply();
}

function setBusy(v) {
  busy = v;
  $('sendBtn')?.classList.toggle('hidden', v);
  $('stopGenBtn')?.classList.toggle('hidden', !v);
  $('soulBar')?.classList.toggle('active', v && settings.soulMode);
  if ($('soulBarText')) {
    const phrases = [
      'Soul scouting the neural sea...',
      'Channeling the Soul King frequency...',
      'Synthesizing response, Captain...'
    ];
    $('soulBarText').textContent = phrases[Math.floor(Math.random() * phrases.length)];
  }
}

function scrollChatBottom() {
  const box = $('chatMessages');
  if (box) box.scrollTop = box.scrollHeight;
}

function saveCurrentChat() {
  if (!chatHistory.length) { toast('Nothing to save yet!'); return; }
  const firstUser = chatHistory.find(m => m.role === 'user')?.content || 'Conversation';
  const title = firstUser.slice(0, 46) + (firstUser.length > 46 ? '…' : '');
  const saved = Memory.saveChat(title, chatHistory, curProvider, curChatId);
  if (saved) curChatId = saved.id;
  syncTelemetryUI();
  toast('Chat saved to Memory Vault ✓');
}

function startNewChat() {
  if (chatHistory.length) saveCurrentChat();
  chatHistory = [];
  curChatId = null;
  renderWelcomeMessage();
  toast('Started fresh session');
}

function clearCurrentChat() {
  if (!chatHistory.length) return;
  if (!confirm('Save and clear this conversation?')) return;
  saveCurrentChat();
  chatHistory = [];
  curChatId = null;
  renderWelcomeMessage();
  toast('Chat cleared');
}

function reopenSavedChat(id) {
  const chat = Memory.getChat(id);
  if (!chat) return;
  curChatId = chat.id;
  chatHistory = (chat.messages || []).map(m => ({ ...m }));
  const box = $('chatMessages');
  box.innerHTML = '';
  chatHistory.forEach(m => {
    box.appendChild(createMessageElement({
      role: m.role,
      content: m.content,
      modelLabel: m.model ? (PROVIDER_META[m.model]?.label || m.model) : 'BROOK',
      actions: m.actions || []
    }));
  });
  goTo('chat');
  scrollChatBottom();
  toast(`Loaded: ${chat.title}`);
}

// ── Voice Input Trigger ──
function triggerMic(autoGoChat = false) {
  if (!Voice.isSttSupported()) {
    toast('Speech input needs Chrome, Edge, or a Chromium mobile browser.');
    return;
  }
  if (autoGoChat) goTo('chat');
  const inp = $('msgInp');
  Voice.startListening({
    onInterim: (txt) => {
      if (inp) { inp.value = txt; autoResizeInput(inp); }
    },
    onFinal: (txt) => {
      if (inp) { inp.value = txt; autoResizeInput(inp); }
      if (settings.autoSendVoice && txt.trim()) sendMessage();
    },
    onError: (msg) => toast(msg)
  });
}

function toggleVoiceEnabled() {
  Voice.setEnabled(!Voice.enabled);
  syncSettingsUI();
  toast(Voice.enabled ? 'Voice Output ON 🔊' : 'Voice Output OFF 🔇');
}

// ── Memory Vault UI ──
function renderVaultAddForm() {
  const form = $('vaultAddForm');
  if (!form) return;

  if (curMemTab === 'kb') {
    form.innerHTML = `
      <input type="text" class="text-field" name="name" placeholder="Doc title (e.g. physics-notes.md)" required style="max-width:210px;">
      <input type="text" class="text-field" name="content" placeholder="Paste knowledge text OR upload a file →" required>
      <button type="submit" class="btn-primary">Index</button>
      <button type="button" class="btn-secondary small" id="kbUploadBtn">Upload PDF / DOCX / File</button>
      <input type="file" id="kbFileInput" hidden accept=".pdf,.docx,.txt,.md,.py,.js,.ts,.json,.csv,.html,.css,.log">`;
    $('kbUploadBtn')?.addEventListener('click', () => $('kbFileInput')?.click());
    $('kbFileInput')?.addEventListener('change', async e => {
      const f = e.target.files?.[0];
      if (!f) return;
      let res;
      if (/\.(pdf|docx)$/i.test(f.name)) {
        const dataUrl = await readFileAsDataURL(f);
        const b64 = dataUrl.split(',')[1] || '';
        toast(`Extracting text from ${f.name}...`);
        res = await PCBridge.kbUploadBinary(f.name, b64);
      } else {
        const content = (await f.text()).slice(0, 250000);
        res = await PCBridge.kbAdd(f.name, content);
      }
      if (res.ok) { toast(`Indexed ${res.doc.name} (${res.doc.chars.toLocaleString()} chars) ✓`); refreshKbCount(); renderMemoryVault(); }
      else toast(res.error || 'Upload failed (is bridge running?)');
      e.target.value = '';
    });
    form.onsubmit = async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const res = await PCBridge.kbAdd(fd.get('name'), fd.get('content'));
      if (res.ok) { form.reset(); toast(`Indexed ${res.doc.name} ✓`); refreshKbCount(); renderMemoryVault(); }
      else toast(res.error || 'Connect local bridge to index docs');
    };
    return;
  }

  if (curMemTab === 'chats') {
    form.innerHTML = '<div style="font-size:12px;color:var(--mist2);">Saved chats are created from the Chat screen (Save / New / Clear). Click any chat below to reopen and continue it.</div>';
    return;
  }

  if (curMemTab === 'facts') {
    form.innerHTML = `
      <input type="text" class="text-field" name="text" placeholder="Add a permanent fact about you (e.g., I prefer Python over Java)" required>
      <button type="submit" class="btn-primary">Add Fact</button>`;
  } else if (curMemTab === 'notes') {
    form.innerHTML = `
      <input type="text" class="text-field" name="text" placeholder="Write a note..." required>
      <input type="text" class="text-field" name="tag" placeholder="Tag (optional)" style="max-width:140px;">
      <button type="submit" class="btn-primary">Add Note</button>`;
  } else if (curMemTab === 'ideas') {
    form.innerHTML = `
      <input type="text" class="text-field" name="text" placeholder="Capture a brilliant idea..." required>
      <input type="text" class="text-field" name="tag" placeholder="Tag (optional)" style="max-width:140px;">
      <button type="submit" class="btn-primary">Add Idea</button>`;
  } else if (curMemTab === 'projects') {
    form.innerHTML = `
      <input type="text" class="text-field" name="name" placeholder="Project name..." required>
      <input type="text" class="text-field" name="desc" placeholder="Short description...">
      <button type="submit" class="btn-primary">Add Project</button>`;
  } else if (curMemTab === 'reminders') {
    form.innerHTML = `
      <input type="text" class="text-field" name="title" placeholder="Remind me to..." required>
      <input type="number" class="text-field" name="minutes" placeholder="Mins" min="1" value="15" style="max-width:96px;">
      <button type="submit" class="btn-primary">Set</button>`;
  }

  form.onsubmit = (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    if (curMemTab === 'facts') Memory.addFact(fd.get('text'), 'manual');
    else if (curMemTab === 'notes') Memory.addNote(fd.get('text'), fd.get('tag') || '');
    else if (curMemTab === 'ideas') Memory.addIdea(fd.get('text'), fd.get('tag') || '');
    else if (curMemTab === 'projects') Memory.addProject(fd.get('name'), fd.get('desc') || '');
    else if (curMemTab === 'reminders') Memory.addReminder(fd.get('title'), Number(fd.get('minutes')) || null);
    form.reset();
    Voice.chime('action');
    syncTelemetryUI();
    renderMemoryVault();
    toast('Saved to vault ✓');
  };
}

function renderMemoryVault() {
  renderVaultAddForm();
  const box = $('memContent');
  if (!box) return;

  const q = ($('memSearch')?.value || '').trim();
  const data = q ? Memory.search(q) : Memory.get();
  $('clearSearchBtn')?.classList.toggle('hidden', !q);

  if (curMemTab === 'facts') {
    const items = data.facts || [];
    box.innerHTML = items.length ? items.map(f => `
      <div class="vault-item">
        <div class="vi-body">
          <div class="vi-title">🧠 ${escapeHtml(f.text)}</div>
          <div class="vi-meta"><span class="vi-tag">${escapeHtml(f.source || 'manual')}</span><span>${new Date(f.ts).toLocaleDateString()}</span></div>
        </div>
        <div class="vi-actions"><button type="button" class="vi-btn del" data-del-fact="${f.id}">Delete</button></div>
      </div>`).join('') : '<div class="empty-state">No long-term facts yet. Add one above or tell Brook "remember that..." in chat.</div>';
    box.querySelectorAll('[data-del-fact]').forEach(b => b.onclick = () => { Memory.deleteFact(Number(b.dataset.delFact)); refreshVault(); });
  } else if (curMemTab === 'notes') {
    const items = data.notes || [];
    box.innerHTML = items.length ? items.map(n => `
      <div class="vault-item">
        <div class="vi-body">
          <div class="vi-title">${escapeHtml(n.text)}</div>
          <div class="vi-meta">${n.tag ? `<span class="vi-tag">#${escapeHtml(n.tag)}</span>` : ''}<span>${new Date(n.ts).toLocaleString()}</span></div>
        </div>
        <div class="vi-actions"><button type="button" class="vi-btn del" data-del-note="${n.id}">Delete</button></div>
      </div>`).join('') : '<div class="empty-state">No notes found.</div>';
    box.querySelectorAll('[data-del-note]').forEach(b => b.onclick = () => { Memory.deleteNote(Number(b.dataset.delNote)); refreshVault(); });
  } else if (curMemTab === 'ideas') {
    const items = data.ideas || [];
    box.innerHTML = items.length ? items.map(i => `
      <div class="vault-item">
        <div class="vi-body">
          <div class="vi-title">💡 ${escapeHtml(i.text)}</div>
          <div class="vi-meta">${i.tag ? `<span class="vi-tag">#${escapeHtml(i.tag)}</span>` : ''}<span>${new Date(i.ts).toLocaleDateString()}</span></div>
        </div>
        <div class="vi-actions"><button type="button" class="vi-btn del" data-del-idea="${i.id}">Delete</button></div>
      </div>`).join('') : '<div class="empty-state">No ideas saved yet.</div>';
    box.querySelectorAll('[data-del-idea]').forEach(b => b.onclick = () => { Memory.deleteIdea(Number(b.dataset.delIdea)); refreshVault(); });
  } else if (curMemTab === 'projects') {
    const items = data.projects || [];
    box.innerHTML = items.length ? items.map(p => `
      <div class="vault-item${p.status === 'done' ? ' done' : ''}">
        <div class="vi-body">
          <div class="vi-title"><strong>${escapeHtml(p.name)}</strong>${p.desc ? ` — ${escapeHtml(p.desc)}` : ''}</div>
          <div class="vi-meta"><span class="vi-status ${escapeHtml(p.status || 'active')}">${escapeHtml(p.status || 'active')}</span><span>${new Date(p.ts).toLocaleDateString()}</span></div>
        </div>
        <div class="vi-actions">
          <button type="button" class="vi-btn" data-cycle-proj="${p.id}">Status</button>
          <button type="button" class="vi-btn del" data-del-proj="${p.id}">Delete</button>
        </div>
      </div>`).join('') : '<div class="empty-state">No projects tracked yet.</div>';
    box.querySelectorAll('[data-cycle-proj]').forEach(b => b.onclick = () => { Memory.cycleProjectStatus(Number(b.dataset.cycleProj)); refreshVault(); });
    box.querySelectorAll('[data-del-proj]').forEach(b => b.onclick = () => { Memory.deleteProject(Number(b.dataset.delProj)); refreshVault(); });
  } else if (curMemTab === 'reminders') {
    const items = data.reminders || [];
    box.innerHTML = items.length ? items.map(r => `
      <div class="vault-item${r.done ? ' done' : ''}">
        <div class="vi-body">
          <div class="vi-title">⏰ ${escapeHtml(r.title)}</div>
          <div class="vi-meta"><span class="vi-tag">${r.dueAt ? formatRelativeDue(r.dueAt) : 'Anytime'}</span><span>${r.done ? 'Completed' : 'Pending'}</span></div>
        </div>
        <div class="vi-actions">
          <button type="button" class="vi-btn" data-tog-rem="${r.id}">${r.done ? 'Undo' : 'Done'}</button>
          <button type="button" class="vi-btn del" data-del-rem="${r.id}">Delete</button>
        </div>
      </div>`).join('') : '<div class="empty-state">No reminders set. Try "/remind 10 Drink water" in chat!</div>';
    box.querySelectorAll('[data-tog-rem]').forEach(b => b.onclick = () => { Memory.toggleReminder(Number(b.dataset.togRem)); refreshVault(); });
    box.querySelectorAll('[data-del-rem]').forEach(b => b.onclick = () => { Memory.deleteReminder(Number(b.dataset.delRem)); refreshVault(); });
  } else if (curMemTab === 'kb') {
    box.innerHTML = PCBridge.connected ? '<div class="empty-state">Loading Knowledge Base...</div>' : '<div class="empty-state">Start brook_server.py (start_brook.bat) to unlock your local RAG Knowledge Base.</div>';
    if (PCBridge.connected) {
      PCBridge.kbList().then(async docs => {
        if ($('tc-kb')) $('tc-kb').textContent = String(docs.length);
        if (q) {
          const hits = await PCBridge.kbSearch(q);
          box.innerHTML = hits.length ? hits.map(h => `
            <div class="vault-item"><div class="vi-body"><div class="vi-title">📚 <strong>${escapeHtml(h.doc)}</strong> <span class="vi-tag">score ${h.score}</span></div><div style="font-size:12px;color:var(--mist2);margin-top:4px;white-space:pre-wrap;">${escapeHtml(h.snippet.slice(0, 320))}</div></div></div>`).join('')
            : '<div class="empty-state">No matching chunks found.</div>';
          return;
        }
        box.innerHTML = docs.length ? docs.map(d => `
          <div class="vault-item">
            <div class="vi-body">
              <div class="vi-title">📚 <strong>${escapeHtml(d.name)}</strong></div>
              <div class="vi-meta"><span class="vi-tag">${d.chunks} chunk${d.chunks === 1 ? '' : 's'}</span><span>${d.size_kb} KB</span><span>${d.modified}</span></div>
            </div>
            <div class="vi-actions"><button type="button" class="vi-btn del" data-del-kb="${escapeHtml(d.name)}">Delete</button></div>
          </div>`).join('') : '<div class="empty-state">No knowledge docs indexed yet. Upload .txt / .md / code files above so Brook answers directly from your own notes!</div>';
        box.querySelectorAll('[data-del-kb]').forEach(b => b.onclick = async () => {
          await PCBridge.kbDelete(b.dataset.delKb);
          refreshKbCount();
          renderMemoryVault();
        });
      });
    }
  } else if (curMemTab === 'chats') {
    const items = data.savedChats || [];
    box.innerHTML = items.length ? items.map(c => `
      <div class="vault-item">
        <div class="vi-body">
          <div class="vi-title">💬 <strong>${escapeHtml(c.title)}</strong></div>
          <div class="vi-meta"><span class="vi-tag">${escapeHtml(c.model || 'chat')}</span><span>${(c.messages || []).length} msgs</span><span>${new Date(c.ts).toLocaleDateString()}</span></div>
        </div>
        <div class="vi-actions">
          <button type="button" class="vi-btn" data-open-chat="${c.id}">Open</button>
          <button type="button" class="vi-btn del" data-del-chat="${c.id}">Delete</button>
        </div>
      </div>`).join('') : '<div class="empty-state">No saved chats yet. Save a conversation from the Chat screen!</div>';
    box.querySelectorAll('[data-open-chat]').forEach(b => b.onclick = () => reopenSavedChat(Number(b.dataset.openChat)));
    box.querySelectorAll('[data-del-chat]').forEach(b => b.onclick = () => { Memory.deleteChat(Number(b.dataset.delChat)); refreshVault(); });
  }
}

function refreshVault() {
  syncTelemetryUI();
  renderMemoryVault();
}

// ── Ambient Particles, Soul Dots & Music Notes ──
function initParticles() {
  const canvas = $('particleCanvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const resize = () => { canvas.width = window.innerWidth; canvas.height = window.innerHeight; };
  resize();
  window.addEventListener('resize', resize);

  const colors = ['#A78BFA', '#67E8F9', '#6EE7B7', '#FBBF24'];
  const count = window.innerWidth < 600 ? 28 : 54;
  const pts = Array.from({ length: count }, () => ({
    x: Math.random() * canvas.width,
    y: Math.random() * canvas.height,
    r: Math.random() * 1.8 + 0.4,
    vy: Math.random() * 0.38 + 0.08,
    vx: (Math.random() - 0.5) * 0.14,
    c: colors[Math.floor(Math.random() * colors.length)],
    a: Math.random() * 0.45 + 0.12
  }));

  const loop = () => {
    if (settings.particles) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (const p of pts) {
        p.y -= p.vy; p.x += p.vx;
        if (p.y < -6) { p.y = canvas.height + 6; p.x = Math.random() * canvas.width; }
        if (p.x < -6) p.x = canvas.width + 6;
        if (p.x > canvas.width + 6) p.x = -6;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = p.c + Math.floor(p.a * 255).toString(16).padStart(2, '0');
        ctx.fill();
      }
    }
    requestAnimationFrame(loop);
  };
  loop();
}

function initSoulDots() {
  const stage = $('soulDotsStage');
  if (!stage) return;
  for (let i = 0; i < 10; i++) {
    const d = document.createElement('div');
    d.className = 'soul-dot';
    d.style.left = `${12 + Math.random() * 76}%`;
    d.style.bottom = `${10 + Math.random() * 25}%`;
    d.style.animationDelay = `${Math.random() * 3.5}s`;
    d.style.animationDuration = `${2.2 + Math.random() * 2.2}s`;
    stage.appendChild(d);
  }
}

function initMusicNotes() {
  const stage = $('musicNotesStage');
  if (!stage) return;
  const glyphs = ['♪', '♫', '♬', '𝄞'];
  setInterval(() => {
    if (!settings.musicNotes || curScreen !== 'home') return;
    const el = document.createElement('span');
    el.className = 'note-el';
    el.textContent = glyphs[Math.floor(Math.random() * glyphs.length)];
    el.style.left = `${18 + Math.random() * 64}%`;
    el.style.bottom = `${18 + Math.random() * 20}%`;
    el.style.fontSize = `${14 + Math.random() * 10}px`;
    stage.appendChild(el);
    setTimeout(() => el.remove(), 3500);
  }, 1900);
}

// ── Helpers ──
function autoResizeInput(el) {
  el.style.height = 'auto';
  el.style.height = `${Math.min(el.scrollHeight, 130)}px`;
}

let toastTimer = null;
function toast(msg, ms = 2800) {
  const t = $('toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

// ── Bind All UI Events ──
function bindEvents() {
  // Simplified-layout collapsible panel toggles
  const closePanels = () => {
    $('appShell')?.classList.remove('rail-open', 'hud-open');
    $('panelBackdrop')?.classList.remove('open');
  };
  $('railToggleBtn')?.addEventListener('click', () => {
    const shell = $('appShell');
    const opening = !shell?.classList.contains('rail-open');
    closePanels();
    if (opening) { shell?.classList.add('rail-open'); $('panelBackdrop')?.classList.add('open'); }
  });
  $('hudToggleBtn')?.addEventListener('click', () => {
    const shell = $('appShell');
    const opening = !shell?.classList.contains('hud-open');
    closePanels();
    if (opening) { shell?.classList.add('hud-open'); $('panelBackdrop')?.classList.add('open'); }
  });
  $('panelBackdrop')?.addEventListener('click', closePanels);

  // Navigation
  document.querySelectorAll('[data-nav]').forEach(el => {
    el.addEventListener('click', () => { closePanels(); goTo(el.dataset.nav); });
  });

  // Intro
  $('skipBtn')?.addEventListener('click', skipIntro);
  $('replayIntroBtn')?.addEventListener('click', () => startIntro(true));

  // Home CTAs
  $('startChatBtn')?.addEventListener('click', () => goTo('chat'));
  $('wakeWordBtn')?.addEventListener('click', toggleWakeWord);
  $('chatWakeBtn')?.addEventListener('click', toggleWakeWord);
  $('orbWakeBtn')?.addEventListener('click', toggleWakeWord);
  $('orbSpeakBtn')?.addEventListener('click', () => triggerMic(false));
  $('orbOpenFullBtn')?.addEventListener('click', () => { window.location.href = '/'; });
  $('briefMeBtn')?.addEventListener('click', () => runBriefing(true));
  $('heroKeysBtn')?.addEventListener('click', openKeysModal);
  $('homeKeysBtn')?.addEventListener('click', openKeysModal);
  $('chatKeysBtn')?.addEventListener('click', openKeysModal);
  $('openKeysRailBtn')?.addEventListener('click', openKeysModal);
  $('settingsOpenKeysBtn')?.addEventListener('click', openKeysModal);
  bindQuickChips(document);

  // Provider pills
  document.querySelectorAll('[data-provider]').forEach(btn => {
    btn.addEventListener('click', () => selectProvider(btn.dataset.provider));
  });

  // Voice buttons
  $('homeVoiceBtn')?.addEventListener('click', toggleVoiceEnabled);
  $('chatVoiceBtn')?.addEventListener('click', toggleVoiceEnabled);
  $('voiceEnableToggle')?.addEventListener('click', toggleVoiceEnabled);
  $('chimesToggle')?.addEventListener('click', () => {
    Voice.setChimes(!Voice.chimes);
    syncSettingsUI();
    if (Voice.chimes) Voice.chime('ping');
  });
  $('voiceModeSelect')?.addEventListener('change', e => Voice.setMode(e.target.value));
  $('voiceListSelect')?.addEventListener('change', e => Voice.setVoiceURI(e.target.value));
  $('testVoiceBtn')?.addEventListener('click', () => Voice.speak('YOHOHOHOHO! Good evening, Captain! Your Soul King neural voice core is online and sounding dashing!', true));
  $('testLaughBtn')?.addEventListener('click', () => Voice.playLaugh());

  // Personality sync
  const setPersonality = val => {
    settings.personality = val;
    saveSettings();
    syncSettingsUI();
    toast(`Persona: ${val}`);
  };
  $('personalitySelect')?.addEventListener('change', e => setPersonality(e.target.value));
  $('settingsPersonality')?.addEventListener('change', e => setPersonality(e.target.value));

  // Generic setting toggles
  document.querySelectorAll('.toggle[data-setting]').forEach(btn => {
    btn.addEventListener('click', () => {
      const k = btn.dataset.setting;
      settings[k] = !settings[k];
      saveSettings();
      syncSettingsUI();
    });
  });

  // Composer
  const inp = $('msgInp');
  inp?.addEventListener('input', () => { autoResizeInput(inp); updateSlashMenu(inp.value); });
  inp?.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); }
  });
  $('sendBtn')?.addEventListener('click', sendMessage);
  $('stopGenBtn')?.addEventListener('click', () => abortCtrl?.abort());
  $('soulStopBtn')?.addEventListener('click', () => abortCtrl?.abort());
  $('micBtn')?.addEventListener('click', () => triggerMic(false));
  $('attachBtn')?.addEventListener('click', () => $('fileInput')?.click());
  $('fileInput')?.addEventListener('change', e => { handleFilesSelected(e.target.files); e.target.value = ''; });
  $('saveChatBtn')?.addEventListener('click', saveCurrentChat);
  $('newChatBtn')?.addEventListener('click', startNewChat);
  $('chatNewBtn')?.addEventListener('click', startNewChat);
  $('exportMdBtn')?.addEventListener('click', () => { Memory.exportChats(chatHistory, 'md'); toast('Exported Markdown ✓'); });
  $('clearChatBtn')?.addEventListener('click', clearCurrentChat);

  // Right HUD slash chips
  document.querySelectorAll('.cmd-chip').forEach(btn => {
    btn.addEventListener('click', () => {
      goTo('chat');
      const box = $('msgInp');
      if (box) { box.value = btn.dataset.cmd; box.focus(); updateSlashMenu(box.value); }
    });
  });

  // Memory Vault tabs & search
  document.querySelectorAll('.vtab').forEach(tab => {
    tab.addEventListener('click', () => {
      curMemTab = tab.dataset.tab;
      document.querySelectorAll('.vtab').forEach(t => t.classList.toggle('active', t === tab));
      renderMemoryVault();
    });
  });
  $('memSearch')?.addEventListener('input', renderMemoryVault);
  $('clearSearchBtn')?.addEventListener('click', () => { $('memSearch').value = ''; renderMemoryVault(); });
  $('exportAllMemBtn')?.addEventListener('click', () => { Memory.exportAll(); toast('Full vault backup downloaded ✓'); });

  // Captain Profile
  $('saveProfileBtn')?.addEventListener('click', () => {
    Memory.updateProfile({
      callsign: $('profCallsign')?.value.trim() || 'Captain',
      bio: $('profBio')?.value.trim() || '',
      interests: $('profInterests')?.value.trim() || ''
    });
    initGreeting();
    renderWelcomeMessage();
    toast('Captain profile updated ✓');
  });

  // Keys modal
  $('closeKeysBtn')?.addEventListener('click', closeKeysModal);
  $('keysOverlay')?.addEventListener('click', e => { if (e.target === $('keysOverlay')) closeKeysModal(); });
  $('saveKeysBtn')?.addEventListener('click', saveKeysFromModal);
  document.querySelectorAll('.k-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.k-tab').forEach(b => b.classList.toggle('active', b === btn));
      document.querySelectorAll('.k-section').forEach(s => s.classList.toggle('active', s.id === `ks-${btn.dataset.ktab}`));
    });
  });
  document.querySelectorAll('.clear-key-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const p = btn.dataset.clear;
      const inputId = p === 'claude' ? 'kClaude' : p === 'gemini' ? 'kGemini' : p === 'groq' ? 'kGroq' : 'kCustom';
      if ($(inputId)) $(inputId).value = '';
      Providers.setKey(p, '');
      syncProviderUI();
      syncTelemetryUI();
      toast(`Cleared ${PROVIDER_META[p].label} key`);
    });
  });

  // Preview modal
  $('closePreviewBtn')?.addEventListener('click', () => $('previewOverlay')?.classList.add('hidden'));
  $('previewOverlay')?.addEventListener('click', e => { if (e.target === $('previewOverlay')) $('previewOverlay').classList.add('hidden'); });

  // Confirmation modal (Ultron Permission Gate)
  $('confirmCancelBtn')?.addEventListener('click', () => {
    $('confirmOverlay')?.classList.add('hidden');
    pendingConfirmFn = null;
    toast('Action cancelled');
  });
  $('confirmApproveBtn')?.addEventListener('click', async () => {
    const fn = pendingConfirmFn;
    pendingConfirmFn = null;
    $('confirmOverlay')?.classList.add('hidden');
    if (fn) await fn();
  });

  // Local Ollama preset button in Keys modal
  $('presetOllamaBtn')?.addEventListener('click', () => {
    if ($('kCustomUrl')) $('kCustomUrl').value = 'http://localhost:11434/v1';
    if ($('mCustom')) $('mCustom').value = 'llama3.2:3b';
    if ($('kCustom')) $('kCustom').value = '';
    toast('Ollama preset loaded! Click Save Configuration →');
  });

  // System screen controls
  $('sysRefreshBtn')?.addEventListener('click', () => { PCBridge.pollTelemetry(); renderSysDetail(); toast('Diagnostics refreshed'); });
  $('sysDetailRefresh')?.addEventListener('click', renderSysDetail);
  document.querySelectorAll('[data-pc-act]').forEach(btn => {
    btn.addEventListener('click', () => {
      const act = btn.dataset.pcAct;
      const params = btn.dataset.pcMode ? { mode: btn.dataset.pcMode } : {};
      runPCAction(act, params, false);
    });
  });
  document.querySelectorAll('[data-stab]').forEach(tab => {
    tab.addEventListener('click', () => {
      curSysTab = tab.dataset.stab;
      document.querySelectorAll('[data-stab]').forEach(t => t.classList.toggle('active', t === tab));
      renderSysDetail();
    });
  });
  $('pcFileSearchForm')?.addEventListener('submit', async e => {
    e.preventDefault();
    const q = $('pcFileQuery')?.value.trim() || '';
    if (q.length < 2) { toast('Enter at least 2 characters'); return; }
    const res = await PCBridge.action('search_files', { query: q }, false);
    const box = $('pcFileResults');
    if (!box) return;
    if (!res.ok) { box.textContent = res.error || 'Search failed'; return; }
    const hits = res.data || [];
    box.innerHTML = hits.length
      ? hits.map(h => `<div class="file-hit" title="${escapeHtml(h.path)}"><span>📄 ${escapeHtml(h.name)}</span><small>${h.size_kb} KB</small></div>`).join('')
      : '<div>No matching files found in allowed folders.</div>';
  });
  $('passphraseForm')?.addEventListener('submit', async e => {
    e.preventDefault();
    const pw = $('vaultPassphraseInp')?.value || '';
    const res = await PCBridge.setPassphrase(pw);
    if (res.ok) {
      if ($('vaultPassphraseInp')) $('vaultPassphraseInp').value = '';
      if ($('armorVaultState')) $('armorVaultState').textContent = res.passphrase_active ? 'Master passphrase armed 🔐' : 'Machine key active';
      Voice.chime('action');
      toast(res.message || 'Passphrase updated');
    } else {
      toast(res.error || 'Passphrase error');
    }
  });
  $('encryptVaultBtn')?.addEventListener('click', async () => {
    const res = await PCBridge.saveVault(Memory.get());
    if (res.ok) {
      if ($('armorVaultState')) $('armorVaultState').textContent = `Encrypted (${res.encrypted_bytes} B)`;
      Voice.chime('action');
      toast('Vault encrypted & saved to disk ✓');
      if (curSysTab === 'audit') renderSysDetail();
    } else toast(res.error || 'Vault save failed');
  });
  $('decryptVaultBtn')?.addEventListener('click', async () => {
    const loaded = await PCBridge.loadVault();
    if (!loaded) { toast('No encrypted vault found on disk yet.'); return; }
    try {
      Memory.importAll(JSON.stringify(loaded));
      syncTelemetryUI();
      renderMemoryVault();
      syncProfileUI();
      Voice.chime('action');
      toast('Decrypted vault restored ✓');
    } catch (err) {
      toast('Restore failed: ' + err.message);
    }
  });

  // Backup / Import / Notifications / Clear
  $('exportBackupBtn')?.addEventListener('click', () => { Memory.exportAll(); toast('Full backup downloaded ✓'); });
  $('importBackupBtn')?.addEventListener('click', () => $('importFileInput')?.click());
  $('importFileInput')?.addEventListener('change', async e => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const counts = Memory.importAll(await file.text());
      syncTelemetryUI();
      renderMemoryVault();
      syncProfileUI();
      toast(`Imported backup (${counts.total} items) ✓`);
    } catch (err) {
      toast('Invalid backup file: ' + err.message);
    }
    e.target.value = '';
  });
  $('enableNotifBtn')?.addEventListener('click', async () => {
    if (!('Notification' in window)) { toast('Notifications not supported here'); return; }
    const perm = await Notification.requestPermission();
    updateNotifDesc();
    toast(perm === 'granted' ? 'Reminder alerts enabled ✓' : 'Notification permission: ' + perm);
  });
  $('clearAllMemBtn')?.addEventListener('click', () => {
    if (!confirm('Clear ALL facts, notes, ideas, projects, reminders, and saved chats?')) return;
    Memory.clearAll();
    syncTelemetryUI();
    renderMemoryVault();
    toast('Memory Vault cleared');
  });

  // Global keyboard shortcuts
  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      goTo('chat');
      $('msgInp')?.focus();
    } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 's') {
      e.preventDefault();
      saveCurrentChat();
    } else if (e.key === 'Escape') {
      closeKeysModal();
      $('previewOverlay')?.classList.add('hidden');
      $('confirmOverlay')?.classList.add('hidden');
      pendingConfirmFn = null;
      $('slashMenu')?.classList.add('hidden');
      if (Voice.listening) Voice.stopListening();
    }
  });
}

// ── PC Bridge / Ultron Armor / Civic Speed Tuner ──
async function initPCBridge() {
  PCBridge.onStatus = (online, info) => {
    const badge = $('navBridgeBadge');
    const pill = $('sysArmorPill');
    const banner = $('bridgeOfflineBanner');
    const hudState = $('hudBridgeState');

    if (badge) {
      badge.textContent = online ? 'ON' : 'OFF';
      badge.style.color = online ? 'var(--green)' : 'var(--mist2)';
      badge.style.background = online ? 'var(--green-glow)' : 'rgba(255,255,255,0.08)';
    }
    if (pill) {
      pill.textContent = online ? 'ARMOR ONLINE' : 'BRIDGE OFFLINE';
      pill.classList.toggle('armed', online);
    }
    if (hudState) {
      hudState.textContent = online ? 'LIVE' : 'OFF';
      hudState.style.color = online ? 'var(--green)' : 'var(--gold)';
    }
    banner?.classList.toggle('hidden', online);
    if (info?.cipher && $('armorCipher')) $('armorCipher').textContent = info.cipher;
    Voice.setBridge(online ? PCBridge.token : '', !!(online && info?.piper_tts));
    if ($('piperStatusDesc')) {
      $('piperStatusDesc').textContent = online && info?.piper_tts
        ? 'Active: Offline Piper TTS (en_GB-alan gentleman) + Real YOHOHO laugh clip ✓'
        : 'Fallback: Browser Speech Synthesis (start brook_server.py for Piper voice)';
    }

    const appBox = $('appLauncherChips');
    if (appBox) {
      const apps = info?.allowed_apps?.length ? info.allowed_apps : ['vscode', 'chrome', 'edge', 'explorer', 'taskmgr', 'notepad', 'calc', 'settings'];
      appBox.innerHTML = apps.map(a => `<button type="button" class="cmd-chip" data-launch="${escapeHtml(a)}">${escapeHtml(a)}</button>`).join('');
      appBox.querySelectorAll('[data-launch]').forEach(btn => {
        btn.addEventListener('click', () => runPCAction('open_app', { app: btn.dataset.launch }, false));
      });
    }
  };

  PCBridge.onTelemetry = (t) => updatePCMeters(t);
  const ok = await PCBridge.connect();
  if (ok) refreshKbCount();
  runBriefing(false);
}

function updatePCMeters(t) {
  if (!t) return;
  const setBar = (id, pct) => {
    const el = $(id);
    if (el) el.style.width = `${Math.max(0, Math.min(100, pct))}%`;
  };
  if ($('gCpuVal')) $('gCpuVal').textContent = `${t.cpu_pct}%`;
  setBar('gCpuBar', t.cpu_pct);
  if ($('gCpuSub')) $('gCpuSub').textContent = `${t.cores} logical cores · Win32 ctypes`;

  if ($('gRamVal')) $('gRamVal').textContent = `${t.ram_pct}%`;
  setBar('gRamBar', t.ram_pct);
  if ($('gRamSub')) $('gRamSub').textContent = `${t.ram_used_gb} / ${t.ram_total_gb} GB used`;

  if ($('gDiskVal')) $('gDiskVal').textContent = `${t.disk_pct}%`;
  setBar('gDiskBar', t.disk_pct);
  if ($('gDiskSub')) $('gDiskSub').textContent = `${t.disk_free_gb} GB free of ${t.disk_total_gb} GB`;

  const batTxt = t.has_battery ? `${t.battery_pct}%${t.plugged_in ? ' ⚡' : ''}` : 'AC Power';
  if ($('gBatVal')) $('gBatVal').textContent = batTxt;
  setBar('gBatBar', t.has_battery ? t.battery_pct : 100);
  if ($('gBatSub')) $('gBatSub').textContent = `Uptime: ${PCBridge.formatUptime(t.uptime_sec)}`;

  if ($('armorVaultState')) {
    $('armorVaultState').textContent = t.vault_encrypted ? 'Encrypted on disk ✓' : 'Not synced yet';
  }

  // Right HUD compact meters
  if ($('hudCpuVal')) $('hudCpuVal').textContent = `${t.cpu_pct}%`;
  setBar('hudCpuBar', t.cpu_pct);
  if ($('hudRamVal')) $('hudRamVal').textContent = `${t.ram_pct}%`;
  setBar('hudRamBar', t.ram_pct);
  if ($('hudDiskVal')) $('hudDiskVal').textContent = `${t.disk_pct}%`;
  setBar('hudDiskBar', t.disk_pct);
  if ($('hudBatVal')) $('hudBatVal').textContent = batTxt;
  if ($('orbMeters')) $('orbMeters').textContent = `CPU ${t.cpu_pct}% · RAM ${t.ram_pct}%`;
}

function askUserConfirm(promptText, onApprove) {
  const overlay = $('confirmOverlay');
  if (!overlay) return;
  if ($('confirmPrompt')) $('confirmPrompt').textContent = promptText;
  pendingConfirmFn = onApprove;
  overlay.classList.remove('hidden');
}

async function runPCAction(action, params = {}, fromChat = false, confirmed = false) {
  const res = await PCBridge.action(action, params, confirmed);
  if (res.needs_confirm) {
    askUserConfirm(res.prompt || `Run ${action}?`, () => runPCAction(action, params, fromChat, true));
    return res;
  }
  if (!res.ok) {
    toast(res.error || 'Action failed');
    if (fromChat) appendLocalAI(`⚠ PC action \`${action}\` failed: ${res.error}`);
    return res;
  }

  Voice.chime('action');
  if (action === 'turbo_diagnostics' && res.data) {
    const d = res.data;
    const html = `<strong>Power Plan:</strong> ${escapeHtml(d.power_plan)} · <strong>Startup Apps:</strong> ${d.startup_count} · <strong>Temp Junk:</strong> ${d.temp.size_mb} MB` +
      `<ul>${d.tips.map(x => `<li>${escapeHtml(x)}</li>`).join('')}</ul>`;
    if ($('turboOutput')) $('turboOutput').innerHTML = html;
    if (fromChat) {
      const md = `**🚀 Civic Turbo Diagnostics**\n- CPU: \`${d.telemetry.cpu_pct}%\` · RAM: \`${d.telemetry.ram_pct}%\` (${d.telemetry.ram_used_gb}/${d.telemetry.ram_total_gb} GB)\n- Temp junk: \`${d.temp.size_mb} MB\` (${d.temp.files} files)\n- Power plan: **${d.power_plan}**\n- Startup entries: \`${d.startup_count}\`\n\n**Recommendations:**\n` + d.tips.map(x => `- ${x}`).join('\n');
      appendLocalAI(md, ['🚀 Turbo Scan']);
    }
    toast('Turbo diagnostics complete ✓');
  } else {
    if ($('turboOutput') && ['scan_temp', 'clean_temp', 'flush_dns', 'power_high', 'power_balanced'].includes(action)) {
      $('turboOutput').textContent = res.message || 'Done';
    }
    toast(res.message || `${action} done ✓`);
    if (fromChat && res.message) appendLocalAI(`✅ ${res.message}`, [`⚡ ${action}`]);
  }
  PCBridge.pollTelemetry();
  if (curScreen === 'system' && curSysTab === 'audit') renderSysDetail();
  return res;
}

async function handlePcSlashCommand(arg) {
  const parts = arg.trim().split(/\s+/).filter(Boolean);
  const sub = (parts[0] || 'status').toLowerCase();
  const rest = parts.slice(1).join(' ');

  if (sub === 'status') {
    const t = await PCBridge.pollTelemetry();
    if (!t) { appendLocalAI('⚠ Local bridge offline. Run `start_brook.bat` or `python brook_server.py`.'); return; }
    appendLocalAI(
      `**⚡ Live PC Vitals**\n- CPU: \`${t.cpu_pct}%\` (${t.cores} cores)\n- RAM: \`${t.ram_pct}%\` (${t.ram_used_gb} / ${t.ram_total_gb} GB)\n- Disk C: \`${t.disk_free_gb} GB free\` (${t.disk_pct}% used)\n- Uptime: \`${PCBridge.formatUptime(t.uptime_sec)}\``,
      ['⚡ Win32 Live']
    );
  } else if (sub === 'boost' || sub === 'scan') {
    await runPCAction('turbo_diagnostics', {}, true);
  } else if (sub === 'temp') {
    await runPCAction('scan_temp', {}, true);
  } else if (sub === 'clean') {
    await runPCAction('clean_temp', {}, true);
  } else if (sub === 'dns') {
    await runPCAction('flush_dns', {}, true);
  } else if (sub === 'power') {
    await runPCAction(rest.toLowerCase().includes('high') ? 'power_high' : 'power_balanced', {}, true);
  } else if (sub === 'open') {
    if (/^https?:\/\//i.test(rest)) await runPCAction('open_url', { url: rest }, true);
    else await runPCAction('open_app', { app: rest || 'explorer' }, true);
  } else if (sub === 'vol') {
    await runPCAction('volume', { mode: rest || 'up' }, true);
  } else if (sub === 'media') {
    await runPCAction('media', { mode: rest || 'toggle' }, true);
  } else if (sub === 'shot' || sub === 'screenshot') {
    await runPCAction('screenshot', {}, true);
  } else if (sub === 'lock') {
    await runPCAction('lock_pc', {}, true);
  } else if (sub === 'find') {
    const res = await PCBridge.action('search_files', { query: rest }, false);
    if (!res.ok) { appendLocalAI(`⚠ ${res.error}`); return; }
    const hits = res.data || [];
    const md = hits.length
      ? `**Found ${hits.length} file(s):**\n` + hits.slice(0, 12).map(h => `- \`${h.name}\` (${h.size_kb} KB)`).join('\n')
      : `No files matching \`${rest}\` in allowed user folders.`;
    appendLocalAI(md, ['📁 Scoped Search']);
  } else {
    appendLocalAI('**`/pc` commands:** `status`, `boost`, `temp`, `clean`, `dns`, `power high|balanced`, `open <app|url>`, `vol up|down|mute`, `media toggle|next|prev`, `shot`, `find <name>`, `lock`');
  }
}

async function renderSysDetail() {
  const body = $('sysDetailBody');
  if (!body) return;
  if (!PCBridge.connected) {
    body.textContent = 'Bridge offline — run start_brook.bat or python brook_server.py to inspect live system data.';
    return;
  }
  body.textContent = 'Loading...';
  if (curSysTab === 'procs') {
    const procs = await PCBridge.getProcesses();
    body.innerHTML = procs.length
      ? `<table class="md-table"><thead><tr><th>Process</th><th>PID</th><th>RAM (MB)</th><th>CPU (s)</th></tr></thead><tbody>${procs.map(p => `<tr><td>${escapeHtml(p.Name)}</td><td class="mono">${p.Id}</td><td class="mono">${p.RAM_MB}</td><td class="mono">${p.CPU_S}</td></tr>`).join('')}</tbody></table>`
      : 'No processes returned.';
  } else if (curSysTab === 'startup') {
    const items = await PCBridge.getStartup();
    body.innerHTML = items.length
      ? `<table class="md-table"><thead><tr><th>Name</th><th>Scope</th><th>Command</th></tr></thead><tbody>${items.map(s => `<tr><td>${escapeHtml(s.name)}</td><td class="mono">${escapeHtml(s.source)}</td><td class="mono" style="max-width:340px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(s.cmd)}</td></tr>`).join('')}</tbody></table>`
      : 'No registry startup entries detected.';
  } else if (curSysTab === 'audit') {
    const entries = await PCBridge.getAudit();
    body.innerHTML = entries.length
      ? `<table class="md-table"><thead><tr><th>Time</th><th>Action</th><th>Status</th><th>Detail</th></tr></thead><tbody>${entries.map(e => `<tr><td class="mono">${new Date(e.ts).toLocaleTimeString()}</td><td class="mono">${escapeHtml(e.action)}</td><td class="${e.ok ? 'audit-ok' : 'audit-fail'}">${e.ok ? 'OK' : 'ERR'}</td><td>${escapeHtml(e.detail || '')}</td></tr>`).join('')}</tbody></table>`
      : 'No actions logged yet.';
  }
}

// ── v3.0 Living Companion Helpers (Wake Word, Briefing, RAG, Web Lookup) ──
function toggleWakeWord() {
  const on = Voice.toggleWakeMode((cmd) => {
    const inp = $('msgInp');
    if (inp) {
      inp.value = cmd;
      if (!document.body.classList.contains('is-orb')) goTo('chat');
      sendMessage();
    }
  }, (err) => toast(err));
  toast(on ? 'Listening for "Hey Brook" 👂' : 'Wake word stopped');
}

async function refreshKbCount() {
  if (!PCBridge.connected) return;
  try {
    const docs = await PCBridge.kbList();
    if ($('tc-kb')) $('tc-kb').textContent = String(docs.length);
  } catch {}
}

async function runBriefing(speakAndShowChat = false) {
  const callsign = Memory.get().profile?.callsign || 'Captain';
  const h = new Date().getHours();
  const greet = h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  const counts = Memory.counts();
  const alerts = [];
  let weatherLine = 'Weather: offline';
  let spokenWeather = '';

  if (PCBridge.connected) {
    const t = PCBridge.telemetry;
    if (t) {
      if (t.ram_pct >= 80) alerts.push(`RAM high (${t.ram_pct}%)`);
      if (t.disk_free_gb <= 45) alerts.push(`C: drive low (${t.disk_free_gb} GB free)`);
      if (t.has_battery && !t.plugged_in && t.battery_pct <= 25) alerts.push(`Battery low (${t.battery_pct}%)`);
    }
    try {
      const w = await PCBridge.getWeather();
      if (w?.ok) {
        weatherLine = `${w.city}: ${w.temp_c}°C, ${w.desc}`;
        spokenWeather = `It's ${w.temp_c} degrees and ${w.desc} in ${w.city}.`;
      }
    } catch {}
  }

  if ($('briefWeatherPill')) $('briefWeatherPill').textContent = weatherLine;

  const openRems = Memory.get().reminders.filter(r => !r.done);
  const parts = [
    `${greet}, ${callsign}!`,
    spokenWeather || '',
    openRems.length ? `${openRems.length} pending reminder${openRems.length === 1 ? '' : 's'} (next: "${openRems[0].title}").` : 'No pending reminders.',
    `${counts.projects} project${counts.projects === 1 ? '' : 's'} · ${counts.facts} AI memory fact${counts.facts === 1 ? '' : 's'}.`,
    alerts.length ? `⚠ Alerts: ${alerts.join(' · ')}.` : 'All PC vitals look nominal.'
  ].filter(Boolean);

  const summary = parts.join(' ');
  if ($('briefingBody')) $('briefingBody').textContent = summary;

  if (speakAndShowChat) {
    goTo('chat');
    appendLocalAI(
      `**☀ Live Daily Briefing**\n- **Weather:** ${weatherLine}\n- **Reminders:** ${openRems.length ? openRems.slice(0, 4).map(r => r.title).join(', ') : 'None'}\n- **Alerts:** ${alerts.length ? alerts.join(' · ') : 'All clear!'}\n- **Vault:** ${counts.facts} facts · ${counts.notes} notes · ${counts.projects} projects`,
      ['☀ Daily Briefing']
    );
    Voice.speak(summary, true);
  }
}

async function runWebSearch(query, showInChat = true) {
  if (!PCBridge.connected) {
    toast('Start brook_server.py for live web lookup');
    return;
  }
  const res = await PCBridge.webSearch(query);
  const hits = res?.results || [];
  if (showInChat) {
    const md = hits.length
      ? `**🌐 Live Lookup: "${query}"**\n` + hits.map(r => `- **[${r.title}](${r.url})** *(${r.source})* — ${r.snippet}`).join('\n')
      : `No instant lookup results found for \`${query}\`.`;
    appendLocalAI(md, [`🌐 ${hits.length} results`]);
  }
}

async function runKbSearchInChat(query) {
  if (!PCBridge.connected) {
    appendLocalAI('Start `brook_server.py` (`start_brook.bat`) to search your local Knowledge Base.');
    return;
  }
  const chunks = await PCBridge.kbSearch(query);
  const md = chunks.length
    ? `**📚 Knowledge Base matches for "${query}":**\n` + chunks.map(c => `> **${c.doc}** *(score ${c.score})*\n> ${c.snippet.slice(0, 260).replace(/\n/g, ' ')}`).join('\n\n')
    : `No matches found in your Knowledge Base for \`${query}\`. Upload docs in **Memory → Knowledge**.`;
  appendLocalAI(md, [`📚 ${chunks.length} chunk${chunks.length === 1 ? '' : 's'}`]);
}

async function handleSecSlashCommand(arg) {
  const parts = arg.trim().split(/\s+/).filter(Boolean);
  const sub = (parts[0] || 'help').toLowerCase();
  const rest = parts.slice(1).join(' ').trim();

  if (!PCBridge.connected) {
    appendLocalAI('⚠ Start `brook_server.py` to use `/sec` security lab tools.');
    return;
  }
  if (sub === 'cve') {
    const res = await PCBridge.secTool('cve_lookup', { query: rest });
    appendLocalAI('```json\n' + JSON.stringify(res, null, 2) + '\n```', ['🛡 cve_lookup']);
  } else if (sub === 'audit') {
    const target = rest || 'C:/Users/venka/Downloads/Sound/brook';
    const res = await PCBridge.secTool('static_audit', { target_dir: target });
    appendLocalAI('```json\n' + JSON.stringify(res, null, 2) + '\n```', ['🛡 static_audit']);
  } else if (sub === 'parse') {
    const res = await PCBridge.secTool('artifact_parser', { file_path: rest });
    appendLocalAI('```json\n' + JSON.stringify(res, null, 2) + '\n```', ['🛡 artifact_parser']);
  } else if (sub === 'rag') {
    const res = await PCBridge.secTool('rag_search', { query: rest });
    const hits = res.hits || [];
    const md = hits.length
      ? hits.map(h => `**${h.source}** *(score ${h.score})*\n> ${h.snippet.replace(/\n/g, ' ')}`).join('\n\n')
      : 'No matching security advisories found.';
    appendLocalAI(md, [`📚 ${hits.length} RAG hits`]);
  } else if (sub === 'analyze') {
    if (!rest) { appendLocalAI('Usage: `/sec analyze <question>`'); return; }
    toast(`Running SecurityAgent (think=${settings.ollamaThink ? 'ON' : 'OFF'})...`);
    const res = await PCBridge.secChat(rest, { think: !!settings.ollamaThink });
    if (res.ok) appendLocalAI(res.content || '*(Empty)*', [`🛡 ${res.model}`, `think:${res.think}`]);
    else appendLocalAI(`⚠ ${res.error || 'Ollama not running'}`);
  } else {
    appendLocalAI('**`/sec` Security Lab Commands:**\n- `/sec cve CVE-2021-44228`\n- `/sec audit C:/Users/venka/Downloads/Sound/brook`\n- `/sec parse <xml-or-log-path>`\n- `/sec rag SQL injection`\n- `/sec analyze <question>` (uses Ollama + Dual-Track + `think` toggle in Settings)');
  }
}
