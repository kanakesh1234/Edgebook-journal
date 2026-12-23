"use client";

/**
 * Dependency-free haptics + optional subtle Web Audio micro-click feedback.
 * - iOS Safari 17.4+: toggling a hidden <input type="checkbox" switch> fires the system haptic.
 * - Android / Chrome: the Vibration API.
 * - Desktop / Web: ultra-subtle Web Audio tactile micro-click on user gesture,
 *   respecting `prefers-reduced-motion` and silent/autoplay rules.
 * Always a progressive enhancement: every call is wrapped so failures are silent.
 */

const isIOS = (): boolean =>
  typeof navigator !== "undefined" &&
  (/iP(hone|ad|od)/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));

const prefersReducedMotion = (): boolean => {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
};

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined" || prefersReducedMotion()) return null;
  try {
    if (window.localStorage?.getItem("edgebook:mute-ui-clicks") === "1") return null;
  } catch {
    /* ignore storage errors */
  }
  try {
    if (!sharedAudioCtx) {
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      sharedAudioCtx = new Ctor();
    }
    if (sharedAudioCtx.state === "suspended") {
      void sharedAudioCtx.resume().catch(() => undefined);
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

function playMicroClick(kind: "selection" | "success" | "error") {
  const ctx = getAudioContext();
  if (!ctx || ctx.state !== "running") return;
  try {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    if (kind === "selection") {
      osc.type = "triangle";
      osc.frequency.setValueAtTime(1180, now);
      osc.frequency.exponentialRampToValueAtTime(520, now + 0.011);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.016, now + 0.002);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.014);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.016);
    } else if (kind === "success") {
      osc.type = "sine";
      osc.frequency.setValueAtTime(660, now);
      osc.frequency.exponentialRampToValueAtTime(990, now + 0.055);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.022, now + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.08);
    } else {
      osc.type = "sine";
      osc.frequency.setValueAtTime(240, now);
      osc.frequency.exponentialRampToValueAtTime(165, now + 0.045);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.02, now + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.06);
    }
  } catch {
    /* silent fallback */
  }
}

function iosTick() {
  try {
    const label = document.createElement("label");
    label.setAttribute("aria-hidden", "true");
    label.style.cssText = "position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0;pointer-events:none";
    const input = document.createElement("input");
    input.type = "checkbox";
    input.setAttribute("switch", "");
    label.appendChild(input);
    document.body.appendChild(label);
    label.click();
    window.setTimeout(() => label.remove(), 60);
  } catch { /* unsupported */ }
}

/** `pattern` is vibrate-style on/off durations (ms); on iOS each "on" entry becomes one tick. */
function play(pattern: number[], kind: "selection" | "success" | "error") {
  if (typeof window === "undefined") return;
  try {
    if (isIOS()) {
      let t = 0;
      pattern.forEach((ms, i) => {
        if (i % 2 === 0) window.setTimeout(iosTick, t);
        t += ms;
      });
    } else if (typeof navigator.vibrate === "function") {
      navigator.vibrate(pattern);
    }
    playMicroClick(kind);
  } catch { /* unsupported */ }
}

export const haptic = {
  /** A light tick — selection changes (chips, segments, stepper). */
  selection: () => play([10], "selection"),
  success: () => play([20, 60, 30], "success"),
  error: () => play([25, 50, 25, 50, 25], "error"),
};
