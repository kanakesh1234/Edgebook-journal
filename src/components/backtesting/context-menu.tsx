"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useBacktest } from "@/lib/backtesting/store";
import { uid } from "@/lib/utils";
import { TOOLS } from "@/lib/backtesting/drawings/tools";
import { emitChartCommand } from "./chart-bus";
import { fmtPrice } from "./drawings/render";
import { focusFirstItem, onMenuKeyDown } from "./tv-ui";
import { toast } from "./ej-toast";
import MobileSheet, { useMobileUI } from "./mobile-sheet";
import { isVirtualAutoDrawingId } from "@/lib/concept-engine/auto-mark";
import type { DrawingObject } from "@/lib/backtesting/types";

export interface ContextTarget {
  price: number;
  time: number;
  drawingId: string | null;
}

interface Props {
  target: ContextTarget;
  x: number;
  y: number;
  symbol: string;
  paneId?: string;
  canExpand?: boolean;
  isExpanded?: boolean;
  lastPrice: number | null;
  virtualDrawings?: DrawingObject[];
  onAdoptVirtual?: (d: DrawingObject, patch?: Partial<DrawingObject>) => DrawingObject | null;
  onDeleteVirtual?: (virtualId: string) => void;
  onDeleteUserDrawing?: (drawingId: string) => void;
  onLearnDrawing?: (drawingId: string) => void;
  onClose: () => void;
}

