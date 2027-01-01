"use client";

import { useState } from "react";
import { useBacktest, type ActiveTool } from "@/lib/backtesting/store";
import { SWATCHES, TOOLS } from "@/lib/backtesting/drawings/tools";
import type { DrawingLineStyle, DrawingObject, DrawingToolType } from "@/lib/backtesting/types";
import { isVirtualAutoDrawingId } from "@/lib/concept-engine/auto-mark";
import { uid } from "@/lib/utils";
import { I } from "./tv-icons";
import { toast } from "./ej-toast";
import MobileSheet, { useMobileUI } from "./mobile-sheet";

export interface DrawingToolbarStore {
  selectedDrawingId: string | null;
  drawings: DrawingObject[] | undefined;
  globalLock: boolean;
  activeTool?: ActiveTool;
  toolStyles?: Partial<Record<DrawingToolType, Partial<DrawingObject>>>;
  updateDrawing: (symbol: string, id: string, patch: Partial<DrawingObject>, record?: boolean) => void;
  removeDrawing: (symbol: string, id: string) => void;
  cloneDrawing: (symbol: string, id: string) => void;
  addDrawing: (symbol: string, d: DrawingObject) => void;
  selectDrawing: (id: string | null) => void;
  setToolStyle: (tool: DrawingToolType, patch: Partial<DrawingObject>) => void;
  undoDrawing: (symbol: string) => void;
}

interface DrawingToolbarProps {
  symbol: string;
  store?: DrawingToolbarStore;
  virtualDrawings?: DrawingObject[];
  onAdoptVirtual?: (d: DrawingObject, patch?: Partial<DrawingObject>) => DrawingObject | null;
  onDeleteVirtual?: (virtualId: string) => void;
  onDeleteUserDrawing?: (drawingId: string) => void;
  onLearnSelected?: (drawingId: string) => void;
  hasLearnForSelected?: boolean;
}

/** Floating properties bar shown when a drawing is selected (colour, width, style, lock, clone, delete). */
export default function DrawingToolbar({
  symbol,
  store,
  virtualDrawings = [],
  onAdoptVirtual,
  onDeleteVirtual,
  onDeleteUserDrawing,
  onLearnSelected,
  hasLearnForSelected = false,
}: DrawingToolbarProps) {
  if (store) {
    return (
      <DrawingToolbarInner
        symbol={symbol}
        store={store}
        virtualDrawings={virtualDrawings}
        onAdoptVirtual={onAdoptVirtual}
        onDeleteVirtual={onDeleteVirtual}
        onDeleteUserDrawing={onDeleteUserDrawing}
        onLearnSelected={onLearnSelected}
        hasLearnForSelected={hasLearnForSelected}
      />
    );
  }
  return (
    <ConnectedDrawingToolbar
      symbol={symbol}
      virtualDrawings={virtualDrawings}
      onAdoptVirtual={onAdoptVirtual}
      onDeleteVirtual={onDeleteVirtual}
      onDeleteUserDrawing={onDeleteUserDrawing}
      onLearnSelected={onLearnSelected}
      hasLearnForSelected={hasLearnForSelected}
    />
  );
}

function ConnectedDrawingToolbar(props: Omit<DrawingToolbarProps, "store">) {
  const { symbol } = props;
  const selectedDrawingId = useBacktest((s) => s.selectedDrawingId);
  const drawings = useBacktest((s) => s.drawings[symbol]);
  const updateDrawing = useBacktest((s) => s.updateDrawing);
  const removeDrawing = useBacktest((s) => s.removeDrawing);
  const cloneDrawing = useBacktest((s) => s.cloneDrawing);
  const addDrawing = useBacktest((s) => s.addDrawing);
  const selectDrawing = useBacktest((s) => s.selectDrawing);
  const setToolStyle = useBacktest((s) => s.setToolStyle);
  const globalLock = useBacktest((s) => s.drawingsLocked);
  const undoDrawing = useBacktest((s) => s.undoDrawing);
  const activeTool = useBacktest((s) => s.activeDrawingTool);
  const toolStyles = useBacktest((s) => s.toolStyles);

  return (
    <DrawingToolbarInner
      {...props}
      store={{
        selectedDrawingId,
        drawings,
        globalLock,
        activeTool,
        toolStyles,
        updateDrawing,
        removeDrawing,
        cloneDrawing,
        addDrawing,
        selectDrawing,
        setToolStyle,
        undoDrawing,
      }}
    />
  );
}

