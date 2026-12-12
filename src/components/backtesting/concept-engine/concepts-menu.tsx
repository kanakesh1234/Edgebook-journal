"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { DensityMode } from "@/lib/concept-engine/config";
import { useConceptEngineUI, type TeachingMode } from "@/lib/concept-engine/ui-store";
import type { ConceptCategory, ConceptTimeframe } from "@/lib/concept-engine/types";
import { focusFirstItem, onMenuKeyDown, useOutside } from "../tv-ui";
import MobileSheet, { useMobileUI } from "../mobile-sheet";

const CATEGORIES: Array<{ id: ConceptCategory; label: string; hint: string }> = [
  { id: "liquidity", label: "Liquidity & Levels", hint: "PDH/PDL, RTH ORG, EQH/EQL, BSL/SSL" },
  { id: "fvg", label: "FVG / Imbalance", hint: "BISI/SIBI, IFVG, FPFVG, VI, Voids" },
  { id: "blocks", label: "Order & Suspension Blocks", hint: "OB + MT, Breaker, Mitigation, Suspension" },
  { id: "structure", label: "Structure & MSS", hint: "MSS, ITH/ITL" },
  { id: "sessions", label: "Time & Sessions", hint: "09:30 Open, Settle, NY OR, AM/Lunch/PM" },
];

const TIMEFRAMES: ConceptTimeframe[] = ["1m", "5m", "15m", "1h", "4h", "1D", "1W"];
const DENSITIES: Array<{ id: DensityMode; label: string }> = [
  { id: "minimal", label: "Minimal" },
  { id: "normal", label: "Normal" },
  { id: "full", label: "Full" },
];
const MODES: Array<{ id: TeachingMode; label: string }> = [
  { id: "learn", label: "Learn" },
  { id: "practice", label: "Practice" },
];

