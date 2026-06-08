// Animated browser-tab favicon: the Veytrix "V + equalizer" mark, with the
// three bars gently dancing like an audio waveform.
//
// Browsers freeze SVG/CSS favicons to a static image, so the only way to animate
// a tab icon is to redraw frames on a <canvas> and swap the <link rel="icon">
// href. We keep it SUBTLE (bars easing up and down) because the tab icon renders
// at ~16px — the bold "V" anchors the mark, the bars add a little life.
//
// CPU-friendly: requestAnimationFrame naturally pauses on hidden tabs, and we
// only re-encode the icon ~11×/sec (not every frame). Honours reduced-motion —
// when set, the static favicon.svg (same mark) stays.

const ICON_SIZE = 64; // internal canvas size; browsers downscale to 16/32px
const SWAP_INTERVAL_MS = 90; // re-encode the favicon ~11×/sec

const BLUE = "#3f92ea";
const TEAL = "#1bb3a3";
const RED = "#f15f5b";
const INK = "#0f172a";

// Each bar: x, base height, colour, animation phase. Bottoms all sit on y=48,
// matching public/favicon.svg so the static and animated marks are identical.
const BARS = [
  { x: 4, base: 20, fill: BLUE, phase: 0 },
  { x: 13, base: 32, fill: TEAL, phase: 2.1 },
  { x: 22, base: 24, fill: RED, phase: 4.2 },
];
const BAR_W = 7;
const BAR_BOTTOM = 48;
const BAR_PERIOD_S = 1.4;

function ensureIconLink(): HTMLLinkElement {
  let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!link) {
    link = document.createElement("link");
    link.rel = "icon";
    document.head.appendChild(link);
  }
  link.type = "image/png";
  return link;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawV(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.moveTo(31, 15);
  ctx.lineTo(40, 15);
  ctx.lineTo(45.5, 38);
  ctx.lineTo(51, 15);
  ctx.lineTo(60, 15);
  ctx.lineTo(45.5, 49);
  ctx.closePath();
  ctx.fill();
}

/**
 * Start animating the favicon. Safe to call once at startup. No-ops in SSR and
 * when the user prefers reduced motion (the static favicon.svg stays).
 */
export function startAnimatedFavicon(): void {
  if (typeof document === "undefined" || typeof window === "undefined") return;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;

  const canvas = document.createElement("canvas");
  canvas.width = ICON_SIZE;
  canvas.height = ICON_SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const link = ensureIconLink();
  let start = 0;
  let lastSwap = 0;

  function frame(now: number): void {
    if (!start) start = now;
    const t = (now - start) / 1000; // seconds

    ctx!.clearRect(0, 0, ICON_SIZE, ICON_SIZE); // transparent background

    // Equalizer bars — each eases between ~45% and 100% of its base height.
    for (const bar of BARS) {
      const wob = 0.5 + 0.5 * Math.sin((t / BAR_PERIOD_S) * Math.PI * 2 + bar.phase);
      const h = bar.base * (0.45 + 0.55 * wob);
      ctx!.fillStyle = bar.fill;
      roundRect(ctx!, bar.x, BAR_BOTTOM - h, BAR_W, h, BAR_W / 2);
      ctx!.fill();
    }

    drawV(ctx!);

    // Re-encode the favicon at a throttled rate (toDataURL is the costly bit).
    if (now - lastSwap > SWAP_INTERVAL_MS) {
      lastSwap = now;
      link.href = canvas.toDataURL("image/png");
    }

    window.requestAnimationFrame(frame);
  }

  window.requestAnimationFrame(frame);
}
