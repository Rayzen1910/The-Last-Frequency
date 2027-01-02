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

  play(id: IntroVoiceClipId): void {
    const token = this.generation;
    this.pendingClip = id;
    const context = this.audio.getContext();
    if (!context || context.state !== 'running') {
      // Pre-fetch buffer silently while waiting for user gesture / unlock.
      void this.loadBuffer(id);
      return;
    }
    void this.startClip(id, token);
  }

  /** Call from a user click/keydown gesture when autoplay blocked initial playback. */
  handleUserGesture(): void {
    const pending = this.pendingClip;
    if (!pending) return;
    const token = this.generation;
    void this.audio.unlock().then(() => {
      if (this.generation !== token) return;
      if (this.pendingClip !== pending) return;
      const context = this.audio.getContext();
      if (!context || context.state !== 'running') return;
      void this.startClip(pending, token);
    }).catch(() => {
      // Silently ignore autoplay unlock errors.
    });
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

  private async startClip(id: IntroVoiceClipId, token: number): Promise<void> {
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
      // Gentle muffled interior filter + subtle hallway reverb tail.
      const lowpass = context.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.value = 1050;
      lowpass.Q.value = 0.85;

      const dryGain = context.createGain();
      dryGain.gain.value = 0.72;

      const wetGain = context.createGain();
      wetGain.gain.value = 0.42;

      const convolver = context.createConvolver();
      convolver.buffer = this.getOrCreateReverbImpulse(context);

      source.connect(lowpass);
      lowpass.connect(dryGain).connect(masterEnv);
      lowpass.connect(convolver).connect(wetGain).connect(masterEnv);
      masterEnv.connect(destination);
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
