"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ConceptProfileId, DensityMode } from "@/lib/concept-engine/config";
import type { AutoMarkSwitchKey } from "@/lib/concept-engine/auto-mark";
import { useAutoMarkStore } from "@/lib/concept-engine/auto-mark-store";
import { useConceptEngineUI, type TeachingMode } from "@/lib/concept-engine/ui-store";
import type { ConceptCategory, ConceptTimeframe } from "@/lib/concept-engine/types";
import { focusFirstItem, useOutside } from "../tv-ui";
import MobileSheet, { useMobileUI } from "../mobile-sheet";
import "./concept-surfaces.css";

const AUTO_MARK_SWITCHES: Array<{ key: AutoMarkSwitchKey; label: string }> = [
  { key: "liquidity", label: "Liquidity" },
  { key: "orderBlocks", label: "HTF OBs" },
  { key: "fvgs", label: "HTF FVGs" },
  { key: "fpfvg", label: "1st FVG" },
  { key: "rthOrg", label: "RTH ORG" },
  { key: "ifvg", label: "IFVG" },
];

const CATEGORIES: Array<{ id: ConceptCategory; label: string; hint: string; color: string }> = [
  { id: "liquidity", label: "Liquidity", hint: "PDH/PDL, RTH ORG, EQH/EQL, BSL/SSL", color: "#38bdf8" },
  { id: "fvg", label: "FVG", hint: "BISI/SIBI, IFVG, FPFVG, VI, Voids", color: "#a78bfa" },
  { id: "blocks", label: "Blocks", hint: "OB + MT, Breaker, Mitigation, Suspension", color: "#f59e0b" },
  { id: "structure", label: "Structure", hint: "MSS, ITH/ITL", color: "#34d399" },
  { id: "smt", label: "SMT", hint: "1m, 5m, 15m, 1H, 4H SMT Divergence", color: "#22d3ee" },
  { id: "sessions", label: "Time", hint: "09:30 Open, Settle, NY OR, AM/Lunch/PM", color: "#94a3b8" },
];

const TIMEFRAMES: ConceptTimeframe[] = ["1m", "5m", "15m", "1h", "4h", "1D", "1W"];

const DENSITIES: Array<{ id: DensityMode; label: string; title: string }> = [
  { id: "minimal", label: "Min", title: "Minimal density" },
  { id: "normal", label: "Norm", title: "Normal density" },
  { id: "full", label: "Full", title: "Full density" },
];

const MODES: Array<{ id: TeachingMode; label: string }> = [
  { id: "learn", label: "Learn" },
  { id: "practice", label: "Practice" },
];

const PROFILES: Array<{ id: ConceptProfileId; label: string }> = [
  { id: "my_setup", label: "My Setup" },
  { id: "lecture", label: "Lecture" },
];

function AppleSwitch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className="ce-switch"
      onClick={(e) => {
        e.stopPropagation();
        onChange();
      }}
    >
      <span className="ce-switch-knob" aria-hidden="true" />
    </button>
  );
}

