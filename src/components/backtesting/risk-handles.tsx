"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { IChartApi, ISeriesApi, SeriesType } from "lightweight-charts";
import type { CandleData } from "@/lib/backtesting/data/types";
import { useBacktest } from "@/lib/backtesting/store";
import { formatMoney } from "@/lib/format";
import { fmtPrice } from "./drawings/render";
import { usePhoneLayout } from "./mobile-sheet";

/** Live (mid-drag / just-released) state shared with the chart's pointer handlers. */
export interface LiveHandle {
  price: number;
  origin: number;
  dragging: boolean;
  magnet: { label: string; price: number } | null;
  settleAt: number;
}

interface Item {
  key: string; // `${kind}:${id}` — same key the chart's drag code uses
  id: string;
  kind: "sl" | "tp" | "order";
  price: number;
  entry?: number;
  long: boolean;
  qty: number;
  tag: string;
}

interface Props {
  symbol: string;
  chartRef: React.MutableRefObject<IChartApi | null>;
  seriesRef: React.MutableRefObject<ISeriesApi<SeriesType> | null>;
  candlesRef: React.MutableRefObject<CandleData[]>;
  liveRef: React.MutableRefObject<Record<string, LiveHandle>>;
  hoverRef: React.MutableRefObject<string | null>;
  pointValue: number;
  epoch: number;
  onRemove: (id: string, kind: "sl" | "tp") => void;
  onStartDrag?: (id: string, kind: "sl" | "tp" | "order", e: React.PointerEvent) => void;
}

const sign = (n: number) => (n >= 0 ? "+" : "−");
const setText = (el: Element | null, s: string) => { if (el && el.textContent !== s) el.textContent = s; };

/**
 * Apple-style draggable risk handles: frosted glass pills, live dollar amount + projected
 * account balance, subtle guides and entry→level zones for every Stop / Target / pending order.
 * Supports direct touch/pen/mouse dragging right from the pill on iPhone, iPad, and desktop.
 */
