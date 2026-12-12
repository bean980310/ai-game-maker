import type { VnView } from "@aigm/kit-vn";
// Pixi v8 uses eval-based shader/uniform sync by default. This entry point
// installs the eval-free polyfills and must be imported before using Pixi.
import "pixi.js/unsafe-eval";
import { Application, Assets, Container, Graphics, Sprite, Text, Texture } from "pixi.js";

const LOGICAL_WIDTH = 1280;
const LOGICAL_HEIGHT = 720;

const SANS = '"Pretendard", "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
const MONO = '"SF Mono", "JetBrains Mono", ui-monospace, monospace';

const COLORS = {
  bg: 0x0a0d12,
  panel: 0x0b1118,
  panelLine: 0x273445,
  accent: 0x7cf5c4,
  text: 0xe8eef7,
  dim: 0x8b9bb0,
  faint: 0x5c6b7f,
  danger: 0xff7b7b,
};

export interface VnStageCallbacks {
  onAdvance?: () => void;
  onChoice?: (targetId: string) => void;
}

function hexToNumber(color: string): number {
  const parsed = Number.parseInt(color.replace("#", ""), 16);
  return Number.isNaN(parsed) ? 0x101820 : parsed;
}

/**
 * Placeholder-first VN renderer.
 *
 * S2 draws characters as colored cards and the background as a solid color so
 * narrative flow can be validated before any generated art exists. Generated
 * images plug into the same view model in S4.
 */
export class VnStage {
  private view: VnView | null = null;
  private destroyed = false;
  private textSpeed = 0;
  private typewriter: (() => void) | null = null;
  private readonly textures = new Map<string, Texture>();
  private readonly resizeObserver: ResizeObserver;

  private constructor(
    private readonly app: Application,
    private readonly host: HTMLElement,
    private readonly canvas: HTMLCanvasElement,
    private readonly root: Container,
    private readonly callbacks: VnStageCallbacks,
  ) {
    this.resizeObserver = new ResizeObserver(() => this.fit());
    this.resizeObserver.observe(this.host);
    this.fit();
  }

  static async create(host: HTMLElement, callbacks: VnStageCallbacks = {}): Promise<VnStage> {
    const canvas = document.createElement("canvas");
    canvas.className = "vn-canvas";
    canvas.style.display = "block";
    canvas.style.width = "100%";

    const app = new Application();
    await app.init({
      canvas,
      width: LOGICAL_WIDTH,
      height: LOGICAL_HEIGHT,
      background: COLORS.bg,
      antialias: true,
      autoDensity: true,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
    });

    const root = new Container();
    app.stage.addChild(root);
    host.appendChild(canvas);

    return new VnStage(app, host, canvas, root, callbacks);
  }

  /** Loads generated image assets keyed by asset id (data URLs work). */
  async setImages(images: Record<string, string>): Promise<void> {
    if (this.destroyed) return;
    await Promise.all(
      Object.entries(images).map(async ([assetId, url]) => {
        if (this.textures.has(assetId)) return;
        try {
          const texture = await Assets.load<Texture>(url);
          if (!this.destroyed) this.textures.set(assetId, texture);
        } catch {
          // Missing asset: the placeholder color/label remains.
        }
      }),
    );
    if (!this.destroyed && this.view) this.render(this.view);
  }

  /** Typewriter speed in characters per second; 0 renders instantly. */
  setTextSpeed(speed: number): void {
    const next = Number.isFinite(speed) ? Math.max(0, Math.min(200, speed)) : 0;
    if (next === this.textSpeed) return;
    this.textSpeed = next;
    if (this.view) this.render(this.view);
  }

  render(view: VnView): void {
    if (this.destroyed) return;
    this.view = view;
    if (this.typewriter) {
      this.app.ticker.remove(this.typewriter);
      this.typewriter = null;
    }

    for (const child of this.root.removeChildren()) {
      child.destroy({ children: true });
    }

    this.root.addChild(this.drawBackdrop(view));
    this.root.addChild(this.drawSprites(view));

    if (view.status !== "line") {
      this.root.addChild(
        new Graphics()
          .rect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT)
          .fill({ color: 0x000000, alpha: 0.42 }),
      );
    }