function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
}: {
  options: Array<{ id: T; label: string; title?: string }>;
  value: T;
  onChange: (next: T) => void;
  ariaLabel: string;
}) {
  const activeIdx = Math.max(
    0,
    options.findIndex((o) => o.id === value),
  );
  const count = options.length;
  return (
    <div
      className="ce-seg ce-seg-control"
      role="group"
      aria-label={ariaLabel}
      style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}
    >
      <span
        className="ce-seg-thumb"
        aria-hidden="true"
        style={{
          width: `calc((100% - 4px) / ${count})`,
          transform: `translateX(${activeIdx * 100}%)`,
        }}
      />
      {options.map((opt) => {
        const active = opt.id === value;
        return (
          <button
            key={opt.id}
            type="button"
            aria-pressed={active}
            title={opt.title}
            className="ce-seg-btn"
            onClick={() => onChange(opt.id)}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

function ChevronRightIcon({ open }: { open: boolean }) {
  return (
    <svg
      className={`ce-chevron${open ? " is-open" : ""}`}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M6 3.5L10.5 8L6 12.5" />
    </svg>
  );
}

function InfoCircleIcon() {
  return (
    <svg
      width={13}
      height={13}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="8" cy="8" r="6.25" />
      <path d="M8 7.25V11" />
      <circle cx="8" cy="4.9" r="0.65" fill="currentColor" stroke="none" />
    </svg>
  );
}

export default function ConceptsMenu() {
  const enabled = useConceptEngineUI((s) => s.enabled);
  const profile = useConceptEngineUI((s) => s.profile);
  const mode = useConceptEngineUI((s) => s.mode);
  const density = useConceptEngineUI((s) => s.density);
  const showReactionNotes = useConceptEngineUI((s) => s.showReactionNotes);
  const categories = useConceptEngineUI((s) => s.categories);
  const timeframes = useConceptEngineUI((s) => s.timeframes);
  const showSwept = useConceptEngineUI((s) => s.showSwept);
  const showUnqualifiedFpfvg = useConceptEngineUI((s) => s.showUnqualifiedFpfvg);

  const toggleEnabled = useConceptEngineUI((s) => s.toggleEnabled);
  const setProfile = useConceptEngineUI((s) => s.setProfile);
  const setMode = useConceptEngineUI((s) => s.setMode);
  const setDensity = useConceptEngineUI((s) => s.setDensity);
  const setShowReactionNotes = useConceptEngineUI((s) => s.setShowReactionNotes);
  const toggleCategory = useConceptEngineUI((s) => s.toggleCategory);
  const toggleTimeframe = useConceptEngineUI((s) => s.toggleTimeframe);
  const setShowSwept = useConceptEngineUI((s) => s.setShowSwept);
  const setShowUnqualifiedFpfvg = useConceptEngineUI((s) => s.setShowUnqualifiedFpfvg);

  const autoMarkSidecar = useAutoMarkStore((s) => s.sidecar);
  const setAutoMarkSwitch = useAutoMarkStore((s) => s.setSwitch);
  const remarkAll = useAutoMarkStore((s) => s.remarkAll);
  const clearAutoMarks = useAutoMarkStore((s) => s.clearAutoMarks);
  const adoptedCount = Object.keys(autoMarkSidecar.adopted).length;
  const deletedCount = autoMarkSidecar.deleted.length;

  const [open, setOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  const mobile = useMobileUI();

  useOutside(ref, open && !mobile, close);
  useEffect(() => {
    if (open && !mobile) focusFirstItem(menuRef.current);
  }, [open, mobile]);

  const infoTip = enabled
    ? "ICT Concept Engine · Zero-lookahead overlays active"
    : "ICT Concept Engine · Classic v1 replay mode";

  const content = (
    <div className={`ce-surface ce-popover-scroll${mobile ? " ce-popover-scroll--mobile" : ""}`}>
      {/* Header row */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          paddingBottom: 2,
        }}
      >
        <div style={{ display: "inline-flex", alignItems: "center", gap: 5, minWidth: 0 }}>
          <span className="ce-title">Concepts</span>
          <span
            className="ce-info-btn"
            title={infoTip}
            aria-label={infoTip}
            role="img"
          >
            <InfoCircleIcon />
          </span>
        </div>
        <AppleSwitch
          checked={enabled}
          onChange={toggleEnabled}
          label="Enable ICT Concept Engine"
        />
      </div>

      {/* Main controls — dimmed cleanly when OFF */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 11,
          opacity: enabled ? 1 : 0.42,
          pointerEvents: enabled ? "auto" : "none",
          transition: "opacity 180ms cubic-bezier(0.2, 0.8, 0.2, 1)",
        }}
      >
        {/* Sliding-thumb segmented controls */}
        <div className="ce-seg-stack">
          <div className="ce-seg-row">
            <span className="ce-seg-label">Profile</span>
            <SegmentedControl
              options={PROFILES}
              value={profile}
              onChange={setProfile}
              ariaLabel="Profile"
            />
          </div>
          <div className="ce-seg-row">
            <span className="ce-seg-label">Mode</span>
            <SegmentedControl
              options={MODES}
              value={mode}
              onChange={setMode}
              ariaLabel="Teaching Mode"
            />
          </div>
          <div className="ce-seg-row">
            <span className="ce-seg-label">Density</span>
            <SegmentedControl
              options={DENSITIES}
              value={density}
              onChange={setDensity}
              ariaLabel="Overlay Density"
            />
          </div>
        </div>

        {/* Layers — inset grouped card */}
        <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
          <span className="ce-caption" style={{ paddingLeft: 4 }}>
            Layers
          </span>
          <div className="ce-group">
            {CATEGORIES.map((cat) => {
              const on = categories[cat.id];
              return (
                <div
                  key={cat.id}
                  className="ce-group-row"
                  title={cat.hint}
                  onClick={() => toggleCategory(cat.id)}
                  style={{ cursor: "pointer" }}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 9, minWidth: 0 }}>
                    <span
                      className="ce-layer-dot"
                      style={{
                        background: cat.color,
                        opacity: on ? 1 : 0.35,
                      }}
                      aria-hidden="true"
                    />
                    <span className="ce-body" style={{ fontWeight: 500 }}>
                      {cat.label}
                    </span>
                  </span>
                  <AppleSwitch
                    checked={on}
                    onChange={() => toggleCategory(cat.id)}
                    label={`Toggle ${cat.label} layer`}
                  />
                </div>
              );
            })}
          </div>
        </div>

        {/* Timeframes — single 7-pill row */}
        <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
          <span className="ce-caption" style={{ paddingLeft: 4 }}>
            Timeframes
          </span>
          <div className="ce-tf-grid" role="group" aria-label="Timeframes">
            {TIMEFRAMES.map((tf) => {
              const on = timeframes[tf];
              return (
                <button
                  key={tf}
                  type="button"
                  aria-pressed={on}
                  className="ce-tf-pill"
                  onClick={() => toggleTimeframe(tf)}
                >
                  {tf}
                </button>
              );
            })}
          </div>
        </div>

        {/* More disclosure (collapsed by default) */}
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <button
            type="button"
            aria-expanded={moreOpen}
            className="ce-disclosure-btn ce-tap"
            onClick={() => setMoreOpen((v) => !v)}
          >
            <span>More</span>
            <ChevronRightIcon open={moreOpen} />
          </button>

          <div className={`ce-collapse${moreOpen ? " is-open" : ""}`} aria-hidden={!moreOpen}>
            <div className="ce-collapse-inner">
              <div style={{ display: "flex", flexDirection: "column", gap: 10, paddingTop: 2 }}>
                {/* Display options inset card */}
                <div className="ce-group">
                  <div
                    className="ce-group-row"
                    onClick={() => setShowReactionNotes(!showReactionNotes)}
                    style={{ cursor: "pointer" }}
                  >
                    <span className="ce-body">Reaction notes</span>
                    <AppleSwitch
                      checked={showReactionNotes}
                      onChange={() => setShowReactionNotes(!showReactionNotes)}
                      label="Reaction notes"
                    />
                  </div>
                  <div
                    className="ce-group-row"
                    onClick={() => setShowUnqualifiedFpfvg(!showUnqualifiedFpfvg)}
                    style={{ cursor: "pointer" }}
                  >
                    <span className="ce-body">Faded unqualified FPFVG</span>
                    <AppleSwitch
                      checked={showUnqualifiedFpfvg}
                      onChange={() => setShowUnqualifiedFpfvg(!showUnqualifiedFpfvg)}
                      label="Show faded unqualified FPFVG"
                    />
                  </div>
                  <div
                    className="ce-group-row"
                    onClick={() => setShowSwept(!showSwept)}
                    style={{ cursor: "pointer" }}
                  >
                    <span className="ce-body">Swept / mitigated levels</span>
                    <AppleSwitch
                      checked={showSwept}
                      onChange={() => setShowSwept(!showSwept)}
                      label="Show swept or mitigated levels"
                    />
                  </div>
                </div>

                {/* Auto-mark tools */}
                <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      padding: "0 4px",
                    }}
                  >
                    <span className="ce-caption">Auto-mark tools</span>
                    <span className="ce-sub">
                      {adoptedCount > 0 ? `${adoptedCount} edited` : "Editable"}
                      {deletedCount > 0 ? ` · ${deletedCount} hidden` : ""}
                    </span>
                  </div>

                  <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                    {AUTO_MARK_SWITCHES.map((sw) => {
                      const on = !autoMarkSidecar.cleared && autoMarkSidecar.switches[sw.key];
                      return (
                        <button
                          key={sw.key}
                          type="button"
                          aria-pressed={on}
                          className="ce-chip"
                          onClick={() =>
                            setAutoMarkSwitch(sw.key, !autoMarkSidecar.switches[sw.key])
                          }
                        >
                          {sw.label}
                        </button>
                      );
                    })}
                  </div>

                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, paddingTop: 2 }}>
                    <button
                      type="button"
                      className="ce-btn-primary ce-tap"
                      onClick={remarkAll}
                    >
                      Re-mark all
                    </button>
                    <button
                      type="button"
                      className="ce-btn-quiet-danger ce-tap"
                      onClick={clearAutoMarks}
                    >
                      Clear auto-marks
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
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
        <MobileSheet open={open} onClose={close} title="Concepts">
          {content}
        </MobileSheet>
      ) : (
        open && (
          <div
            ref={menuRef}
            className="tv-menu ce-popover"
            role="dialog"
            aria-label="Concepts settings"
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                close();
                (ref.current?.querySelector("button") as HTMLElement | null)?.focus();
              }
            }}
          >
            {content}
          </div>
        )
      )}
    </div>
  );
}