function DrawingToolbarInner({
  symbol,
  store,
  virtualDrawings = [],
  onAdoptVirtual,
  onDeleteVirtual,
  onDeleteUserDrawing,
  onLearnSelected,
  hasLearnForSelected = false,
}: Omit<DrawingToolbarProps, "store"> & { store: DrawingToolbarStore }) {
  const {
    selectedDrawingId: selectedId,
    drawings,
    updateDrawing,
    removeDrawing,
    cloneDrawing,
    addDrawing,
    selectDrawing,
    setToolStyle,
    globalLock,
    undoDrawing,
    activeTool,
    toolStyles,
  } = store;
  const [open, setOpen] = useState<null | "color" | "width" | "style">(null);
  const mobile = useMobileUI();

  const d =
    (drawings || []).find((x) => x.id === selectedId) ??
    virtualDrawings.find((x) => x.id === selectedId);
  const activeToolType =
    !d && activeTool && activeTool in TOOLS ? (activeTool as DrawingToolType) : null;
  if (!d && !activeToolType) return null;

  const isToolDefault = !d && activeToolType !== null;
  const toolType = d ? d.type : activeToolType!;
  const isVirtual = d ? isVirtualAutoDrawingId(d.id) : false;
  const def = TOOLS[toolType];
  const locked = d ? !!d.locked || globalLock : false;
  const savedStyle = toolStyles?.[toolType] ?? {};
  const curColor = d ? d.color : (savedStyle.color ?? def.color);
  const curLineWidth = d ? d.lineWidth : (savedStyle.lineWidth ?? def.lineWidth);
  const curLineStyle: DrawingLineStyle = d
    ? (d.lineStyle ?? "solid")
    : (savedStyle.lineStyle ?? "solid");
  const curFillOpacity = d
    ? (d.fillOpacity ?? def.fillOpacity ?? 0.15)
    : (savedStyle.fillOpacity ?? def.fillOpacity ?? 0.15);
  const curFontSize = d ? (d.fontSize ?? 14) : (savedStyle.fontSize ?? 14);

  const patch = (p: Partial<DrawingObject>) => {
    if (isToolDefault) {
      setToolStyle(toolType, p);
      setOpen(null);
      return;
    }
    if (!d) return;
    if (isVirtual) {
      onAdoptVirtual?.(d, p);
      setOpen(null);
      return;
    }
    updateDrawing(symbol, d.id, p, true);
    setToolStyle(d.type, p);
    setOpen(null);
  };

  const handleClone = () => {
    if (!d) return;
    if (isVirtual) {
      const copy: DrawingObject = { ...d, id: uid("drw"), locked: false };
      addDrawing(symbol, copy);
      selectDrawing(copy.id);
      toast({ text: `${d.label || def.label} cloned` });
      return;
    }
    cloneDrawing(symbol, d.id);
    toast({ text: `${def.label} cloned` });
  };

  const handleToggleLock = () => {
    if (!d) return;
    if (isVirtual) {
      onAdoptVirtual?.(d, { locked: !d.locked });
      return;
    }
    updateDrawing(symbol, d.id, { locked: !d.locked });
  };

  const handleHide = () => {
    if (!d) return;
    if (isVirtual) {
      const adopted = onAdoptVirtual?.(d, { hidden: true });
      if (adopted) {
        toast({
          kind: "info",
          text: `${d.label || def.label} hidden`,
          action: { label: "Show", run: () => updateDrawing(symbol, adopted.id, { hidden: false }) },
        });
      }
      return;
    }
    updateDrawing(symbol, d.id, { hidden: true });
    toast({
      kind: "info",
      text: `${def.label} hidden`,
      action: { label: "Show", run: () => updateDrawing(symbol, d.id, { hidden: false }) },
    });
  };

  const handleRemove = () => {
    if (!d) return;
    if (isVirtual) {
      onDeleteVirtual?.(d.id);
      selectDrawing(null);
      toast({ kind: "info", text: `${d.label || "Auto-mark"} removed` });
      return;
    }
    removeDrawing(symbol, d.id);
    onDeleteUserDrawing?.(d.id);
    toast({
      kind: "info",
      text: `${def.label} removed`,
      action: { label: "Undo", run: () => undoDrawing(symbol) },
    });
  };

  const hasStroke = toolType !== "emoji";
  const hasFill = def.fillOpacity !== undefined;
  const isText = toolType === "text";

  return (
    <div className="tv-dtb" role="toolbar" aria-label={`${def.label} properties`} onPointerDown={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === "Escape" && open) { e.stopPropagation(); setOpen(null); } }}>
      <span className="tv-dtb-name">{d && isVirtual ? (d.label || `Auto · ${def.label}`) : def.label}</span>
      {isVirtual && (
        <span
          style={{
            fontSize: 9.5,
            fontWeight: 600,
            padding: "1px 5px",
            borderRadius: 999,
            background: "rgba(16, 185, 129, 0.16)",
            color: "#10B981",
            letterSpacing: "0.03em",
          }}
        >
          AUTO
        </span>
      )}
      {d && hasLearnForSelected && onLearnSelected && (
        <button
          type="button"
          className="tv-tbtn"
          data-tip="Explain this concept"
          aria-label="Explain this concept"
          style={{ fontSize: 11, fontWeight: 600, padding: "0 7px", color: "#38BDF8" }}
          onClick={() => onLearnSelected(d.id)}
        >
          Learn
        </button>
      )}
      <i className="tv-dtb-sep" />

      <div className="tv-dtb-group">
        <button type="button" className="tv-tbtn" data-tip="Color" aria-label="Color" aria-haspopup="menu" aria-expanded={open === "color"} disabled={locked} onClick={() => setOpen(open === "color" ? null : "color")}>
          <span className="tv-swatch" style={{ background: curColor }} />
        </button>
        {!mobile && open === "color" && (
          <div className="tv-menu tv-pop tv-swatches" role="menu" aria-label="Color">
            {SWATCHES.map((c) => (
              <button key={c} type="button" role="menuitemradio" aria-checked={curColor.toLowerCase() === c.toLowerCase()} className={`tv-swatch-btn${curColor.toLowerCase() === c.toLowerCase() ? " is-on" : ""}`} style={{ background: c }} onClick={() => patch({ color: c })} aria-label={c} />
            ))}
            <input type="color" className="tv-color-input" aria-label="Custom color" value={/^#[0-9a-f]{6}$/i.test(curColor) ? curColor : "#2962ff"} onChange={(e) => patch({ color: e.target.value })} />
            {hasFill && (
              <label className="tv-opacity">
                Fill
                <input type="range" aria-label="Fill opacity" min={0} max={0.6} step={0.05} value={curFillOpacity} onChange={(e) => patch({ fillOpacity: Number(e.target.value) })} />
              </label>
            )}
          </div>
        )}
      </div>

      {hasStroke && !isText && (
        <>
          <div className="tv-dtb-group">
            <button type="button" className="tv-tbtn tv-tbtn-wide" data-tip="Line width" aria-label={`Line width ${curLineWidth}px`} aria-haspopup="menu" aria-expanded={open === "width"} disabled={locked} onClick={() => setOpen(open === "width" ? null : "width")}>
              <span className="tv-width-preview" style={{ height: Math.min(6, curLineWidth) }} />
              <span className="tv-tbtn-num ej-num">{curLineWidth}px</span>
            </button>
            {!mobile && open === "width" && (
              <div className="tv-menu tv-pop" role="menu" aria-label="Line width">
                {[1, 2, 3, 4].map((w) => (
                  <button key={w} type="button" role="menuitemradio" aria-checked={curLineWidth === w} className={`tv-menu-item${curLineWidth === w ? " is-active" : ""}`} onClick={() => patch({ lineWidth: w })}>
                    <span><span className="tv-width-preview" style={{ height: w, width: 48 }} /><span className="ej-num">{w}px</span></span>{curLineWidth === w && <I name="check" size={16} />}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="tv-dtb-group">
            <button type="button" className="tv-tbtn" data-tip="Line style" aria-label="Line style" aria-haspopup="menu" aria-expanded={open === "style"} disabled={locked} onClick={() => setOpen(open === "style" ? null : "style")}>
              <I name="lineStyle" size={20} />
            </button>
            {!mobile && open === "style" && (
              <div className="tv-menu tv-pop" role="menu" aria-label="Line style">
                {(["solid", "dashed", "dotted"] as DrawingLineStyle[]).map((s) => (
                  <button key={s} type="button" role="menuitemradio" aria-checked={curLineStyle === s} className={`tv-menu-item${curLineStyle === s ? " is-active" : ""}`} onClick={() => patch({ lineStyle: s })}>
                    <span><span className="tv-style-preview" style={{ borderTopStyle: s }} /><span style={{ textTransform: "capitalize" }}>{s}</span></span>{curLineStyle === s && <I name="check" size={16} />}
                  </button>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {mobile && (
        <MobileSheet
          open={open !== null}
          onClose={() => setOpen(null)}
          title={open === "color" ? "Color & fill" : open === "width" ? "Line width" : open === "style" ? "Line style" : undefined}
        >
          {open === "color" && (
            <div style={{ padding: "8px 16px 20px", display: "grid", gap: 14 }}>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 10 }}>
                {SWATCHES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={c}
                    className={`tv-swatch-btn${curColor.toLowerCase() === c.toLowerCase() ? " is-on" : ""}`}
                    style={{ background: c, width: "100%", height: 42 }}
                    onClick={() => patch({ color: c })}
                  />
                ))}
              </div>
              <label style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 14 }}>
                <span>Custom color</span>
                <input type="color" className="tv-color-input" style={{ width: 64, height: 38 }} aria-label="Custom color" value={/^#[0-9a-f]{6}$/i.test(curColor) ? curColor : "#2962ff"} onChange={(e) => patch({ color: e.target.value })} />
              </label>
              {hasFill && (
                <label className="tv-opacity" style={{ display: "grid", gap: 6, fontSize: 14 }}>
                  <span>Fill opacity ({Math.round(curFillOpacity * 100)}%)</span>
                  <input type="range" aria-label="Fill opacity" min={0} max={0.6} step={0.05} value={curFillOpacity} onChange={(e) => patch({ fillOpacity: Number(e.target.value) })} />
                </label>
              )}
            </div>
          )}
          {open === "width" && (
            <div role="menu">
              {[1, 2, 3, 4].map((w) => (
                <button key={w} type="button" role="menuitemradio" aria-checked={curLineWidth === w} className={`ej-sheet-row${curLineWidth === w ? " is-on" : ""}`} onClick={() => patch({ lineWidth: w })}>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 12, flex: 1 }}><span className="tv-width-preview" style={{ height: w, width: 64, background: "currentColor", display: "inline-block" }} /><span className="ej-num">{w}px</span></span>
                  {curLineWidth === w && <I name="check" size={16} />}
                </button>
              ))}
            </div>
          )}
          {open === "style" && (
            <div role="menu">
              {(["solid", "dashed", "dotted"] as DrawingLineStyle[]).map((s) => (
                <button key={s} type="button" role="menuitemradio" aria-checked={curLineStyle === s} className={`ej-sheet-row${curLineStyle === s ? " is-on" : ""}`} onClick={() => patch({ lineStyle: s })}>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 12, flex: 1 }}><span className="tv-style-preview" style={{ borderTopStyle: s, borderTopColor: "currentColor", width: 64, display: "inline-block" }} /><span style={{ textTransform: "capitalize" }}>{s}</span></span>
                  {curLineStyle === s && <I name="check" size={16} />}
                </button>
              ))}
            </div>
          )}
        </MobileSheet>
      )}

      {isText && (
        <div className="tv-dtb-group">
          <button type="button" className="tv-tbtn" data-tip="Smaller text" aria-label="Smaller text" disabled={locked} onClick={() => patch({ fontSize: Math.max(9, curFontSize - 2) })}>A−</button>
          <button type="button" className="tv-tbtn" data-tip="Larger text" aria-label="Larger text" disabled={locked} onClick={() => patch({ fontSize: Math.min(48, curFontSize + 2) })}>A+</button>
        </div>
      )}

      {d && (
        <>
          <i className="tv-dtb-sep" />
          <button type="button" className="tv-tbtn" data-tip="Clone" aria-label="Clone" onClick={handleClone}><I name="clone" size={20} /></button>
          <button type="button" className={`tv-tbtn${d.locked ? " is-on" : ""}`} data-tip={d.locked ? "Unlock" : "Lock"} aria-label={d.locked ? "Unlock" : "Lock"} aria-pressed={!!d.locked} onClick={handleToggleLock}>
            <I name={d.locked ? "lock" : "unlock"} size={20} filled={!!d.locked} />
          </button>
          <button type="button" className="tv-tbtn" data-tip="Hide" aria-label="Hide" onClick={handleHide}><I name="eyeOff" size={20} /></button>
          <button type="button" className="tv-tbtn tv-danger" data-tip="Remove (Del)" aria-label="Remove" disabled={locked} onClick={handleRemove}><I name="trash" size={20} /></button>
        </>
      )}
    </div>
  );
}
