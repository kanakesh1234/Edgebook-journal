/* ------------------------------------------------------------------ */
/*  Backtesting Device Sync Protocol, Validation & Security Helpers   */
/*  Pure TypeScript (zero DOM/Next dependencies) so both server and   */
/*  client share identical rules and unit tests can verify them.      */
/* ------------------------------------------------------------------ */

import type { Timeframe, ChartType, DrawingObject, DrawingToolType } from "./types";
import type { CandleData } from "./data/types";
import { TIMEFRAMES } from "./types";
import { isDrawingTool } from "./drawings/tools";
import type { FavUI } from "./ui-prefs";
import type { DensityMode } from "@/lib/concept-engine/config";
import type { TeachingMode } from "@/lib/concept-engine/ui-store";
import type { ConceptCategory, ConceptObject, ConceptTimeframe, ReactionEvent } from "@/lib/concept-engine/types";
import type { NyOpenChecklistState } from "@/lib/concept-engine/ny-open-checklist";
import type { ClosedTradeReview, LiveTradeCoaching } from "@/lib/concept-engine/trade-coach";
import type {
  SmtFeedbackProfile,
  SmtFeedbackReason,
  SmtFeedbackSentiment,
  SmtFeedbackSource,
} from "@/lib/concept-engine/smt-feedback";

export type SyncTransportMode = "sse" | "supabase" | "poll";

export interface SyncConceptOverlayPayload {
  enabled: boolean;
  mode: TeachingMode;
  practiceRevealed: boolean;
  density: DensityMode;
  showReactionNotes: boolean;
  categories?: Record<ConceptCategory, boolean>;
  pairedSymbol: string | null;
  concepts: ConceptObject[];
  reactions: ReactionEvent[];
  checklist: NyOpenChecklistState | null;
  liveCoach: LiveTradeCoaching | null;
  closedReview: ClosedTradeReview | null;
  /** Per-session M5 SMT display-emphasis profile (host-authoritative; null in Practice unrevealed). */
  smtFeedbackProfile?: SmtFeedbackProfile | null;
  /** Compact fingerprint so unchanged overlays can be omitted on delta ticks. */
  fingerprint?: string;
}

export interface SyncConceptOverlayDelta {
  enabled: boolean;
  mode?: TeachingMode;
  practiceRevealed?: boolean;
  density?: DensityMode;
  showReactionNotes?: boolean;
  categories?: Record<ConceptCategory, boolean>;
  pairedSymbol?: string | null;
  conceptsUpserted?: ConceptObject[];
  conceptsRemovedIds?: string[];
  reactionsUpserted?: ReactionEvent[];
  reactionsRemovedIds?: string[];
  checklist?: NyOpenChecklistState | null;
  liveCoach?: LiveTradeCoaching | null;
  closedReview?: ClosedTradeReview | null;
  smtFeedbackProfile?: SmtFeedbackProfile | null;
  fingerprint?: string;
}

export interface SupabaseChannelAuth {
  url: string;
  publishableKey: string;
  channel: string;
  jwt: string;
  expiresAt: number;
  privateChannel?: boolean;
}

export type RemoteConnectionState =
  | "connecting"
  | "connected"
  | "reconnecting"
  | "disconnected"
  | "ended";

export type HostConnectionState =
  | "waiting"
  | "connected"
  | "reconnecting"
  | "disconnected";

export type SyncRevokeReason = "ended" | "expired" | "not_found";

export type SyncPayloadKind = "full" | "delta";

export interface SyncViewportRange {
  /** Raw host logical range (for backward compatibility / diagnostics). */
  from: number;
  to: number;
  /** Offset from the host's current tip bar logical index (`from - tipIdx`, `to - tipIdx`). */
  fromOffset: number;
  toOffset: number;
  /** Monotonic counter bumped whenever the host viewport changes. */
  revision: number;
}

export interface SyncPaneSummary {
  paneId: string;
  symbol: string;
  timeframe: Timeframe;
  chartType: ChartType;
}

export type ConceptJumpFilter = "all" | "reaction" | "fvg" | "smt" | "session";

export type RemoteOrderAction = "buy" | "sell" | "close" | "partial_close";

export interface RemoteOrderRequest {
  action: RemoteOrderAction;
  symbol: string;
  quantity: number;
  /** Exact replay timestamp (UTC epoch seconds) confirmed on the remote. */
  expectedReplayTime: number;
  /** Exact 0-based candle index in the host's base 1m series confirmed on the remote. */
  expectedCandleIndex: number;
  /** Optional planned stop-loss price (for buy / sell). */
  stopLoss?: number | null;
  /** Optional planned take-profit price (for buy / sell). */
  takeProfit?: number | null;
}

export type RemoteOrderRejectReason =
  | "orders_disabled"
  | "token_invalid"
  | "token_expired"
  | "token_revoked"
  | "stale_replay_time"
  | "stale_candle_index"
  | "wrong_instrument"
  | "session_not_tradable"
  | "no_open_position"
  | "invalid_quantity"
  | "exceeds_open_quantity"
  | "invalid_stop_loss"
  | "invalid_take_profit"
  | "no_market_price"
  | "duplicate";

export interface RemoteOrderResult {
  commandId: string;
  clientId: string;
  action: RemoteOrderAction;
  symbol: string;
  status: "filled" | "rejected";
  fillPrice?: number;
  fillTime?: number;
  quantity?: number;
  remainingQuantity?: number;
  reasonCode?: RemoteOrderRejectReason;
  /** Plain-English outcome rendered on the remote ("Filled ..." or "Rejected: ..."). */
  message: string;
  handledAt: number;
}

export type BacktestSyncControl =
  | { type: "play" }
  | { type: "pause" }
  | { type: "toggle-play" }
  | { type: "step-fwd" }
  | { type: "step-back" }
  | { type: "set-speed"; speed: number }
  | { type: "request-resync"; lastSeq?: number }
  | { type: "set-practice-reveal"; revealed: boolean }
  | { type: "jump-to-time"; time: number }
  | { type: "jump-concept"; direction: "prev" | "next"; filter?: ConceptJumpFilter }
  | { type: "set-timeframe"; timeframe: Timeframe }
  | { type: "switch-instrument"; symbol: string }
  | { type: "set-concepts-enabled"; enabled: boolean }
  | { type: "set-teaching-mode"; mode: TeachingMode }
  | { type: "set-density"; density: DensityMode }
  | { type: "set-concept-category"; category: ConceptCategory; enabled: boolean }
  | { type: "set-show-reactions"; show: boolean }
  | { type: "set-checklist-open"; open: boolean }
  | { type: "order-confirm-state"; active: boolean }
  | { type: "place-order"; order: RemoteOrderRequest }
  | {
      type: "smt-feedback";
      sentiment: SmtFeedbackSentiment;
      conceptId: string;
      timeframe: ConceptTimeframe;
      pairKey: string;
      replayTime: number;
      source: SmtFeedbackSource;
      reasons?: SmtFeedbackReason[];
      recencyScore?: number;
      proximityScore?: number;
    }
  | { type: "smt-feedback-reset" }
  | { type: "add-drawing"; symbol: string; drawing: DrawingObject }
  | { type: "update-drawing"; symbol: string; id: string; patch: Partial<DrawingObject>; record?: boolean; beginHistory?: boolean }
  | { type: "remove-drawing"; symbol: string; drawingId: string }
  | { type: "clear-drawings"; symbol: string }
  | { type: "undo-drawing"; symbol: string }
  | { type: "redo-drawing"; symbol: string }
  | { type: "set-drawings-hidden"; hidden: boolean }
  | { type: "set-drawings-locked"; locked: boolean }
  | { type: "set-magnet-mode"; mode: "off" | "weak" | "strong" }
  | { type: "set-stay-in-drawing"; stay: boolean }
  | { type: "set-active-emoji"; emoji: string }
  | { type: "set-tool-style"; tool: DrawingToolType; patch: Partial<DrawingObject> }
  | { type: "set-favorites-prefs"; tools?: string[]; ui?: Partial<FavUI> };

