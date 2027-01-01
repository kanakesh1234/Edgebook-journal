"use client";

import { useEffect, useState } from "react";
import { useBacktest } from "@/lib/backtesting/store";
import { isSessionFailed } from "@/lib/backtesting/engine/breach";
import {
  getQuantityRules,
  isCfdPropSession,
  isMicroFuturesSymbol,
  isVestMarketsPerpSession,
  resolveEffectiveMaxContracts,
  resolveSessionInstrumentSpec,
  sanitizeOrderQty,
} from "@/lib/backtesting/prop-challenge";
import type { OrderType } from "@/lib/backtesting/types";
import { I } from "./tv-icons";
import { useCompactDock } from "./mobile-sheet";

/** TradingView-style order ticket: market / limit / stop with optional stop loss and take profit. */
export default function OrderTicket({ onClose }: { onClose: () => void }) {
  const compactDock = useCompactDock();
  const symbol = useBacktest((s) => s.activeInstrument);
  const status = useBacktest((s) => s.status);
  const accountState = useBacktest((s) => s.accountState);
  const fundedContinuation = useBacktest((s) => s.fundedContinuation);
  const config = useBacktest((s) => s.config);
  const currentTime = useBacktest((s) => s.currentTime);
  const maxSeenTime = useBacktest((s) => s.maxSeenTime);
  const jumpToLiveCandle = useBacktest((s) => s.jumpToLiveCandle);
  const restartSession = useBacktest((s) => s.restartSession);
  const setShowResults = useBacktest((s) => s.setShowResults);
  const orderViolation = useBacktest((s) => s.orderViolation);
  const clearOrderViolation = useBacktest((s) => s.clearOrderViolation);
  const qty = useBacktest((s) => s.orderQty);
  const setQty = useBacktest((s) => s.setOrderQty);
  const placeOrder = useBacktest((s) => s.placeOrder);
  const hasPosition = useBacktest((s) => s.openPositions.some((p) => p.symbol === s.activeInstrument));
  const flatten = useBacktest((s) => s.closePositionForSymbol);

  const [type, setType] = useState<OrderType>("market");
  const [qtyText, setQtyText] = useState(String(qty));
  useEffect(() => { setQtyText(String(qty)); }, [qty]);
  const [price, setPrice] = useState("");
  const [sl, setSl] = useState("");
  const [tp, setTp] = useState("");
  const spec = resolveSessionInstrumentSpec(symbol, config);
  const qtyRules = getQuantityRules(symbol, config);
  const step = spec?.tickSize ?? 0.25;
  const parsedQty = qtyRules.fractional ? Number(qtyText) : Math.floor(Number(qtyText));
  const qtyOk = qtyText.trim() !== "" && Number.isFinite(parsedQty) && parsedQty >= qtyRules.minQty;
  const isFailed = isSessionFailed(status, accountState);
  const isRewound =
    !config?.journalReplay && !config?.replayTrade && maxSeenTime > 0 && currentTime < maxSeenTime;
  const canTrade =
    !isFailed &&
    !isRewound &&
    (status === "paused" || status === "running" || (status === "passed" && fundedContinuation));
  const maxContractsCap =
    config?.accountType === "prop" && !isVestMarketsPerpSession(config) && !isCfdPropSession(config)
      ? resolveEffectiveMaxContracts(config.propRules, symbol)
      : null;
  const needsPrice = type !== "market";
  const priceOk = !needsPrice || parseFloat(price) > 0;

  const commitQty = (raw: string) => {
    const next = sanitizeOrderQty(Number(raw), qtyRules);
    setQty(next);
    setQtyText(String(next));
  };

  const submit = (side: "buy" | "sell") => {
    clearOrderViolation();
    const opts: { type?: OrderType; price?: number; stopLoss?: number; takeProfit?: number } = {};
    if (needsPrice) { opts.type = type; opts.price = parseFloat(price); }
    if (parseFloat(sl) > 0) opts.stopLoss = parseFloat(sl);
    if (parseFloat(tp) > 0) opts.takeProfit = parseFloat(tp);
    placeOrder(side, sanitizeOrderQty(qty, qtyRules), opts);
  };

  const unitHeading = qtyRules.unitLabel.charAt(0).toUpperCase() + qtyRules.unitLabel.slice(1);

  return (
    <div className="tv-ticket" role="dialog" aria-label="Order ticket" onKeyDown={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
      {compactDock && (
        <div aria-hidden="true" style={{ width: 36, height: 4, borderRadius: 2, background: "var(--tv-hair)", margin: "0 auto 8px", flexShrink: 0 }} />
      )}
      <h4>
        <span>{symbol} <small>{spec ? `$${spec.pointValue}/pt` : ""}</small></span>
        <button type="button" className="tv-tbtn" style={{ height: 44, minWidth: 44, touchAction: "manipulation" }} onClick={onClose} aria-label="Close order ticket" data-tip="Close"><I name="close" size={16} /></button>
      </h4>
      <div className="tv-seg" role="radiogroup" aria-label="Order type">
        {(["market", "limit", "stop"] as OrderType[]).map((t) => (
          <button key={t} type="button" role="radio" aria-checked={type === t} className={type === t ? "is-on" : ""} style={{ touchAction: "manipulation" }} onClick={() => setType(t)}>{t}</button>
        ))}
      </div>
      {needsPrice && (
        <label className="tv-field"><span>{type === "limit" ? "Limit price" : "Stop price"}</span>
          <input type="number" inputMode="decimal" step={step} value={price} onChange={(e) => setPrice(e.target.value)} placeholder="Price" style={{ fontSize: 16 }} />
        </label>
      )}
      <label className="tv-field">
        <span>
          {unitHeading}
          {maxContractsCap
            ? ` (max ${maxContractsCap}${isMicroFuturesSymbol(symbol) ? " micros" : ""})`
            : ""}
        </span>
        <div className="tv-qty">
          <button
            type="button"
            aria-label={`Decrease ${qtyRules.unitLabel}`}
            onClick={() => setQty(sanitizeOrderQty(qty - qtyRules.step, qtyRules))}
          >
            −
          </button>
          <input
            type="number"
            inputMode={qtyRules.fractional ? "decimal" : "numeric"}
            min={qtyRules.minQty}
            step={qtyRules.fractional ? "any" : 1}
            value={qtyText}
            onChange={(e) => {
              const v = e.target.value;
              setQtyText(v);
              const n = qtyRules.fractional ? Number(v) : Math.floor(Number(v));
              if (v.trim() !== "" && Number.isFinite(n) && n >= qtyRules.minQty) {
                setQty(sanitizeOrderQty(n, qtyRules));
              }
            }}
            onBlur={() => commitQty(qtyText)}
            onKeyDown={(e) => { if (e.key === "Enter") commitQty(qtyText); }}
            style={{ fontSize: 16 }}
          />
          <button
            type="button"
            aria-label={`Increase ${qtyRules.unitLabel}`}
            onClick={() => setQty(sanitizeOrderQty(qty + qtyRules.step, qtyRules))}
          >
            +
          </button>
        </div>
        {qtyRules.fractional && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 6 }}>
            {qtyRules.presets.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => {
                  setQty(p);
                  setQtyText(String(p));
                }}
                style={{
                  padding: "3px 7px",
                  borderRadius: 6,
                  fontSize: 11,
                  fontFamily: "var(--font-mono, monospace)",
                  border: "1px solid var(--tv-hair)",
                  background: Math.abs(qty - p) < 1e-6 ? "var(--tv-accent-soft, rgba(212,175,55,0.18))" : "transparent",
                  color: "inherit",
                  cursor: "pointer",
                }}
              >
                {p}
              </button>
            ))}
          </div>
        )}
        {qtyRules.sizingHint && (
          <small style={{ display: "block", marginTop: 4, fontSize: 11, opacity: 0.72 }}>
            {qtyRules.sizingHint}
          </small>
        )}
      </label>
      <div className="tv-row">
        <label className="tv-field"><span>Stop loss</span><input type="number" inputMode="decimal" step={step} value={sl} onChange={(e) => setSl(e.target.value)} placeholder="Price" style={{ fontSize: 16 }} /></label>
        <label className="tv-field"><span>Take profit</span><input type="number" inputMode="decimal" step={step} value={tp} onChange={(e) => setTp(e.target.value)} placeholder="Price" style={{ fontSize: 16 }} /></label>
      </div>
      {isFailed ? (
        <div
          style={{
            marginTop: 10,
            padding: "10px 12px",
            borderRadius: 10,
            border: "1px solid rgba(242,54,69,0.32)",
            background: "rgba(242,54,69,0.10)",
            color: "#F87171",
            fontSize: 12,
            display: "flex",
            flexDirection: "column",
            gap: 8,
          }}
        >
          <span style={{ fontWeight: 600 }}>Challenge failed — view only</span>
          <div style={{ display: "flex", gap: 6 }}>
            <button
              type="button"
              onClick={() => { onClose(); restartSession(); }}
              style={{
                flex: 1,
                height: 30,
                borderRadius: 8,
                border: "1px solid rgba(216,179,106,0.4)",
                background: "rgba(216,179,106,0.16)",
                color: "#E2B866",
                fontSize: 12,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Restart
            </button>
            <button
              type="button"
              onClick={() => { onClose(); setShowResults(true); }}
              style={{
                flex: 1,
                height: 30,
                borderRadius: 8,
                border: "1px solid var(--tv-hair)",
                background: "transparent",
                color: "inherit",
                fontSize: 12,
                fontWeight: 500,
                cursor: "pointer",
              }}
            >
              View result
            </button>
          </div>
        </div>
      ) : isRewound ? (
        <button
          type="button"
          onClick={jumpToLiveCandle}
          style={{
            marginTop: 8,
            width: "100%",
            height: 36,
            borderRadius: 10,
            border: "1px solid rgba(245,158,11,0.35)",
            background: "rgba(245,158,11,0.14)",
            color: "#FCD34D",
            fontSize: 12.5,
            fontWeight: 600,
            cursor: "pointer",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 6,
            touchAction: "manipulation",
          }}
        >
          <span>Rewound · Jump to live →</span>
        </button>
      ) : (
        <div className="tv-ticket-actions">
          <button type="button" className="tv-btn-sell" style={{ touchAction: "manipulation" }} disabled={!canTrade || !priceOk || !qtyOk} onClick={() => submit("sell")}>Sell</button>
          <button type="button" className="tv-btn-buy" style={{ touchAction: "manipulation" }} disabled={!canTrade || !priceOk || !qtyOk} onClick={() => submit("buy")}>Buy</button>
        </div>
      )}
      {orderViolation && (
        <p role="alert" style={{ marginTop: 8, fontSize: 12, color: "var(--tv-down)", lineHeight: 1.35 }}>
          {orderViolation.message}
        </p>
      )}
      {hasPosition && !isFailed && <button type="button" className="tv-btn-flat" style={{ touchAction: "manipulation" }} onClick={() => flatten(symbol)}>Close position</button>}
    </div>
  );
}
