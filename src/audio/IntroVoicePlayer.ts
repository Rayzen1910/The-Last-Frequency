import type { AudioCategory, AudioManager } from './AudioManager';

export type IntroVoiceClipId = 'intro' | 'cry' | 'wakeup';

interface IntroVoiceClipSpec {
  readonly url: string;
  readonly category: AudioCategory | 'master';
  readonly gain: number;
  readonly muffledReverb: boolean;
}

const INTRO_VOICE_CLIPS: Readonly<Record<IntroVoiceClipId, IntroVoiceClipSpec>> = {
  intro: {
    url: '/audio/intro_protagonist_id.wav',
    category: 'master',
    gain: 0.92,
    muffledReverb: false,
  },
  cry: {
    url: '/audio/cry_for_help_id.wav',
    category: 'environment',
    gain: 0.85,
    muffledReverb: true,
  },
  wakeup: {
    url: '/audio/wakeup_id.wav',
    category: 'master',
    gain: 0.92,
    muffledReverb: false,
  },
};

export interface IntroVoicePlayOptions {
  /** Stereo pan from -1 (left) to +1 (right) for directional lure audio. */
  readonly pan?: number;
}

interface ActiveVoiceEntry {
  readonly id: IntroVoiceClipId;
  readonly source: AudioBufferSourceNode;
  readonly cleanup: () => void;
}

/**
 * Loads and plays the cold-open Indonesian voiceover WAV clips through Web Audio.
 * Supports gentle muffled low-pass + algorithmic reverb for the distant cry for help,
 * clean autoplay unlock fallback on user gesture, immediate stop on skip, and silent
 * failure when audio files cannot be loaded (e.g. headless tests).
 */
export class IntroVoicePlayer {
  private readonly audio: AudioManager;
  private readonly bufferCache = new Map<IntroVoiceClipId, AudioBuffer>();
  private readonly inflightLoads = new Map<IntroVoiceClipId, Promise<AudioBuffer | null>>();
  private readonly activeVoices = new Set<ActiveVoiceEntry>();
  private reverbImpulse: AudioBuffer | null = null;
  private pendingClip: IntroVoiceClipId | null = null;
  private pendingOptions: IntroVoicePlayOptions | undefined;
  private generation = 0;
  private cryIntensityScale = 1;

  constructor(audio: AudioManager) {
    this.audio = audio;
  }

  /** Optional subtle gain multiplier from Accessibility horrorIntensity setting (clamped). */
  setHorrorIntensityScale(scale: number): void {
    if (!Number.isFinite(scale)) return;
    this.cryIntensityScale = Math.max(0.55, Math.min(1.15, scale));
  }

  preload(): void {
    for (const id of Object.keys(INTRO_VOICE_CLIPS) as IntroVoiceClipId[]) {
      void this.loadBuffer(id);
    }
  }

  play(id: IntroVoiceClipId, options?: IntroVoicePlayOptions): void {
    const token = this.generation;
    this.pendingClip = id;
    this.pendingOptions = options;
    const context = this.audio.getContext();
    if (!context || context.state !== 'running') {
      // Pre-fetch buffer silently while waiting for user gesture / unlock.
      void this.loadBuffer(id);
      return;
    }
    void this.startClip(id, token, options);
  }

  /** Call from a user click/keydown gesture when autoplay blocked initial playback. */
  handleUserGesture(): void {
    const pending = this.pendingClip;
    const options = this.pendingOptions;
    if (!pending) return;
    const token = this.generation;
    void this.audio.unlock().then(() => {
      if (this.generation !== token) return;
      if (this.pendingClip !== pending) return;
      const context = this.audio.getContext();
      if (!context || context.state !== 'running') return;
      void this.startClip(pending, token, options);
    }).catch(() => {
      // Silently ignore autoplay unlock errors.
    });
  }

  /** Subtle filtered dirt-scrape / heavy breath burst for the drag-to-house beat. */
  playDragScrape(duration = 0.42, gain = 0.08): void {
    const routing = this.audio.getVoiceRouting('environment');
    if (!routing || routing.context.state !== 'running') return;
    const { context, destination } = routing;
    const sampleCount = Math.max(1, Math.floor(context.sampleRate * Math.max(0.08, Math.min(duration, 1.2))));
    const buffer = context.createBuffer(1, sampleCount, context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i += 1) {
      const env = Math.sin((i / sampleCount) * Math.PI);
      data[i] = (Math.random() * 2 - 1) * env;
    }
    const source = context.createBufferSource();
    source.buffer = buffer;

    const filter = context.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(340, context.currentTime);
    filter.frequency.linearRampToValueAtTime(190, context.currentTime + duration);
    filter.Q.value = 1.4;

    const envGain = context.createGain();
    const safeGain = Math.max(0.0001, Math.min(0.18, gain * this.cryIntensityScale));
    const now = context.currentTime;
    envGain.gain.setValueAtTime(0.0001, now);
    envGain.gain.linearRampToValueAtTime(safeGain, now + 0.04);
    envGain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    source.connect(filter).connect(envGain).connect(destination);
    source.onended = () => {
      try {
        source.disconnect();
        filter.disconnect();
        envGain.disconnect();
      } catch {
        // Ignore already disconnected nodes.
      }
    };
    try {
      source.start(now);
    } catch {
      // Ignore audio scheduling errors in headless environments.
    }
  }