export interface SyncCommandEnvelope {
  commandId: string;
  clientId: string;
  sentAt: number;
  control: BacktestSyncControl;
}

export interface SyncCommandAck {
  commandId: string;
  clientId: string;
  ok: boolean;
  status: "accepted" | "applied" | "duplicate" | "rejected" | "rate_limited";
  message?: string;
  handledAt: number;
}

export const SYNC_SESSION_TTL_MS = 4 * 60 * 60 * 1000; // 4 hours
export const SYNC_HEARTBEAT_INTERVAL_MS = 5_000;
export const SYNC_STALE_WATCHDOG_MS = 12_000;
export const SYNC_PEER_ALIVE_WINDOW_MS = 15_000;
export const SYNC_PEER_TOUCH_INTERVAL_MS = 4_000;
export const SYNC_MAX_CANDLES = 450;
export const SYNC_MAX_DELTA_CANDLES = 60;
export const SYNC_MAX_CONCEPTS = 60;
export const SYNC_MAX_REACTIONS = 30;
export const SYNC_MAX_ORDER_QTY = 50;
export const SYNC_MAX_STOP_TARGET_PCT = 0.25; // 25% sanity guard on stop/target distance

const TOKEN_RE = /^[A-Za-z0-9_-]{12,64}$/;
const ID_RE = /^[A-Za-z0-9_-]{6,80}$/;
const SYMBOL_RE = /^[A-Za-z0-9!._-]{1,16}$/;

const ALLOWED_SPEEDS = new Set([0.25, 0.5, 1, 2, 3, 5, 10, 20, 50]);
const ALLOWED_TIMEFRAMES = new Set<string>(TIMEFRAMES);
const ALLOWED_MAGNET_MODES = new Set<string>(["off", "weak", "strong"]);
const ALLOWED_LINE_STYLES = new Set<string>(["solid", "dashed", "dotted"]);
const ALLOWED_DENSITIES = new Set<string>(["minimal", "normal", "full"]);
const ALLOWED_TEACHING_MODES = new Set<string>(["learn", "practice"]);
const ALLOWED_CATEGORIES = new Set<string>(["liquidity", "fvg", "blocks", "structure", "smt", "sessions"]);
const ALLOWED_JUMP_FILTERS = new Set<string>(["all", "reaction", "fvg", "smt", "session"]);
const ALLOWED_ORDER_ACTIONS = new Set<string>(["buy", "sell", "close", "partial_close"]);
const ALLOWED_CONCEPT_TFS = new Set<string>(["1m", "5m", "15m", "1h", "4h", "1D", "1W"]);
const ALLOWED_SMT_SOURCES = new Set<string>(["smt_line", "smt_reaction", "ny_checklist_grade"]);
const ALLOWED_SMT_REASONS = new Set<string>(["timeframe", "pair"]);

export function isValidSyncToken(token: unknown): token is string {
  return typeof token === "string" && TOKEN_RE.test(token);
}

export function isValidSyncId(id: unknown): id is string {
  return typeof id === "string" && ID_RE.test(id);
}

export function isSessionExpired(expiresAt: number, now = Date.now()): boolean {
  return !Number.isFinite(expiresAt) || expiresAt <= now;
}

function isValidOptionalPrice(v: unknown): boolean {
  return v === undefined || v === null || (typeof v === "number" && Number.isFinite(v) && v > 0);
}

function isValidDrawingPoint(pt: unknown): boolean {
  if (!pt || typeof pt !== "object") return false;
  const p = pt as Record<string, unknown>;
  return (
    typeof p.time === "number" &&
    Number.isFinite(p.time) &&
    typeof p.price === "number" &&
    Number.isFinite(p.price)
  );
}

function isValidDrawingPatch(patch: unknown): boolean {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) return false;
  const p = patch as Record<string, unknown>;
  const keys = Object.keys(p);
  if (keys.length === 0 || keys.length > 12) return false;
  const allowedKeys = new Set([
    "points",
    "color",
    "lineWidth",
    "lineStyle",
    "fillOpacity",
    "fontSize",
    "text",
    "emoji",
    "locked",
    "hidden",
    "label",
  ]);
  for (const k of keys) {
    if (!allowedKeys.has(k)) return false;
  }
  if (p.points !== undefined) {
    if (!Array.isArray(p.points) || p.points.length === 0 || p.points.length > 5000 || !p.points.every(isValidDrawingPoint)) {
      return false;
    }
  }
  if (p.color !== undefined && (typeof p.color !== "string" || p.color.length === 0 || p.color.length > 32)) return false;
  if (p.lineWidth !== undefined && (typeof p.lineWidth !== "number" || !Number.isFinite(p.lineWidth) || p.lineWidth <= 0 || p.lineWidth > 12)) return false;
  if (p.lineStyle !== undefined && (typeof p.lineStyle !== "string" || !ALLOWED_LINE_STYLES.has(p.lineStyle))) return false;
  if (p.fillOpacity !== undefined && (typeof p.fillOpacity !== "number" || !Number.isFinite(p.fillOpacity) || p.fillOpacity < 0 || p.fillOpacity > 1)) return false;
  if (p.fontSize !== undefined && (typeof p.fontSize !== "number" || !Number.isFinite(p.fontSize) || p.fontSize < 6 || p.fontSize > 72)) return false;
  if (p.text !== undefined && (typeof p.text !== "string" || p.text.length > 500)) return false;
  if (p.emoji !== undefined && (typeof p.emoji !== "string" || p.emoji.length === 0 || p.emoji.length > 16)) return false;
  if (p.locked !== undefined && typeof p.locked !== "boolean") return false;
  if (p.hidden !== undefined && typeof p.hidden !== "boolean") return false;
  if (p.label !== undefined && (typeof p.label !== "string" || p.label.length > 80)) return false;
  return true;
}

