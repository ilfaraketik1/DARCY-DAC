import type { EqBand } from '../types';

/**
 * Lightweight Web Audio API pink-noise / sine sweep audition engine
 * wired through real BiquadFilterNodes so users can hear their PEQ curve live.
 */
class AudioPreviewEngine {
  private ctx: AudioContext | null = null;
  private source: AudioBufferSourceNode | null = null;
  private preamp: GainNode | null = null;
  private masterGain: GainNode | null = null;
  private filters: BiquadFilterNode[] = [];
  private isPlaying = false;

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private createPinkNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = ctx.sampleRate * 4;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.969 * b2 + white * 0.153852;
      b3 = 0.8665 * b3 + white * 0.3104856;
      b4 = 0.55 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.016898;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.04;
      b6 = white * 0.115926;
    }
    return buffer;
  }

  start(bands: EqBand[], preampDb: number, bypass: boolean): void {
    this.stop();
    const ctx = this.ensureContext();
    const buffer = this.createPinkNoiseBuffer(ctx);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;

    const preamp = ctx.createGain();
    const masterGain = ctx.createGain();
    masterGain.gain.value = 0.65;

    const filters = bands.map((b) => {
      const f = ctx.createBiquadFilter();
      f.type = b.type;
      f.frequency.value = b.freq;
      f.Q.value = b.q;
      f.gain.value = b.enabled && !bypass ? b.gain : 0;
      return f;
    });

    preamp.gain.value = bypass ? 1 : Math.pow(10, preampDb / 20);

    source.connect(preamp);
    let node: AudioNode = preamp;
    for (const f of filters) {
      node.connect(f);
      node = f;
    }
    node.connect(masterGain);
    masterGain.connect(ctx.destination);
    source.start();

    this.source = source;
    this.preamp = preamp;
    this.masterGain = masterGain;
    this.filters = filters;
    this.isPlaying = true;
  }

  update(bands: EqBand[], preampDb: number, bypass: boolean): void {
    if (!this.isPlaying || !this.ctx || !this.preamp) return;
    if (this.filters.length !== bands.length) {
      this.start(bands, preampDb, bypass);
      return;
    }
    const now = this.ctx.currentTime;
    const targetPreamp = bypass ? 1 : Math.pow(10, preampDb / 20);
    this.preamp.gain.setTargetAtTime(targetPreamp, now, 0.02);

    bands.forEach((b, idx) => {
      const f = this.filters[idx];
      if (!f) return;
      f.type = b.type;
      f.frequency.setTargetAtTime(Math.max(20, Math.min(20000, b.freq)), now, 0.02);
      f.Q.setTargetAtTime(Math.max(0.1, Math.min(12, b.q)), now, 0.02);
      const effectiveGain = b.enabled && !bypass ? b.gain : 0;
      f.gain.setTargetAtTime(effectiveGain, now, 0.02);
    });
  }

  stop(): void {
    if (this.source) {
      try {
        this.source.stop();
        this.source.disconnect();
      } catch {
        // already stopped
      }
      this.source = null;
    }
    this.filters.forEach((f) => f.disconnect());
    this.filters = [];
    this.preamp?.disconnect();
    this.masterGain?.disconnect();
    this.preamp = null;
    this.masterGain = null;
    this.isPlaying = false;
  }
}

export const audioPreview = new AudioPreviewEngine();