export default function RiskHandles({
  symbol, chartRef, seriesRef, candlesRef, liveRef, hoverRef, pointValue, epoch, onRemove, onStartDrag,
}: Props) {
  const positions = useBacktest((s) => s.openPositions);
  const orders = useBacktest((s) => s.pendingOrders);
  const balance = useBacktest((s) => s.accountState?.balance ?? null);
  const balanceRef = useRef<number | null>(balance);
  balanceRef.current = balance;
  const rootRef = useRef<HTMLDivElement>(null);
  const { isPhone } = usePhoneLayout();
  const isPhoneRef = useRef(isPhone);
  isPhoneRef.current = isPhone;
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const tapStartRef = useRef<{ x: number; y: number; key: string } | null>(null);

  useEffect(() => {
    if (!isPhone || !expandedKey) return;
    const onDown = (e: PointerEvent) => {
      if (rootRef.current?.contains(e.target as Node)) return;
      setExpandedKey(null);
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [isPhone, expandedKey]);

  const items = useMemo<Item[]>(() => {
    const out: Item[] = [];
    for (const p of positions) {
      if (p.symbol !== symbol) continue;
      const long = p.side === "buy";
      if (p.stopLoss) out.push({ key: `sl:${p.orderId}`, id: p.orderId, kind: "sl", price: p.stopLoss, entry: p.entryPrice, long, qty: p.quantity, tag: "SL" });
      if (p.takeProfit) out.push({ key: `tp:${p.orderId}`, id: p.orderId, kind: "tp", price: p.takeProfit, entry: p.entryPrice, long, qty: p.quantity, tag: "TP" });
    }
    for (const o of orders) {
      if (o.symbol !== symbol || !o.price) continue;
      out.push({ key: `order:${o.id}`, id: o.id, kind: "order", price: o.price, long: o.side === "buy", qty: o.quantity, tag: `${o.side === "buy" ? "Buy" : "Sell"} ${o.type}` });
    }
    return out;
  }, [positions, orders, symbol]);

  const has = items.length > 0;

  // Prevent iOS Safari / iPadOS native scroll/pan from hijacking touch drags on SL/TP/order pills.
  useEffect(() => {
    const root = rootRef.current;
    if (!root || !has) return;
    const blockTouch = (e: TouchEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target.closest(".ej-rh-x")) return;
      if (target.closest(".ej-rh-label")) {
        e.preventDefault();
      }
    };
    root.addEventListener("touchstart", blockTouch, { passive: false });
    root.addEventListener("touchmove", blockTouch, { passive: false });
    return () => {
      root.removeEventListener("touchstart", blockTouch);
      root.removeEventListener("touchmove", blockTouch);
    };
  }, [has]);

  useEffect(() => {
    if (!has) return;
    let raf = 0;
    const loop = () => {
      const series = seriesRef.current, chart = chartRef.current, root = rootRef.current;
      if (series && chart && root) {
        const { width: pw, height: ph } = chart.paneSize();
        if (root.style.width !== `${pw}px`) root.style.width = `${pw}px`;
        const last = candlesRef.current.at(-1)?.close;
        const ptag = root.parentElement?.querySelector<HTMLElement>(".tv-ptag");
        const now = performance.now();
        const phoneMode = isPhoneRef.current;
        const curBalance = balanceRef.current;

        const occupiedYs: number[] = [];
        let maxChipY = ph - 14;
        if (phoneMode) {
          const ptagEls = root.parentElement?.querySelectorAll<HTMLElement>(".tv-ptag") ?? [];
          for (const pt of Array.from(ptagEls)) {
            if (pt.style.display === "none") continue;
            const py = parseFloat(pt.dataset.renderedY || "NaN");
            if (Number.isFinite(py)) occupiedYs.push(py);
          }
          const replayEl = document.querySelector<HTMLElement>(".tv-replay");
          if (replayEl) {
            const rRect = replayEl.getBoundingClientRect();
            const rootRect = root.getBoundingClientRect();
            if (rRect.width > 0 && rRect.right > rootRect.right - 140) {
              const relTop = rRect.top - rootRect.top - 16;
              if (relTop > 40 && relTop < maxChipY) maxChipY = relTop;
            }
          }
        }

        for (const el of Array.from(root.children) as HTMLElement[]) {
          const key = el.dataset.key || "";
          let live: LiveHandle | undefined = liveRef.current[key];
          const dp = parseFloat(el.dataset.price || "NaN");
          if (live && !live.dragging && Math.abs(live.price - dp) < 1e-9) { delete liveRef.current[key]; live = undefined; }
          const price = live ? live.price : dp;
          const y = series.priceToCoordinate(price);
          if (y === null || y < -6 || y > ph + 6) { el.style.display = "none"; continue; }
          const yy = Math.round(y);
          el.style.display = "block";
          el.style.transform = `translate3d(0,${yy}px,0)`;

          const kind = el.dataset.kind;
          const dragging = !!live?.dragging;
          el.classList.toggle("is-drag", dragging);
          el.classList.toggle("is-hover", !dragging && hoverRef.current === key);
          el.classList.toggle("is-settle", !!live && !live.dragging && now - live.settleAt < 460);

          setText(el.querySelector(".ej-rh-price"), fmtPrice(price));

          const entry = parseFloat(el.dataset.entry || "NaN");
          const qty = parseFloat(el.dataset.qty || "1");
          const long = el.dataset.long === "1";
          const pnlEl = el.querySelector(".ej-rh-pnl");
          const balEl = el.querySelector(".ej-rh-bal");
          const ptsEl = el.querySelector(".ej-rh-pts");
          const zone = el.querySelector<HTMLElement>(".ej-rh-zone");
          let ey: number | null = null;
          if (kind !== "order" && Number.isFinite(entry)) {
            const pts = long ? price - entry : entry - price;
            const money = pts * pointValue * qty;
            setText(pnlEl, `${sign(money)}${formatMoney(Math.abs(money), "USD", { decimals: 2 })}`);
            setText(balEl, curBalance !== null ? `Bal ${formatMoney(curBalance + money, "USD", { decimals: 2 })}` : "");
            setText(ptsEl, `${sign(pts)}${Math.abs(pts).toFixed(2)} pts`);
            ey = series.priceToCoordinate(entry);
          } else {
            setText(pnlEl, "");
            setText(balEl, "");
            setText(ptsEl, last !== undefined ? `${sign(price - last)}${Math.abs(price - last).toFixed(2)} from last` : "");
          }
          if (zone) {
            if (ey === null) zone.style.display = "none";
            else {
              zone.style.display = "block";
              zone.style.top = `${Math.min(0, ey - y)}px`;
              zone.style.height = `${Math.abs(ey - y)}px`;
            }
          }

          const ghost = el.querySelector<HTMLElement>(".ej-rh-ghost");
          if (ghost) {
            const oy = live && dragging ? series.priceToCoordinate(live.origin) : null;
            if (oy === null) ghost.style.display = "none";
            else { ghost.style.display = "block"; ghost.style.transform = `translateY(${Math.round(oy) - yy}px)`; }
          }

          const snap = el.querySelector<HTMLElement>(".ej-rh-snap");
          if (snap) {
            const m = dragging ? live?.magnet : null;
            snap.classList.toggle("is-on", !!m);
            if (m) setText(snap.querySelector("span"), `${m.label} ${fmtPrice(m.price)}`);
          }

          const label = el.querySelector<HTMLElement>(".ej-rh-label");
          if (label) {
            if (phoneMode && !dragging) {
              let targetY = Math.max(24, Math.min(maxChipY, yy));
              const MIN_GAP = 32;
              for (let pass = 0; pass < 4; pass++) {
                let bumped = false;
                for (const occ of occupiedYs) {
                  if (Math.abs(targetY - occ) < MIN_GAP) {
                    targetY = targetY >= occ ? occ + MIN_GAP : occ - MIN_GAP;
                    targetY = Math.max(24, Math.min(maxChipY, targetY));
                    bumped = true;
                  }
                }
                if (!bumped) break;
              }
              occupiedYs.push(targetY);
              const dy = targetY - yy;
              const rs = "6px";
              if (label.style.right !== rs) label.style.right = rs;
              label.style.marginTop = dy !== 0 ? `${dy}px` : "";
            } else if (phoneMode && dragging) {
              // While actively dragging on phone, pin chip directly to the live line Y for 1:1 finger tracking.
              const rs = "6px";
              if (label.style.right !== rs) label.style.right = rs;
              label.style.marginTop = "";
            } else {
              label.style.marginTop = "";
              let near = false;
              if (ptag && Number.isFinite(entry)) {
                const eyy = series.priceToCoordinate(entry);
                near = eyy !== null && Math.abs(eyy - y) < 36;
              }
              const right = near && ptag ? ptag.offsetWidth + 20 : 12;
              const rs = `${right}px`;
              if (label.style.right !== rs) label.style.right = rs;
            }
          }
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [has, chartRef, seriesRef, candlesRef, liveRef, hoverRef, pointValue, epoch]);

  if (!has) return null;
  return (
    <div ref={rootRef} className={`ej-rh-root${isPhone ? " is-phone" : ""}`} aria-hidden={!isPhone}>
      {items.map((it) => {
        const isExpanded = !isPhone || expandedKey === it.key;
        return (
          <div
            key={it.key}
            className={`ej-rh ${it.kind}${isPhone && !isExpanded ? " is-chip-compact" : ""}${isPhone && isExpanded ? " is-chip-expanded" : ""}`}
            data-key={it.key}
            data-kind={it.kind}
            data-price={it.price}
            data-entry={it.entry ?? ""}
            data-qty={it.qty}
            data-long={it.long ? "1" : "0"}
          >
            <i className="ej-rh-zone" />
            <i className="ej-rh-ghost" />
            <i className="ej-rh-line" />
            <div
              className="ej-rh-label"
              onPointerDown={(e) => {
                if ((e.target as HTMLElement | null)?.closest(".ej-rh-x")) return;
                if (e.button !== 0 && e.pointerType === "mouse") return;
                tapStartRef.current = { x: e.clientX, y: e.clientY, key: it.key };
                onStartDrag?.(it.id, it.kind, e);
              }}
              onClick={
                isPhone
                  ? (e) => {
                      e.stopPropagation();
                      const start = tapStartRef.current;
                      tapStartRef.current = null;
                      // Only toggle expand on a stationary tap, not after a drag release.
                      if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 6) return;
                      setExpandedKey((cur) => (cur === it.key ? null : it.key));
                    }
                  : undefined
              }
            >
              <span className="ej-rh-grip" aria-hidden="true" />
              <span className="ej-rh-kind">{it.tag}</span>
              <span className="ej-rh-pnl" />
              <span className="ej-rh-bal" />
              <span className="ej-rh-price" />
              <span className="ej-rh-pts" />
              {it.kind !== "order" && (
                <button
                  type="button"
                  className="ej-rh-x"
                  data-tip={it.kind === "sl" ? "Remove stop loss" : "Remove take profit"}
                  aria-label={it.kind === "sl" ? "Remove stop loss" : "Remove take profit"}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    onRemove(it.id, it.kind as "sl" | "tp");
                    setExpandedKey(null);
                  }}
                >
                  ×
                </button>
              )}
            </div>
            <div className="ej-rh-snap"><i /><span /></div>
          </div>
        );
      })}
    </div>
  );
}