function isValidDrawingObject(drawing: unknown): boolean {
  if (!drawing || typeof drawing !== "object" || Array.isArray(drawing)) return false;
  const d = drawing as Record<string, unknown>;
  if (typeof d.id !== "string" || d.id.length === 0 || d.id.length > 80) return false;
  if (typeof d.type !== "string" || !isDrawingTool(d.type)) return false;
  if (!Array.isArray(d.points) || d.points.length === 0 || d.points.length > 5000 || !d.points.every(isValidDrawingPoint)) {
    return false;
  }
  if (typeof d.color !== "string" || d.color.length === 0 || d.color.length > 32) return false;
  if (typeof d.lineWidth !== "number" || !Number.isFinite(d.lineWidth) || d.lineWidth <= 0 || d.lineWidth > 12) return false;
  if (d.lineStyle !== undefined && (typeof d.lineStyle !== "string" || !ALLOWED_LINE_STYLES.has(d.lineStyle))) return false;
  if (d.fillOpacity !== undefined && (typeof d.fillOpacity !== "number" || !Number.isFinite(d.fillOpacity) || d.fillOpacity < 0 || d.fillOpacity > 1)) return false;
  if (d.fontSize !== undefined && (typeof d.fontSize !== "number" || !Number.isFinite(d.fontSize) || d.fontSize < 6 || d.fontSize > 72)) return false;
  if (d.text !== undefined && (typeof d.text !== "string" || d.text.length > 500)) return false;
  if (d.emoji !== undefined && (typeof d.emoji !== "string" || d.emoji.length === 0 || d.emoji.length > 16)) return false;
  if (d.locked !== undefined && typeof d.locked !== "boolean") return false;
  if (d.hidden !== undefined && typeof d.hidden !== "boolean") return false;
  if (d.temp !== undefined && typeof d.temp !== "boolean") return false;
  if (d.label !== undefined && (typeof d.label !== "string" || d.label.length > 80)) return false;
  return true;
}