export default function ConceptsMenu() {
  const enabled = useConceptEngineUI((s) => s.enabled);
  const mode = useConceptEngineUI((s) => s.mode);
  const density = useConceptEngineUI((s) => s.density);
  const showReactionNotes = useConceptEngineUI((s) => s.showReactionNotes);
  const categories = useConceptEngineUI((s) => s.categories);
  const timeframes = useConceptEngineUI((s) => s.timeframes);
  const showSwept = useConceptEngineUI((s) => s.showSwept);
  const showUnqualifiedFpfvg = useConceptEngineUI((s) => s.showUnqualifiedFpfvg);

  const toggleEnabled = useConceptEngineUI((s) => s.toggleEnabled);
  const setMode = useConceptEngineUI((s) => s.setMode);
  const setDensity = useConceptEngineUI((s) => s.setDensity);
  const setShowReactionNotes = useConceptEngineUI((s) => s.setShowReactionNotes);
  const toggleCategory = useConceptEngineUI((s) => s.toggleCategory);
  const toggleTimeframe = useConceptEngineUI((s) => s.toggleTimeframe);
  const setShowSwept = useConceptEngineUI((s) => s.setShowSwept);
  const setShowUnqualifiedFpfvg = useConceptEngineUI((s) => s.setShowUnqualifiedFpfvg);

  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  const mobile = useMobileUI();

  useOutside(ref, open && !mobile, close);
  useEffect(() => {
    if (open && !mobile) focusFirstItem(menuRef.current);
  }, [open, mobile]);

  const content = (
    <div style={{ padding: "8px 10px", minWidth: mobile ? undefined : 272 }}>
      {/* Master Feature Flag */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "6px 6px 10px",
          borderBottom: "1px solid var(--tv-hair)",
          marginBottom: 8,
        }}
      >
        <div>
          <div style={{ fontSize: 12.5, fontWeight: 600 }}>ICT Concept Engine</div>
          <div style={{ fontSize: 11, color: "var(--tv-muted)" }}>
            {enabled ? "Zero-lookahead overlays active" : "Classic v1 replay mode"}
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          onClick={toggleEnabled}
          style={{
            padding: "4px 10px",
            borderRadius: 999,
            fontSize: 11,
            fontWeight: 600,
            border: "1px solid var(--tv-hair)",
            background: enabled ? "rgba(16, 185, 129, 0.16)" : "transparent",
            color: enabled ? "#10B981" : "var(--tv-muted)",
            cursor: "pointer",
          }}
        >
          {enabled ? "ON" : "OFF"}
        </button>
      </div>

      <div style={{ opacity: enabled ? 1 : 0.45, pointerEvents: enabled ? "auto" : "none" }}>
        {/* Teaching Mode: Learn vs Practice */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "2px 4px 8px", gap: 8 }}>
          <span style={{ fontSize: 11, color: "var(--tv-muted)", fontWeight: 600, letterSpacing: "0.04em", textTransform: "uppercase" }}>
            Mode
          </span>
          <div style={{ display: "inline-flex", borderRadius: 8, border: "1px solid var(--tv-hair)", padding: 2, gap: 2 }}>
            {MODES.map((m) => {
              const active = mode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setMode(m.id)}
                  style={{
                    padding: "3px 9px",
                    borderRadius: 6,
                    fontSize: 11,
                    fontWeight: active ? 600 : 500,
                    border: "none",
                    background: active ? "rgba(41, 98, 255, 0.22)" : "transparent",
                    color: active ? "var(--tv-ink, currentColor)" : "var(--tv-muted)",
                    cursor: "pointer",
                  }}
                >
                  {m.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Density: Minimal / Normal / Full */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 4px 10px", gap: 8, borderBottom: "1px solid var(--tv-hair)", marginBottom: 6 }}>
          <span style={{ fontSize: 11, color: "var(--tv-muted)", fontWeight: 600, letterSpacing: "0.04em", textTransform: "uppercase" }}>
            Density
          </span>
          <div style={{ display: "inline-flex", borderRadius: 8, border: "1px solid var(--tv-hair)", padding: 2, gap: 2 }}>
            {DENSITIES.map((d) => {
              const active = density === d.id;
              return (
                <button
                  key={d.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setDensity(d.id)}
                  style={{
                    padding: "3px 8px",
                    borderRadius: 6,
                    fontSize: 11,
                    fontWeight: active ? 600 : 500,
                    border: "none",
                    background: active ? "rgba(41, 98, 255, 0.22)" : "transparent",
                    color: active ? "var(--tv-ink, currentColor)" : "var(--tv-muted)",
                    cursor: "pointer",
                  }}
                >
                  {d.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Category toggles */}
        <div className="tv-menu-head" style={{ paddingLeft: 4 }}>Layers</div>
        {CATEGORIES.map((cat) => {
          const on = categories[cat.id];
          return (
            <button
              key={cat.id}
              type="button"
              role="menuitemcheckbox"
              aria-checked={on}
              className={`tv-menu-item${on ? " is-active" : ""}`}
              style={{ width: "100%", justifyContent: "space-between", padding: "5px 8px" }}
              onClick={() => toggleCategory(cat.id)}
            >
              <span style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 1 }}>
                <span style={{ fontSize: 12 }}>{cat.label}</span>
                <span style={{ fontSize: 10.5, color: "var(--tv-muted)" }}>{cat.hint}</span>
              </span>
              <span style={{ fontSize: 11, fontWeight: 600, color: on ? "#10B981" : "var(--tv-muted)" }}>
                {on ? "✓" : "—"}
              </span>
            </button>
          );
        })}

        {/* Timeframe filter pills */}
        <div className="tv-menu-head" style={{ paddingLeft: 4, marginTop: 8 }}>Timeframes</div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 4, padding: "2px 4px 8px" }}>
          {TIMEFRAMES.map((tf) => {
            const on = timeframes[tf];
            return (
              <button
                key={tf}
                type="button"
                aria-pressed={on}
                onClick={() => toggleTimeframe(tf)}
                style={{
                  padding: "3px 7px",
                  borderRadius: 6,
                  fontSize: 11,
                  fontFamily: "'JetBrains Mono', monospace",
                  border: "1px solid var(--tv-hair)",
                  background: on ? "rgba(41, 98, 255, 0.16)" : "transparent",
                  color: on ? "var(--tv-ink, currentColor)" : "var(--tv-muted)",
                  cursor: "pointer",
                }}
              >
                {tf}
              </button>
            );
          })}
        </div>

        {/* Display options */}
        <div style={{ borderTop: "1px solid var(--tv-hair)", paddingTop: 6, display: "flex", flexDirection: "column", gap: 2 }}>
          <button
            type="button"
            className="tv-menu-item"
            style={{ width: "100%", justifyContent: "space-between", padding: "5px 8px", fontSize: 11.5 }}
            onClick={() => setShowReactionNotes(!showReactionNotes)}
          >
            <span>Reaction notes</span>
            <span style={{ color: showReactionNotes ? "#10B981" : "var(--tv-muted)" }}>
              {showReactionNotes ? "ON" : "OFF"}
            </span>
          </button>
          <button
            type="button"
            className="tv-menu-item"
            style={{ width: "100%", justifyContent: "space-between", padding: "5px 8px", fontSize: 11.5 }}
            onClick={() => setShowUnqualifiedFpfvg(!showUnqualifiedFpfvg)}
          >
            <span>Show faded unqualified FPFVG</span>
            <span style={{ color: showUnqualifiedFpfvg ? "#10B981" : "var(--tv-muted)" }}>
              {showUnqualifiedFpfvg ? "ON" : "OFF"}
            </span>
          </button>
          <button
            type="button"
            className="tv-menu-item"
            style={{ width: "100%", justifyContent: "space-between", padding: "5px 8px", fontSize: 11.5 }}
            onClick={() => setShowSwept(!showSwept)}
          >
            <span>Show swept / mitigated levels</span>
            <span style={{ color: showSwept ? "#10B981" : "var(--tv-muted)" }}>
              {showSwept ? "ON" : "OFF"}
            </span>
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="tv-dd" ref={ref}>
      <button
        type="button"
        data-tip="ICT Concept Engine overlays"
        aria-label="ICT Concept Engine"
        aria-haspopup="menu"
        aria-expanded={open}
        className={`tv-tbtn${enabled ? " is-on" : ""}`}
        style={{ touchAction: "manipulation", gap: 5 }}
        onClick={() => setOpen((o) => !o)}
      >
        <svg width={16} height={16} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
          <rect x="3" y="4" width="14" height="4.5" rx="1.2" />
          <line x1="3" y1="12" x2="17" y2="12" strokeDasharray="2.5 2" />
          <rect x="3" y="14.5" width="9" height="2.5" rx="0.8" />
        </svg>
        <span className="tv-hide-sm">Concepts</span>
      </button>

      {mobile ? (
        <MobileSheet open={open} onClose={close} title="ICT Concept Engine">
          {content}
        </MobileSheet>
      ) : (
        open && (
          <div
            ref={menuRef}
            className="tv-menu"
            role="menu"
            aria-label="ICT Concept Engine"
            onKeyDown={(e) =>
              onMenuKeyDown(e, menuRef.current, () => {
                close();
                (ref.current?.querySelector("button") as HTMLElement | null)?.focus();
              })
            }
          >
            {content}
          </div>
        )
      )}
    </div>
  );
}
