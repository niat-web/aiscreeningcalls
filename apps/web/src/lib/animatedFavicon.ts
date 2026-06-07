// Animated browser-tab favicon: the Veytrix "voice orb" gently breathing/glowing.
//
// Browsers freeze SVG/CSS favicons to a static image, so the only way to animate
// a tab icon is to redraw frames on a <canvas> and swap the <link rel="icon">
// href. We keep it SUBTLE (a breathing orb + pulsing glow) because the tab icon
// renders at ~16px — fine detail (ripples, sheen) would vanish at that size.
//
// CPU-friendly: requestAnimationFrame naturally pauses on hidden tabs, and we
// only re-encode the icon ~11×/sec (not every frame). Honours reduced-motion.

const ICON_SIZE = 64; // internal canvas size; browsers downscale to 16/32px
const SWAP_INTERVAL_MS = 90; // re-encode the favicon ~11×/sec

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
  const s = ICON_SIZE;
  const cx = s / 2;
  const cy = s / 2;
  let start = 0;
  let lastSwap = 0;

  function frame(now: number): void {
    if (!start) start = now;
    const t = (now - start) / 1000; // seconds

    // Breathing 0..1 on a 3s cycle.
    const breathe = 0.5 + 0.5 * Math.sin((t / 3) * Math.PI * 2);
    const r = 23 * (0.94 + 0.12 * breathe); // large orb radius, scales 0.94→1.06

    ctx!.clearRect(0, 0, s, s); // transparent background — orb only, no tile

    // Pulsing colour glow halo.
    const glowR = r * 1.35;
    const glow = ctx!.createRadialGradient(cx, cy, r * 0.5, cx, cy, glowR);
    glow.addColorStop(0, `rgba(99, 102, 241, ${0.15 + 0.35 * breathe})`);
    glow.addColorStop(0.6, "rgba(59, 130, 246, 0.12)");
    glow.addColorStop(1, "rgba(6, 182, 212, 0)");
    ctx!.fillStyle = glow;
    ctx!.beginPath();
    ctx!.arc(cx, cy, glowR, 0, Math.PI * 2);
    ctx!.fill();

    // Iridescent orb sphere.
    const orb = ctx!.createRadialGradient(cx - r * 0.32, cy - r * 0.4, r * 0.1, cx, cy, r);
    orb.addColorStop(0, "#ffffff");
    orb.addColorStop(0.14, "#e9d5ff");
    orb.addColorStop(0.38, "#a78bfa");
    orb.addColorStop(0.6, "#6366f1");
    orb.addColorStop(0.82, "#3b82f6");
    orb.addColorStop(1, "#06b6d4");
    ctx!.fillStyle = orb;
    ctx!.beginPath();
    ctx!.arc(cx, cy, r, 0, Math.PI * 2);
    ctx!.fill();

    // Specular highlight.
    ctx!.fillStyle = "rgba(255, 255, 255, 0.85)";
    ctx!.beginPath();
    ctx!.ellipse(cx - r * 0.34, cy - r * 0.42, r * 0.22, r * 0.16, 0, 0, Math.PI * 2);
    ctx!.fill();

    // Re-encode the favicon at a throttled rate (toDataURL is the costly bit).
    if (now - lastSwap > SWAP_INTERVAL_MS) {
      lastSwap = now;
      link.href = canvas.toDataURL("image/png");
    }

    window.requestAnimationFrame(frame);
  }

  window.requestAnimationFrame(frame);
}