function isValidFavUiPatch(ui: unknown): boolean {
  if (!ui || typeof ui !== "object" || Array.isArray(ui)) return false;
  const u = ui as Record<string, unknown>;
  const allowedKeys = new Set(["visible", "autoHide", "compact", "vertical", "pos"]);
  for (const k of Object.keys(u)) {
    if (!allowedKeys.has(k)) return false;
  }
  if (u.visible !== undefined && typeof u.visible !== "boolean") return false;
  if (u.autoHide !== undefined && typeof u.autoHide !== "boolean") return false;
  if (u.compact !== undefined && typeof u.compact !== "boolean") return false;
  if (u.vertical !== undefined && typeof u.vertical !== "boolean") return false;
  if (u.pos !== undefined && u.pos !== null) {
    if (typeof u.pos !== "object" || Array.isArray(u.pos)) return false;
    const pos = u.pos as Record<string, unknown>;
    if (
      typeof pos.x !== "number" ||
      typeof pos.y !== "number" ||
      !Number.isFinite(pos.x) ||
      !Number.isFinite(pos.y) ||
      pos.x < 0 ||
      pos.x > 1 ||
      pos.y < 0 ||
      pos.y > 1
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Strictly allowlist backtesting-session-only controls.
 * Remote commands must never touch journal data, Drive data, or app settings.
 */
export function isAllowedBacktestControl(control: unknown): control is BacktestSyncControl {
  if (!control || typeof control !== "object") return false;
  const c = control as Record<string, unknown>;
  switch (c.type) {
    case "play":
    case "pause":
    case "toggle-play":
    case "step-fwd":
    case "step-back":
      return true;
    case "set-speed":
      return typeof c.speed === "number" && Number.isFinite(c.speed) && ALLOWED_SPEEDS.has(c.speed);
    case "request-resync":
      return c.lastSeq === undefined || (typeof c.lastSeq === "number" && Number.isFinite(c.lastSeq) && c.lastSeq >= 0);
    case "set-practice-reveal":
      return typeof c.revealed === "boolean";
    case "jump-to-time":
      return typeof c.time === "number" && Number.isFinite(c.time) && c.time > 0;
    case "jump-concept":
      return (
        (c.direction === "prev" || c.direction === "next") &&
        (c.filter === undefined || (typeof c.filter === "string" && ALLOWED_JUMP_FILTERS.has(c.filter)))
      );
    case "set-timeframe":
      return typeof c.timeframe === "string" && ALLOWED_TIMEFRAMES.has(c.timeframe);
    case "switch-instrument":
      return typeof c.symbol === "string" && SYMBOL_RE.test(c.symbol);
    case "set-concepts-enabled":
      return typeof c.enabled === "boolean";
    case "set-teaching-mode":
      return typeof c.mode === "string" && ALLOWED_TEACHING_MODES.has(c.mode);
    case "set-density":
      return typeof c.density === "string" && ALLOWED_DENSITIES.has(c.density);
    case "set-concept-category":
      return (
        typeof c.category === "string" &&
        ALLOWED_CATEGORIES.has(c.category) &&
        typeof c.enabled === "boolean"
      );
    case "set-show-reactions":
      return typeof c.show === "boolean";
    case "set-checklist-open":
      return typeof c.open === "boolean";
    case "order-confirm-state":
      return typeof c.active === "boolean";
    case "place-order": {
      if (!c.order || typeof c.order !== "object") return false;
      const o = c.order as Record<string, unknown>;
      return (
        typeof o.action === "string" &&
        ALLOWED_ORDER_ACTIONS.has(o.action) &&
        typeof o.symbol === "string" &&
        SYMBOL_RE.test(o.symbol) &&
        typeof o.quantity === "number" &&
        Number.isFinite(o.quantity) &&
        typeof o.expectedReplayTime === "number" &&
        Number.isFinite(o.expectedReplayTime) &&
        typeof o.expectedCandleIndex === "number" &&
        Number.isFinite(o.expectedCandleIndex) &&
        isValidOptionalPrice(o.stopLoss) &&
        isValidOptionalPrice(o.takeProfit)
      );
    }
    case "smt-feedback": {
      const reasonsOk =
        c.reasons === undefined ||
        (Array.isArray(c.reasons) &&
          c.reasons.length <= 4 &&
          c.reasons.every((r) => typeof r === "string" && ALLOWED_SMT_REASONS.has(r)));
      return (
        (c.sentiment === "more" || c.sentiment === "less") &&
        typeof c.conceptId === "string" &&
        c.conceptId.length > 0 &&
        c.conceptId.length <= 160 &&
        typeof c.timeframe === "string" &&
        ALLOWED_CONCEPT_TFS.has(c.timeframe) &&
        typeof c.pairKey === "string" &&
        c.pairKey.length <= 32 &&
        typeof c.replayTime === "number" &&
        Number.isFinite(c.replayTime) &&
        c.replayTime >= 0 &&
        typeof c.source === "string" &&
        ALLOWED_SMT_SOURCES.has(c.source) &&
        reasonsOk &&
        (c.recencyScore === undefined || (typeof c.recencyScore === "number" && Number.isFinite(c.recencyScore))) &&
        (c.proximityScore === undefined || (typeof c.proximityScore === "number" && Number.isFinite(c.proximityScore)))
      );
    }
    case "smt-feedback-reset":
      return true;
    case "add-drawing":
      return typeof c.symbol === "string" && SYMBOL_RE.test(c.symbol) && isValidDrawingObject(c.drawing);
    case "update-drawing":
      return (
        typeof c.symbol === "string" &&
        SYMBOL_RE.test(c.symbol) &&
        typeof c.id === "string" &&
        c.id.length > 0 &&
        c.id.length <= 80 &&
        isValidDrawingPatch(c.patch) &&
        (c.record === undefined || typeof c.record === "boolean") &&
        (c.beginHistory === undefined || typeof c.beginHistory === "boolean")
      );
    case "remove-drawing":
      return (
        typeof c.symbol === "string" &&
        SYMBOL_RE.test(c.symbol) &&
        typeof c.drawingId === "string" &&
        c.drawingId.length > 0 &&
        c.drawingId.length <= 80
      );
    case "clear-drawings":
    case "undo-drawing":
    case "redo-drawing":
      return typeof c.symbol === "string" && SYMBOL_RE.test(c.symbol);
    case "set-drawings-hidden":
      return typeof c.hidden === "boolean";
    case "set-drawings-locked":
      return typeof c.locked === "boolean";
    case "set-magnet-mode":
      return typeof c.mode === "string" && ALLOWED_MAGNET_MODES.has(c.mode);
    case "set-stay-in-drawing":
      return typeof c.stay === "boolean";
    case "set-active-emoji":
      return typeof c.emoji === "string" && c.emoji.length > 0 && c.emoji.length <= 16;
    case "set-tool-style":
      return (
        typeof c.tool === "string" &&
        isDrawingTool(c.tool) &&
        isValidDrawingPatch(c.patch)
      );
    case "set-favorites-prefs": {
      const toolsOk =
        c.tools === undefined ||
        (Array.isArray(c.tools) &&
          c.tools.length <= 40 &&
          c.tools.every((t) => typeof t === "string" && t.length > 0 && t.length <= 40));
      const uiOk = c.ui === undefined || isValidFavUiPatch(c.ui);
      return toolsOk && uiOk && (c.tools !== undefined || c.ui !== undefined);
    }
    default:
      return false;
  }
}

export interface RemoteOrderValidationContext {
  tokenValid: boolean;
  tokenRevoked: boolean;
  expiresAt: number;
  now?: number;
  allowRemoteOrders: boolean;
  sessionStatus: string;
  hostSymbol: string;
  hostReplayTime: number;
  hostCandleIndex: number;
  marketPrice: number | null;
  tickSize: number;
  openPositionQty: number;
  maxOrderQty?: number;
}

export type RemoteOrderValidationOutcome =
  | { ok: true }
  | { ok: false; reasonCode: RemoteOrderRejectReason; message: string };

/**
 * Host-authoritative order re-validation before touching the order engine.
 * Every rejection returns a plain-English message starting with "Rejected: ".
 */
export function validateRemoteOrderCommand(
  order: RemoteOrderRequest,
  ctx: RemoteOrderValidationContext,
): RemoteOrderValidationOutcome {
  const now = ctx.now ?? Date.now();
  if (ctx.tokenRevoked) {
    return { ok: false, reasonCode: "token_revoked", message: "Rejected: session disconnected by host" };
  }
  if (!ctx.tokenValid) {
    return { ok: false, reasonCode: "token_invalid", message: "Rejected: invalid session token" };
  }
  if (isSessionExpired(ctx.expiresAt, now)) {
    return { ok: false, reasonCode: "token_expired", message: "Rejected: QR code expired" };
  }
  if (!ctx.allowRemoteOrders) {
    return { ok: false, reasonCode: "orders_disabled", message: "Rejected: orders disabled by host" };
  }
  if (ctx.sessionStatus !== "paused" && ctx.sessionStatus !== "running") {
    return { ok: false, reasonCode: "session_not_tradable", message: "Rejected: session is not active for trading" };
  }
  if (order.symbol !== ctx.hostSymbol) {
    return {
      ok: false,
      reasonCode: "wrong_instrument",
      message: `Rejected: instrument mismatch (host is on ${ctx.hostSymbol})`,
    };
  }
  if (order.expectedReplayTime !== ctx.hostReplayTime) {
    return {
      ok: false,
      reasonCode: "stale_replay_time",
      message: "Rejected: stale order — replay time has moved",
    };
  }
  if (order.expectedCandleIndex !== ctx.hostCandleIndex) {
    return {
      ok: false,
      reasonCode: "stale_candle_index",
      message: "Rejected: stale order — candle has advanced",
    };
  }
  if (ctx.marketPrice === null || !Number.isFinite(ctx.marketPrice) || ctx.marketPrice <= 0) {
    return { ok: false, reasonCode: "no_market_price", message: "Rejected: no market price available" };
  }

  const maxQty = ctx.maxOrderQty ?? SYNC_MAX_ORDER_QTY;

  if (order.action === "close") {
    if (ctx.openPositionQty <= 0) {
      return { ok: false, reasonCode: "no_open_position", message: "Rejected: no open position to close" };
    }
    return { ok: true };
  }

  if (order.action === "partial_close") {
    if (ctx.openPositionQty <= 0) {
      return { ok: false, reasonCode: "no_open_position", message: "Rejected: no open position to close" };
    }
    if (!Number.isInteger(order.quantity) || order.quantity < 1) {
      return { ok: false, reasonCode: "invalid_quantity", message: "Rejected: partial close size must be at least 1" };
    }
    if (order.quantity > ctx.openPositionQty) {
      return {
        ok: false,
        reasonCode: "exceeds_open_quantity",
        message: `Rejected: size (${order.quantity}) exceeds open position (${ctx.openPositionQty})`,
      };
    }
    return { ok: true };
  }

  // Buy / Sell validation
  if (!Number.isInteger(order.quantity) || order.quantity < 1 || order.quantity > maxQty) {
    return {
      ok: false,
      reasonCode: "invalid_quantity",
      message: `Rejected: size must be between 1 and ${maxQty} contracts`,
    };
  }

  const px = ctx.marketPrice;
  const minDist = Math.max(ctx.tickSize || 0.25, 1e-6);
  const maxDist = px * SYNC_MAX_STOP_TARGET_PCT;

  if (order.stopLoss !== undefined && order.stopLoss !== null) {
    if (!Number.isFinite(order.stopLoss) || order.stopLoss <= 0) {
      return { ok: false, reasonCode: "invalid_stop_loss", message: "Rejected: invalid stop-loss price" };
    }
    if (order.action === "buy" && order.stopLoss >= px) {
      return { ok: false, reasonCode: "invalid_stop_loss", message: "Rejected: stop loss must be below entry for Buy" };
    }
    if (order.action === "sell" && order.stopLoss <= px) {
      return { ok: false, reasonCode: "invalid_stop_loss", message: "Rejected: stop loss must be above entry for Sell" };
    }
    const dist = Math.abs(px - order.stopLoss);
    if (dist < minDist || dist > maxDist) {
      return { ok: false, reasonCode: "invalid_stop_loss", message: "Rejected: stop loss is outside reasonable price limits" };
    }
  }

  if (order.takeProfit !== undefined && order.takeProfit !== null) {
    if (!Number.isFinite(order.takeProfit) || order.takeProfit <= 0) {
      return { ok: false, reasonCode: "invalid_take_profit", message: "Rejected: invalid take-profit price" };
    }
    if (order.action === "buy" && order.takeProfit <= px) {
      return { ok: false, reasonCode: "invalid_take_profit", message: "Rejected: target must be above entry for Buy" };
    }
    if (order.action === "sell" && order.takeProfit >= px) {
      return { ok: false, reasonCode: "invalid_take_profit", message: "Rejected: target must be below entry for Sell" };
    }
    const dist = Math.abs(order.takeProfit - px);
    if (dist < minDist || dist > maxDist) {
      return { ok: false, reasonCode: "invalid_take_profit", message: "Rejected: target is outside reasonable price limits" };
    }
  }

  return { ok: true };
}

export function formatExpiryCountdown(expiresAt: number, now = Date.now()): string {
  const remainingMs = expiresAt - now;
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) return "Expired";
  const totalSec = Math.ceil(remainingMs / 1000);
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hours > 0) return `${hours}h ${String(mins).padStart(2, "0")}m`;
  if (mins > 0) return `${mins}m ${String(secs).padStart(2, "0")}s`;
  return `${secs}s`;
}

export function computeReconnectDelayMs(attempt: number): number {
  const clamped = Math.max(0, Math.min(attempt, 5));
  return Math.min(10_000, 1_000 * Math.pow(2, clamped));
}

/**
 * Prunes stale peer timestamps in poll mode and returns active peer count.
 */
export function pruneActivePeers(
  peers: Record<string, number>,
  now = Date.now(),
  aliveWindowMs = SYNC_PEER_ALIVE_WINDOW_MS,
): { activePeers: Record<string, number>; count: number; connected: boolean } {
  const activePeers: Record<string, number> = {};
  for (const [cid, lastSeen] of Object.entries(peers)) {
    if (isValidSyncId(cid) && Number.isFinite(lastSeen) && now - lastSeen < aliveWindowMs) {
      activePeers[cid] = lastSeen;
    }
  }
  const count = Object.keys(activePeers).length;
  return { activePeers, count, connected: count > 0 };
}

/**
 * Bounded command deduplicator so double taps or retried requests
 * carrying the same commandId can never be applied twice.
 */
export class CommandDeduplicator {
  private readonly seen = new Map<string, number>();
  private readonly maxEntries: number;
  private readonly ttlMs: number;

  constructor(maxEntries = 500, ttlMs = 10 * 60 * 1000) {
    this.maxEntries = maxEntries;
    this.ttlMs = ttlMs;
  }

  /**
   * Returns true if commandId is NEW (and records it), or false if DUPLICATE.
   */
  markIfNew(commandId: string, now = Date.now()): boolean {
    if (!isValidSyncId(commandId)) return false;
    this.prune(now);
    const existing = this.seen.get(commandId);
    if (existing !== undefined && now - existing < this.ttlMs) {
      return false;
    }
    this.seen.set(commandId, now);
    if (this.seen.size > this.maxEntries) {
      const oldestKey = this.seen.keys().next().value;
      if (oldestKey !== undefined) this.seen.delete(oldestKey);
    }
    return true;
  }

  has(commandId: string, now = Date.now()): boolean {
    const existing = this.seen.get(commandId);
    return existing !== undefined && now - existing < this.ttlMs;
  }

  clear(): void {
    this.seen.clear();
  }

  private prune(now: number): void {
    for (const [id, ts] of this.seen) {
      if (now - ts >= this.ttlMs) this.seen.delete(id);
      else break; // Map preserves insertion order
    }
  }
}

/**
 * Sliding-window per-device command rate limiter.
 */
export class PerDeviceRateLimiter {
  private readonly buckets = new Map<string, number[]>();
  private readonly maxPerWindow: number;
  private readonly windowMs: number;

  constructor(maxPerWindow = 25, windowMs = 5_000) {
    this.maxPerWindow = maxPerWindow;
    this.windowMs = windowMs;
  }

  allow(clientId: string, now = Date.now()): boolean {
    if (!isValidSyncId(clientId)) return false;
    const cutoff = now - this.windowMs;
    const existing = this.buckets.get(clientId) ?? [];
    const recent = existing.filter((ts) => ts > cutoff);
    if (recent.length >= this.maxPerWindow) {
      this.buckets.set(clientId, recent);
      return false;
    }
    recent.push(now);
    this.buckets.set(clientId, recent);
    return true;
  }

  reset(clientId?: string): void {
    if (clientId) this.buckets.delete(clientId);
    else this.buckets.clear();
  }
}

/**
 * Host-side auto-pause state machine while a remote device has an order
 * confirm sheet open. Restores the exact prior play state and speed on
 * confirm, cancel, disconnect, revoke, or when the host turns the option off.
 */
export class AutoPauseConfirmTracker {
  private activeClientId: string | null = null;
  private pausedForConfirm = false;
  private wasPlayingBeforePause = false;
  private savedSpeed: number | null = null;

  isPausedForConfirm(): boolean {
    return this.pausedForConfirm;
  }

  beginConfirm(
    clientId: string,
    opts: { enabled: boolean; playing: boolean; speed: number },
  ): { shouldPause: boolean; pausedForConfirm: boolean } {
    if (!opts.enabled) {
      return { shouldPause: false, pausedForConfirm: this.pausedForConfirm };
    }
    if (this.pausedForConfirm) {
      return { shouldPause: false, pausedForConfirm: true };
    }
    if (!opts.playing) {
      return { shouldPause: false, pausedForConfirm: false };
    }
    this.activeClientId = clientId;
    this.pausedForConfirm = true;
    this.wasPlayingBeforePause = true;
    this.savedSpeed = opts.speed;
    return { shouldPause: true, pausedForConfirm: true };
  }

  endConfirm(
    clientId?: string,
  ): { shouldResume: boolean; resumeSpeed: number | null; pausedForConfirm: boolean } {
    if (!this.pausedForConfirm) {
      return { shouldResume: false, resumeSpeed: null, pausedForConfirm: false };
    }
    if (clientId && this.activeClientId && clientId !== this.activeClientId) {
      return { shouldResume: false, resumeSpeed: null, pausedForConfirm: true };
    }
    const shouldResume = this.wasPlayingBeforePause;
    const resumeSpeed = this.savedSpeed;
    this.activeClientId = null;
    this.pausedForConfirm = false;
    this.wasPlayingBeforePause = false;
    this.savedSpeed = null;
    return { shouldResume, resumeSpeed, pausedForConfirm: false };
  }

  reset(): void {
    this.activeClientId = null;
    this.pausedForConfirm = false;
    this.wasPlayingBeforePause = false;
    this.savedSpeed = null;
  }
}

/* ------------------------------------------------------------------ */
/*  M2: Incremental Delta Sync, No-Lookahead Clamp & Viewport Sync    */
/* ------------------------------------------------------------------ */

export function isSubMinuteTimeframe(timeframe: string): boolean {
  return /^\d+s$/i.test(timeframe);
}

/**
 * Strict zero-lookahead guard: never allow any candle whose timestamp exceeds
 * the host's replayTime (with the standard +59s sub-minute bucket allowance).
 */
export function clampCandlesToReplayTime(
  candles: readonly CandleData[],
  currentTime: number,
  timeframe: string,
  maxCandles = SYNC_MAX_CANDLES,
): CandleData[] {
  if (!Array.isArray(candles) || candles.length === 0) return [];
  const limit = Number.isFinite(currentTime) && currentTime > 0
    ? (isSubMinuteTimeframe(timeframe) ? currentTime + 59 : currentTime)
    : Infinity;

  const out: CandleData[] = [];
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    if (!c || !Number.isFinite(c.time)) continue;
    if (c.time > limit) continue;
    out.push(c);
  }
  return out.length > maxCandles ? out.slice(-maxCandles) : out;
}

