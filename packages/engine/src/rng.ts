/**
 * Deterministic PRNG (mulberry32). State is a single uint32, which keeps
 * snapshots small and replay exact across runtimes. This is not a
 * cryptographic generator and must never be used for secrets.
 */
export interface RngState {
  seed: number;
  state: number;
}

export class Rng {
  /**
   * Wraps the given state object by reference: advancing the RNG mutates it.
   * The kernel passes `world.rng` directly so the world snapshot stays in sync.
   */
  constructor(private readonly data: RngState) {}

  static fromSeed(seed: number): Rng {
    const normalized = seed >>> 0;
    return new Rng({ seed: normalized, state: normalized });
  }

  static fromState(state: RngState): Rng {
    return new Rng({ seed: state.seed >>> 0, state: state.state >>> 0 });
  }

  /** Live reference — do not mutate from outside the kernel. */
  get state(): RngState {
    return this.data;
  }

  snapshot(): RngState {
    return { seed: this.data.seed, state: this.data.state };
  }

  nextUint32(): number {
    this.data.state = (this.data.state + 0x6d2b79f5) >>> 0;
    let t = this.data.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  }

  /** Uniform float in [0, 1). */
  nextFloat(): number {
    return this.nextUint32() / 0x1_0000_0000;
  }

  /** Uniform integer in [minInclusive, maxExclusive). */
  int(minInclusive: number, maxExclusive: number): number {
    if (!Number.isInteger(minInclusive) || !Number.isInteger(maxExclusive)) {
      throw new RangeError("rng.int bounds must be integers");
    }
    if (maxExclusive <= minInclusive) {
      throw new RangeError("rng.int requires maxExclusive > minInclusive");
    }
    return minInclusive + Math.floor(this.nextFloat() * (maxExclusive - minInclusive));
  }

  /** True with the given probability (0..1). */
  chance(probability: number): boolean {
    return this.nextFloat() < probability;
  }

  pick<T>(items: readonly T[]): T {
    if (items.length === 0) {
      throw new RangeError("rng.pick requires a non-empty array");
    }
    return items[this.int(0, items.length)] as T;
  }

  clone(): Rng {
    return Rng.fromState(this.snapshot());
  }
}