    if (view.status === "line" || view.status === "choice") {
      this.root.addChild(this.drawDialogue(view));
    }
    if (view.status === "choice") {
      this.root.addChild(this.drawChoices(view));
    }
    if (view.status === "ended" || view.status === "idle") {
      this.root.addChild(this.drawStatus(view));
    }
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.resizeObserver.disconnect();
    for (const texture of this.textures.values()) {
      texture.destroy(true);
    }
    this.textures.clear();
    this.app.destroy(true, { children: true });
    this.canvas.remove();
  }

  private fit(): void {
    if (this.destroyed) return;
    const width = Math.max(320, Math.round(this.host.clientWidth || LOGICAL_WIDTH));
    const height = Math.round((width * LOGICAL_HEIGHT) / LOGICAL_WIDTH);
    this.app.renderer.resize(width, height);
    this.root.scale.set(width / LOGICAL_WIDTH);
    this.canvas.style.width = "100%";
    this.canvas.style.height = "auto";
  }

  private drawBackdrop(view: VnView): Container {
    const layer = new Container();
    const color = hexToNumber(view.background?.color ?? "#101820");

    const backgroundTexture = view.background?.imageAssetId
      ? this.textures.get(view.background.imageAssetId)
      : undefined;
    if (backgroundTexture) {
      const sprite = new Sprite(backgroundTexture);
      sprite.width = LOGICAL_WIDTH;
      sprite.height = LOGICAL_HEIGHT;
      layer.addChild(sprite);
      layer.addChild(
        new Graphics()
          .rect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT)
          .fill({ color: 0x000000, alpha: 0.28 }),
      );
    } else {
      layer.addChild(new Graphics().rect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT).fill({ color }));
    }
    layer.addChild(
      new Graphics().rect(0, 0, LOGICAL_WIDTH, 320).fill({ color: 0xffffff, alpha: 0.035 }),
    );
    for (let index = 0; index < 3; index += 1) {
      layer.addChild(
        new Graphics()
          .rect(0, 480 + index * 80, LOGICAL_WIDTH, 80)
          .fill({ color: 0x000000, alpha: 0.07 * (index + 1) }),
      );
    }

    if (view.background) {
      const label = new Text({
        text: view.background.label,
        style: { fontFamily: MONO, fontSize: 13, fill: COLORS.faint },
      });
      label.position.set(36, 28);
      label.alpha = 0.75;
      layer.addChild(label);
    }

    // Full-stage click target for advancing. Buttons are added later on top.
    const hit = new Graphics()
      .rect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT)
      .fill({ color: 0x000000, alpha: 0 });
    hit.eventMode = "static";
    hit.cursor = "pointer";
    hit.on("pointertap", () => {
      if (this.view?.status === "line") {
        this.callbacks.onAdvance?.();
      }
    });
    layer.addChild(hit);

    return layer;
  }

  private drawSprites(view: VnView): Container {
    const layer = new Container();
    const count = view.sprites.length;
    const cardWidth = 240;
    const cardHeight = 380;
    const top = 104;

    view.sprites.forEach((sprite, index) => {
      const x = LOGICAL_WIDTH / 2 + (index - (count - 1) / 2) * 300;
      const color = hexToNumber(sprite.color);
      const card = new Container();

      card.addChild(
        new Graphics()
          .roundRect(-cardWidth / 2, 0, cardWidth, cardHeight, 20)
          .fill({ color, alpha: sprite.speaking ? 0.26 : 0.1 })
          .stroke({
            width: sprite.speaking ? 3 : 1,
            color,
            alpha: sprite.speaking ? 0.9 : 0.32,
          }),
      );
      const portrait = sprite.imageAssetId ? this.textures.get(sprite.imageAssetId) : undefined;
      if (portrait) {
        const image = new Sprite(portrait);
        image.width = cardWidth - 24;
        image.height = (cardWidth - 24) * (9 / 16);
        image.position.set(-(cardWidth - 24) / 2, 18);
        card.addChild(image);
      } else {
        card.addChild(
          new Graphics()
            .circle(0, cardHeight * 0.38, 82)
            .fill({ color, alpha: sprite.speaking ? 0.32 : 0.16 }),
        );

        const initial = new Text({
          text: sprite.name.slice(0, 1),
          style: { fontFamily: SANS, fontSize: 92, fontWeight: "700", fill: COLORS.text },
        });
        initial.anchor.set(0.5);
        initial.position.set(0, cardHeight * 0.38);
        initial.alpha = sprite.speaking ? 0.95 : 0.45;
        card.addChild(initial);
      }

      const name = new Text({
        text: sprite.name,
        style: { fontFamily: SANS, fontSize: 22, fontWeight: "600", fill: COLORS.text },
      });
      name.anchor.set(0.5);
      name.position.set(0, cardHeight - 72);
      card.addChild(name);

      const expression = new Text({
        text: sprite.expression,
        style: { fontFamily: MONO, fontSize: 12, fill: COLORS.faint },
      });
      expression.anchor.set(0.5);
      expression.position.set(0, cardHeight - 42);
      card.addChild(expression);

      card.position.set(x, top);
      card.alpha = sprite.speaking ? 1 : 0.62;
      layer.addChild(card);
    });

    return layer;
  }

  private drawDialogue(view: VnView): Container {
    const layer = new Container();
    layer.addChild(
      new Graphics()
        .roundRect(72, 512, 1136, 168, 20)
        .fill({ color: COLORS.panel, alpha: 0.94 })
        .stroke({ width: 1, color: COLORS.panelLine }),
    );

    if (view.speaker) {
      const chipWidth = Math.max(120, view.speaker.name.length * 20 + 52);
      layer.addChild(
        new Graphics()
          .roundRect(96, 484, chipWidth, 40, 12)
          .fill({ color: COLORS.accent, alpha: 0.14 })
          .stroke({ width: 1, color: COLORS.accent, alpha: 0.45 }),
      );
      const name = new Text({
        text: view.speaker.name,
        style: { fontFamily: SANS, fontSize: 16, fontWeight: "600", fill: COLORS.accent },
      });
      name.anchor.set(0.5);
      name.position.set(96 + chipWidth / 2, 504);
      layer.addChild(name);
    }

    const body = view.status === "choice" ? (view.prompt ?? "") : (view.text ?? "");
    const text = new Text({
      text: body,
      style: {
        fontFamily: SANS,
        fontSize: 25,
        fill: COLORS.text,
        lineHeight: 38,
        wordWrap: true,
        wordWrapWidth: 1040,
      },
    });
    text.position.set(104, 550);
    layer.addChild(text);

    if (view.status === "line" && this.textSpeed > 0 && body.length > 0) {
      text.text = "";
      let shown = 0;
      const ticker = () => {
        if (this.destroyed) return;
        shown += this.textSpeed * (this.app.ticker.deltaMS / 1000);
        const count = Math.floor(shown);
        if (count >= body.length) {
          text.text = body;
          this.app.ticker.remove(ticker);
          if (this.typewriter === ticker) this.typewriter = null;
        } else {
          text.text = body.slice(0, count);
        }
      };
      this.typewriter = ticker;
      this.app.ticker.add(ticker);
    }

    if (view.status === "line") {
      const hint = new Text({
        text: "다음 ▸  Space",
        style: { fontFamily: MONO, fontSize: 12, fill: COLORS.faint },
      });
      hint.anchor.set(1, 1);
      hint.position.set(1176, 658);
      layer.addChild(hint);
    }

    return layer;
  }

  private drawChoices(view: VnView): Container {
    const layer = new Container();
    const width = 540;
    const height = 62;
    const centerX = LOGICAL_WIDTH / 2;

    view.choices.forEach((choice, index) => {
      const y = 300 + index * 78;
      const button = new Graphics()
        .roundRect(centerX - width / 2, y, width, height, 14)
        .fill({ color: 0x101a24, alpha: 0.96 })
        .stroke({ width: 1.5, color: COLORS.accent, alpha: 0.5 });
      button.eventMode = "static";
      button.cursor = "pointer";
      button.on("pointertap", () => this.callbacks.onChoice?.(choice.targetId));
      button.on("pointerover", () => {
        button.alpha = 0.82;
      });
      button.on("pointerout", () => {
        button.alpha = 1;
      });
      layer.addChild(button);

      const label = new Text({
        text: `${index + 1}. ${choice.label}`,
        style: { fontFamily: SANS, fontSize: 20, fill: COLORS.text },
      });
      label.anchor.set(0.5);
      label.position.set(centerX, y + height / 2);
      layer.addChild(label);
    });

    return layer;
  }

  private drawStatus(view: VnView): Container {
    const layer = new Container();
    const ended = view.status === "ended";
    const title = new Text({
      text: view.error ? "ERROR" : ended ? "END" : "READY",
      style: {
        fontFamily: SANS,
        fontSize: 72,
        fontWeight: "700",
        fill: view.error ? COLORS.danger : COLORS.accent,
      },
    });
    title.anchor.set(0.5);
    title.position.set(LOGICAL_WIDTH / 2, 300);
    layer.addChild(title);

    const subtitle = new Text({
      text: view.error ?? (ended ? "다시 시작 버튼으로 처음부터" : "시작 대기 중"),
      style: {
        fontFamily: SANS,
        fontSize: 18,
        fill: ended ? COLORS.dim : COLORS.faint,
        wordWrap: true,
        wordWrapWidth: 900,
        align: "center",
      },
    });
    subtitle.anchor.set(0.5);
    subtitle.position.set(LOGICAL_WIDTH / 2, 372);
    layer.addChild(subtitle);

    return layer;
  }
}