/**
 * Maps a host tip-relative viewport into the remote chart's logical index space.
 * Preserves both host zoom (span) and host pan (offset from live tip bar) even
 * when host and remote hold different candle buffer lengths.
 */
export function mapHostViewportToRemote(
  viewport: SyncViewportRange | null | undefined,
  remoteCandleCount: number,
): { from: number; to: number } | null {
  if (remoteCandleCount <= 0) return null;
  const tipIdx = remoteCandleCount - 1;
  if (
    viewport &&
    Number.isFinite(viewport.fromOffset) &&
    Number.isFinite(viewport.toOffset) &&
    viewport.toOffset > viewport.fromOffset
  ) {
    const span = Math.max(8, Math.min(350, viewport.toOffset - viewport.fromOffset));
    const to = tipIdx + viewport.toOffset;
    const from = to - span;
    return { from, to };
  }
  if (
    viewport &&
    Number.isFinite(viewport.from) &&
    Number.isFinite(viewport.to) &&
    viewport.to > viewport.from
  ) {
    const span = Math.max(20, Math.min(240, viewport.to - viewport.from));
    return { from: tipIdx - span * 0.8, to: tipIdx + span * 0.2 };
  }
  return { from: Math.max(-5, tipIdx - 52), to: tipIdx + 8 };
}

