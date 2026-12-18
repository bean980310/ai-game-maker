const FREQUENCIES: Record<string, number> = {
  "👍": 520,
  "👏": 660,
  "😮": 440,
  "🔥": 780,
  "😂": 880,
  "🎉": 740,
  "💪": 380,
  "🙌": 700,
  "✨": 980,
  "🤣": 920,
  "😆": 840,
  "😹": 800,
  "😄": 860,
  "⚔️": 560,
  "🛡️": 360,
  "💥": 300,
  "👊": 480,
};

let context: AudioContext | null = null;

/** Plays a short synthesized blip for a reaction emoji. */
export function playReactionSound(emoji: string, volume = 1): void {
  try {
    const level = Math.min(1, Math.max(0, Number.isFinite(volume) ? volume : 1));
    if (level <= 0) return;
    const AudioCtor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return;
    context ??= new AudioCtor();
    if (context.state === "suspended") void context.resume();

    const now = context.currentTime;
    const base = FREQUENCIES[emoji] ?? 600;
    const peak = 0.08 * level;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(base, now);
    oscillator.frequency.exponentialRampToValueAtTime(base * 1.35, now + 0.12);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(peak, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.2);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(now);
    oscillator.stop(now + 0.22);
  } catch {
    // Audio is optional; ignore autoplay/device errors.
  }
}
