// Web Audio API Low-Latency Spatial 3D Audio Engine
// Espelha o contrato de koda::audio::AudioEngine (SFX pool em RAM, atenuação 3D, pan estéreo)

export type SfxKind = 'hit' | 'jump' | 'shoot' | 'pickup' | 'explosion';

class KodaAudioRuntime {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxPool = new Map<SfxKind, AudioBuffer>();
  private listenerPos = { x: 0, y: 0, z: 0 };
  private listenerFwd = { x: 0, y: 0, z: -1 };
  private activeVoices = 0;
  private muted = false;

  public unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx({ latencyHint: 'interactive' });
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.45;
      this.masterGain.connect(this.ctx.destination);
      this.preloadSfxPool();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.45, this.ctx.currentTime, 0.015);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setListener(pos: { x: number; y: number; z: number }, fwd: { x: number; y: number; z: number }): void {
    this.listenerPos = pos;
    this.listenerFwd = fwd;
  }

  private preloadSfxPool(): void {
    if (!this.ctx) return;
    const sr = this.ctx.sampleRate;
    const makeClip = (durSec: number, gen: (t: number, progress: number) => number): AudioBuffer => {
      const frames = Math.max(1, Math.floor(sr * durSec));
      const buf = this.ctx!.createBuffer(1, frames, sr);
      const data = buf.getChannelData(0);
      for (let i = 0; i < frames; i++) {
        const t = i / sr;
        data[i] = gen(t, i / frames);
      }
      return buf;
    };

    this.sfxPool.set('hit', makeClip(0.11, (t, p) => Math.sin(2 * Math.PI * (180 - 110 * p) * t) * Math.exp(-p * 6)));
    this.sfxPool.set('jump', makeClip(0.14, (t, p) => Math.sin(2 * Math.PI * (240 + 320 * p) * t) * (1 - p) * 0.65));
    this.sfxPool.set('shoot', makeClip(0.09, (t, p) => Math.sin(2 * Math.PI * (740 - 520 * p) * t) * Math.exp(-p * 8) * 0.7));
    this.sfxPool.set('pickup', makeClip(0.16, (t, p) => Math.sin(2 * Math.PI * (p < 0.5 ? 587 : 880) * t) * (1 - p) * 0.55));
    this.sfxPool.set('explosion', makeClip(0.28, (_t, p) => (Math.random() * 2 - 1) * Math.exp(-p * 5) * 0.85));
  }

  public playSfx3D(
    kind: SfxKind,
    pos: { x: number; y: number; z: number },
    volume = 0.8,
    maxDistance = 42
  ): void {
    if (this.muted || !this.ctx || !this.masterGain || this.ctx.state !== 'running') return;
    const clip = this.sfxPool.get(kind);
    if (!clip) return;

    const dx = pos.x - this.listenerPos.x;
    const dy = pos.y - this.listenerPos.y;
    const dz = pos.z - this.listenerPos.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist >= maxDistance) return;

    const atten = Math.max(0, 1 - dist / maxDistance);
    const rightX = -this.listenerFwd.z;
    const rightZ = this.listenerFwd.x;
    const pan = dist > 0.001 ? Math.max(-1, Math.min(1, (dx * rightX + dz * rightZ) / dist)) : 0;

    const src = this.ctx.createBufferSource();
    src.buffer = clip;

    const gain = this.ctx.createGain();
    gain.gain.value = volume * atten;

    const panner = this.ctx.createStereoPanner();
    panner.pan.value = pan;

    src.connect(gain);
    gain.connect(panner);
    panner.connect(this.masterGain);

    this.activeVoices++;
    src.onended = () => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
    };
    src.start();
  }

  public getTelemetry(): { activeVoices: number; preloadedClips: number; sampleRate: number; latencyMs: number } {
    return {
      activeVoices: this.activeVoices,
      preloadedClips: this.sfxPool.size,
      sampleRate: this.ctx?.sampleRate ?? 48000,
      latencyMs: this.ctx ? Math.round(((this.ctx.baseLatency || 0.008) * 1000) * 10) / 10 : 0,
    };
  }
}

export const kodaAudioRuntime = new KodaAudioRuntime();
