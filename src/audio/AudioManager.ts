export type AudioCategory = 'music' | 'ambient' | 'environment' | 'player' | 'creature' | 'radio' | 'ui';

const CATEGORIES: readonly AudioCategory[] = [
  'music', 'ambient', 'environment', 'player', 'creature', 'radio', 'ui',
];

export class AudioManager {
  private context: AudioContext | null = null;
  private readonly gains = new Map<AudioCategory, GainNode>();
  private readonly volumeLevels = new Map<AudioCategory, number>();
  private masterGain: GainNode | null = null;
  masterVolume = 0.75;

  async unlock(): Promise<void> {
    if (!this.context) {
      this.context = new AudioContext();
      this.masterGain = this.context.createGain();
      this.masterGain.gain.value = this.masterVolume;
      this.masterGain.connect(this.context.destination);
      for (const category of CATEGORIES) {
        const gain = this.context.createGain();
        const volume = this.volumeLevels.get(category) ?? (category === 'music' ? 0.35 : 0.8);
        gain.gain.value = volume;
        this.volumeLevels.set(category, volume);
        gain.connect(this.masterGain);
        this.gains.set(category, gain);
      }
    }
    if (this.context.state === 'suspended') await this.context.resume();
  }

  setVolume(category: AudioCategory | 'master', value: number): void {
    if (!Number.isFinite(value)) throw new RangeError('Audio volume must be finite.');
    const clamped = Math.max(0, Math.min(1, value));
    if (category === 'master') {
      this.masterVolume = clamped;
      if (this.masterGain && this.context) this.masterGain.gain.setTargetAtTime(clamped, this.context.currentTime, 0.02);
      return;
    }
    this.volumeLevels.set(category, clamped);
    const gain = this.gains.get(category);
    if (gain && this.context) gain.gain.setTargetAtTime(clamped, this.context.currentTime, 0.02);
  }

  setListenerPosition(position: { readonly x: number; readonly y: number; readonly z: number }): void {
    const listener = this.context?.listener;
    if (!listener) return;
    if (listener.positionX) {
      listener.positionX.value = position.x;
      listener.positionY.value = position.y;
      listener.positionZ.value = position.z;
    } else {
      listener.setPosition(position.x, position.y, position.z);
    }
  }

  setListenerOrientation(
    forward: { readonly x: number; readonly y: number; readonly z: number },
    up: { readonly x: number; readonly y: number; readonly z: number },
  ): void {
    const listener = this.context?.listener;
    if (!listener) return;
    if (listener.forwardX) {
      listener.forwardX.value = forward.x;
      listener.forwardY.value = forward.y;
      listener.forwardZ.value = forward.z;
      listener.upX.value = up.x;
      listener.upY.value = up.y;
      listener.upZ.value = up.z;
    } else {
      listener.setOrientation(forward.x, forward.y, forward.z, up.x, up.y, up.z);
    }
  }

  playTone(
    frequency: number,
    category: AudioCategory,
    duration = 0.12,
    volume = 0.06,
    position?: { readonly x: number; readonly y: number; readonly z: number },
  ): void {
    if (!this.context || this.context.state !== 'running') return;
    if (!Number.isFinite(frequency) || frequency <= 0 || !Number.isFinite(duration) || duration <= 0) {
      throw new RangeError('Tone frequency and duration must be positive finite values.');
    }
    const oscillator = this.context.createOscillator();
    const envelope = this.context.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.value = frequency;
    envelope.gain.setValueAtTime(Math.max(0, Math.min(0.25, volume)), this.context.currentTime);
    envelope.gain.exponentialRampToValueAtTime(0.0001, this.context.currentTime + duration);
    oscillator.connect(envelope);
    if (position) {
      const panner = this.context.createPanner();
      panner.distanceModel = 'inverse';
      panner.refDistance = 1;
      panner.maxDistance = 40;
      panner.rolloffFactor = 1.2;
      panner.setPosition(position.x, position.y, position.z);
      envelope.connect(panner).connect(this.gains.get(category) ?? this.context.destination);
    } else {
      envelope.connect(this.gains.get(category) ?? this.context.destination);
    }
    oscillator.start();
    oscillator.stop(this.context.currentTime + duration);
    oscillator.onended = () => {
      oscillator.disconnect();
      envelope.disconnect();
    };
  }

  playRadioStatic(intensity: number, duration = 0.35): void {
    if (!this.context || this.context.state !== 'running') return;
    const frameCount = Math.max(1, Math.floor(this.context.sampleRate * duration));
    const buffer = this.context.createBuffer(1, frameCount, this.context.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < frameCount; i += 1) samples[i] = Math.random() * 2 - 1;
    const source = this.context.createBufferSource();
    const filter = this.context.createBiquadFilter();
    const gain = this.context.createGain();
    filter.type = 'bandpass';
    filter.frequency.value = 1800;
    filter.Q.value = 0.55;
    gain.gain.value = Math.max(0, Math.min(0.2, intensity * 0.1));
    source.buffer = buffer;
    source.connect(filter).connect(gain).connect(this.gains.get('radio') ?? this.context.destination);
    source.start();
    source.stop(this.context.currentTime + duration);
    source.onended = () => {
      source.disconnect();
      filter.disconnect();
      gain.disconnect();
    };
  }

  getVoiceRouting(category: AudioCategory | 'master'): { context: AudioContext; destination: AudioNode } | null {
    if (!this.context) return null;
    if (category === 'master') {
      return { context: this.context, destination: this.masterGain ?? this.context.destination };
    }
    return {
      context: this.context,
      destination: this.gains.get(category) ?? this.masterGain ?? this.context.destination,
    };
  }

  getContext(): AudioContext | null {
    return this.context;
  }

  async dispose(): Promise<void> {
    if (!this.context) return;
    const context = this.context;
    this.context = null;
    this.gains.clear();
    this.masterGain = null;
    await context.close();
  }
}
