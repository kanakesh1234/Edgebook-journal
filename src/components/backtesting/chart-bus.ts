/* Tiny pub-sub so toolbar / footer buttons can trigger imperative chart
   actions (reset view, jump to time, screenshot…) without coupling the
   two through Zustand state. Targetable by `paneId` for multi-chart. */

export type ChartCommand =
  | { type: "reset"; paneId?: string }
  | { type: "range"; seconds: number | "all" | "ytd"; paneId?: string }
  | { type: "goto"; time: number; paneId?: string }
  | { type: "screenshot"; mode: "download" | "copy"; paneId?: string }
  | { type: "scroll-latest"; paneId?: string }
  | { type: "settings"; paneId?: string }
  | { type: "show-qr"; paneId: string; x: number; y: number };

type Listener = (cmd: ChartCommand) => void;
const listeners = new Set<Listener>();

export function emitChartCommand(cmd: ChartCommand): void {
  listeners.forEach((fn) => fn(cmd));
}

export function onChartCommand(fn: Listener): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/* Cross-pane crosshair time sync (broadcast from hovered chart to siblings). */
export interface CrosshairSyncEvent {
  sourcePaneId: string;
  time: number | null;
}

type CrosshairListener = (ev: CrosshairSyncEvent) => void;
const crosshairListeners = new Set<CrosshairListener>();

export function emitCrosshairSync(ev: CrosshairSyncEvent): void {
  crosshairListeners.forEach((fn) => fn(ev));
}

export function onCrosshairSync(fn: CrosshairListener): () => void {
  crosshairListeners.add(fn);
  return () => { crosshairListeners.delete(fn); };
}