/** Right-click / touch long-press menu: place orders at price, add alerts/lines, manage drawings. */
export default function ChartContextMenu({
  target,
  x,
  y,
  symbol,
  paneId,
  canExpand = false,
  isExpanded = false,
  lastPrice,
  virtualDrawings = [],
  onAdoptVirtual,
  onDeleteVirtual,
  onDeleteUserDrawing,
  onLearnDrawing,
  onClose,
}: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const mobile = useMobileUI();
  const [pos, setPos] = useState<{ left: number; top: number }>(() => ({ left: Math.max(4, x), top: Math.max(4, y) }));
  const st = useBacktest.getState();
  const qty = st.orderQty;
  const canTrade = st.status === "paused" || st.status === "running";
  const drawing = target.drawingId
    ? (st.drawings[symbol] || []).find((d) => d.id === target.drawingId) ??
      virtualDrawings.find((d) => d.id === target.drawingId) ??
      null
    : null;
  const isVirtual = drawing ? isVirtualAutoDrawingId(drawing.id) : false;

  useEffect(() => { if (!mobile) focusFirstItem(ref.current); }, [mobile]);
  useEffect(() => {
    if (mobile) return;
    const away = (e: Event) => { if (!ref.current?.contains(e.target as Node)) onClose(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("pointerdown", away, true);
    window.addEventListener("keydown", key);
    window.addEventListener("wheel", onClose, { passive: true });
    return () => {
      window.removeEventListener("pointerdown", away, true);
      window.removeEventListener("keydown", key);
      window.removeEventListener("wheel", onClose);
    };
  }, [onClose, mobile]);

  const run = (fn: () => void) => () => { fn(); onClose(); };
  const p = target.price;
  const above = lastPrice !== null && p > lastPrice;
  const price = fmtPrice(p);

  const items: Array<{ label: string; hint?: string; onClick: () => void; disabled?: boolean; danger?: boolean } | "sep"> = [];

  if (drawing) {
    if (onLearnDrawing && isVirtual) {
      items.push({ label: `Learn · ${drawing.label || TOOLS[drawing.type].label}`, onClick: run(() => onLearnDrawing(drawing.id)) });
    }
    items.push(
      {
        label: `Clone ${TOOLS[drawing.type].label.toLowerCase()}`,
        hint: "Ctrl+V",
        onClick: run(() => {
          if (isVirtual) {
            const copy: DrawingObject = { ...drawing, id: uid("drw"), locked: false };
            st.addDrawing(symbol, copy);
            st.selectDrawing(copy.id);
          } else {
            st.cloneDrawing(symbol, drawing.id);
          }
        }),
      },
      {
        label: drawing.locked ? "Unlock" : "Lock",
        onClick: run(() => {
          if (isVirtual) onAdoptVirtual?.(drawing, { locked: !drawing.locked });
          else st.updateDrawing(symbol, drawing.id, { locked: !drawing.locked });
        }),
      },
      {
        label: "Hide",
        onClick: run(() => {
          if (isVirtual) onAdoptVirtual?.(drawing, { hidden: true });
          else st.updateDrawing(symbol, drawing.id, { hidden: true });
        }),
      },
      {
        label: "Remove",
        hint: "Del",
        danger: true,
        disabled: !!drawing.locked,
        onClick: run(() => {
          if (isVirtual) {
            onDeleteVirtual?.(drawing.id);
            st.selectDrawing(null);
          } else {
            st.removeDrawing(symbol, drawing.id);
            onDeleteUserDrawing?.(drawing.id);
          }
        }),
      },
      "sep",
    );
  }

  if (lastPrice !== null) {
    items.push(
      { label: `Buy ${qty} ${symbol} @ market`, hint: "Shift+B", disabled: !canTrade, onClick: run(() => st.placeOrder("buy", qty, { symbol })) },
      { label: `Sell ${qty} ${symbol} @ market`, hint: "Shift+S", disabled: !canTrade, onClick: run(() => st.placeOrder("sell", qty, { symbol })) },
    );
    if (above) {
      items.push(
        { label: `Sell ${qty} ${symbol} @ ${price} limit`, disabled: !canTrade, onClick: run(() => st.placeOrder("sell", qty, { symbol, type: "limit", price: p })) },
        { label: `Buy ${qty} ${symbol} @ ${price} stop`, disabled: !canTrade, onClick: run(() => st.placeOrder("buy", qty, { symbol, type: "stop", price: p })) },
      );
    } else {
      items.push(
        { label: `Buy ${qty} ${symbol} @ ${price} limit`, disabled: !canTrade, onClick: run(() => st.placeOrder("buy", qty, { symbol, type: "limit", price: p })) },
        { label: `Sell ${qty} ${symbol} @ ${price} stop`, disabled: !canTrade, onClick: run(() => st.placeOrder("sell", qty, { symbol, type: "stop", price: p })) },
      );
    }
    items.push("sep");
  }

  items.push(
    { label: `Copy price ${price}`, onClick: run(() => { void navigator.clipboard?.writeText(p.toFixed(2)).then(() => toast({ text: `Copied ${price}` })).catch(() => {}); }) },
    "sep",
    {
      label: `Add alert on ${symbol} at ${price}`, 
      onClick: run(() => { st.addAlert(symbol, p, lastPrice !== null && p < lastPrice ? "down" : "up"); toast({ text: `Alert set · ${symbol} at ${price}` }); }),
    },
    {
      label: `Draw horizontal line at ${price}`,
      onClick: run(() => {
        const def = TOOLS["horizontal-line"];
        st.addDrawing(symbol, { id: uid("drw"), type: "horizontal-line", points: [{ time: target.time, price: p }], color: def.color, lineWidth: def.lineWidth });
      }),
    },
    "sep",
    { label: "Reset chart view", hint: "Alt+R", onClick: run(() => emitChartCommand({ type: "reset" })) },
    { label: st.drawingsHidden ? "Show all drawings" : "Hide all drawings", onClick: run(() => st.setDrawingsHidden(!st.drawingsHidden)) },
  );
  const drawCount = (st.drawings[symbol] || []).length;
  if (drawCount > 0) items.push({ label: `Remove ${drawCount} drawing${drawCount === 1 ? "" : "s"}`, danger: true, onClick: run(() => { st.clearDrawings(symbol); toast({ kind: "info", text: `Removed ${drawCount} drawing${drawCount === 1 ? "" : "s"}`, action: { label: "Undo", run: () => useBacktest.getState().undoDrawing(symbol) } }); }) });
  if (canExpand && paneId) {
    items.push(
      "sep",
      isExpanded
        ? { label: "Restore Layout", hint: "Esc", onClick: run(() => st.restoreLayout()) }
        : { label: "Expand Chart", onClick: run(() => st.expandPane(paneId)) },
    );
  }
  items.push(
    "sep",
    {
      label: "Show QR",
      onClick: run(() => {
        const rect = ref.current?.getBoundingClientRect();
        emitChartCommand({
          type: "show-qr",
          paneId: paneId ?? "pane-1",
          x: rect ? rect.left : x,
          y: rect ? rect.top : y,
        });
      }),
    },
    { label: "Settings…", onClick: run(() => emitChartCommand({ type: "settings", paneId })) },
  );

  useLayoutEffect(() => {
    if (mobile) return;
    const el = ref.current;
    if (!el) return;
    const maxL = Math.max(8, window.innerWidth - el.offsetWidth - 8);
    const maxT = Math.max(8, window.innerHeight - el.offsetHeight - 8);
    setPos({
      left: Math.max(8, Math.min(x, maxL)),
      top: Math.max(8, Math.min(y, maxT)),
    });
  }, [x, y, items.length, mobile]);

  if (mobile) {
    return (
      <MobileSheet open onClose={onClose} title={`${symbol} @ ${price}`}>
        <div role="menu" aria-label="Chart actions">
          {items.map((it, i) =>
            it === "sep" ? <div key={i} className="tv-menu-sep" role="separator" /> : (
              <button key={i} type="button" role="menuitem" className={`ej-sheet-row${it.danger ? " is-danger" : ""}`} disabled={it.disabled} onClick={it.onClick}>
                <span style={{ flex: 1 }}>{it.label}</span>
                {it.hint && <kbd style={{ fontSize: 11, color: "var(--tv-muted)" }}>{it.hint}</kbd>}
              </button>
            ),
          )}
        </div>
      </MobileSheet>
    );
  }

  const menuEl = (
    <div ref={ref} className="tv-menu tv-ctx" role="menu" aria-label="Chart actions" onKeyDown={(e) => onMenuKeyDown(e, ref.current, onClose)} style={{ position: "fixed", left: pos.left, top: pos.top, zIndex: 9995 }} onContextMenu={(e) => e.preventDefault()}>
      {items.map((it, i) =>
        it === "sep" ? <div key={i} className="tv-menu-sep" role="separator" /> : (
          <button key={i} type="button" role="menuitem" className={`tv-menu-item${it.danger ? " is-danger" : ""}`} disabled={it.disabled} onClick={it.onClick}>
            <span className="ej-clip" data-tip={it.label.length > 34 ? it.label : undefined}>{it.label}</span>
            {it.hint && <kbd>{it.hint}</kbd>}
          </button>
        ),
      )}
    </div>
  );

  if (typeof document !== "undefined") {
    const portalTarget = document.querySelector(".tv-root") ?? document.body;
    return createPortal(menuEl, portalTarget);
  }
  return menuEl;
}
