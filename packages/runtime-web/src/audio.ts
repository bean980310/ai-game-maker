export interface AudioVolumes {
  master: number;
  bgm: number;
  voice: number;
  sfx: number;
  /** BGM multiplier while voice/SFX is playing (1 = no ducking). */
  duck: number;
}

const DEFAULT_VOLUMES: AudioVolumes = {
  master: 0.8,
  bgm: 0.5,
  voice: 1,
  sfx: 0.8,
  duck: 0.35,
};

function clamp(value: number): number {
  return Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
}

/**
 * Small WebAudio-backed mixer for BGM loops, line voices and one-shot SFX.
 * Assets are data URLs, so the same class works in the studio preview and the
 * exported player.
 */
export class VnAudio {
  private volumes: AudioVolumes = { ...DEFAULT_VOLUMES };
  private bgm: HTMLAudioElement | null = null;
  private voice: HTMLAudioElement | null = null;
  private sfx: HTMLAudioElement | null = null;
  private bgmId: string | null = null;
  private voiceId: string | null = null;
  private sfxKey: string | null = null;
  private voiceEndedHandler: (() => void) | null = null;
  private readonly duckSources = new Set<string>();

  constructor(volumes?: Partial<AudioVolumes>) {
    this.setVolumes(volumes);
  }

  /** Called when the current voice clip finishes (used by auto-advance). */
  setVoiceEndedHandler(handler?: () => void): void {
    this.voiceEndedHandler = handler ?? null;
  }

  setVolumes(volumes?: Partial<AudioVolumes>): void {
    this.volumes = {
      master: clamp(volumes?.master ?? this.volumes.master),
      bgm: clamp(volumes?.bgm ?? this.volumes.bgm),
      voice: clamp(volumes?.voice ?? this.volumes.voice),
      sfx: clamp(volumes?.sfx ?? this.volumes.sfx),
      duck: clamp(volumes?.duck ?? this.volumes.duck),
    };
    this.updateBgmVolume();
    if (this.voice) this.voice.volume = this.volumes.master * this.volumes.voice;
    if (this.sfx) this.sfx.volume = this.volumes.master * this.volumes.sfx;
  }

  private duck(source: string): void {
    this.duckSources.add(source);
    this.updateBgmVolume();
  }

  private unduck(source: string): void {
    this.duckSources.delete(source);
    this.updateBgmVolume();
  }

  private updateBgmVolume(): void {
    if (!this.bgm) return;
    const duck = this.duckSources.size > 0 ? this.volumes.duck : 1;
    this.bgm.volume = this.volumes.master * this.volumes.bgm * duck;
  }

  playBgm(id: string | null, url: string | undefined): void {
    if (id === this.bgmId && this.bgm) return;
    this.bgmId = id;
    this.bgm?.pause();
    this.bgm = null;
    if (!id || !url) return;

    const audio = new Audio(url);
    audio.loop = true;
    this.bgm = audio;
    this.updateBgmVolume();
    void audio.play().catch(() => {
      // Autoplay policies can block until the user interacts.
    });
  }

  playVoice(id: string | null, url: string | undefined): void {
    if (id === this.voiceId && this.voice) return;
    this.voiceId = id;
    this.unduck("voice");
    this.voice?.pause();
    this.voice = null;
    if (!id || !url) return;

    const audio = new Audio(url);
    audio.volume = this.volumes.master * this.volumes.voice;
    audio.addEventListener(
      "ended",
      () => {
        if (this.voice === audio) {
          this.unduck("voice");
          this.voiceEndedHandler?.();
        }
      },
      { once: true },
    );
    this.voice = audio;
    this.duck("voice");
    void audio.play().catch(() => {
      // Autoplay policies can block the first line.
    });
  }

  /**
   * Plays a one-shot sound. `trigger` (usually the node id) lets the same SFX
   * replay on consecutive lines while still deduplicating re-renders.
   */
  playSfx(id: string | null, url: string | undefined, trigger?: string): void {
    const key = `${trigger ?? ""}:${id ?? ""}`;
    if (key === this.sfxKey && this.sfx) return;
    this.sfxKey = key;
    this.unduck("sfx");
    this.sfx?.pause();
    this.sfx = null;
    if (!id || !url) return;

    const audio = new Audio(url);
    audio.volume = this.volumes.master * this.volumes.sfx;
    audio.addEventListener(
      "ended",
      () => {
        if (this.sfx === audio) this.unduck("sfx");
      },
      { once: true },
    );
    this.sfx = audio;
    this.duck("sfx");
    void audio.play().catch(() => {
      // Autoplay policies can block until the user interacts.
    });
  }

  stop(): void {
    this.bgm?.pause();
    this.voice?.pause();
    this.sfx?.pause();
    this.bgm = null;
    this.voice = null;
    this.sfx = null;
    this.bgmId = null;
    this.voiceId = null;
    this.sfxKey = null;
    this.duckSources.clear();
  }

  dispose(): void {
    this.stop();
  }
}