/**
 * Strict zero-lookahead & size-budget guard for M3 Concept Engine remote payloads.
 * - Never leaks concepts with `confirmedAt > currentTime` or `startTime > currentTime`.
 * - Never leaks reactions with `time > currentTime`.
 * - Caps concepts/reactions to stay well below Supabase's 250 KB/msg Broadcast limit.
 * - In Practice mode (before Reveal), strips overlays and checklist answers so nothing is spoiled.
 */
export function clampConceptOverlayToReplayTime(
  overlay: SyncConceptOverlayPayload | null | undefined,
  currentTime: number,
  maxConcepts = SYNC_MAX_CONCEPTS,
  maxReactions = SYNC_MAX_REACTIONS,
): SyncConceptOverlayPayload | null {
  if (!overlay || !overlay.enabled) return null;
  const limit = Number.isFinite(currentTime) && currentTime > 0 ? currentTime : Infinity;
  const hiddenForPractice = overlay.mode === "practice" && !overlay.practiceRevealed;

  if (hiddenForPractice) {
    return {
      ...overlay,
      concepts: [],
      reactions: [],
      checklist: null,
      liveCoach: null,
      closedReview: null,
      smtFeedbackProfile: null,
    };
  }

  const safeConcepts = (Array.isArray(overlay.concepts) ? overlay.concepts : [])
    .filter((c) => {
      if (!c || !Number.isFinite(c.startTime)) return false;
      const confirmed = Number.isFinite(c.confirmedAt) ? c.confirmedAt : c.startTime;
      return c.startTime <= limit && confirmed <= limit;
    })
    .slice(0, maxConcepts);

  const visibleIds = new Set(safeConcepts.map((c) => c.id));
  const safeReactions = (Array.isArray(overlay.reactions) ? overlay.reactions : [])
    .filter((r) => r && Number.isFinite(r.time) && r.time <= limit && visibleIds.has(r.conceptId))
    .slice(0, maxReactions);

  return {
    ...overlay,
    concepts: safeConcepts,
    reactions: safeReactions,
  };
}

function conceptSig(c: ConceptObject): string {
  return `${c.status}|${c.endTime ?? ""}|${c.high}|${c.low}|${c.midpoint ?? ""}|${c.label}|${c.reason}`;
}

function categoriesSig(cats: Record<ConceptCategory, boolean> | undefined): string {
  if (!cats) return "";
  return `${cats.liquidity ? 1 : 0}${cats.fvg ? 1 : 0}${cats.blocks ? 1 : 0}${cats.structure ? 1 : 0}${cats.smt ? 1 : 0}${cats.sessions ? 1 : 0}`;
}

export function computeConceptOverlayFingerprint(
  overlay: SyncConceptOverlayPayload | null | undefined,
): string {
  if (!overlay || !overlay.enabled) return "off";
  const cIds = overlay.concepts.map((c) => `${c.id}:${conceptSig(c)}`).join(",");
  const rIds = overlay.reactions.map((r) => `${r.id}:${r.headline}`).join(",");
  const chk = overlay.checklist
    ? `${overlay.checklist.overallStatus}|${overlay.checklist.grade}|${overlay.checklist.headline}|${overlay.checklist.steps.map((s) => `${s.status}:${s.reason}`).join(";")}`
    : "none";
  const lc = overlay.liveCoach
    ? `${overlay.liveCoach.positionId}:${overlay.liveCoach.liveR ?? ""}:${overlay.liveCoach.stopStatus}:${overlay.liveCoach.stopNote}:${overlay.liveCoach.partials.map((p) => (p.reached ? 1 : 0)).join("")}`
    : "none";
  const cr = overlay.closedReview
    ? `${overlay.closedReview.tradeId}:${overlay.closedReview.planFollowed}:${overlay.closedReview.rrAchieved ?? ""}`
    : "none";
  const smtFb = overlay.smtFeedbackProfile
    ? `${overlay.smtFeedbackProfile.sessionId}:${overlay.smtFeedbackProfile.version}:${overlay.smtFeedbackProfile.updatedAt}:${overlay.smtFeedbackProfile.events.length}`
    : "none";
  return `${overlay.mode}|${overlay.practiceRevealed ? 1 : 0}|${overlay.density}|${overlay.showReactionNotes ? 1 : 0}|${categoriesSig(overlay.categories)}|${overlay.pairedSymbol ?? ""}|${cIds}|${rIds}|${chk}|${lc}|${cr}|${smtFb}`;
}

/**
 * Builds a minimal per-concept (by id + status/fields) delta between two active
 * concept overlays so normal replay ticks average ~1.3–1.6 KB instead of 28–37 KB.
 */
