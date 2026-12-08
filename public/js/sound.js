/**
 * Lightweight Web Audio synthesizer for Hand Kirkat sound effects.
 */

const STORAGE_KEY = 'hand-kirkat-muted';

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = localStorage.getItem(STORAGE_KEY) === 'true';
  }

  ensureContext() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    localStorage.setItem(STORAGE_KEY, String(this.muted));
  }

  isMuted() {
    return this.muted;
  }

  tone(freq, duration = 0.12, type = 'triangle', gainVal = 0.14, delay = 0) {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(gainVal, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playLock() {
    this.tone(540, 0.07, 'sine', 0.09);
  }

  playPumpTick(step = 0) {
    const pitches = [330, 392, 466];
    this.tone(pitches[step % pitches.length], 0.08, 'triangle', 0.09);
  }

  playRun(runs) {
    if (runs === 20) {
      this.tone(523.25, 0.14, 'triangle', 0.16, 0);
      this.tone(659.25, 0.14, 'triangle', 0.16, 0.08);
      this.tone(783.99, 0.18, 'triangle', 0.18, 0.16);
      this.tone(1046.5, 0.34, 'sine', 0.2, 0.24);
      return;
    }
    if (runs === 10) {
      this.tone(440, 0.12, 'triangle', 0.15, 0);
      this.tone(554.37, 0.14, 'triangle', 0.15, 0.08);
      this.tone(659.25, 0.25, 'sine', 0.17, 0.16);
      return;
    }
    if (runs === 6) {
      this.tone(440, 0.1, 'triangle', 0.14, 0);
      this.tone(659.25, 0.22, 'triangle', 0.15, 0.08);
      return;
    }
    this.tone(320 + runs * 35, 0.1, 'triangle', 0.12);
  }

  playOut() {
    this.tone(310, 0.14, 'sawtooth', 0.12, 0);
    this.tone(220, 0.18, 'sawtooth', 0.12, 0.11);
    this.tone(145, 0.32, 'sawtooth', 0.14, 0.24);
  }

  playVictory() {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
      this.tone(f, 0.2, 'triangle', 0.15, idx * 0.09);
    });
  }
}

export const sound = new SoundEngine();
