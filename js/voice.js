// ── BROOK Voice & Audio FX Engine v2 ──

export const Voice = {
  enabled: false,
  mode: 'companion', // companion | soul-king | jarvis
  voiceURI: '',
  chimes: true,
  piperAvailable: false,
  bridgeToken: '',
  activeAudio: null,
  synth: typeof window !== 'undefined' ? window.speechSynthesis : null,
  voices: [],
  recognition: null,
  listening: false,
  speaking: false,
  wakeActive: false,
  wakeRec: null,
  audioCtx: null,
  onStateChange: null,
  onVoicesLoaded: null,
  onWakeCommand: null,

  init() {
    this.enabled = localStorage.getItem('brook_voice') === 'true';
    this.mode = localStorage.getItem('brook_voice_mode') || 'companion';
    this.voiceURI = localStorage.getItem('brook_voice_uri') || '';
    const chimesPref = localStorage.getItem('brook_chimes');
    this.chimes = chimesPref === null ? true : chimesPref === 'true';

    if (this.synth) {
      const load = () => {
        this.voices = this.synth.getVoices() || [];
        if (this.onVoicesLoaded) this.onVoicesLoaded(this.voices);
      };
      load();
      this.synth.onvoiceschanged = load;
    }
  },

  isSttSupported() {
    return !!(window.SpeechRecognition || window.webkitSpeechRecognition);
  },

  setEnabled(val) {
    this.enabled = !!val;
    localStorage.setItem('brook_voice', String(this.enabled));
    if (!this.enabled) this.stop();
  },

  setMode(mode) {
    this.mode = mode;
    localStorage.setItem('brook_voice_mode', mode);
  },

  setVoiceURI(uri) {
    this.voiceURI = uri || '';
    localStorage.setItem('brook_voice_uri', this.voiceURI);
  },

  setChimes(val) {
    this.chimes = !!val;
    localStorage.setItem('brook_chimes', String(this.chimes));
  },

  _emit() {
    if (this.onStateChange) {
      this.onStateChange({ speaking: this.speaking, listening: this.listening, wakeActive: this.wakeActive });
    }
  },

  _cleanForSpeech(text) {
    return String(text || '')
      .replace(/<brook_action>[\s\S]*?<\/brook_action>/gi, '')
      .replace(/```[\s\S]*?```/g, ' Here is the code block. ')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/https?:\/\/\S+/g, 'link')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/[*_~#>|]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  },

  _chunkText(text, maxLen = 220) {
    if (text.length <= maxLen) return [text];
    const sentences = text.match(/[^.!?]+[.!?]*/g) || [text];
    const chunks = [];
    let current = '';
    for (const s of sentences) {
      if ((current + ' ' + s).trim().length > maxLen) {
        if (current.trim()) chunks.push(current.trim());
        current = s.trim();
      } else {
        current = (current + ' ' + s).trim();
      }
    }
    if (current.trim()) chunks.push(current.trim());
    return chunks;
  },

  setBridge(token, piperReady) {
    this.bridgeToken = token || '';
    this.piperAvailable = !!piperReady;
  },

  playLaugh() {
    return new Promise((resolve) => {
      try {
        const audio = new Audio('assets/brook-yohoho.mp3');
        audio.volume = 0.92;
        this.activeAudio = audio;
        audio.onended = () => { if (this.activeAudio === audio) this.activeAudio = null; resolve(true); };
        audio.onerror = () => { if (this.activeAudio === audio) this.activeAudio = null; resolve(false); };
        audio.play().catch(() => resolve(false));
      } catch {
        resolve(false);
      }
    });
  },

  async speak(text, force = false) {
    if (!this.enabled && !force) return;
    this.stop();

    const rawClean = this._cleanForSpeech(text);
    if (!rawClean) return;

    // Detect Brook's signature YOHOHO laugh!
    const hasYohoho = /\byo+(?:ho+){2,}[a-z]*\b/i.test(rawClean);
    const speakText = hasYohoho
      ? rawClean.replace(/\byo+(?:ho+){2,}[a-z]*[!.,]?\s*/gi, ' ').replace(/\s+/g, ' ').trim()
      : rawClean;

    this.speaking = true;
    this._emit();

    // Play the REAL YOHOHOHOHO clip first!
    if (hasYohoho) {
      await this.playLaugh();
    }

    if (!speakText) {
      this.speaking = false;
      this._emit();
      return;
    }

    // Prefer offline Piper TTS (natural British gentleman voice)
    if (this.piperAvailable && this.bridgeToken) {
      try {
        const res = await fetch('/api/tts', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Brook-Token': this.bridgeToken
          },
          body: JSON.stringify({ text: speakText.slice(0, 1200), mode: this.mode })
        });
        if (!res.ok) throw new Error(`TTS HTTP ${res.status}`);
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        this.activeAudio = audio;
        audio.onended = () => {
          URL.revokeObjectURL(url);
          if (this.activeAudio === audio) this.activeAudio = null;
          this.speaking = false;
          this._emit();
        };
        audio.onerror = () => {
          URL.revokeObjectURL(url);
          if (this.activeAudio === audio) this.activeAudio = null;
          this.speaking = false;
          this._emit();
        };
        await audio.play();
        return;
      } catch (e) {
        console.warn('Piper TTS fallback to browser voice:', e);
      }
    }

    // Fallback: browser Web Speech API
    if (!this.synth) {
      this.speaking = false;
      this._emit();
      return;
    }

    const chunks = this._chunkText(speakText.slice(0, 1400));
    const chosenVoice =
      (this.voiceURI && this.voices.find(v => v.voiceURI === this.voiceURI)) ||
      this.voices.find(v => /Daniel|Google UK English Male|Arthur|Oliver|Microsoft George|Ryan/i.test(v.name)) ||
      this.voices.find(v => /^en-GB/i.test(v.lang)) ||
      this.voices.find(v => /^en/i.test(v.lang));

    const tune =
      this.mode === 'soul-king' ? { pitch: 1.16, rate: 0.96 } :
      this.mode === 'jarvis'    ? { pitch: 0.92, rate: 1.06 } :
                                  { pitch: 1.0,  rate: 0.98 };

    chunks.forEach((chunk, idx) => {
      const utt = new SpeechSynthesisUtterance(chunk);
      utt.lang = chosenVoice?.lang || 'en-GB';
      utt.pitch = tune.pitch;
      utt.rate = tune.rate;
      if (chosenVoice) utt.voice = chosenVoice;
      if (idx === chunks.length - 1) {
        utt.onend = () => { this.speaking = false; this._emit(); };
        utt.onerror = () => { this.speaking = false; this._emit(); };
      }
      this.synth.speak(utt);
    });
  },

  stop() {
    if (this.activeAudio) {
      try { this.activeAudio.pause(); this.activeAudio.currentTime = 0; } catch {}
      this.activeAudio = null;
    }
    if (this.synth) this.synth.cancel();
    if (this.speaking) {
      this.speaking = false;
      this._emit();
    }
  },

  // ── Speech-to-Text (Mic Input) ──
  startListening({ onInterim, onFinal, onError } = {}) {
    const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Rec) {
      onError?.('Voice input is not supported in this browser. Try Chrome or Edge.');
      return false;
    }
    this.stop(); // Don't talk over the user
    if (this.listening) {
      this.stopListening();
      return false;
    }

    const rec = new Rec();
    rec.lang = 'en-US';
    rec.interimResults = true;
    rec.continuous = false;
    this.recognition = rec;

    let finalText = '';
    rec.onstart = () => {
      this.listening = true;
      this.chime('listen');
      this._emit();
    };
    rec.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const chunk = event.results[i][0].transcript;
        if (event.results[i].isFinal) finalText += chunk;
        else interim += chunk;
      }
      onInterim?.((finalText + interim).trim());
    };
    rec.onerror = (e) => {
      this.listening = false;
      this._emit();
      if (e.error !== 'no-speech' && e.error !== 'aborted') {
        onError?.('Mic error: ' + e.error);
      }
    };
    rec.onend = () => {
      this.listening = false;
      this._emit();
      if (finalText.trim()) onFinal?.(finalText.trim());
    };

    try {
      rec.start();
      return true;
    } catch (err) {
      this.listening = false;
      this._emit();
      onError?.(err.message);
      return false;
    }
  },

  stopListening() {
    if (this.recognition) {
      try { this.recognition.stop(); } catch {}
    }
    this.listening = false;
    this._emit();
  },

  // ── Hands-Free Wake Word ("Hey Brook" / "OK Brook") ──
  toggleWakeMode(onCommand, onError) {
    if (this.wakeActive) {
      this.stopWakeMode();
      return false;
    }
    return this.startWakeMode(onCommand, onError);
  },

  startWakeMode(onCommand, onError) {
    const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Rec) {
      onError?.('Wake word needs Chrome, Edge, or Chromium browser.');
      return false;
    }
    if (onCommand) this.onWakeCommand = onCommand;
    this.wakeActive = true;
    this._emit();
    this._spawnWakeLoop(Rec, onError);
    return true;
  },

  _spawnWakeLoop(Rec, onError) {
    if (!this.wakeActive) return;
    if (this.speaking) {
      setTimeout(() => this._spawnWakeLoop(Rec, onError), 450);
      return;
    }
    try {
      const rec = new Rec();
      rec.lang = 'en-US';
      rec.continuous = true;
      rec.interimResults = false;
      this.wakeRec = rec;

      rec.onresult = (event) => {
        for (let i = event.resultIndex; i < event.results.length; i++) {
          if (!event.results[i].isFinal) continue;
          const raw = event.results[i][0].transcript.trim();
          const m = raw.match(/\b(?:hey|ok|okay|yo)?\s*brook\b[,:\s-]*(.*)/i);
          if (m) {
            const cmd = (m[1] || '').trim();
            this.chime('listen');
            if (cmd) {
              this.onWakeCommand?.(cmd);
            } else {
              // Heard wake word alone — prompt user
              this.speak('Yes, Captain?', true);
            }
          }
        }
      };

      rec.onerror = (e) => {
        if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
          this.wakeActive = false;
          this._emit();
          onError?.('Microphone permission denied.');
        }
      };

      rec.onend = () => {
        if (this.wakeActive) {
          setTimeout(() => this._spawnWakeLoop(Rec, onError), 350);
        }
      };

      rec.start();
    } catch {
      if (this.wakeActive) setTimeout(() => this._spawnWakeLoop(Rec, onError), 700);
    }
  },

  stopWakeMode() {
    this.wakeActive = false;
    if (this.wakeRec) {
      try { this.wakeRec.stop(); } catch {}
      this.wakeRec = null;
    }
    this._emit();
  },

  // ── Subtle Sci-Fi UI Chimes (Web Audio API) ──
  chime(kind = 'ping') {
    if (!this.chimes) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!this.audioCtx) this.audioCtx = new AC();
      const ctx = this.audioCtx;
      if (ctx.state === 'suspended') ctx.resume();

      const now = ctx.currentTime;
      const playTone = (freq, dur, delay = 0, type = 'sine', gainVal = 0.045) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, now + delay);
        gain.gain.setValueAtTime(0.0001, now + delay);
        gain.gain.exponentialRampToValueAtTime(gainVal, now + delay + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + dur);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + delay);
        osc.stop(now + delay + dur + 0.02);
      };

      if (kind === 'send') {
        playTone(520, 0.08, 0, 'triangle', 0.035);
        playTone(780, 0.1, 0.05, 'sine', 0.03);
      } else if (kind === 'done') {
        playTone(660, 0.12, 0, 'sine', 0.028);
        playTone(880, 0.16, 0.07, 'sine', 0.025);
      } else if (kind === 'listen') {
        playTone(440, 0.09, 0, 'sine', 0.04);
        playTone(660, 0.12, 0.06, 'sine', 0.035);
      } else if (kind === 'action') {
        playTone(587, 0.08, 0, 'triangle', 0.04);
        playTone(880, 0.11, 0.06, 'triangle', 0.035);
        playTone(1174, 0.16, 0.12, 'sine', 0.03);
      } else if (kind === 'reminder') {
        playTone(740, 0.16, 0, 'sine', 0.06);
        playTone(987, 0.18, 0.16, 'sine', 0.06);
        playTone(1318, 0.28, 0.32, 'sine', 0.05);
      }
    } catch {
      // Ignore Web Audio blocks gracefully
    }
  }
};