export function buildConceptOverlayDelta(
  prev: SyncConceptOverlayPayload,
  next: SyncConceptOverlayPayload,
): SyncConceptOverlayDelta {
  const prevConcepts = new Map(prev.concepts.map((c) => [c.id, conceptSig(c)]));
  const nextConcepts = new Map(next.concepts.map((c) => [c.id, conceptSig(c)]));
  const conceptsUpserted = next.concepts.filter((c) => prevConcepts.get(c.id) !== nextConcepts.get(c.id));
  const conceptsRemovedIds = prev.concepts.filter((c) => !nextConcepts.has(c.id)).map((c) => c.id);

  const prevReactions = new Map(prev.reactions.map((r) => [r.id, r.headline]));
  const nextReactions = new Map(next.reactions.map((r) => [r.id, r.headline]));
  const reactionsUpserted = next.reactions.filter((r) => prevReactions.get(r.id) !== nextReactions.get(r.id));
  const reactionsRemovedIds = prev.reactions.filter((r) => !nextReactions.has(r.id)).map((r) => r.id);

  const delta: SyncConceptOverlayDelta = { enabled: true };
  if (prev.mode !== next.mode) delta.mode = next.mode;
  if (prev.practiceRevealed !== next.practiceRevealed) delta.practiceRevealed = next.practiceRevealed;
  if (prev.density !== next.density) delta.density = next.density;
  if (prev.showReactionNotes !== next.showReactionNotes) delta.showReactionNotes = next.showReactionNotes;
  if (categoriesSig(prev.categories) !== categoriesSig(next.categories)) delta.categories = next.categories;
  if (prev.pairedSymbol !== next.pairedSymbol) delta.pairedSymbol = next.pairedSymbol;
  if (conceptsUpserted.length > 0) delta.conceptsUpserted = conceptsUpserted;
  if (conceptsRemovedIds.length > 0) delta.conceptsRemovedIds = conceptsRemovedIds;
  if (reactionsUpserted.length > 0) delta.reactionsUpserted = reactionsUpserted;
  if (reactionsRemovedIds.length > 0) delta.reactionsRemovedIds = reactionsRemovedIds;
  if (JSON.stringify(prev.checklist) !== JSON.stringify(next.checklist)) delta.checklist = next.checklist;
  if (JSON.stringify(prev.liveCoach) !== JSON.stringify(next.liveCoach)) delta.liveCoach = next.liveCoach;
  if (JSON.stringify(prev.closedReview) !== JSON.stringify(next.closedReview)) delta.closedReview = next.closedReview;
  if (JSON.stringify(prev.smtFeedbackProfile ?? null) !== JSON.stringify(next.smtFeedbackProfile ?? null)) {
    delta.smtFeedbackProfile = next.smtFeedbackProfile ?? null;
  }
  if (next.fingerprint) delta.fingerprint = next.fingerprint;
  return delta;
}

export function applyConceptOverlayDelta(
  base: SyncConceptOverlayPayload,
  delta: SyncConceptOverlayDelta,
  currentTime: number,
): SyncConceptOverlayPayload | null {
  if (!delta.enabled) return null;

  const removedConceptSet = new Set(delta.conceptsRemovedIds ?? []);
  const conceptMap = new Map<string, ConceptObject>();
  for (const c of base.concepts) {
    if (!removedConceptSet.has(c.id)) conceptMap.set(c.id, c);
  }
  for (const c of delta.conceptsUpserted ?? []) {
    conceptMap.set(c.id, c);
  }

  const removedReactionSet = new Set(delta.reactionsRemovedIds ?? []);
  const reactionMap = new Map<string, ReactionEvent>();
  for (const r of base.reactions) {
    if (!removedReactionSet.has(r.id)) reactionMap.set(r.id, r);
  }
  for (const r of delta.reactionsUpserted ?? []) {
    reactionMap.set(r.id, r);
  }

  const merged: SyncConceptOverlayPayload = {
    enabled: true,
    mode: delta.mode ?? base.mode,
    practiceRevealed: delta.practiceRevealed ?? base.practiceRevealed,
    density: delta.density ?? base.density,
    showReactionNotes: delta.showReactionNotes ?? base.showReactionNotes,
    categories: delta.categories !== undefined ? delta.categories : base.categories,
    pairedSymbol: delta.pairedSymbol !== undefined ? delta.pairedSymbol : base.pairedSymbol,
    concepts: Array.from(conceptMap.values()),
    reactions: Array.from(reactionMap.values()),
    checklist: delta.checklist !== undefined ? delta.checklist : base.checklist,
    liveCoach: delta.liveCoach !== undefined ? delta.liveCoach : base.liveCoach,
    closedReview: delta.closedReview !== undefined ? delta.closedReview : base.closedReview,
    smtFeedbackProfile:
      delta.smtFeedbackProfile !== undefined ? delta.smtFeedbackProfile : base.smtFeedbackProfile,
    fingerprint: delta.fingerprint ?? base.fingerprint,
  };
  return clampConceptOverlayToReplayTime(merged, currentTime);
}

export interface SyncPayloadBase {
  kind?: SyncPayloadKind;
  seq?: number;
  baseSeq?: number;
  maxCandles?: number;
  symbol: string;
  timeframe: Timeframe;
  chartType: ChartType;
  currentTime: number;
  candles: CandleData[];
  candleDelta?: CandleData[];
  viewport?: SyncViewportRange | null;
  conceptOverlay?: SyncConceptOverlayPayload | null;
  conceptDelta?: SyncConceptOverlayDelta | null;
}

export interface PublishedSyncMeta {
  seq: number;
  symbol: string;
  timeframe: Timeframe;
  chartType: ChartType;
  currentTime: number;
  lastCandleTime: number;
  candleCount: number;
  conceptFingerprint?: string;
  lastConceptOverlay?: SyncConceptOverlayPayload | null;
}

/**
 * Builds either a lightweight `"delta"` payload (only changed/appended candles
 * since `prev.lastCandleTime` plus per-concept id/status deltas) or a `"full"`
 * snapshot (on initial load, symbol/TF/chartType change, rewind, jump, or resync).
 * When Concepts are OFF, emits zero concept payload (`undefined`).
 */
export function buildIncrementalSyncPayload<T extends SyncPayloadBase>(
  prev: PublishedSyncMeta | null,
  nextFull: T,
  forceFull = false,
): { payload: T; meta: PublishedSyncMeta } {
  const maxCandles = nextFull.maxCandles ?? SYNC_MAX_CANDLES;
  const safeCandles = clampCandlesToReplayTime(
    nextFull.candles,
    nextFull.currentTime,
    nextFull.timeframe,
    maxCandles,
  );
  const safeConceptOverlay = clampConceptOverlayToReplayTime(
    nextFull.conceptOverlay,
    nextFull.currentTime,
  );
  const conceptFingerprint = computeConceptOverlayFingerprint(safeConceptOverlay);
  const stampedOverlay = safeConceptOverlay
    ? { ...safeConceptOverlay, fingerprint: conceptFingerprint }
    : null;
  const seq = nextFull.seq ?? (prev ? prev.seq + 1 : 1);
  const lastCandleTime = safeCandles.length > 0 ? safeCandles[safeCandles.length - 1].time : 0;
  const meta: PublishedSyncMeta = {
    seq,
    symbol: nextFull.symbol,
    timeframe: nextFull.timeframe,
    chartType: nextFull.chartType,
    currentTime: nextFull.currentTime,
    lastCandleTime,
    candleCount: safeCandles.length,
    conceptFingerprint,
    lastConceptOverlay: stampedOverlay,
  };

  const canDelta =
    !forceFull &&
    prev !== null &&
    prev.seq > 0 &&
    prev.symbol === nextFull.symbol &&
    prev.timeframe === nextFull.timeframe &&
    prev.chartType === nextFull.chartType &&
    nextFull.currentTime >= prev.currentTime &&
    safeCandles.length >= prev.candleCount &&
    prev.lastCandleTime > 0 &&
    safeCandles.length > 0;

  if (canDelta) {
    const delta: CandleData[] = [];
    for (let i = safeCandles.length - 1; i >= 0; i--) {
      const c = safeCandles[i];
      if (c.time >= prev.lastCandleTime) delta.push(c);
      else break;
    }
    delta.reverse();

    if (delta.length > 0 && delta.length <= SYNC_MAX_DELTA_CANDLES) {
      const overlayUnchanged = prev.conceptFingerprint === conceptFingerprint;
      let conceptOverlayOut: SyncConceptOverlayPayload | null | undefined = undefined;
      let conceptDeltaOut: SyncConceptOverlayDelta | null | undefined = undefined;

      if (!overlayUnchanged) {
        if (!stampedOverlay) {
          // Transitioning ON -> OFF: explicitly clear remote overlay once
          conceptOverlayOut = null;
        } else if (prev.lastConceptOverlay && prev.lastConceptOverlay.enabled) {
          // True per-concept id/status delta
          conceptDeltaOut = buildConceptOverlayDelta(prev.lastConceptOverlay, stampedOverlay);
        } else {
          // Transitioning OFF -> ON: send full concept snapshot once
          conceptOverlayOut = stampedOverlay;
        }
      }

      const deltaPayload: T = {
        ...nextFull,
        kind: "delta",
        seq,
        baseSeq: prev.seq,
        maxCandles,
        candles: [],
        candleDelta: delta,
        conceptOverlay: conceptOverlayOut,
        conceptDelta: conceptDeltaOut,
      };
      return { payload: deltaPayload, meta };
    }
  }

  // Full snapshot: omit conceptOverlay entirely when Concepts are OFF (zero payload)
  const fullPayload: T = {
    ...nextFull,
    kind: "full",
    seq,
    baseSeq: undefined,
    maxCandles,
    candles: safeCandles,
    candleDelta: undefined,
    conceptOverlay: stampedOverlay ?? undefined,
    conceptDelta: undefined,
  };
  return { payload: fullPayload, meta };
}

