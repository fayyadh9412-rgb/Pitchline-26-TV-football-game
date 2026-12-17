import { MatchAudioEvent } from '../core/MatchEngine.ts';
import { GameSettings } from '../types.ts';

/**
 * 100% procedural Web Audio API sound engine (zero external audio files, zero 404s).
 * Synthesizes referee whistles, ball strikes, goalpost metallic clangs, net swishes,
 * dynamic crowd roar/ambience, rain hiss, and crisp Android TV menu ticks.
 */
export class AudioManager {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private crowdGain: GainNode | null = null;
  private crowdFilter: BiquadFilterNode | null = null;
  private rainGain: GainNode | null = null;
  private masterGain: GainNode | null = null;

  private masterVol = 0.8;
  private sfxVol = 0.85;
  private crowdVol = 0.65;
  private muted = false;
  private unlocked = false;

  public applySettings(s: Pick<GameSettings, 'masterVolume' | 'sfxVolume' | 'crowdVolume' | 'muted'>): void {
    this.masterVol = s.masterVolume;
    this.sfxVol = s.sfxVolume;
    this.crowdVol = s.crowdVolume;
    this.muted = s.muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.masterVol, this.ctx.currentTime, 0.04);
    }
  }

  public unlock(): void {
    if (this.unlocked || typeof window === 'undefined') return;
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.masterVol;
      this.masterGain.connect(this.ctx.destination);

      // Create 2-second white noise buffer for kicks, crowd, net, and rain
      const len = this.ctx.sampleRate * 2;
      this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

      this.startAmbientBeds();
      this.unlocked = true;
    } catch {
      // Audio unavailable (headless / restricted WebView)
    }
  }

  private startAmbientBeds(): void {
    if (!this.ctx || !this.noiseBuffer || !this.masterGain) return;

    // Continuous crowd murmur filtered pink-ish noise
    const crowdSrc = this.ctx.createBufferSource();
    crowdSrc.buffer = this.noiseBuffer;
    crowdSrc.loop = true;
    this.crowdFilter = this.ctx.createBiquadFilter();
    this.crowdFilter.type = 'bandpass';
    this.crowdFilter.frequency.value = 520;
    this.crowdFilter.Q.value = 0.55;
    this.crowdGain = this.ctx.createGain();
    this.crowdGain.gain.value = 0;
    crowdSrc.connect(this.crowdFilter);
    this.crowdFilter.connect(this.crowdGain);
    this.crowdGain.connect(this.masterGain);
    crowdSrc.start();

    // Rain ambience bed
    const rainSrc = this.ctx.createBufferSource();
    rainSrc.buffer = this.noiseBuffer;
    rainSrc.loop = true;
    const rainFilter = this.ctx.createBiquadFilter();
    rainFilter.type = 'highpass';
    rainFilter.frequency.value = 2100;
    this.rainGain = this.ctx.createGain();
    this.rainGain.gain.value = 0;
    rainSrc.connect(rainFilter);
    rainFilter.connect(this.rainGain);
    this.rainGain.connect(this.masterGain);
    rainSrc.start();
  }

  public updateAmbience(inMatch: boolean, excitement: number, isRainy: boolean): void {
    if (!this.ctx || !this.crowdGain || !this.crowdFilter || !this.rainGain) return;
    const now = this.ctx.currentTime;
    const targetCrowd = inMatch ? (0.04 + excitement * 0.22) * this.crowdVol : 0.015 * this.crowdVol;
    this.crowdGain.gain.setTargetAtTime(targetCrowd, now, 0.25);
    this.crowdFilter.frequency.setTargetAtTime(460 + excitement * 780, now, 0.25);
    this.rainGain.gain.setTargetAtTime(isRainy ? 0.055 * this.sfxVol : 0, now, 0.35);
  }

  public playMenuTick(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(620, now);
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.032);
    g.gain.setValueAtTime(0.08 * this.sfxVol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.036);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.04);
  }

  public playMenuSelect(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.08);
    g.gain.setValueAtTime(0.11 * this.sfxVol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  public playMatchEvent(ev: MatchAudioEvent): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const i = ev.intensity ?? 0.8;
    switch (ev.type) {
      case 'kick':
        this.playThump(135, 42, 0.14, 0.32 * i);
        break;
      case 'pass':
        this.playThump(165, 58, 0.09, 0.2 * i);
        break;
      case 'bounce':
        this.playThump(115, 48, 0.08, 0.14 * i);
        break;
      case 'save':
        this.playThump(190, 75, 0.12, 0.28 * i);
        this.playNoiseBurst(900, 0.16, 0.18 * i);
        break;
      case 'post':
        this.playPostClang(i);
        break;
      case 'net':
        this.playNoiseBurst(1600, 0.24, 0.16 * i);
        break;
      case 'whistle_short':
        this.playWhistle(0.18, 0.22 * i);
        break;
      case 'whistle_double':
        this.playWhistle(0.16, 0.22 * i, 0);
        this.playWhistle(0.28, 0.24 * i, 0.22);
        break;
      case 'whistle_long':
        this.playWhistle(0.16, 0.22 * i, 0);
        this.playWhistle(0.16, 0.22 * i, 0.22);
        this.playWhistle(0.45, 0.26 * i, 0.44);
        break;
      case 'card':
        this.playWhistle(0.28, 0.25);
        break;
      case 'goal':
        this.playGoalRoar();
        break;
      case 'miss':
        this.playNoiseBurst(420, 0.65, 0.14 * this.crowdVol);
        break;
    }
  }

  private playThump(f0: number, f1: number, dur: number, vol: number): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(f0, now);
    osc.frequency.exponentialRampToValueAtTime(f1, now + dur);
    g.gain.setValueAtTime(vol * this.sfxVol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + dur + 0.01);
  }

  private playNoiseBurst(freq: number, dur: number, vol: number): void {
    if (!this.ctx || !this.noiseBuffer || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = freq;
    filter.Q.value = 0.8;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol * this.sfxVol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain);
    src.start(now);
    src.stop(now + dur + 0.02);
  }

  private playWhistle(dur: number, vol: number, delay = 0): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    const g = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(2780, now);
    lfo.frequency.value = 38; // pea-whistle trill
    lfoGain.gain.value = 95;
    lfo.connect(lfoGain);
    lfoGain.connect(osc.frequency);

    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(vol * this.sfxVol, now + 0.02);
    g.gain.setValueAtTime(vol * this.sfxVol, now + dur - 0.03);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);

    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    lfo.start(now);
    osc.stop(now + dur + 0.01);
    lfo.stop(now + dur + 0.01);
  }

  private playPostClang(intensity: number): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    [320, 615, 1140].forEach((freq, idx) => {
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      g.gain.setValueAtTime((0.22 / (idx + 1)) * intensity * this.sfxVol, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(now);
      osc.stop(now + 0.5);
    });
  }

  private playGoalRoar(): void {
    if (!this.ctx || !this.noiseBuffer || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(750, now);
    filter.frequency.exponentialRampToValueAtTime(1450, now + 0.4);
    filter.frequency.exponentialRampToValueAtTime(620, now + 2.6);
    filter.Q.value = 0.45;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.01, now);
    g.gain.linearRampToValueAtTime(0.42 * this.crowdVol, now + 0.18);
    g.gain.exponentialRampToValueAtTime(0.001, now + 2.7);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain);
    src.start(now);
    src.stop(now + 2.75);
  }

  public dispose(): void {
    try {
      this.ctx?.close();
    } catch {
      // ignore
    }
    this.ctx = null;
    this.unlocked = false;
  }
}