  stopClip(id: IntroVoiceClipId): void {
    if (this.pendingClip === id) {
      this.pendingClip = null;
    }
    for (const entry of Array.from(this.activeVoices)) {
      if (entry.id !== id) continue;
      this.stopEntry(entry);
    }
  }

  stopAll(): void {
    this.generation += 1;
    this.pendingClip = null;
    for (const entry of Array.from(this.activeVoices)) {
      this.stopEntry(entry);
    }
  }

  private stopEntry(entry: ActiveVoiceEntry): void {
    this.activeVoices.delete(entry);
    try {
      entry.source.onended = null;
      entry.source.stop();
    } catch {
      // Source may have already stopped.
    }
    entry.cleanup();
  }

  private async loadBuffer(id: IntroVoiceClipId): Promise<AudioBuffer | null> {
    const cached = this.bufferCache.get(id);
    if (cached) return cached;
    const existing = this.inflightLoads.get(id);
    if (existing) return existing;

    const context = this.audio.getContext();
    if (!context) return null;

    const spec = INTRO_VOICE_CLIPS[id];
    const promise = (async (): Promise<AudioBuffer | null> => {
      try {
        const response = await fetch(spec.url);
        if (!response.ok) return null;
        const arrayBuffer = await response.arrayBuffer();
        const decoded = await context.decodeAudioData(arrayBuffer.slice(0));
        this.bufferCache.set(id, decoded);
        return decoded;
      } catch {
        // Silent fallback in offline/headless environments.
        return null;
      } finally {
        this.inflightLoads.delete(id);
      }
    })();

    this.inflightLoads.set(id, promise);
    return promise;
  }

  private async startClip(id: IntroVoiceClipId, token: number, options?: IntroVoicePlayOptions): Promise<void> {
    const buffer = await this.loadBuffer(id);
    if (!buffer) return;
    if (this.generation !== token) return;
    if (this.pendingClip !== id) return;

    const spec = INTRO_VOICE_CLIPS[id];
    const routing = this.audio.getVoiceRouting(spec.category);
    if (!routing || routing.context.state !== 'running') return;

    // Prevent overlapping duplicate playback of the same clip.
    this.stopClip(id);

    const { context, destination } = routing;
    const source = context.createBufferSource();
    source.buffer = buffer;

    const nodesToDisconnect: AudioNode[] = [source];
    const masterEnv = context.createGain();
    const targetGain = spec.muffledReverb ? spec.gain * this.cryIntensityScale : spec.gain;
    const now = context.currentTime;
    masterEnv.gain.setValueAtTime(0.0001, now);
    masterEnv.gain.linearRampToValueAtTime(Math.max(0.0001, Math.min(1, targetGain)), now + 0.04);
    nodesToDisconnect.push(masterEnv);

    if (spec.muffledReverb) {
      // Gentle muffled directional forest filter + subtle canopy reverb tail.
      const lowpass = context.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.value = 920;
      lowpass.Q.value = 0.9;

      const dryGain = context.createGain();
      dryGain.gain.value = 0.68;

      const wetGain = context.createGain();
      wetGain.gain.value = 0.44;

      const convolver = context.createConvolver();
      convolver.buffer = this.getOrCreateReverbImpulse(context);

      source.connect(lowpass);
      lowpass.connect(dryGain).connect(masterEnv);
      lowpass.connect(convolver).connect(wetGain).connect(masterEnv);

      if (typeof context.createStereoPanner === 'function' && options?.pan !== undefined) {
        const panner = context.createStereoPanner();
        panner.pan.value = Math.max(-1, Math.min(1, options.pan));
        masterEnv.connect(panner).connect(destination);
        nodesToDisconnect.push(panner);
      } else {
        masterEnv.connect(destination);
      }
      nodesToDisconnect.push(lowpass, dryGain, wetGain, convolver);
    } else {
      source.connect(masterEnv).connect(destination);
    }

    const cleanup = () => {
      for (const node of nodesToDisconnect) {
        try {
          node.disconnect();
        } catch {
          // Ignore already disconnected nodes.
        }
      }
    };

    const entry: ActiveVoiceEntry = { id, source, cleanup };
    this.activeVoices.add(entry);
    this.pendingClip = null;

    source.onended = () => {
      this.activeVoices.delete(entry);
      cleanup();
    };

    try {
      source.start(0);
    } catch {
      this.activeVoices.delete(entry);
      cleanup();
    }
  }

  private getOrCreateReverbImpulse(context: AudioContext): AudioBuffer {
    if (this.reverbImpulse && this.reverbImpulse.sampleRate === context.sampleRate) {
      return this.reverbImpulse;
    }
    const durationSec = 1.9;
    const length = Math.max(1, Math.floor(context.sampleRate * durationSec));
    const impulse = context.createBuffer(2, length, context.sampleRate);
    for (let ch = 0; ch < 2; ch += 1) {
      const data = impulse.getChannelData(ch);
      for (let i = 0; i < length; i += 1) {
        const decay = Math.pow(1 - i / length, 2.4);
        data[i] = (Math.random() * 2 - 1) * decay;
      }
    }
    this.reverbImpulse = impulse;
    return impulse;
  }
}