export interface ApplySyncResult<T extends SyncPayloadBase> {
  status: "applied" | "ignored_stale" | "needs_resync";
  updateMode: "full" | "delta" | "none";
  state: T | null;
  appliedCandles: CandleData[];
  needsResync: boolean;
  reason?: string;
}

/**
 * Pure state-merger for both the server (materializing latest full snapshot for
 * new/reconnecting clients) and the remote chart (applying incremental ticks via
 * `series.update` or triggering a clean full resync on missed `seq`).
 */
export function applySyncPayload<T extends SyncPayloadBase>(
  current: T | null,
  incoming: T,
): ApplySyncResult<T> {
  const incomingSeq = typeof incoming.seq === "number" && Number.isFinite(incoming.seq) ? incoming.seq : 0;
  const currentSeq = current && typeof current.seq === "number" && Number.isFinite(current.seq) ? current.seq : 0;

  // Enforce monotonic seq ordering when both sides carry seq numbers
  if (current && incomingSeq > 0 && currentSeq > 0 && incomingSeq <= currentSeq) {
    return {
      status: "ignored_stale",
      updateMode: "none",
      state: current,
      appliedCandles: [],
      needsResync: false,
      reason: "stale_seq",
    };
  }

  const maxCandles = incoming.maxCandles ?? SYNC_MAX_CANDLES;
  const kind: SyncPayloadKind = incoming.kind === "delta" ? "delta" : "full";

  if (kind === "full") {
    const safeCandles = clampCandlesToReplayTime(
      incoming.candles,
      incoming.currentTime,
      incoming.timeframe,
      maxCandles,
    );
    const safeOverlay = clampConceptOverlayToReplayTime(
      incoming.conceptOverlay,
      incoming.currentTime,
    );
    const nextState: T = {
      ...incoming,
      kind: "full",
      candles: safeCandles,
      candleDelta: undefined,
      conceptOverlay: safeOverlay,
      conceptDelta: undefined,
    };
    return {
      status: "applied",
      updateMode: "full",
      state: nextState,
      appliedCandles: safeCandles,
      needsResync: false,
    };
  }

  // Delta path: verify contiguous baseSeq and matching instrument/timeframe/chartType
  if (!current) {
    return {
      status: "needs_resync",
      updateMode: "none",
      state: null,
      appliedCandles: [],
      needsResync: true,
      reason: "no_base_state",
    };
  }
  if (
    current.symbol !== incoming.symbol ||
    current.timeframe !== incoming.timeframe ||
    current.chartType !== incoming.chartType
  ) {
    return {
      status: "needs_resync",
      updateMode: "none",
      state: current,
      appliedCandles: [],
      needsResync: true,
      reason: "context_mismatch",
    };
  }
  if (incoming.baseSeq !== undefined && currentSeq > 0 && incoming.baseSeq !== currentSeq) {
    return {
      status: "needs_resync",
      updateMode: "none",
      state: current,
      appliedCandles: [],
      needsResync: true,
      reason: "missed_seq",
    };
  }
  if (incoming.currentTime < current.currentTime) {
    return {
      status: "needs_resync",
      updateMode: "none",
      state: current,
      appliedCandles: [],
      needsResync: true,
      reason: "rewind_in_delta",
    };
  }

  const rawDelta = Array.isArray(incoming.candleDelta) ? incoming.candleDelta : [];
  const safeDelta = clampCandlesToReplayTime(rawDelta, incoming.currentTime, incoming.timeframe, maxCandles);
  const merged = current.candles.slice();
  const applied: CandleData[] = [];

  for (const c of safeDelta) {
    const last = merged[merged.length - 1];
    if (!last || c.time > last.time) {
      merged.push(c);
      applied.push(c);
    } else if (c.time === last.time) {
      merged[merged.length - 1] = c;
      applied.push(c);
    } else {
      return {
        status: "needs_resync",
        updateMode: "none",
        state: current,
        appliedCandles: [],
        needsResync: true,
        reason: "out_of_order_candle",
      };
    }
  }

  const finalCandles = clampCandlesToReplayTime(merged, incoming.currentTime, incoming.timeframe, maxCandles);

  let nextOverlay: SyncConceptOverlayPayload | null;
  if (incoming.conceptDelta !== undefined) {
    if (incoming.conceptDelta === null || !incoming.conceptDelta.enabled) {
      nextOverlay = null;
    } else if (!current.conceptOverlay || !current.conceptOverlay.enabled) {
      return {
        status: "needs_resync",
        updateMode: "none",
        state: current,
        appliedCandles: [],
        needsResync: true,
        reason: "missing_concept_base",
      };
    } else {
      nextOverlay = applyConceptOverlayDelta(current.conceptOverlay, incoming.conceptDelta, incoming.currentTime);
    }
  } else if (incoming.conceptOverlay !== undefined) {
    nextOverlay = clampConceptOverlayToReplayTime(incoming.conceptOverlay, incoming.currentTime);
  } else {
    nextOverlay = clampConceptOverlayToReplayTime(current.conceptOverlay, incoming.currentTime);
  }

  const nextState: T = {
    ...incoming,
    kind: "full",
    candles: finalCandles,
    candleDelta: undefined,
    conceptOverlay: nextOverlay,
    conceptDelta: undefined,
  };

  return {
    status: "applied",
    updateMode: "delta",
    state: nextState,
    appliedCandles: applied,
    needsResync: false,
  };
}
