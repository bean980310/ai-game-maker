export interface AudioVolumes {
  master: number;
  bgm: number;
  voice: number;
}

const DEFAULT_VOLUMES: AudioVolumes = { master: 0.8, bgm: 0.5, voice: 1 };

function clamp(value: number): number {
  return Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
}

/**
 * Small WebAudio-backed mixer for BGM loops and line voices. Assets are data
 * URLs, so the same class works in the studio preview and the exported player.
 */
export class VnAudio {
  private volumes: AudioVolumes = { ...DEFAULT_VOLUMES };
  private bgm: HTMLAudioElement | null = null;
  private voice: HTMLAudioElement | null = null;
  private bgmId: string | null = null;
  private voiceId: string | null = null;

  constructor(volumes?: Partial<AudioVolumes>) {
    this.setVolumes(volumes);
  }

  setVolumes(volumes?: Partial<AudioVolumes>): void {
    this.volumes = {
      master: clamp(volumes?.master ?? this.volumes.master),
      bgm: clamp(volumes?.bgm ?? this.volumes.bgm),
      voice: clamp(volumes?.voice ?? this.volumes.voice),
    };
    if (this.bgm) this.bgm.volume = this.volumes.master * this.volumes.bgm;
    if (this.voice) this.voice.volume = this.volumes.master * this.volumes.voice;
  }

  playBgm(id: string | null, url: string | undefined): void {
    if (id === this.bgmId && this.bgm) return;
    this.bgmId = id;
    this.bgm?.pause();
    this.bgm = null;
    if (!id || !url) return;

    const audio = new Audio(url);
    audio.loop = true;
    audio.volume = this.volumes.master * this.volumes.bgm;
    this.bgm = audio;
    void audio.play().catch(() => {
      // Autoplay policies can block until the user interacts.
    });
  }

  playVoice(id: string | null, url: string | undefined): void {
    if (id === this.voiceId && this.voice) return;
    this.voiceId = id;
    this.voice?.pause();
    this.voice = null;
    if (!id || !url) return;

    const audio = new Audio(url);
    audio.volume = this.volumes.master * this.volumes.voice;
    this.voice = audio;
    void audio.play().catch(() => {
      // Autoplay policies can block the first line.
    });
  }

  stop(): void {
    this.bgm?.pause();
    this.voice?.pause();
    this.bgm = null;
    this.voice = null;
    this.bgmId = null;
    this.voiceId = null;
  }

  dispose(): void {
    this.stop();
  }
}
