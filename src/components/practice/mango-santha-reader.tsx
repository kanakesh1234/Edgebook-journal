"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { useTheme } from "@/lib/theme";
import { enqueuePracticeItem } from "@/lib/practice/learn-store";
import {
  ArrowRightIcon,
  CheckIcon,
  CloseIcon,
  LayersIcon,
  MarketStateIcon,
  RotateCcwIcon,
  TargetIcon,
  type MarketStateId,
} from "@/components/practice/learn-icons";

type Lang = "en" | "te";

interface Bilingual {
  en: string;
  te: string;
}

const CAST: Array<{
  id: string;
  name: Bilingual;
  role: Bilingual;
}> = [
  {
    id: "guru",
    name: { en: "Paramanandayya", te: "పరమానందయ్య గురువు" },
    role: { en: "Calm guru. Watches first.", te: "ప్రశాంతమైన గురువు. ముందు చూస్తారు." },
  },
  {
    id: "chinna",
    name: { en: "Chinna", te: "చిన్న" },
    role: { en: "Youngest. Listens and learns.", te: "చిన్న శిష్యుడు. శ్రద్ధగా నేర్చుకుంటాడు." },
  },
  {
    id: "raju",
    name: { en: "Raju", te: "రాజు" },
    role: { en: "Too impatient. Jumps in early.", te: "తొందరపాటు. ముందే దూకేస్తాడు." },
  },
  {
    id: "bheemudu",
    name: { en: "Bheemudu", te: "భీముడు" },
    role: { en: "Loud chaser. Runs late.", te: "గట్టిగా అరుస్తాడు. ఆలస్యంగా పరుగెడతాడు." },
  },
  {
    id: "subbu",
    name: { en: "Subbu", te: "సుబ్బు" },
    role: { en: "Too greedy. Grabs the top.", te: "ఆశ ఎక్కువ. పైకి ఎగిరినప్పుడే కొంటాడు." },
  },
  {
    id: "venkayya",
    name: { en: "Venkayya", te: "వెంకయ్య" },
    role: { en: "Big trader. Sets the flow.", te: "పెద్ద వ్యాపారి. ధర ఆడిస్తాడు." },
  },
];

/* Crisp circular character face cropped from the locked character sheet */
function CharacterAvatar({
  who,
  label,
}: {
  who: "guru" | "chinna";
  label: string;
}) {
  // Character sheet 16:9 positions: Guru is leftmost (~10.5% X, 17% Y), Chinna is second (~25.5% X, 33% Y)
  const bgPos = who === "guru" ? "10.5% 18%" : "25.5% 33%";
  const bgSize = who === "guru" ? "820%" : "860%";

  return (
    <div
      role="img"
      aria-label={label}
      className="h-12 w-12 shrink-0 rounded-full border-2 border-[var(--gold)] bg-[var(--surface)] shadow-sm sm:h-14 sm:w-14"
      style={{
        backgroundImage: "url('/learn/mango-santha/character-sheet.png')",
        backgroundPosition: bgPos,
        backgroundSize: bgSize,
        backgroundRepeat: "no-repeat",
      }}
    />
  );
}

function SpeechBubble({
  text,
  speaker,
  className = "",
  tail = "bottom-left",
}: {
  text: string;
  speaker?: string;
  className?: string;
  tail?: "bottom-left" | "bottom-right" | "top-left" | "none";
}) {
  return (
    <div
      className={`relative max-w-[235px] rounded-2xl border-2 border-[#1b1915] bg-white/95 px-3.5 py-2 text-[#161412] shadow-[0_4px_14px_rgba(0,0,0,0.28)] sm:max-w-[265px] sm:px-4 sm:py-2.5 ${className}`}
    >
      {speaker && (
        <p className="mb-0.5 text-[10px] font-bold tracking-[0.08em] uppercase text-[#8a651d]">
          {speaker}
        </p>
      )}
      <p className="text-[13.5px] font-semibold leading-[1.32] sm:text-[15px]">{text}</p>
      {tail === "bottom-left" && (
        <span
          aria-hidden="true"
          className="absolute -bottom-2 left-6 h-3.5 w-3.5 rotate-45 border-b-2 border-r-2 border-[#1b1915] bg-white"
        />
      )}
      {tail === "bottom-right" && (
        <span
          aria-hidden="true"
          className="absolute -bottom-2 right-6 h-3.5 w-3.5 rotate-45 border-b-2 border-r-2 border-[#1b1915] bg-white"
        />
      )}
      {tail === "top-left" && (
        <span
          aria-hidden="true"
          className="absolute -top-2 left-6 h-3.5 w-3.5 rotate-45 border-l-2 border-t-2 border-[#1b1915] bg-white"
        />
      )}
    </div>
  );
}

function NarrationTag({ text, className = "" }: { text: string; className?: string }) {
  return (
    <div
      className={`inline-block rounded-lg border-2 border-[#1b1915] bg-[#fff4d4]/96 px-3 py-1.5 text-[12.5px] font-bold leading-snug text-[#1b1915] shadow-[0_3px_10px_rgba(0,0,0,0.22)] sm:text-[13.5px] ${className}`}
    >
      {text}
    </div>
  );
}

/* ============================================================
   PAGE 1 DIAGRAM — Consolidation (Floor, Middle, Roof + Raju)
   All labels sit OUTSIDE the lines. Wrong tap animates directly on diagram.
============================================================ */
type Page1Choice = "roof" | "middle" | "wait" | null;

function ConsolidationDiagram({
  lang,
  isDark,
  selected,
}: {
  lang: Lang;
  isDark: boolean;
  selected: Page1Choice;
}) {
  const accent = isDark ? "#6ea8fe" : "#2563eb";
  const ink = isDark ? "#f4f1ea" : "#26221a";
  const muted = isDark ? "#a8a399" : "#6e6657";
  const profit = isDark ? "#49b675" : "#40795b";
  const loss = isDark ? "#e06c75" : "#ac5157";

  // Dedicated lanes:
  // Left labels: x = 0..84 | Plot box: x = 92..612 | Right labels: x = 626..780
  // Top marker lane: y = 10..48 | Box: y = 66..194 (Middle y = 130) | Bottom feedback lane: y = 212..252
  const pts = [
    [104, 174], // ₹42
    [168, 72],  // ₹49.5
    [232, 188], // ₹40.5
    [296, 76],  // ₹49
    [356, 184], // ₹41
    [416, 122], // ₹46 (Raju)
    [478, 182], // ₹41
    [542, 82],  // ₹48.5
    [600, 134], // ₹44.5
  ];
  const d = pts.map(([x, y], i) => `${i === 0 ? "M" : "L"} ${x} ${y}`).join(" ");

  return (
    <div className="w-full py-2">
      <svg
        viewBox="0 0 780 264"
        className="h-auto w-full"
        role="img"
        aria-label={
          lang === "en"
            ? "Simple price line bouncing between 40 rupee floor, 45 rupee middle, and 50 rupee roof"
            : "₹40 కింద, ₹45 మధ్య, ₹50 పైన మధ్య ఊగుతున్న ధర గీత"
        }
      >
        {/* Consolidation Box */}
        <rect
          x="92"
          y="66"
          width="520"
          height="128"
          rx="8"
          fill={isDark ? "rgba(110,168,254,0.08)" : "rgba(37,99,235,0.06)"}
          stroke={accent}
          strokeWidth="1.75"
        />

        {/* Middle (Equilibrium) dashed line */}
        <line
          x1="92"
          y1="130"
          x2="612"
          y2="130"
          stroke={accent}
          strokeWidth="1.75"
          strokeDasharray="7 5"
        />

        {/* Left outside price labels */}
        <text x="80" y="71" textAnchor="end" fill={muted} fontSize="14" fontWeight="600">
          ₹50
        </text>
        <text x="80" y="135" textAnchor="end" fill={accent} fontSize="14" fontWeight="700">
          ₹45
        </text>
        <text x="80" y="198" textAnchor="end" fill={muted} fontSize="14" fontWeight="600">
          ₹40
        </text>

        {/* Right outside level names (NEVER touch lines) */}
        <text x="626" y="71" textAnchor="start" fill={muted} fontSize="14" fontWeight="600">
          {lang === "en" ? "Roof" : "పై అంచు"}
        </text>
        <text x="626" y="135" textAnchor="start" fill={accent} fontSize="14" fontWeight="700">
          {lang === "en" ? "Middle (50%)" : "మధ్య (50%)"}
        </text>
        <text x="626" y="198" textAnchor="start" fill={muted} fontSize="14" fontWeight="600">
          {lang === "en" ? "Floor" : "కింద అంచు"}
        </text>

        {/* Main price path */}
        <path
          d={d}
          fill="none"
          stroke={ink}
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* One character marker: Raju (label sits cleanly outside above the box) */}
        <line
          x1="416"
          y1="44"
          x2="416"
          y2="114"
          stroke={muted}
          strokeWidth="1.25"
          strokeDasharray="3 3"
        />
        <circle cx="416" cy="122" r="5.5" fill={ink} stroke={isDark ? "#0b0b0e" : "#f7f4ee"} strokeWidth="2" />
        <text x="416" y="34" textAnchor="middle" fill={muted} fontSize="13.5" fontWeight="700">
          {lang === "en" ? "Raju bought here" : "రాజు ఇక్కడ కొన్నాడు"}
        </text>

        {/* Interactive feedback drawn directly on diagram */}
        {selected === "roof" && (
          <g>
            <circle cx="296" cy="76" r="7" fill={loss} />
            <path
              d="M 296 84 L 352 178"
              fill="none"
              stroke={loss}
              strokeWidth="3"
              strokeDasharray="6 4"
              strokeLinecap="round"
            />
            <path d="M 342 172 L 352 178 L 352 166" fill="none" stroke={loss} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
            <text x="352" y="236" textAnchor="middle" fill={loss} fontSize="14.5" fontWeight="700">
              {lang === "en"
                ? "Bought at the roof → price drops straight back to ₹41."
                : "పై అంచున కొన్నావ్ → ధర మళ్ళీ ₹41కి పడిపోయింది."}
            </text>
          </g>
        )}

        {selected === "middle" && (
          <g>
            <circle cx="416" cy="122" r="7" fill={loss} />
            <path
              d="M 416 128 L 478 182 L 542 86"
              fill="none"
              stroke={loss}
              strokeWidth="3"
              strokeDasharray="6 4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <text x="352" y="236" textAnchor="middle" fill={loss} fontSize="14.5" fontWeight="700">
              {lang === "en"
                ? "Bought in the middle → stuck bouncing inside the box."
                : "మధ్యలో కొన్నావ్ → పెట్టెలోనే అటూ ఇటూ ఇరుక్కుపోయావ్."}
            </text>
          </g>
        )}

        {selected === "wait" && (
          <g>
            <path
              d="M 600 134 L 626 42"
              fill="none"
              stroke={profit}
              strokeWidth="3.5"
              strokeLinecap="round"
            />
            <path d="M 615 49 L 626 42 L 631 54" fill="none" stroke={profit} strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
            <text x="352" y="236" textAnchor="middle" fill={profit} fontSize="14.5" fontWeight="700">
              {lang === "en"
                ? "Right! Wait outside until price leaves the box."
                : "భేష్! ధర పెట్టె దాటి బయటకు వచ్చే వరకు ఆగాలి."}
            </text>
          </g>
        )}
      </svg>
    </div>
  );
}

/* ============================================================
   PAGE 2 DIAGRAM — Expansion & Order Block (Box, Last Dip, Jump + Bheemudu)
   All labels sit OUTSIDE the lines. Wrong tap animates directly on diagram.
============================================================ */
type Page2Choice = "chase" | "sell" | "wait_ob" | null;

function ExpansionDiagram({
  lang,
  isDark,
  selected,
}: {
  lang: Lang;
  isDark: boolean;
  selected: Page2Choice;
}) {
  const accent = isDark ? "#49b675" : "#2f7d53";
  const ink = isDark ? "#f4f1ea" : "#26221a";
  const muted = isDark ? "#a8a399" : "#6e6657";
  const gold = isDark ? "#d8b36a" : "#8c6d2e";
  const profit = isDark ? "#49b675" : "#40795b";
  const loss = isDark ? "#e06c75" : "#ac5157";

  // Left labels: x = 0..84 | Plot: x = 92..612 | Right labels: x = 626..780
  // ₹76 = y 46 | ₹50 = y 124 | ₹43 (OB last push down) = y 182 | ₹40 = y 196
  const boxPts = [
    [104, 168],
    [152, 130],
    [200, 178],
    [248, 134],
  ];
  const obDipPts = [
    [248, 134],
    [296, 182], // Last push DOWN while Venkayya loads cart (Order Block!)
  ];
  const jumpPts = [
    [296, 182],
    [356, 118], // Breaks roof fast
    [422, 82],
    [496, 48],  // ₹76 peak (Bheemudu chases here!)
  ];

  const boxD = boxPts.map(([x, y], i) => `${i === 0 ? "M" : "L"} ${x} ${y}`).join(" ");
  const dipD = obDipPts.map(([x, y], i) => `${i === 0 ? "M" : "L"} ${x} ${y}`).join(" ");
  const jumpD = jumpPts.map(([x, y], i) => `${i === 0 ? "M" : "L"} ${x} ${y}`).join(" ");

  return (
    <div className="w-full py-2">
      <svg
        viewBox="0 0 780 268"
        className="h-auto w-full"
        role="img"
        aria-label={
          lang === "en"
            ? "Price dips to 43 rupees before shooting fast up to 76 rupees"
            : "వెంకయ్య ₹43 దగ్గర బండి నింపిన తర్వాత ధర వేగంగా ₹76కు ఎగిరిన గీత"
        }
      >
        {/* Quiet prior box */}
        <rect
          x="92"
          y="124"
          width="170"
          height="72"
          rx="6"
          fill={isDark ? "rgba(255,255,255,0.03)" : "rgba(38,34,26,0.035)"}
          stroke={muted}
          strokeWidth="1.25"
          strokeDasharray="4 4"
        />

        {/* Order Block zone extending cleanly from last push down (₹43) */}
        <rect
          x="276"
          y="168"
          width="336"
          height="26"
          rx="5"
          fill={isDark ? "rgba(216,179,106,0.14)" : "rgba(183,142,62,0.13)"}
          stroke={gold}
          strokeWidth="1.4"
        />

        {/* Left outside price labels */}
        <text x="80" y="53" textAnchor="end" fill={accent} fontSize="14" fontWeight="700">
          ₹76
        </text>
        <text x="80" y="129" textAnchor="end" fill={muted} fontSize="14" fontWeight="600">
          ₹50
        </text>
        <text x="80" y="185" textAnchor="end" fill={gold} fontSize="14" fontWeight="700">
          ₹43
        </text>

        {/* Right outside level names (NEVER touch lines) */}
        <text x="626" y="53" textAnchor="start" fill={accent} fontSize="14" fontWeight="700">
          {lang === "en" ? "Fast jump" : "వేగమైన ఎగురు"}
        </text>
        <text x="626" y="129" textAnchor="start" fill={muted} fontSize="14" fontWeight="600">
          {lang === "en" ? "Old roof" : "పాత పై అంచు"}
        </text>
        <text x="626" y="185" textAnchor="start" fill={gold} fontSize="14" fontWeight="700">
          {lang === "en" ? "Order Block" : "ఆర్డర్ బ్లాక్"}
        </text>

        {/* Prior box path */}
        <path d={boxD} fill="none" stroke={muted} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />

        {/* Merchant's last push DOWN (Order Block) */}
        <path d={dipD} fill="none" stroke={gold} strokeWidth="3.6" strokeLinecap="round" />
        <circle cx="296" cy="182" r="5.5" fill={gold} stroke={isDark ? "#0b0b0e" : "#f7f4ee"} strokeWidth="2" />

        {/* Fast jump UP (Expansion) */}
        <path d={jumpD} fill="none" stroke={accent} strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round" />

        {/* One character marker: Bheemudu chasing at the top (outside above line) */}
        <circle cx="496" cy="48" r="5.5" fill={ink} stroke={isDark ? "#0b0b0e" : "#f7f4ee"} strokeWidth="2" />
        <text x="496" y="28" textAnchor="middle" fill={muted} fontSize="13.5" fontWeight="700">
          {lang === "en" ? "Bheemudu chased here" : "భీముడు ఇక్కడ వెంటపడ్డాడు"}
        </text>

        {/* Interactive feedback drawn directly on diagram */}
        {selected === "chase" && (
          <g>
            <circle cx="496" cy="48" r="7.5" fill={loss} />
            <path
              d="M 502 54 L 566 146"
              fill="none"
              stroke={loss}
              strokeWidth="3"
              strokeDasharray="6 4"
              strokeLinecap="round"
            />
            <path d="M 555 141 L 566 146 L 565 134" fill="none" stroke={loss} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
            <text x="352" y="242" textAnchor="middle" fill={loss} fontSize="14.5" fontWeight="700">
              {lang === "en"
                ? "Chased at ₹76 → you overpaid right before a pullback."
                : "₹76 దగ్గర వెంటపడ్డావ్ → వెనక్కి దిగే ముందే ఎక్కువ చెల్లించావ్."}
            </text>
          </g>
        )}

        {selected === "sell" && (
          <g>
            <circle cx="386" cy="102" r="7.5" fill={loss} />
            <path
              d="M 386 96 L 478 44"
              fill="none"
              stroke={loss}
              strokeWidth="3"
              strokeDasharray="6 4"
              strokeLinecap="round"
            />
            <text x="352" y="242" textAnchor="middle" fill={loss} fontSize="14.5" fontWeight="700">
              {lang === "en"
                ? "Sold into a strong jump → the rush ran right over you."
                : "వేగమైన దూకుడుకు ఎదురు అమ్మావ్ → ఆ ఊపు నిన్ను ముంచేసింది."}
            </text>
          </g>
        )}

        {selected === "wait_ob" && (
          <g>
            <path
              d="M 500 52 L 548 176 L 602 74"
              fill="none"
              stroke={profit}
              strokeWidth="3.5"
              strokeDasharray="6 4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx="548" cy="176" r="7" fill={profit} />
            <path d="M 591 80 L 602 74 L 604 86" fill="none" stroke={profit} strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
            <text x="352" y="242" textAnchor="middle" fill={profit} fontSize="14.5" fontWeight="700">
              {lang === "en"
                ? "Right! Mark ₹43 (last push down) and wait for price to return."
                : "భేష్! చివరిసారి తగ్గిన ₹43 దగ్గర గుర్తు పెట్టి తిరిగి వచ్చే వరకు ఆగు."}
            </text>
          </g>
        )}
      </svg>
    </div>
  );
}

/* ============================================================
   PAGE 3 DIAGRAM — Retracement & 3-Candle Fair Value Gap (Chinna)
   Candle 1 high (₹56) to Candle 3 low (₹64). Consistent with Page 2 (₹43 OB -> ₹76).
   Includes interactive "What if the gap breaks?" state.
============================================================ */
type Page3Choice = "early_70" | "gap_60" | "wait_43" | null;

function RetracementDiagram({
  lang,
  isDark,
  selected,
  showBreak,
}: {
  lang: Lang;
  isDark: boolean;
  selected: Page3Choice;
  showBreak: boolean;
}) {
  const accent = isDark ? "#d8b36a" : "#9a6f1a";
  const ink = isDark ? "#f4f1ea" : "#26221a";
  const muted = isDark ? "#a8a399" : "#6e6657";
  const profit = isDark ? "#49b675" : "#40795b";
  const loss = isDark ? "#e06c75" : "#ac5157";
  const bgDot = isDark ? "#0b0b0e" : "#f7f4ee";

  // Price-to-Y scale:
  // ₹84 -> y 22 | ₹76 -> y 50 | ₹64 -> y 104 | ₹56 -> y 144 | ₹43 -> y 202
  // Left labels: x = 0..80 | Candles + Path: x = 96..608 | Right labels: x = 622..780
  return (
    <div className="w-full py-2">
      <svg
        viewBox="0 0 780 278"
        className="h-auto w-full"
        role="img"
        aria-label={
          lang === "en"
            ? "Three-candle Fair Value Gap between candle 1 high at 56 rupees and candle 3 low at 64 rupees, above the 43 rupee order block"
            : "మొదటి క్యాండిల్ పై ₹56 నుండి మూడో క్యాండిల్ కింద ₹64 మధ్య ఉన్న ఫెయిర్ వాల్యూ గ్యాప్ చిత్రం"
        }
      >
        {/* Page 2 Order Block reference line at ₹43 */}
        <line
          x1="96"
          y1="202"
          x2="608"
          y2="202"
          stroke={muted}
          strokeWidth="1.25"
          strokeDasharray="5 5"
          opacity="0.7"
        />

        {/* Fair Value Gap shaded zone: Candle 1 High (₹56, y=144) to Candle 3 Low (₹64, y=104) */}
        <rect
          x="140"
          y="104"
          width="468"
          height="40"
          rx="4"
          fill={isDark ? "rgba(216,179,106,0.16)" : "rgba(154,111,26,0.13)"}
          stroke={accent}
          strokeWidth="1.5"
        />

        {/* Left outside price labels */}
        <text x="82" y="55" textAnchor="end" fill={muted} fontSize="14" fontWeight="600">
          ₹76
        </text>
        <text x="82" y="109" textAnchor="end" fill={accent} fontSize="14" fontWeight="700">
          ₹64
        </text>
        <text x="82" y="149" textAnchor="end" fill={accent} fontSize="14" fontWeight="700">
          ₹56
        </text>
        <text x="82" y="207" textAnchor="end" fill={muted} fontSize="14" fontWeight="600">
          ₹43
        </text>

        {/* Right outside level names (NEVER touch lines) */}
        <text x="622" y="55" textAnchor="start" fill={muted} fontSize="13.5" fontWeight="600">
          {lang === "en" ? "Top (Bheemudu)" : "పైభాగం (భీముడు)"}
        </text>
        <text x="622" y="128" textAnchor="start" fill={accent} fontSize="14" fontWeight="700">
          {lang === "en" ? "Fair Value Gap" : "ఫెయిర్ వాల్యూ గ్యాప్"}
        </text>
        <text x="622" y="207" textAnchor="start" fill={muted} fontSize="13.5" fontWeight="600">
          {lang === "en" ? "Order Block" : "ఆర్డర్ బ్లాక్"}
        </text>

        {/* === THREE CANDLES FORMING THE FAIR VALUE GAP === */}
        {/* Candle 1: Low ₹43 (y=202), Open ₹45 (y=192), Close ₹53 (y=158), High ₹56 (y=144) */}
        <line x1="140" y1="144" x2="140" y2="202" stroke={profit} strokeWidth="2.2" />
        <rect x="128" y="158" width="24" height="34" rx="3" fill={profit} />
        <circle cx="140" cy="144" r="4" fill={accent} stroke={bgDot} strokeWidth="1.5" />
        <text x="140" y="223" textAnchor="middle" fill={muted} fontSize="12.5" fontWeight="700">
          1
        </text>

        {/* Candle 2: Fast impulse body Open ₹52 (y=162) to Close ₹70 (y=76), wicks y=68..170 */}
        <line x1="206" y1="68" x2="206" y2="170" stroke={profit} strokeWidth="2.2" />
        <rect x="194" y="76" width="24" height="86" rx="3" fill={profit} />
        <text x="206" y="223" textAnchor="middle" fill={muted} fontSize="12.5" fontWeight="700">
          2
        </text>

        {/* Candle 3: Low ₹64 (y=104), Open ₹66 (y=94), Close ₹74 (y=58), High ₹76 (y=50) */}
        <line x1="272" y1="50" x2="272" y2="104" stroke={profit} strokeWidth="2.2" />
        <rect x="260" y="58" width="24" height="36" rx="3" fill={profit} />
        <circle cx="272" cy="104" r="4" fill={accent} stroke={bgDot} strokeWidth="1.5" />
        <text x="272" y="223" textAnchor="middle" fill={muted} fontSize="12.5" fontWeight="700">
          3
        </text>

        {/* Clean outside callouts showing Gap = Candle 1 High to Candle 3 Low */}
        <text x="148" y="137" textAnchor="start" fill={accent} fontSize="11.5" fontWeight="700">
          {lang === "en" ? "1 High" : "1 పై"}
        </text>
        <text x="272" y="119" textAnchor="middle" fill={accent} fontSize="11.5" fontWeight="700">
          {lang === "en" ? "3 Low" : "3 కింద"}
        </text>

        {/* Base pullback line from ₹76 into the gap when no failure/answer overrides it */}
        {!showBreak && selected === null && (
          <g>
            <path
              d="M 284 54 L 352 84 L 424 124"
              fill="none"
              stroke={ink}
              strokeWidth="3"
              strokeDasharray="6 5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx="424" cy="124" r="5.5" fill={accent} stroke={bgDot} strokeWidth="2" />
            <line x1="424" y1="74" x2="424" y2="116" stroke={muted} strokeWidth="1.2" strokeDasharray="3 3" />
            <text x="442" y="64" textAnchor="middle" fill={ink} fontSize="13.5" fontWeight="700">
              {lang === "en" ? "Chinna watches this gap" : "చిన్న ఈ ఖాళీని చూస్తున్నాడు"}
            </text>
          </g>
        )}

        {/* Failure honesty state: what happens if price falls straight through the gap */}
        {showBreak && (
          <g>
            <path
              d="M 284 54 L 368 96 L 444 148 L 522 198"
              fill="none"
              stroke={loss}
              strokeWidth="3.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M 510 197 L 522 198 L 518 186"
              fill="none"
              stroke={loss}
              strokeWidth="3.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx="444" cy="148" r="6.5" fill={loss} />
            <text x="390" y="258" textAnchor="middle" fill={loss} fontSize="14" fontWeight="700">
              {lang === "en"
                ? "Gaps can fail! If price breaks below ₹56, step aside—it can drop to ₹43."
                : "గ్యాప్ ఎప్పుడూ ఆపదు! ₹56 కిందకు పడితే తప్పుకో—ధర ₹43 దాకా రావచ్చు."}
            </text>
          </g>
        )}

        {/* Choice A (Wrong): Buy early at ₹70 before the gap */}
        {!showBreak && selected === "early_70" && (
          <g>
            <path
              d="M 284 54 L 348 78"
              fill="none"
              stroke={ink}
              strokeWidth="3"
              strokeLinecap="round"
            />
            <circle cx="348" cy="78" r="7" fill={loss} />
            <path
              d="M 352 82 L 424 134"
              fill="none"
              stroke={loss}
              strokeWidth="3.2"
              strokeDasharray="6 4"
              strokeLinecap="round"
            />
            <path
              d="M 412 132 L 424 134 L 421 122"
              fill="none"
              stroke={loss}
              strokeWidth="3.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <text x="390" y="258" textAnchor="middle" fill={loss} fontSize="14" fontWeight="700">
              {lang === "en"
                ? "Too early at ₹70 → price keeps falling into the gap."
                : "₹70 దగ్గర తొందరపడ్డావ్ → ధర ఇంకా ఖాళీలోకి పడింది."}
            </text>
          </g>
        )}

        {/* Choice B (Right): Wait inside the ₹56–₹64 Fair Value Gap */}
        {!showBreak && selected === "gap_60" && (
          <g>
            <path
              d="M 284 54 L 418 126 L 548 28"
              fill="none"
              stroke={profit}
              strokeWidth="3.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M 536 30 L 548 28 L 544 40"
              fill="none"
              stroke={profit}
              strokeWidth="3.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx="418" cy="126" r="7" fill={profit} stroke={bgDot} strokeWidth="2" />
            <text x="558" y="32" textAnchor="start" fill={profit} fontSize="13.5" fontWeight="700">
              ₹84
            </text>
            <text x="390" y="258" textAnchor="middle" fill={profit} fontSize="14" fontWeight="700">
              {lang === "en"
                ? "Right! Chinna buys inside ₹56–₹64 and price climbs to ₹84."
                : "భేష్! ₹56–₹64 ఖాళీలో చిన్న కొన్నాడు, ధర ₹84కి ఎగిరింది."}
            </text>
          </g>
        )}

        {/* Choice C (Plausible Wrong): Wait only at ₹43 Order Block */}
        {!showBreak && selected === "wait_43" && (
          <g>
            <path
              d="M 284 54 L 418 126 L 548 32"
              fill="none"
              stroke={profit}
              strokeWidth="2.8"
              strokeDasharray="6 4"
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity="0.85"
            />
            <circle cx="418" cy="202" r="7" fill={loss} />
            <text x="390" y="258" textAnchor="middle" fill={loss} fontSize="14" fontWeight="700">
              {lang === "en"
                ? "Waited only at ₹43 → price turned at the gap and left without you."
                : "₹43 దగ్గరే ఆగావ్ → ధర గ్యాప్ దగ్గరే తిరిగి వెళ్ళిపోయింది."}
            </text>
          </g>
        )}
      </svg>
    </div>
  );
}

/* ============================================================
   PAGE 4 DIAGRAM — Reversal & Liquidity (Subbu)
   Yesterday's high = ₹90, starting from Page 3's ₹84.
   Shows waiting order crowd (liquidity) above ₹90, TWO steps required
   for a reversal (sweep + strong turn down), AND continuation toggle.
============================================================ */
type Page4Choice = "buy_94" | "sell_early" | "wait_turn" | null;

function ReversalDiagram({
  lang,
  isDark,
  selected,
  showBreakout,
}: {
  lang: Lang;
  isDark: boolean;
  selected: Page4Choice;
  showBreakout: boolean;
}) {
  const accent = isDark ? "#e06c75" : "#c2414b";
  const ink = isDark ? "#f4f1ea" : "#26221a";
  const muted = isDark ? "#a8a399" : "#6e6657";
  const gold = isDark ? "#d8b36a" : "#8c6d2e";
  const profit = isDark ? "#49b675" : "#40795b";
  const loss = isDark ? "#e06c75" : "#ac5157";
  const bgDot = isDark ? "#0b0b0e" : "#f7f4ee";

  // Two visually distinct groups waiting above ₹90:
  // Left side: × Stops (earlier sellers buying back if wrong)
  // Right side: ○ Eager buyers chasing above ₹90
  const stopMarks = [136, 166, 196, 226, 256, 286, 316];
  const buyerMarks = [418, 448, 478, 508, 538, 568];

  // Price-to-Y scale:
  // ₹108 -> y 26 | ₹94 -> y 78 | ₹90 -> y 110 | ₹84 -> y 144 | ₹74 -> y 198
  return (
    <div className="w-full py-2">
      <svg
        viewBox="0 0 780 282"
        className="h-auto w-full"
        role="img"
        aria-label={
          lang === "en"
            ? "Price moves from 84 rupees past yesterday's 90 rupee high into waiting stop orders and eager buyers, then either drops strongly to 74 or keeps rising to 108"
            : "ధర ₹84 నుండి నిన్నటి ₹90 గరిష్టం దాటి స్టాప్స్ మరియు కొనేవాళ్ళ లిక్విడిటీలోకి వెళ్లి, బలంగా ₹74కి పడటం చూపే చిత్రం"
        }
      >
        {/* Clean outside legend separating Stops (×) from Eager buyers (○) */}
        <g>
          <path
            d="M 114 35 L 122 43 M 122 35 L 114 43"
            stroke={accent}
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <text x="129" y="43" textAnchor="start" fill={accent} fontSize="12.5" fontWeight="700">
            {lang === "en" ? "Stops (buy-back)" : "స్టాప్స్ (తిరిగి కొనే ఆర్డర్లు)"}
          </text>
          <circle cx="266" cy="39" r="4" fill="none" stroke={gold} strokeWidth="2" />
          <text x="276" y="43" textAnchor="start" fill={gold} fontSize="12.5" fontWeight="700">
            {lang === "en" ? "Eager buyers" : "ఆతృత కొనేవాళ్ళు"}
          </text>
        </g>

        {/* Liquidity pool zone just above yesterday's ₹90 high */}
        <rect
          x="112"
          y="62"
          width="476"
          height="44"
          rx="6"
          fill={isDark ? "rgba(216,179,106,0.10)" : "rgba(154,111,26,0.08)"}
          stroke={gold}
          strokeWidth="1.2"
          strokeDasharray="4 4"
        />

        {/* Group 1 (Left): Waiting STOPS marked as crisp × (matches ICT 'Every X indicates where stops would be') */}
        {stopMarks.map((cx, i) => {
          const cy = i % 2 === 0 ? 79 : 92;
          return (
            <path
              key={`stop-${cx}`}
              d={`M ${cx - 4.2} ${cy - 4.2} L ${cx + 4.2} ${cy + 4.2} M ${cx + 4.2} ${cy - 4.2} L ${cx - 4.2} ${cy + 4.2}`}
              stroke={accent}
              strokeWidth="2.1"
              strokeLinecap="round"
              opacity={i % 2 === 0 ? "0.95" : "0.72"}
            />
          );
        })}

        {/* Group 2 (Right): Eager buyers standing beside stops marked as hollow ○ */}
        {buyerMarks.map((cx, i) => (
          <circle
            key={`buyer-${cx}`}
            cx={cx}
            cy={i % 2 === 0 ? 80 : 92}
            r="4"
            fill="none"
            stroke={gold}
            strokeWidth="2"
            opacity={i % 2 === 0 ? "0.92" : "0.65"}
          />
        ))}

        {/* Yesterday's high line at ₹90 */}
        <line
          x1="96"
          y1="110"
          x2="604"
          y2="110"
          stroke={accent}
          strokeWidth="1.75"
          strokeDasharray="7 5"
        />

        {/* Left outside price labels */}
        <text x="82" y="85" textAnchor="end" fill={gold} fontSize="13.5" fontWeight="700">
          ₹94
        </text>
        <text x="82" y="115" textAnchor="end" fill={accent} fontSize="14" fontWeight="700">
          ₹90
        </text>
        <text x="82" y="149" textAnchor="end" fill={muted} fontSize="14" fontWeight="600">
          ₹84
        </text>
        <text x="82" y="203" textAnchor="end" fill={muted} fontSize="14" fontWeight="600">
          ₹74
        </text>

        {/* Right outside level names (NEVER overlap lines) */}
        <text x="616" y="81" textAnchor="start" fill={gold} fontSize="13" fontWeight="700">
          {lang === "en" ? "Liquidity" : "లిక్విడిటీ"}
        </text>
        <text x="616" y="96" textAnchor="start" fill={accent} fontSize="11.5" fontWeight="700">
          {lang === "en" ? "(stops + buyers)" : "(స్టాప్స్ + కొనేవాళ్ళు)"}
        </text>
        <text x="616" y="115" textAnchor="start" fill={accent} fontSize="13.5" fontWeight="700">
          {lang === "en" ? "Yesterday's high" : "నిన్నటి గరిష్టం"}
        </text>
        <text x="616" y="149" textAnchor="start" fill={muted} fontSize="13.5" fontWeight="600">
          {lang === "en" ? "From Page 3" : "పేజీ 3 నుండి"}
        </text>
        <text x="616" y="203" textAnchor="start" fill={muted} fontSize="13.5" fontWeight="600">
          {lang === "en" ? "After drop" : "పడిపోయాక"}
        </text>

        {/* Prior peak showing yesterday's high at ₹90 */}
        <path
          d="M 116 172 L 182 110 L 246 156 L 308 144"
          fill="none"
          stroke={muted}
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="182" cy="110" r="4" fill={accent} stroke={bgDot} strokeWidth="1.5" />

        {/* Approach from ₹84 pushing above ₹90 to ₹94 */}
        <path
          d="M 308 144 L 386 78"
          fill="none"
          stroke={ink}
          strokeWidth="3.3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="386" cy="78" r="5.5" fill={gold} stroke={bgDot} strokeWidth="2" />
        <text x="418" y="44" textAnchor="middle" fill={ink} fontSize="13" fontWeight="700">
          {lang === "en" ? "1. Sweeps ₹90" : "1. ₹90 దాటింది"}
        </text>

        {/* DEFAULT STATE: Two clues required for a reversal (sweep + strong turn down) */}
        {!showBreakout && selected === null && (
          <g>
            <path
              d="M 386 78 L 456 134 L 542 198"
              fill="none"
              stroke={accent}
              strokeWidth="3.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M 530 197 L 542 198 L 538 186"
              fill="none"
              stroke={accent}
              strokeWidth="3.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <text x="442" y="172" textAnchor="end" fill={accent} fontSize="13" fontWeight="700">
              {lang === "en" ? "2. Strong turn down" : "2. బలంగా కిందకు మలుపు"}
            </text>
            <text x="390" y="258" textAnchor="middle" fill={muted} fontSize="13.5" fontWeight="600">
              {lang === "en"
                ? "Both are needed: take the stops above ₹90 AND turn strongly down."
                : "రెండూ కావాలి: ₹90 పైన స్టాప్స్ తాకి, ఆపై బలంగా కిందకు తిరగాలి."}
            </text>
          </g>
        )}

        {/* CONTINUATION HONESTY TOGGLE: Explicitly labeled Extra: not from this lesson */}
        {showBreakout && (
          <g>
            <path
              d="M 386 78 L 448 90 L 548 28"
              fill="none"
              stroke={profit}
              strokeWidth="3.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M 536 30 L 548 28 L 543 40"
              fill="none"
              stroke={profit}
              strokeWidth="3.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <text x="562" y="28" textAnchor="start" fill={profit} fontSize="13.5" fontWeight="700">
              ₹108
            </text>
            <text x="562" y="43" textAnchor="start" fill={muted} fontSize="11.5" fontWeight="700">
              {lang === "en" ? "Extra: not from this lesson" : "అదనపు: ఈ పాఠంలో లేదు"}
            </text>
            <text x="390" y="258" textAnchor="middle" fill={profit} fontSize="14" fontWeight="700">
              {lang === "en"
                ? "Extra: not from this lesson — if price stays strong above ₹90, it can keep rising."
                : "అదనపు (ఈ పాఠంలో లేదు) — ₹90 పైన బలంగా ఉంటే ధర ఇంకా పెరగొచ్చు."}
            </text>
          </g>
        )}

        {/* Choice A (Wrong): Buy fast at ₹94 */}
        {!showBreakout && selected === "buy_94" && (
          <g>
            <circle cx="386" cy="78" r="7.5" fill={loss} />
            <path
              d="M 392 82 L 456 134 L 542 198"
              fill="none"
              stroke={loss}
              strokeWidth="3.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M 530 197 L 542 198 L 538 186"
              fill="none"
              stroke={loss}
              strokeWidth="3.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <text x="390" y="258" textAnchor="middle" fill={loss} fontSize="14" fontWeight="700">
              {lang === "en"
                ? "Bought at ₹94 → Venkayya sold into the stops and crowd, and price fell to ₹74."
                : "₹94 దగ్గర కొన్నావ్ → వెంకయ్య స్టాప్స్‌కి అమ్మేయగానే ధర ₹74కి పడింది."}
            </text>
          </g>
        )}

        {/* Choice B (Plausible Wrong): Sell immediately at ₹91 before any turn */}
        {!showBreakout && selected === "sell_early" && (
          <g>
            <circle cx="358" cy="100" r="7.5" fill={loss} />
            <path
              d="M 386 78 L 478 46 L 548 26"
              fill="none"
              stroke={profit}
              strokeWidth="3.2"
              strokeDasharray="6 4"
              strokeLinecap="round"
            />
            <path
              d="M 536 25 L 548 26 L 540 36"
              fill="none"
              stroke={profit}
              strokeWidth="3.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <text x="562" y="28" textAnchor="start" fill={profit} fontSize="13.5" fontWeight="700">
              ₹108
            </text>
            <text x="562" y="43" textAnchor="start" fill={muted} fontSize="11.5" fontWeight="700">
              {lang === "en" ? "Extra: not from this lesson" : "అదనపు: ఈ పాఠంలో లేదు"}
            </text>
            <text x="390" y="258" textAnchor="middle" fill={loss} fontSize="14" fontWeight="700">
              {lang === "en"
                ? "Sold with no turn down → if buyers stay strong, price runs straight to ₹108."
                : "మలుపు చూడకుండానే అమ్మావ్ → బలం ఉంటే ధర నేరుగా ₹108కి వెళుతుంది."}
            </text>
          </g>
        )}

        {/* Choice C (Right): Wait and watch for the strong turn down */}
        {!showBreakout && selected === "wait_turn" && (
          <g>
            <path
              d="M 386 78 L 456 134 L 542 198"
              fill="none"
              stroke={profit}
              strokeWidth="3.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M 530 197 L 542 198 L 538 186"
              fill="none"
              stroke={profit}
              strokeWidth="3.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx="456" cy="134" r="7" fill={profit} stroke={bgDot} strokeWidth="2" />
            <text x="390" y="258" textAnchor="middle" fill={profit} fontSize="14" fontWeight="700">
              {lang === "en"
                ? "Right! First wait for the strong turn back below ₹90—then act."
                : "భేష్! ముందు ₹90 కిందకు బలమైన మలుపు చూడాలి—ఆ తర్వాతే నిర్ణయం."}
            </text>
          </g>
        )}
      </svg>
    </div>
  );
}

/* Crisp miniature visual thumbnails for the 3-choice question cards */
function ChoiceGlyph({
  kind,
  isDark,
}: {
  kind:
    | "buy_roof"
    | "buy_mid"
    | "wait_out"
    | "chase_top"
    | "sell_rush"
    | "wait_ob"
    | "p3_early"
    | "p3_gap"
    | "p3_ob_only"
    | "p4_buy"
    | "p4_sell_early"
    | "p4_wait_turn";
  isDark: boolean;
}) {
  const ink = isDark ? "#f4f1ea" : "#26221a";
  const muted = isDark ? "#a8a399" : "#6e6657";
  const gold = isDark ? "#d8b36a" : "#8c6d2e";
  const blue = isDark ? "#6ea8fe" : "#2563eb";
  const green = isDark ? "#49b675" : "#2f7d53";

  if (kind === "buy_roof") {
    return (
      <svg viewBox="0 0 96 48" className="h-11 w-22" aria-hidden="true">
        <rect x="8" y="10" width="80" height="28" rx="4" fill="none" stroke={blue} strokeWidth="1.5" opacity="0.6" />
        <path d="M14 32 L34 14 L52 32 L70 13" fill="none" stroke={ink} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="70" cy="13" r="4.5" fill={gold} />
      </svg>
    );
  }
  if (kind === "buy_mid") {
    return (
      <svg viewBox="0 0 96 48" className="h-11 w-22" aria-hidden="true">
        <rect x="8" y="10" width="80" height="28" rx="4" fill="none" stroke={blue} strokeWidth="1.5" opacity="0.6" />
        <line x1="8" y1="24" x2="88" y2="24" stroke={blue} strokeWidth="1.2" strokeDasharray="3 3" />
        <path d="M14 32 L34 14 L54 24" fill="none" stroke={ink} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="54" cy="24" r="4.5" fill={gold} />
      </svg>
    );
  }
  if (kind === "wait_out") {
    return (
      <svg viewBox="0 0 96 48" className="h-11 w-22" aria-hidden="true">
        <rect x="8" y="14" width="54" height="24" rx="4" fill="none" stroke={blue} strokeWidth="1.5" opacity="0.6" />
        <path d="M14 32 L32 18 L48 30 L64 24 L82 8" fill="none" stroke={ink} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M74 8 L82 8 L82 16" fill="none" stroke={green} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (kind === "chase_top") {
    return (
      <svg viewBox="0 0 96 48" className="h-11 w-22" aria-hidden="true">
        <path d="M12 38 L28 38 L40 42 L68 10" fill="none" stroke={green} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="68" cy="10" r="4.5" fill={gold} />
      </svg>
    );
  }
  if (kind === "sell_rush") {
    return (
      <svg viewBox="0 0 96 48" className="h-11 w-22" aria-hidden="true">
        <path d="M12 38 L28 38 L40 42 L74 10" fill="none" stroke={green} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M54 26 L68 38" fill="none" stroke={muted} strokeWidth="2" strokeDasharray="3 2" strokeLinecap="round" />
        <circle cx="54" cy="26" r="4.5" fill={gold} />
      </svg>
    );
  }
  if (kind === "wait_ob") {
    return (
      <svg viewBox="0 0 96 48" className="h-11 w-22" aria-hidden="true">
        <rect x="30" y="34" width="56" height="9" rx="2" fill={gold} opacity="0.24" stroke={gold} strokeWidth="1.2" />
        <path d="M10 34 L24 34 L34 39 L56 10 L70 37 L84 18" fill="none" stroke={green} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="70" cy="37" r="4" fill={gold} />
      </svg>
    );
  }
  if (kind === "p3_early") {
    return (
      <svg viewBox="0 0 96 48" className="h-11 w-22" aria-hidden="true">
        <rect x="12" y="22" width="72" height="10" rx="2" fill={gold} opacity="0.22" stroke={gold} strokeWidth="1.1" />
        <path d="M14 40 L36 10 L54 16" fill="none" stroke={ink} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="54" cy="16" r="4.2" fill={gold} />
      </svg>
    );
  }
  if (kind === "p3_gap") {
    return (
      <svg viewBox="0 0 96 48" className="h-11 w-22" aria-hidden="true">
        <rect x="12" y="21" width="72" height="10" rx="2" fill={gold} opacity="0.24" stroke={gold} strokeWidth="1.2" />
        <path d="M14 40 L36 10 L58 26 L82 8" fill="none" stroke={green} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="58" cy="26" r="4.2" fill={gold} />
      </svg>
    );
  }
  if (kind === "p3_ob_only") {
    return (
      <svg viewBox="0 0 96 48" className="h-11 w-22" aria-hidden="true">
        <rect x="12" y="20" width="72" height="9" rx="2" fill={gold} opacity="0.14" stroke={gold} strokeWidth="1" />
        <line x1="12" y1="41" x2="84" y2="41" stroke={muted} strokeWidth="1.3" strokeDasharray="3 2" />
        <path d="M14 40 L36 10 L58 24 L80 9" fill="none" stroke={muted} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="58" cy="41" r="4.2" fill={gold} />
      </svg>
    );
  }
  if (kind === "p4_buy") {
    return (
      <svg viewBox="0 0 96 48" className="h-11 w-22" aria-hidden="true">
        <line x1="12" y1="22" x2="84" y2="22" stroke={gold} strokeWidth="1.3" strokeDasharray="3 2" />
        <path d="M14 38 L38 24 L58 10" fill="none" stroke={ink} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="58" cy="10" r="4.2" fill={gold} />
      </svg>
    );
  }
  if (kind === "p4_sell_early") {
    return (
      <svg viewBox="0 0 96 48" className="h-11 w-22" aria-hidden="true">
        <line x1="12" y1="24" x2="84" y2="24" stroke={gold} strokeWidth="1.3" strokeDasharray="3 2" />
        <path d="M14 38 L38 26 L56 16 L80 8" fill="none" stroke={muted} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="56" cy="16" r="4.2" fill={gold} />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 96 48" className="h-11 w-22" aria-hidden="true">
      <line x1="12" y1="20" x2="84" y2="20" stroke={gold} strokeWidth="1.3" strokeDasharray="3 2" />
      <path d="M14 34 L34 22 L48 10 L62 28 L82 40" fill="none" stroke={green} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="62" cy="28" r="4.2" fill={gold} />
    </svg>
  );
}

/* ============================================================
   PAGE 5 VISUALS — 4-Move Mini Shapes & Brand-New Mixed Quiz Pictures
============================================================ */
function MiniMoveShape({ state, isDark }: { state: MarketStateId; isDark: boolean }) {
  const ink = isDark ? "#f4f1ea" : "#26221a";
  const muted = isDark ? "#a8a399" : "#6e6657";
  const gold = isDark ? "#d8b36a" : "#8c6d2e";
  const blue = isDark ? "#6ea8fe" : "#2563eb";
  const green = isDark ? "#49b675" : "#2f7d53";
  const red = isDark ? "#e06c75" : "#c2414b";

  if (state === "consolidation") {
    return (
      <svg viewBox="0 0 140 54" className="h-12 w-full" aria-hidden="true">
        <rect x="6" y="9" width="128" height="36" rx="5" fill="none" stroke={blue} strokeWidth="1.5" />
        <line x1="6" y1="27" x2="134" y2="27" stroke={blue} strokeWidth="1.2" strokeDasharray="4 3" />
        <path d="M 14 38 L 36 14 L 58 40 L 82 14 L 104 38 L 126 18" fill="none" stroke={ink} strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (state === "expansion") {
    return (
      <svg viewBox="0 0 140 54" className="h-12 w-full" aria-hidden="true">
        <rect x="42" y="36" width="90" height="11" rx="3" fill={gold} opacity="0.18" stroke={gold} strokeWidth="1.1" />
        <path d="M 10 34 L 30 34 L 46 43 L 78 24 L 124 8" fill="none" stroke={green} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="46" cy="43" r="3.5" fill={gold} />
      </svg>
    );
  }
  if (state === "retracement") {
    return (
      <svg viewBox="0 0 140 54" className="h-12 w-full" aria-hidden="true">
        <rect x="18" y="21" width="112" height="12" rx="3" fill={gold} opacity="0.2" stroke={gold} strokeWidth="1.1" />
        <path d="M 14 46 L 44 10 L 82 28 L 126 8" fill="none" stroke={ink} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="82" cy="28" r="4" fill={gold} />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 140 54" className="h-12 w-full" aria-hidden="true">
      <line x1="8" y1="19" x2="132" y2="19" stroke={red} strokeWidth="1.4" strokeDasharray="4 3" />
      <path d="M 14 40 L 42 19 L 66 28 L 88 9 L 126 44" fill="none" stroke={red} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M 84 6 L 92 12 M 92 6 L 84 12" stroke={muted} strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

/* Brand-new SVG pictures for Page 5's 4 mixed questions (fresh rupee prices) */
function MixedQuizDiagram({
  kind,
  lang,
  isDark,
}: {
  kind: "retracement" | "reversal" | "consolidation" | "expansion";
  lang: Lang;
  isDark: boolean;
}) {
  const ink = isDark ? "#f4f1ea" : "#26221a";
  const muted = isDark ? "#a8a399" : "#6e6657";
  const gold = isDark ? "#d8b36a" : "#8c6d2e";
  const blue = isDark ? "#6ea8fe" : "#2563eb";
  const green = isDark ? "#49b675" : "#2f7d53";
  const red = isDark ? "#e06c75" : "#c2414b";

  if (kind === "retracement") {
    // Fresh ₹110 -> ₹150 move with 3-candle gap ₹124-₹132
    return (
      <svg viewBox="0 0 610 176" className="h-auto w-full" role="img" aria-label="Retracement price picture">
        <rect x="102" y="76" width="350" height="26" rx="4" fill={isDark ? "rgba(216,179,106,0.16)" : "rgba(154,111,26,0.12)"} stroke={gold} strokeWidth="1.4" />
        <line x1="74" y1="146" x2="452" y2="146" stroke={muted} strokeWidth="1.2" strokeDasharray="4 4" />
        <text x="66" y="36" textAnchor="end" fill={muted} fontSize="13" fontWeight="600">₹150</text>
        <text x="66" y="82" textAnchor="end" fill={gold} fontSize="13" fontWeight="700">₹132</text>
        <text x="66" y="105" textAnchor="end" fill={gold} fontSize="13" fontWeight="700">₹124</text>
        <text x="66" y="150" textAnchor="end" fill={muted} fontSize="13" fontWeight="600">₹110</text>
        <text x="464" y="93" textAnchor="start" fill={gold} fontSize="13" fontWeight="700">{lang === "en" ? "Skipped gap" : "వదిలేసిన ఖాళీ"}</text>
        <text x="464" y="150" textAnchor="start" fill={muted} fontSize="12.5" fontWeight="600">{lang === "en" ? "Order Block" : "ఆర్డర్ బ్లాక్"}</text>
        {/* 3 crisp green candles */}
        <line x1="116" y1="102" x2="116" y2="146" stroke={green} strokeWidth="2" />
        <rect x="107" y="112" width="18" height="26" rx="2.5" fill={green} />
        <line x1="162" y1="46" x2="162" y2="118" stroke={green} strokeWidth="2" />
        <rect x="153" y="54" width="18" height="56" rx="2.5" fill={green} />
        <line x1="208" y1="30" x2="208" y2="76" stroke={green} strokeWidth="2" />
        <rect x="199" y="36" width="18" height="30" rx="2.5" fill={green} />
        {/* Dipping dashed path */}
        <path d="M 218 34 L 288 60 L 340 88" fill="none" stroke={ink} strokeWidth="2.8" strokeDasharray="5 4" strokeLinecap="round" />
        <circle cx="340" cy="88" r="5" fill={gold} />
      </svg>
    );
  }

  if (kind === "reversal") {
    // Fresh ₹200 old high with × stops + ○ buyers above it, price poking to ₹206
    return (
      <svg viewBox="0 0 610 176" className="h-auto w-full" role="img" aria-label="Reversal price picture">
        <rect x="84" y="36" width="358" height="32" rx="5" fill={isDark ? "rgba(216,179,106,0.11)" : "rgba(154,111,26,0.09)"} stroke={gold} strokeWidth="1.2" strokeDasharray="4 3" />
        {[110, 140, 170, 200, 230].map((cx) => (
          <path key={cx} d={`M ${cx - 3.5} 48 L ${cx + 3.5} 55 M ${cx + 3.5} 48 L ${cx - 3.5} 55`} stroke={red} strokeWidth="1.9" strokeLinecap="round" />
        ))}
        {[310, 342, 374, 406].map((cx) => (
          <circle key={cx} cx={cx} cy="52" r="3.5" fill="none" stroke={gold} strokeWidth="1.8" />
        ))}
        <line x1="74" y1="72" x2="446" y2="72" stroke={red} strokeWidth="1.7" strokeDasharray="6 4" />
        <text x="66" y="54" textAnchor="end" fill={gold} fontSize="13" fontWeight="700">₹206</text>
        <text x="66" y="77" textAnchor="end" fill={red} fontSize="13" fontWeight="700">₹200</text>
        <text x="66" y="138" textAnchor="end" fill={muted} fontSize="13" fontWeight="600">₹182</text>
        <text x="458" y="55" textAnchor="start" fill={red} fontSize="12.5" fontWeight="700">{lang === "en" ? "Stops (×) + buyers" : "స్టాప్స్ (×) + కొనేవాళ్ళు"}</text>
        <text x="458" y="77" textAnchor="start" fill={red} fontSize="12.5" fontWeight="700">{lang === "en" ? "Old high" : "పాత గరిష్టం"}</text>
        <path d="M 92 134 L 154 72 L 214 114 L 274 48" fill="none" stroke={ink} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="274" cy="48" r="5.5" fill={gold} />
        <text x="316" y="25" textAnchor="middle" fill={ink} fontSize="12.5" fontWeight="700">{lang === "en" ? "Just poked above ₹200" : "ఇప్పుడే ₹200 దాటింది"}</text>
      </svg>
    );
  }

  if (kind === "consolidation") {
    // Fresh ₹60-₹72 box with ₹66 middle
    return (
      <svg viewBox="0 0 610 176" className="h-auto w-full" role="img" aria-label="Consolidation price picture">
        <rect x="78" y="34" width="370" height="106" rx="6" fill={isDark ? "rgba(110,168,254,0.08)" : "rgba(37,99,235,0.06)"} stroke={blue} strokeWidth="1.6" />
        <line x1="78" y1="87" x2="448" y2="87" stroke={blue} strokeWidth="1.5" strokeDasharray="6 4" />
        <text x="68" y="39" textAnchor="end" fill={muted} fontSize="13" fontWeight="600">₹72</text>
        <text x="68" y="92" textAnchor="end" fill={blue} fontSize="13" fontWeight="700">₹66</text>
        <text x="68" y="144" textAnchor="end" fill={muted} fontSize="13" fontWeight="600">₹60</text>
        <text x="460" y="39" textAnchor="start" fill={muted} fontSize="12.5" fontWeight="600">{lang === "en" ? "Roof" : "పై అంచు"}</text>
        <text x="460" y="92" textAnchor="start" fill={blue} fontSize="12.5" fontWeight="700">{lang === "en" ? "Middle (50%)" : "మధ్య (50%)"}</text>
        <text x="460" y="144" textAnchor="start" fill={muted} fontSize="12.5" fontWeight="600">{lang === "en" ? "Floor" : "కింద అంచు"}</text>
        <path d="M 92 126 L 146 42 L 200 132 L 254 44 L 308 128 L 362 46 L 418 89" fill="none" stroke={ink} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="418" cy="89" r="5" fill={blue} />
      </svg>
    );
  }

  // Expansion: fresh ₹82 last push down -> ₹118 fast jump
  return (
    <svg viewBox="0 0 610 176" className="h-auto w-full" role="img" aria-label="Expansion price picture">
      <rect x="78" y="84" width="126" height="52" rx="5" fill={isDark ? "rgba(255,255,255,0.03)" : "rgba(38,34,26,0.035)"} stroke={muted} strokeWidth="1.2" strokeDasharray="4 4" />
      <rect x="214" y="122" width="232" height="22" rx="4" fill={isDark ? "rgba(216,179,106,0.14)" : "rgba(154,111,26,0.12)"} stroke={gold} strokeWidth="1.3" />
      <text x="68" y="36" textAnchor="end" fill={green} fontSize="13" fontWeight="700">₹118</text>
      <text x="68" y="89" textAnchor="end" fill={muted} fontSize="13" fontWeight="600">₹95</text>
      <text x="68" y="138" textAnchor="end" fill={gold} fontSize="13" fontWeight="700">₹82</text>
      <text x="458" y="36" textAnchor="start" fill={green} fontSize="12.5" fontWeight="700">{lang === "en" ? "Fast jump" : "వేగమైన ఎగురు"}</text>
      <text x="458" y="138" textAnchor="start" fill={gold} fontSize="12.5" fontWeight="700">{lang === "en" ? "Last dip (OB)" : "చివరి తగ్గు (OB)"}</text>
      <path d="M 90 120 L 128 92 L 166 126 L 200 94" fill="none" stroke={muted} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M 200 94 L 234 134" fill="none" stroke={gold} strokeWidth="3.4" strokeLinecap="round" />
      <circle cx="234" cy="134" r="5" fill={gold} />
      <path d="M 234 134 L 296 80 L 386 32" fill="none" stroke={green} strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="386" cy="32" r="5" fill={green} />
    </svg>
  );
}

interface MangoSanthaReaderProps {
  onClose?: () => void;
  onOpenPractice?: () => void;
}

export function MangoSanthaReader({ onClose, onOpenPractice }: MangoSanthaReaderProps) {
  const router = useRouter();
  const { resolved, setChoice } = useTheme();
  const isDark = resolved === "dark";
  const [lang, setLang] = useState<Lang>("en");
  const [p1Answer, setP1Answer] = useState<Page1Choice>(null);
  const [p2Answer, setP2Answer] = useState<Page2Choice>(null);
  const [p3Answer, setP3Answer] = useState<Page3Choice>(null);
  const [p3ShowBreak, setP3ShowBreak] = useState(false);
  const [p4Answer, setP4Answer] = useState<Page4Choice>(null);
  const [p4ShowBreakout, setP4ShowBreakout] = useState(false);
  // Page 5 mixed questions (new order: Retracement -> Reversal -> Consolidation -> Expansion)
  const [m5Answers, setM5Answers] = useState<Record<string, string | null>>({
    q1: null,
    q2: null,
    q3: null,
    q4: null,
  });
  const [m5Queued, setM5Queued] = useState<Record<string, boolean>>({});

  const handleMixedChoice = (
    qKey: "q1" | "q2" | "q3" | "q4",
    choiceId: string,
    isRight: boolean,
    ideaId: MarketStateId,
    ideaTitle: string
  ) => {
    setM5Answers((prev) => ({ ...prev, [qKey]: choiceId }));
    if (!isRight) {
      enqueuePracticeItem({
        lessonId: "m1-l1",
        ideaId,
        ideaTitle,
        reason: "missed",
      });
      setM5Queued((prev) => ({ ...prev, [qKey]: true }));
    }
  };

  const handleGoToPractice = () => {
    if (onOpenPractice) {
      onOpenPractice();
    } else {
      router.push("/practice?tab=practice");
    }
  };

  const t = (b: Bilingual) => b[lang];

  const panelFrameClass = isDark
    ? "relative overflow-hidden rounded-2xl border-2 border-white/14 bg-[var(--surface)] shadow-[0_14px_38px_rgba(0,0,0,0.48)]"
    : "relative overflow-hidden rounded-2xl border-2 border-[#26221a]/80 bg-[var(--surface)] shadow-[0_10px_28px_rgba(48,40,24,0.12)]";

  const choiceBtnClass = (state: "idle" | "wrong" | "right") => {
    const base =
      "flex flex-col items-start gap-2.5 rounded-xl border p-4 text-left transition-all cursor-pointer";
    if (state === "right") {
      return `${base} border-[var(--profit)] bg-[color-mix(in_srgb,var(--profit)_12%,var(--surface))]`;
    }
    if (state === "wrong") {
      return `${base} border-[var(--loss)] bg-[color-mix(in_srgb,var(--loss)_10%,var(--surface))]`;
    }
    return `${base} border-[var(--line)] bg-[var(--surface)] hover:border-[var(--gold)]`;
  };

  const p1Accent = isDark ? "#6ea8fe" : "#2563eb";
  const p2Accent = isDark ? "#49b675" : "#2f7d53";
  const p3Accent = isDark ? "#d8b36a" : "#9a6f1a";
  const p4Accent = isDark ? "#e06c75" : "#c2414b";

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-[var(--canvas)] text-[var(--ink)] transition-colors">
      {/* Slim Sticky Top Bar — Full-screen without app sidebar */}
      <header className="sticky top-0 z-40 border-b border-[var(--line)] bg-[color-mix(in_srgb,var(--canvas)_90%,transparent)] backdrop-blur-md">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label={lang === "en" ? "Close lesson" : "పాఠం మూసివేయి"}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] transition-colors hover:border-[var(--gold)]"
              >
                <CloseIcon className="h-4 w-4" />
              </button>
            )}
            <div className="min-w-0">
              <p className="text-[11px] font-bold tracking-[0.12em] uppercase text-[var(--gold)]">
                {lang === "en" ? "Month 1 · Lesson 1" : "నెల 1 · పాఠం 1"}
              </p>
              <h1 className="truncate text-[17px] font-bold tracking-tight sm:text-[19px]">
                {lang === "en" ? "The Mango Santha" : "మామిడి సంత"}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* English / Natural Spoken Telugu Toggle */}
            <div
              role="group"
              aria-label="Language"
              className="inline-flex rounded-full border border-[var(--line)] bg-[var(--surface)] p-0.5 text-[12.5px] font-semibold"
            >
              <button
                type="button"
                onClick={() => setLang("en")}
                className={`rounded-full px-3 py-1 transition-colors ${
                  lang === "en"
                    ? "bg-[var(--gold-strong)] text-[var(--on-gold)]"
                    : "text-[var(--muted)] hover:text-[var(--ink)]"
                }`}
              >
                English
              </button>
              <button
                type="button"
                onClick={() => setLang("te")}
                className={`rounded-full px-3 py-1 transition-colors ${
                  lang === "te"
                    ? "bg-[var(--gold-strong)] text-[var(--on-gold)]"
                    : "text-[var(--muted)] hover:text-[var(--ink)]"
                }`}
              >
                తెలుగు
              </button>
            </div>

            {/* Theme Toggle */}
            <button
              type="button"
              onClick={() => setChoice(isDark ? "light" : "dark")}
              className="rounded-full border border-[var(--line)] bg-[var(--surface)] px-3 py-1.5 text-[12px] font-semibold text-[var(--ink)] transition-colors hover:border-[var(--gold)]"
            >
              {isDark
                ? lang === "en"
                  ? "Light"
                  : "లైట్"
                : lang === "en"
                  ? "Dark"
                  : "డార్క్"}
            </button>
          </div>
        </div>
      </header>

      {/* Main Webtoon Vertical Scroll */}
      <main className="mx-auto max-w-5xl space-y-14 px-4 py-8 pb-24 sm:px-6 sm:py-10">
        {/* ============================================================
            CHARACTER SHEET (Approved — unchanged)
        ============================================================ */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <p className="text-[12px] font-bold tracking-[0.12em] uppercase text-[var(--gold)]">
                {lang === "en" ? "Cast" : "పాత్రలు"}
              </p>
              <h2 className="mt-0.5 text-[24px] font-bold tracking-tight sm:text-[28px]">
                {lang === "en"
                  ? "Paramanandayya & His Sishyulu"
                  : "పరమానందయ్య గురువు & శిష్యులు"}
              </h2>
            </div>
          </div>

          <div className={panelFrameClass}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/learn/mango-santha/character-sheet.png"
              alt="Character lineup: Guru Paramanandayya, Chinna, Raju, Bheemudu, Subbu, and Mango Merchant Venkayya"
              className="block h-auto w-full object-cover"
            />
          </div>

          <div className="grid grid-cols-2 gap-x-4 gap-y-3 pt-1 sm:grid-cols-3 lg:grid-cols-6">
            {CAST.map((c) => (
              <div key={c.id} className="space-y-0.5">
                <p className="text-[13.5px] font-bold leading-tight text-[var(--ink)]">
                  {t(c.name)}
                </p>
                <p className="text-[12px] leading-snug text-[var(--muted)]">
                  {t(c.role)}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* ============================================================
            PAGE 1 — CONSOLIDATION & EQUILIBRIUM (RAJU)
            Manga art & storytelling unchanged; open explanation below
        ============================================================ */}
        <section className="space-y-6">
          <div>
            <p className="text-[12px] font-bold tracking-[0.12em] uppercase text-[var(--gold)]">
              {lang === "en" ? "Page 1" : "పేజీ 1"}
            </p>
            <h2 className="mt-0.5 text-[24px] font-bold tracking-tight sm:text-[30px]">
              {lang === "en" ? "The Noisy Morning Box" : "ఉదయం సంతలో గోల"}
            </h2>
          </div>

          {/* Panel 1 */}
          <div className={panelFrameClass}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/learn/mango-santha/p1-panel1-santha.png"
              alt="Sunday morning Andhra village mango santha under a giant banyan tree with bullock carts"
              className="block h-auto w-full object-cover"
            />
            <div className="pointer-events-none absolute inset-x-3 top-3 flex flex-wrap items-start justify-between gap-2 sm:inset-x-5 sm:top-5">
              <NarrationTag
                text={
                  lang === "en"
                    ? "Sunday morning. The mango santha opens."
                    : "ఆదివారం ఉదయం. ఊరి మామిడి సంత మొదలైంది."
                }
              />
              <SpeechBubble
                speaker={lang === "en" ? "Guru" : "గురువు"}
                text={
                  lang === "en"
                    ? "Watch the mangoes today, boys."
                    : "పిల్లలూ, ఈరోజు మామిడి ధర చూడండి."
                }
                tail="bottom-left"
              />
            </div>
            <div className="pointer-events-none absolute bottom-3 right-3 sm:bottom-5 sm:right-5">
              <SpeechBubble
                speaker={lang === "en" ? "Chinna" : "చిన్న"}
                text={lang === "en" ? "Why, Guru?" : "ఎందుకు గురువుగారూ?"}
                tail="top-left"
              />
            </div>
          </div>

          {/* Panels 2 & 3 */}
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <div className={panelFrameClass}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/learn/mango-santha/p1-panel2-stall.png"
                alt="Merchant Venkayya by his brass scales while villagers haggle between 40 and 50 rupees"
                className="block h-auto w-full object-cover"
              />
              <div className="pointer-events-none absolute inset-x-3 top-3 flex flex-col items-start gap-2 sm:inset-x-4 sm:top-4">
                <NarrationTag
                  text={
                    lang === "en"
                      ? "Price bounces between ₹40 and ₹50."
                      : "ధర ₹40కి, ₹50కి మధ్య ఊగుతోంది."
                  }
                />
                <div className="flex w-full items-start justify-between gap-2">
                  <SpeechBubble
                    text={lang === "en" ? "Give for ₹40!" : "₹40కి ఇవ్వండి!"}
                    tail="bottom-left"
                    className="!max-w-[165px]"
                  />
                  <SpeechBubble
                    speaker={lang === "en" ? "Venkayya" : "వెంకయ్య"}
                    text={lang === "en" ? "No! ₹50 today." : "కుదరదు! ₹50 ఇవ్వాల్సిందే."}
                    tail="bottom-right"
                    className="!max-w-[185px]"
                  />
                </div>
              </div>
            </div>

            <div className={panelFrameClass}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/learn/mango-santha/p1-panel3-raju.png"
                alt="Impatient Raju lunging in with coins and getting stuck in the middle of the crowd"
                className="block h-auto w-full object-cover"
              />
              <div className="pointer-events-none absolute left-3 top-3 sm:left-4 sm:top-4">
                <NarrationTag
                  text={lang === "en" ? "Raju cannot wait!" : "రాజు ఆగలేకపోయాడు!"}
                />
              </div>
              <div className="pointer-events-none absolute right-2.5 top-2.5 sm:right-3 sm:top-3">
                <SpeechBubble
                  speaker={lang === "en" ? "Raju" : "రాజు"}
                  text={
                    lang === "en"
                      ? "₹46! I'll buy now!"
                      : "₹46! ఇప్పుడే కొనేస్తా!"
                  }
                  tail="bottom-left"
                  className="!max-w-[168px]"
                />
              </div>
              <div className="pointer-events-none absolute bottom-3 right-3 sm:bottom-4 sm:right-4">
                <SpeechBubble
                  text={
                    lang === "en"
                      ? "Wait... ₹41 now? I'm stuck!"
                      : "అయ్యో... మళ్ళీ ₹41 ఆ? ఇరుక్కుపోయా!"
                  }
                  tail="top-left"
                  className="!max-w-[215px]"
                />
              </div>
            </div>
          </div>

          {/* Panel 4 */}
          <div className={panelFrameClass}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/learn/mango-santha/p1-panel4-guru-chinna.png"
              alt="Guru Paramanandayya calmly teaching young Chinna under the banyan tree"
              className="block h-auto w-full object-cover"
            />
            <div className="pointer-events-none absolute left-3 top-3 flex flex-col gap-2.5 sm:left-6 sm:top-6">
              <SpeechBubble
                speaker={lang === "en" ? "Guru" : "గురువు"}
                text={
                  lang === "en"
                    ? "Wait, Chinna. Both sides are still packing."
                    : "ఆగు చిన్నా. రెండు వైపులా ఇంకా బలం కూడగడుతున్నారు."
                }
                tail="bottom-right"
              />
              <SpeechBubble
                text={
                  lang === "en"
                    ? "The middle is balance. Do nothing yet."
                    : "మధ్య గీత సమానం. ఇప్పుడేం చేయకు."
                }
                tail="bottom-right"
              />
            </div>
          </div>

          {/* REDESIGNED OPEN EXPLANATION & QUESTION AREA (No boxes inside boxes) */}
          <div className="space-y-6 border-t border-[var(--line)] pt-7">
            {/* 1. Concept Strip */}
            <div className="flex flex-wrap items-center gap-3">
              <span style={{ color: p1Accent }}>
                <MarketStateIcon state="consolidation" className="h-6 w-6" colored={false} />
              </span>
              <p className="text-[19px] font-bold tracking-tight sm:text-[22px]">
                <span style={{ color: p1Accent }}>
                  {lang === "en" ? "Consolidation:" : "కన్సాలిడేషన్:"}
                </span>{" "}
                <span className="font-medium text-[var(--ink)]">
                  {lang === "en"
                    ? "price stays in a box."
                    : "ధర ఒక పెట్టెలోనే ఉంటుంది."}
                </span>
              </p>
            </div>

            {/* 2. One Large Simple Diagram (Full Width) */}
            <ConsolidationDiagram lang={lang} isDark={isDark} selected={p1Answer} />

            {/* 3. Tool Row (Clean open row, no nested box) */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-y border-[var(--line)] py-3.5 text-[15px] sm:text-[16px]">
              <div className="flex items-center gap-2.5 font-semibold">
                <TargetIcon className="h-5 w-5 shrink-0" />
                <span>
                  {lang === "en"
                    ? "Use: Middle (Equilibrium)"
                    : "వాడు: మధ్య గీత (ఈక్విలిబ్రియం)"}
                </span>
              </div>
              <div className="font-bold text-[var(--gold)]">
                {lang === "en" ? "Do: Wait." : "చెయ్యి: వేచి ఉండు."}
              </div>
            </div>

            {/* 4. Question with Character Face + 3 Plausible Picture-and-Icon Choices */}
            <div className="space-y-4">
              <div className="flex items-center gap-3.5">
                <CharacterAvatar
                  who="chinna"
                  label={lang === "en" ? "Chinna asking" : "చిన్న అడుగుతున్నాడు"}
                />
                <div className="min-w-0 flex-1">
                  <p className="text-[12px] font-bold tracking-[0.08em] uppercase text-[var(--gold)]">
                    {lang === "en" ? "Chinna asks" : "చిన్న ప్రశ్న"}
                  </p>
                  <h3 className="text-[18px] font-bold leading-snug sm:text-[20px]">
                    {lang === "en"
                      ? "Price is bouncing inside ₹40–₹50. What should we do?"
                      : "ధర ₹40–₹50 పెట్టెలోనే ఊగుతోంది. మనం ఏం చేయాలి?"}
                  </h3>
                </div>
                {p1Answer && p1Answer !== "wait" && (
                  <button
                    type="button"
                    onClick={() => setP1Answer(null)}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[var(--gold-strong)] px-3.5 py-1.5 text-[13px] font-bold text-[var(--on-gold)] hover:bg-[var(--gold-strong-hover)]"
                  >
                    <RotateCcwIcon className="h-3.5 w-3.5" />
                    <span>{lang === "en" ? "Try again" : "మళ్ళీ చెప్పు"}</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <button
                  type="button"
                  onClick={() => setP1Answer("roof")}
                  className={choiceBtnClass(p1Answer === "roof" ? "wrong" : "idle")}
                >
                  <ChoiceGlyph kind="buy_roof" isDark={isDark} />
                  <span className="text-[15px] font-bold leading-snug">
                    {lang === "en"
                      ? "Buy near the ₹50 roof early"
                      : "పై ₹50 దగ్గర ముందే కొనాలి"}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setP1Answer("middle")}
                  className={choiceBtnClass(p1Answer === "middle" ? "wrong" : "idle")}
                >
                  <ChoiceGlyph kind="buy_mid" isDark={isDark} />
                  <span className="text-[15px] font-bold leading-snug">
                    {lang === "en"
                      ? "Buy at the safe ₹45 middle"
                      : "మధ్య ₹45 దగ్గర కొనాలి"}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setP1Answer("wait")}
                  className={choiceBtnClass(p1Answer === "wait" ? "right" : "idle")}
                >
                  <div className="flex w-full items-center justify-between">
                    <ChoiceGlyph kind="wait_out" isDark={isDark} />
                    {p1Answer === "wait" && (
                      <CheckIcon className="h-5 w-5 text-[var(--profit)]" />
                    )}
                  </div>
                  <span className="text-[15px] font-bold leading-snug">
                    {lang === "en"
                      ? "Wait until price leaves the box"
                      : "ధర పెట్టె దాటే వరకు ఆగాలి"}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* ============================================================
            PAGE 2 — EXPANSION & ORDER BLOCK (BHEEMUDU)
            Transcript: [10:25]–[12:53]
        ============================================================ */}
        <section className="space-y-6 border-t border-[var(--line)] pt-12">
          <div>
            <p className="text-[12px] font-bold tracking-[0.12em] uppercase text-[var(--gold)]">
              {lang === "en" ? "Page 2" : "పేజీ 2"}
            </p>
            <h2 className="mt-0.5 text-[24px] font-bold tracking-tight sm:text-[30px]">
              {lang === "en" ? "The Cart That Sped Away" : "దూసుకెళ్ళిన మామిడి బండి"}
            </h2>
          </div>

          {/* Panel 1: Merchant's last push DOWN while filling his cart */}
          <div className={panelFrameClass}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/learn/mango-santha/p2-panel1-load.png"
              alt="Merchant Venkayya calmly loading his bullock cart with golden mangoes at 43 rupees before the rush"
              className="block h-auto w-full object-cover"
            />
            <div className="pointer-events-none absolute inset-x-3 top-3 flex flex-wrap items-start justify-between gap-2 sm:inset-x-5 sm:top-5">
              <NarrationTag
                text={
                  lang === "en"
                    ? "Venkayya pushes price down once to fill his cart."
                    : "బండి నింపుకోవడానికి వెంకయ్య చివరిసారి ధర తగ్గించాడు."
                }
              />
              <SpeechBubble
                speaker={lang === "en" ? "Venkayya" : "వెంకయ్య"}
                text={
                  lang === "en"
                    ? "Quick! Pack every basket at ₹43."
                    : "తొందరగా! ₹43 దగ్గరే బండి నింపండి."
                }
                tail="bottom-left"
              />
            </div>
          </div>

          {/* Panels 2 & 3: The Fast Jump + Bheemudu Chasing Late */}
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            {/* Panel 2: Sudden Expansion */}
            <div className={panelFrameClass}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/learn/mango-santha/p2-panel2-rush.png"
                alt="Market gate opens and villagers surge in as mango price jumps fast"
                className="block h-auto w-full object-cover"
              />
              <div className="pointer-events-none absolute inset-x-3 top-3 flex items-start justify-between gap-2 sm:inset-x-4 sm:top-4">
                <NarrationTag
                  text={
                    lang === "en"
                      ? "The gate opens! Price shoots up!"
                      : "గేటు తెరిచారు! ధర దూసుకెళ్ళింది!"
                  }
                />
                <SpeechBubble
                  speaker={lang === "en" ? "Venkayya" : "వెంకయ్య"}
                  text={lang === "en" ? "₹55... ₹65... ₹76!" : "₹55... ₹65... ₹76!"}
                  tail="bottom-right"
                  className="!max-w-[160px]"
                />
              </div>
            </div>

            {/* Panel 3: Bheemudu Chasing Late */}
            <div className={panelFrameClass}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/learn/mango-santha/p2-panel3-bheemudu.png"
                alt="Bheemudu sprinting breathlessly after the mango cart waving his coin pouch"
                className="block h-auto w-full object-cover"
              />
              <div className="pointer-events-none absolute left-3 top-3 sm:left-4 sm:top-4">
                <NarrationTag
                  text={
                    lang === "en"
                      ? "Bheemudu chases the cart!"
                      : "భీముడు బండి వెనక పరుగెత్తాడు!"
                  }
                />
              </div>
              <div className="pointer-events-none absolute right-2.5 top-2.5 sm:right-3 sm:top-3">
                <SpeechBubble
                  speaker={lang === "en" ? "Bheemudu" : "భీముడు"}
                  text={
                    lang === "en"
                      ? "Wait! I'll pay ₹76!"
                      : "ఆగండి! ₹76కైనా నాక్కావాలి!"
                  }
                  tail="bottom-left"
                  className="!max-w-[165px]"
                />
              </div>
              <div className="pointer-events-none absolute bottom-3 left-3 sm:bottom-4 sm:left-4">
                <SpeechBubble
                  text={
                    lang === "en"
                      ? "Ugh... I paid way too much!"
                      : "అయ్యో... ఎక్కువ డబ్బు పోయిందే!"
                  }
                  tail="top-left"
                  className="!max-w-[195px]"
                />
              </div>
            </div>
          </div>

          {/* Panel 4: Guru Shows Chinna the Order Block Spot */}
          <div className={panelFrameClass}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/learn/mango-santha/p2-panel4-guru-chinna.png"
              alt="Guru Paramanandayya pointing to the quiet loading mat where Venkayya packed his cart while Chinna learns"
              className="block h-auto w-full object-cover"
            />
            <div className="pointer-events-none absolute left-3 top-3 flex flex-col gap-2.5 sm:left-6 sm:top-6">
              <SpeechBubble
                speaker={lang === "en" ? "Guru" : "గురువు"}
                text={
                  lang === "en"
                    ? "Never chase the cart, Chinna."
                    : "బండి వెనక పరుగెత్తకు చిన్నా."
                }
                tail="bottom-right"
              />
              <SpeechBubble
                text={
                  lang === "en"
                    ? "Mark that last ₹43 dip. Wait for return."
                    : "₹43 దగ్గర తగ్గిన చోటు గుర్తుంచుకో. అక్కడే ఆగు."
                }
                tail="bottom-right"
              />
            </div>
          </div>

          {/* REDESIGNED OPEN EXPLANATION & QUESTION AREA (Page 2) */}
          <div className="space-y-6 border-t border-[var(--line)] pt-7">
            {/* 1. Concept Strip */}
            <div className="flex flex-wrap items-center gap-3">
              <span style={{ color: p2Accent }}>
                <MarketStateIcon state="expansion" className="h-6 w-6" colored={false} />
              </span>
              <p className="text-[19px] font-bold tracking-tight sm:text-[22px]">
                <span style={{ color: p2Accent }}>
                  {lang === "en" ? "Expansion:" : "ఎక్స్‌పాన్షన్:"}
                </span>{" "}
                <span className="font-medium text-[var(--ink)]">
                  {lang === "en"
                    ? "price shoots fast out of the box."
                    : "ధర పెట్టె దాటి వేగంగా దూసుకెళ్తుంది."}
                </span>
              </p>
            </div>

            {/* 2. One Large Simple Diagram (Full Width) */}
            <ExpansionDiagram lang={lang} isDark={isDark} selected={p2Answer} />

            {/* 3. Tool Row (Clean open row, no nested box) */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-y border-[var(--line)] py-3.5 text-[15px] sm:text-[16px]">
              <div className="flex items-center gap-2.5 font-semibold">
                <LayersIcon className="h-5 w-5 shrink-0" />
                <span>
                  {lang === "en"
                    ? "Use: Order Block (last push down)"
                    : "వాడు: ఆర్డర్ బ్లాక్ (చివరిసారి తగ్గిన చోటు)"}
                </span>
              </div>
              <div className="font-bold text-[var(--gold)]">
                {lang === "en" ? "Do: Wait for return." : "చెయ్యి: తిరిగి వచ్చే వరకు ఆగు."}
              </div>
            </div>

            {/* 4. Question with Character Face + 3 Plausible Picture-and-Icon Choices */}
            <div className="space-y-4">
              <div className="flex items-center gap-3.5">
                <CharacterAvatar
                  who="guru"
                  label={lang === "en" ? "Guru asking" : "గురువు అడుగుతున్నారు"}
                />
                <div className="min-w-0 flex-1">
                  <p className="text-[12px] font-bold tracking-[0.08em] uppercase text-[var(--gold)]">
                    {lang === "en" ? "Guru asks" : "గురువు ప్రశ్న"}
                  </p>
                  <h3 className="text-[18px] font-bold leading-snug sm:text-[20px]">
                    {lang === "en"
                      ? "Price just jumped from ₹43 to ₹76. What is the smart move?"
                      : "ధర ₹43 నుండి ₹76కు వేగంగా ఎగిరింది. తెలివైన పని ఏంటి?"}
                  </h3>
                </div>
                {p2Answer && p2Answer !== "wait_ob" && (
                  <button
                    type="button"
                    onClick={() => setP2Answer(null)}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[var(--gold-strong)] px-3.5 py-1.5 text-[13px] font-bold text-[var(--on-gold)] hover:bg-[var(--gold-strong-hover)]"
                  >
                    <RotateCcwIcon className="h-3.5 w-3.5" />
                    <span>{lang === "en" ? "Try again" : "మళ్ళీ చెప్పు"}</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <button
                  type="button"
                  onClick={() => setP2Answer("chase")}
                  className={choiceBtnClass(p2Answer === "chase" ? "wrong" : "idle")}
                >
                  <ChoiceGlyph kind="chase_top" isDark={isDark} />
                  <span className="text-[15px] font-bold leading-snug">
                    {lang === "en"
                      ? "Buy fast at ₹76 before it leaves"
                      : "తప్పిపోకముందే ₹76 దగ్గర కొనాలి"}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setP2Answer("sell")}
                  className={choiceBtnClass(p2Answer === "sell" ? "wrong" : "idle")}
                >
                  <ChoiceGlyph kind="sell_rush" isDark={isDark} />
                  <span className="text-[15px] font-bold leading-snug">
                    {lang === "en"
                      ? "Sell against the jump at ₹62"
                      : "ఎగిరిన ధరకి ఎదురుగా ₹62కి అమ్మాలి"}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setP2Answer("wait_ob")}
                  className={choiceBtnClass(p2Answer === "wait_ob" ? "right" : "idle")}
                >
                  <div className="flex w-full items-center justify-between">
                    <ChoiceGlyph kind="wait_ob" isDark={isDark} />
                    {p2Answer === "wait_ob" && (
                      <CheckIcon className="h-5 w-5 text-[var(--profit)]" />
                    )}
                  </div>
                  <span className="text-[15px] font-bold leading-snug">
                    {lang === "en"
                      ? "Wait for price to return to ₹43"
                      : "ధర ₹43 దగ్గరికి తిరిగి వచ్చే వరకు ఆగాలి"}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* ============================================================
            PAGE 3 — RETRACEMENT & FAIR VALUE GAP (CHINNA)
            Transcript: [13:01]–[15:36]
        ============================================================ */}
        <section className="space-y-6 border-t border-[var(--line)] pt-12">
          <div>
            <p className="text-[12px] font-bold tracking-[0.12em] uppercase text-[var(--gold)]">
              {lang === "en" ? "Page 3" : "పేజీ 3"}
            </p>
            <h2 className="mt-0.5 text-[24px] font-bold tracking-tight sm:text-[30px]">
              {lang === "en" ? "The Skipped Middle Stalls" : "వదిలేసిన మధ్య కొట్లు"}
            </h2>
          </div>

          {/* Panel 1: Bheemudu cries as price drops from ₹76 */}
          <div className={panelFrameClass}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/learn/mango-santha/p3-panel1-bheemudu-cries.png"
              alt="Bheemudu sitting on a wooden crate crying while hugging his expensive mango basket as market prices fall"
              className="block h-auto w-full object-cover"
            />
            <div className="pointer-events-none absolute inset-x-3 top-3 flex flex-wrap items-start justify-between gap-2 sm:inset-x-5 sm:top-5">
              <NarrationTag
                text={
                  lang === "en"
                    ? "Price falls from ₹76. Bheemudu cries."
                    : "ధర ₹76 నుండి పడింది. భీముడు ఏడుస్తున్నాడు."
                }
              />
              <SpeechBubble
                speaker={lang === "en" ? "Bheemudu" : "భీముడు"}
                text={
                  lang === "en"
                    ? "₹70... ₹64... My coins are melting!"
                    : "₹70... ₹64... నా డబ్బు పోతోందే!"
                }
                tail="bottom-left"
              />
            </div>
          </div>

          {/* Panels 2 & 3: The Skipped Stalls + Guru & Chinna Waiting Calmly */}
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            {/* Panel 2: Skipped middle stalls (Fair Value Gap) */}
            <div className={panelFrameClass}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/learn/mango-santha/p3-panel2-skipped-stalls.png"
                alt="Two quiet untouched mango stalls in the middle while the rushing crowd leaves dust ahead"
                className="block h-auto w-full object-cover"
              />
              <div className="pointer-events-none absolute inset-x-3 top-3 flex flex-col items-start gap-2 sm:inset-x-4 sm:top-4">
                <NarrationTag
                  text={
                    lang === "en"
                      ? "The fast jump skipped two middle stalls."
                      : "వేగంగా ఎగిరి మధ్య రెండు కొట్లు వదిలేశారు."
                  }
                />
                <div className="flex w-full justify-end">
                  <SpeechBubble
                    speaker={lang === "en" ? "Venkayya" : "వెంకయ్య"}
                    text={
                      lang === "en"
                        ? "Nobody traded ₹56–₹64 yet."
                        : "₹56–₹64 దగ్గర ఇంకా ఎవరూ కొనలేదు."
                    }
                    tail="bottom-left"
                    className="!max-w-[195px]"
                  />
                </div>
              </div>
            </div>

            {/* Panel 3: Guru explains why Chinna watches the gap first instead of ₹43 */}
            <div className={panelFrameClass}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/learn/mango-santha/p3-panel3-guru-chinna-wait.png"
                alt="Guru Paramanandayya pointing to the quiet middle stalls while Chinna holds his coin pouch calmly"
                className="block h-auto w-full object-cover"
              />
              <div className="pointer-events-none absolute right-2.5 top-2.5 sm:right-3.5 sm:top-3.5">
                <SpeechBubble
                  speaker={lang === "en" ? "Guru" : "గురువు"}
                  text={
                    lang === "en"
                      ? "Watch the ₹56–₹64 gap first, Chinna."
                      : "ముందు ₹56–₹64 ఖాళీ చూడు చిన్నా."
                  }
                  tail="bottom-left"
                  className="!max-w-[205px]"
                />
              </div>
              <div className="pointer-events-none absolute bottom-2.5 right-2.5 sm:bottom-3.5 sm:right-3.5">
                <SpeechBubble
                  text={
                    lang === "en"
                      ? "It may turn here—not fall to ₹43."
                      : "ఇక్కడే తిరగొచ్చు—₹43 దాకా రాకపోవచ్చు."
                  }
                  tail="top-left"
                  className="!max-w-[215px]"
                />
              </div>
            </div>
          </div>

          {/* Panel 4: Chinna buys calmly in the gap and price rises */}
          <div className={panelFrameClass}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/learn/mango-santha/p3-panel4-chinna-buys.png"
              alt="Chinna smiling as he buys fresh mangoes calmly from Venkayya while Guru smiles proudly"
              className="block h-auto w-full object-cover"
            />
            <div className="pointer-events-none absolute left-3 top-3 sm:left-5 sm:top-5">
              <NarrationTag
                text={
                  lang === "en"
                    ? "Price dips into the gap. Chinna buys."
                    : "ధర ఖాళీలోకి దిగింది. చిన్న కొన్నాడు."
                }
              />
            </div>
            <div className="pointer-events-none absolute left-[36%] top-3 sm:left-[38%] sm:top-5">
              <SpeechBubble
                speaker={lang === "en" ? "Chinna" : "చిన్న"}
                text={
                  lang === "en"
                    ? "Fair ₹60! Now it climbs to ₹84!"
                    : "₹60 సరైన ధర! ఇప్పుడు ₹84కి ఎగిరింది!"
                }
                tail="bottom-left"
                className="!max-w-[225px]"
              />
            </div>
          </div>

          {/* REDESIGNED OPEN EXPLANATION & QUESTION AREA (Page 3) */}
          <div className="space-y-6 border-t border-[var(--line)] pt-7">
            {/* 1. Concept Strip */}
            <div className="flex flex-wrap items-center gap-3">
              <span style={{ color: p3Accent }}>
                <MarketStateIcon state="retracement" className="h-6 w-6" colored={false} />
              </span>
              <p className="text-[19px] font-bold tracking-tight sm:text-[22px]">
                <span style={{ color: p3Accent }}>
                  {lang === "en" ? "Retracement:" : "రీట్రేస్‌మెంట్:"}
                </span>{" "}
                <span className="font-medium text-[var(--ink)]">
                  {lang === "en"
                    ? "price dips back into a skipped gap."
                    : "ధర వదిలేసిన ఖాళీలోకి తిరిగి దిగుతుంది."}
                </span>
              </p>
            </div>

            {/* 2. One Large Simple 3-Candle FVG Diagram (Full Width) + Failure Toggle */}
            <div className="space-y-2">
              <RetracementDiagram
                lang={lang}
                isDark={isDark}
                selected={p3Answer}
                showBreak={p3ShowBreak}
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[13.5px] text-[var(--muted)]">
                  {lang === "en"
                    ? "Gap = space between Candle 1 high (₹56) and Candle 3 low (₹64)."
                    : "గ్యాప్ = క్యాండిల్ 1 పైభాగం (₹56) నుండి క్యాండిల్ 3 కింద (₹64) మధ్య ఖాళీ."}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setP3ShowBreak((prev) => !prev);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[13px] font-semibold transition-colors cursor-pointer ${
                    p3ShowBreak
                      ? "border-[var(--loss)] bg-[color-mix(in_srgb,var(--loss)_14%,var(--surface))] text-[var(--loss)]"
                      : "border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--gold)]"
                  }`}
                >
                  <span>
                    {p3ShowBreak
                      ? lang === "en"
                        ? "Hide gap break"
                        : "గ్యాప్ విరగడం దాచు"
                      : lang === "en"
                        ? "What if the gap breaks?"
                        : "గ్యాప్ విరిగితే ఏమవుతుంది?"}
                  </span>
                </button>
              </div>
            </div>

            {/* 3. Tool Row (Clean open row, no nested box) + Simple Why-Not-₹43 line */}
            <div className="space-y-2 border-y border-[var(--line)] py-3.5">
              <div className="flex flex-wrap items-center justify-between gap-3 text-[15px] sm:text-[16px]">
                <div className="flex items-center gap-2.5 font-semibold">
                  <LayersIcon className="h-5 w-5 shrink-0" />
                  <span>
                    {lang === "en"
                      ? "Use: Fair Value Gap (₹56–₹64) first"
                      : "వాడు: ముందు ఫెయిర్ వాల్యూ గ్యాప్ (₹56–₹64)"}
                  </span>
                </div>
                <div className="font-bold text-[var(--gold)]">
                  {lang === "en" ? "Do: Wait in the gap." : "చెయ్యి: ఆ ఖాళీలో ఆగు."}
                </div>
              </div>
              <p className="text-[14px] leading-relaxed text-[var(--muted)]">
                {lang === "en"
                  ? "Why not wait for ₹43? After a fast jump, watch the skipped gap first—price may turn here and never fall all the way to ₹43."
                  : "₹43 దాకా ఎందుకు ఆగలేదు? వేగంగా ఎగిరాక ముందు వదిలేసిన ఖాళీ చూడాలి—ధర అక్కడే తిరిగి ₹43 దాకా రాకపోవచ్చు."}
              </p>
            </div>

            {/* 4. Question with Character Face + 3 Plausible Picture-and-Icon Choices */}
            <div className="space-y-4">
              <div className="flex items-center gap-3.5">
                <CharacterAvatar
                  who="chinna"
                  label={lang === "en" ? "Chinna asking" : "చిన్న అడుగుతున్నాడు"}
                />
                <div className="min-w-0 flex-1">
                  <p className="text-[12px] font-bold tracking-[0.08em] uppercase text-[var(--gold)]">
                    {lang === "en" ? "Chinna asks" : "చిన్న ప్రశ్న"}
                  </p>
                  <h3 className="text-[18px] font-bold leading-snug sm:text-[20px]">
                    {lang === "en"
                      ? "Price is falling from ₹76. Where should Chinna wait?"
                      : "ధర ₹76 నుండి కిందకు వస్తోంది. చిన్న ఎక్కడ ఆగాలి?"}
                  </h3>
                </div>
                {p3Answer && p3Answer !== "gap_60" && (
                  <button
                    type="button"
                    onClick={() => {
                      setP3Answer(null);
                      setP3ShowBreak(false);
                    }}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[var(--gold-strong)] px-3.5 py-1.5 text-[13px] font-bold text-[var(--on-gold)] hover:bg-[var(--gold-strong-hover)]"
                  >
                    <RotateCcwIcon className="h-3.5 w-3.5" />
                    <span>{lang === "en" ? "Try again" : "మళ్ళీ చెప్పు"}</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <button
                  type="button"
                  onClick={() => {
                    setP3ShowBreak(false);
                    setP3Answer("early_70");
                  }}
                  className={choiceBtnClass(p3Answer === "early_70" ? "wrong" : "idle")}
                >
                  <ChoiceGlyph kind="p3_early" isDark={isDark} />
                  <span className="text-[15px] font-bold leading-snug">
                    {lang === "en"
                      ? "Buy early at ₹70 on the first dip"
                      : "మొదటి తగ్గుదల ₹70 దగ్గరే కొనాలి"}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setP3ShowBreak(false);
                    setP3Answer("gap_60");
                  }}
                  className={choiceBtnClass(p3Answer === "gap_60" ? "right" : "idle")}
                >
                  <div className="flex w-full items-center justify-between">
                    <ChoiceGlyph kind="p3_gap" isDark={isDark} />
                    {p3Answer === "gap_60" && (
                      <CheckIcon className="h-5 w-5 text-[var(--profit)]" />
                    )}
                  </div>
                  <span className="text-[15px] font-bold leading-snug">
                    {lang === "en"
                      ? "Wait inside the ₹56–₹64 skipped gap"
                      : "వదిలేసిన ₹56–₹64 ఖాళీలో ఆగాలి"}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setP3ShowBreak(false);
                    setP3Answer("wait_43");
                  }}
                  className={choiceBtnClass(p3Answer === "wait_43" ? "wrong" : "idle")}
                >
                  <ChoiceGlyph kind="p3_ob_only" isDark={isDark} />
                  <span className="text-[15px] font-bold leading-snug">
                    {lang === "en"
                      ? "Skip the gap and wait only at ₹43"
                      : "ఖాళీ వదిలేసి ₹43 దగ్గరే ఆగాలి"}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* ============================================================
            PAGE 4 — REVERSAL & LIQUIDITY (SUBBU)
            Transcript: [15:46]–[17:01]
        ============================================================ */}
        <section className="space-y-6 border-t border-[var(--line)] pt-12">
          <div>
            <p className="text-[12px] font-bold tracking-[0.12em] uppercase text-[var(--gold)]">
              {lang === "en" ? "Page 4" : "పేజీ 4"}
            </p>
            <h2 className="mt-0.5 text-[24px] font-bold tracking-tight sm:text-[30px]">
              {lang === "en" ? "The ₹90 Crowd Trap" : "₹90 గుంపు ఉచ్చు"}
            </h2>
          </div>

          {/* Panel 1: Merchant shouts that mangoes will reach ₹120 */}
          <div className={panelFrameClass}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/learn/mango-santha/p4-panel1-venkayya-shouts.png"
              alt="Merchant Venkayya standing on a crate shouting to villagers beside tall baskets of mangoes"
              className="block h-auto w-full object-cover"
            />
            <div className="pointer-events-none absolute inset-x-3 top-3 flex flex-wrap items-start justify-between gap-2 sm:inset-x-5 sm:top-5">
              <NarrationTag
                text={
                  lang === "en"
                    ? "Price is ₹84. Yesterday's high was ₹90."
                    : "ధర ₹84 దగ్గర ఉంది. నిన్నటి గరిష్టం ₹90."
                }
              />
              <SpeechBubble
                speaker={lang === "en" ? "Venkayya" : "వెంకయ్య"}
                text={
                  lang === "en"
                    ? "Mangoes will hit ₹120! Buy above ₹90!"
                    : "మామిడి ₹120 అవుతుంది! ₹90 పైన కొనండి!"
                }
                tail="bottom-left"
              />
            </div>
          </div>

          {/* Panels 2 & 3: Waiting Order Crowd (Liquidity) + Subbu Rushing to Buy */}
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            {/* Panel 2: Liquidity — stops (helpers with order chits) + eager buyers waiting above ₹90 */}
            <div className={panelFrameClass}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/learn/mango-santha/p4-panel2-liquidity-crowd.png"
                alt="Two distinct groups waiting above 90 rupees: serious trader helpers holding paper stop-order chits on the left, and eager village buyers holding coin pouches on the right"
                className="block h-auto w-full object-cover"
              />
              <div className="pointer-events-none absolute inset-x-3 top-3 flex items-start justify-between gap-2 sm:inset-x-4 sm:top-4">
                <NarrationTag
                  text={
                    lang === "en"
                      ? "Helpers hold stops above ₹90. Eager buyers stand beside them."
                      : "₹90 పైన స్టాప్స్ ఆర్డర్లు, పక్కనే ఆతృత కొనేవాళ్ళు."
                  }
                  className="max-w-[200px]"
                />
                <SpeechBubble
                  text={
                    lang === "en"
                      ? "Above ₹90, buy it back! We were wrong."
                      : "₹90 దాటితే వెనక్కి కొనేయ్! మా అంచనా తప్పింది."
                  }
                  tail="bottom-left"
                  className="!max-w-[195px]"
                />
              </div>
            </div>

            {/* Panel 3: Subbu rushes in above ₹90, Venkayya sells his mangoes */}
            <div className={panelFrameClass}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/learn/mango-santha/p4-panel3-subbu-buys.png"
                alt="Eager Subbu thrusting coins to grab mangoes while merchant Venkayya smiles calmly scooping coins into his box"
                className="block h-auto w-full object-cover"
              />
              <div className="pointer-events-none absolute left-3 top-3 sm:left-4 sm:top-4">
                <NarrationTag
                  text={
                    lang === "en"
                      ? "Price passes ₹90. Subbu buys!"
                      : "ధర ₹90 దాటింది. సుబ్బు కొన్నాడు!"
                  }
                />
              </div>
              <div className="pointer-events-none absolute right-2.5 top-2.5 sm:right-3 sm:top-3">
                <SpeechBubble
                  speaker={lang === "en" ? "Subbu" : "సుబ్బు"}
                  text={
                    lang === "en"
                      ? "₹94! Give me a basket fast!"
                      : "₹94! తొందరగా ఒక గంప ఇవ్వండి!"
                  }
                  tail="bottom-left"
                  className="!max-w-[175px]"
                />
              </div>
              <div className="pointer-events-none absolute bottom-2.5 right-2.5 sm:bottom-3.5 sm:right-3.5">
                <SpeechBubble
                  speaker={lang === "en" ? "Venkayya" : "వెంకయ్య"}
                  text={
                    lang === "en"
                      ? "Sold! All mine to you."
                      : "అమ్మేశా! నావన్నీ మీకే."
                  }
                  tail="top-left"
                  className="!max-w-[170px]"
                />
              </div>
            </div>
          </div>

          {/* Panel 4: Price falls hard; Guru teaches Chinna the two reversal clues */}
          <div className={panelFrameClass}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/learn/mango-santha/p4-panel4-subbu-shocked.png"
              alt="Subbu sitting shocked on a crate after the price drop while Guru Paramanandayya calmly explains to Chinna"
              className="block h-auto w-full object-cover"
            />
            <div className="pointer-events-none absolute left-3 top-3 flex flex-row flex-wrap items-start gap-2 sm:left-5 sm:top-4">
              <SpeechBubble
                speaker={lang === "en" ? "Guru" : "గురువు"}
                text={
                  lang === "en"
                    ? "A reversal needs two things, Chinna."
                    : "రివర్సల్‌కి రెండు గుర్తులు కావాలి చిన్నా."
                }
                tail="bottom-left"
                className="!max-w-[195px]"
              />
              <SpeechBubble
                text={
                  lang === "en"
                    ? "Take ₹90 high, then turn hard down."
                    : "₹90 దాటి, బలంగా కిందకు తిరగాలి."
                }
                tail="bottom-left"
                className="!max-w-[195px]"
              />
            </div>
            <div className="pointer-events-none absolute right-3 top-3 sm:right-5 sm:top-5">
              <SpeechBubble
                speaker={lang === "en" ? "Subbu" : "సుబ్బు"}
                text={
                  lang === "en"
                    ? "₹94... now ₹74?! I got trapped!"
                    : "₹94... ఇప్పుడు ₹74 ఆ?! చిక్కుకుపోయా!"
                }
                tail="bottom-left"
                className="!max-w-[205px]"
              />
            </div>
          </div>

          {/* REDESIGNED OPEN EXPLANATION & QUESTION AREA (Page 4) */}
          <div className="space-y-6 border-t border-[var(--line)] pt-7">
            {/* 1. Concept Strip */}
            <div className="flex flex-wrap items-center gap-3">
              <span style={{ color: p4Accent }}>
                <MarketStateIcon state="reversal" className="h-6 w-6" colored={false} />
              </span>
              <p className="text-[19px] font-bold tracking-tight sm:text-[22px]">
                <span style={{ color: p4Accent }}>
                  {lang === "en" ? "Reversal:" : "రివర్సల్:"}
                </span>{" "}
                <span className="font-medium text-[var(--ink)]">
                  {lang === "en"
                    ? "price sweeps ₹90, then drops hard."
                    : "ధర ₹90 దాటి బలంగా పడుతుంది."}
                </span>
              </p>
            </div>

            {/* 2. One Large Simple Diagram (Full Width) + Continuation Toggle */}
            <div className="space-y-2">
              <ReversalDiagram
                lang={lang}
                isDark={isDark}
                selected={p4Answer}
                showBreakout={p4ShowBreakout}
              />
              <div className="flex flex-wrap items-start justify-between gap-3">
                <p className="max-w-[66ch] text-[13.5px] leading-relaxed text-[var(--muted)]">
                  {lang === "en"
                    ? "Some traders sold earlier and told their helpers, 'If price goes above ₹90, buy it back. I was wrong.' Those waiting orders are stops. Eager buyers stand beside them too."
                    : "ముందు అమ్మిన వ్యాపారులు తమ మనుషులతో 'ధర ₹90 దాటితే వెనక్కి కొనేయ్, నా అంచనా తప్పింది' అంటారు. ఆ వేచి ఉండే ఆర్డర్లే స్టాప్స్. వాటి పక్కనే కొత్తగా కొనేవాళ్ళూ నిలబడతారు."}
                </p>
                <button
                  type="button"
                  onClick={() => setP4ShowBreakout((prev) => !prev)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[13px] font-semibold transition-colors cursor-pointer ${
                    p4ShowBreakout
                      ? "border-[var(--profit)] bg-[color-mix(in_srgb,var(--profit)_14%,var(--surface))] text-[var(--profit)]"
                      : "border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--gold)]"
                  }`}
                >
                  <span>
                    {p4ShowBreakout
                      ? lang === "en"
                        ? "Show reversal"
                        : "రివర్సల్ చూపు"
                      : lang === "en"
                        ? "What if it keeps rising? (Extra)"
                        : "ధర ఇంకా పెరిగితే? (అదనపు)"}
                  </span>
                </button>
              </div>
            </div>

            {/* 3. Tool Row (Clean open row, no nested box) */}
            <div className="space-y-2 border-y border-[var(--line)] py-3.5">
              <div className="flex flex-wrap items-center justify-between gap-3 text-[15px] sm:text-[16px]">
                <div className="flex items-center gap-2.5 font-semibold">
                  <TargetIcon className="h-5 w-5 shrink-0" />
                  <span>
                    {lang === "en"
                      ? "Use: Liquidity Pool (stops above ₹90)"
                      : "వాడు: లిక్విడిటీ పూల్ (₹90 పైన స్టాప్స్)"}
                  </span>
                </div>
                <div className="font-bold text-[var(--gold)]">
                  {lang === "en" ? "Do: Wait for the turn." : "చెయ్యి: మలుపు కోసం ఆగు."}
                </div>
              </div>
              <p className="text-[14px] leading-relaxed text-[var(--muted)]">
                {lang === "en"
                  ? "Remember: passing ₹90 alone is not a trap. You only know it is a reversal after price turns strongly back down."
                  : "గుర్తుంచుకో: ₹90 దాటగానే అది ఉచ్చు కాదు. ధర మళ్ళీ బలంగా కిందకు తిరిగాకే అది రివర్సల్."}
              </p>
            </div>

            {/* 4. Question with Character Face + 3 Plausible Picture-and-Icon Choices */}
            <div className="space-y-4">
              <div className="flex items-center gap-3.5">
                <CharacterAvatar
                  who="guru"
                  label={lang === "en" ? "Guru asking" : "గురువు అడుగుతున్నారు"}
                />
                <div className="min-w-0 flex-1">
                  <p className="text-[12px] font-bold tracking-[0.08em] uppercase text-[var(--gold)]">
                    {lang === "en" ? "Guru asks" : "గురువు ప్రశ్న"}
                  </p>
                  <h3 className="text-[18px] font-bold leading-snug sm:text-[20px]">
                    {lang === "en"
                      ? "Price has just jumped past ₹90. What should Subbu do?"
                      : "ధర ఇప్పుడే ₹90 దాటింది. సుబ్బు ఏం చేయాలి?"}
                  </h3>
                </div>
                {p4Answer && p4Answer !== "wait_turn" && (
                  <button
                    type="button"
                    onClick={() => {
                      setP4Answer(null);
                      setP4ShowBreakout(false);
                    }}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[var(--gold-strong)] px-3.5 py-1.5 text-[13px] font-bold text-[var(--on-gold)] hover:bg-[var(--gold-strong-hover)]"
                  >
                    <RotateCcwIcon className="h-3.5 w-3.5" />
                    <span>{lang === "en" ? "Try again" : "మళ్ళీ చెప్పు"}</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <button
                  type="button"
                  onClick={() => {
                    setP4ShowBreakout(false);
                    setP4Answer("buy_94");
                  }}
                  className={choiceBtnClass(p4Answer === "buy_94" ? "wrong" : "idle")}
                >
                  <ChoiceGlyph kind="p4_buy" isDark={isDark} />
                  <span className="text-[15px] font-bold leading-snug">
                    {lang === "en"
                      ? "Buy fast at ₹94 before it hits ₹120"
                      : "₹120 అవ్వకముందే ₹94 దగ్గర కొనాలి"}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setP4ShowBreakout(false);
                    setP4Answer("sell_early");
                  }}
                  className={choiceBtnClass(p4Answer === "sell_early" ? "wrong" : "idle")}
                >
                  <ChoiceGlyph kind="p4_sell_early" isDark={isDark} />
                  <span className="text-[15px] font-bold leading-snug">
                    {lang === "en"
                      ? "Sell right at ₹91 before any drop"
                      : "దిగకముందే ₹91 దగ్గరే అమ్మేయాలి"}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setP4ShowBreakout(false);
                    setP4Answer("wait_turn");
                  }}
                  className={choiceBtnClass(p4Answer === "wait_turn" ? "right" : "idle")}
                >
                  <div className="flex w-full items-center justify-between">
                    <ChoiceGlyph kind="p4_wait_turn" isDark={isDark} />
                    {p4Answer === "wait_turn" && (
                      <CheckIcon className="h-5 w-5 text-[var(--profit)]" />
                    )}
                  </div>
                  <span className="text-[15px] font-bold leading-snug">
                    {lang === "en"
                      ? "Wait and watch for the strong turn"
                      : "బలమైన మలుపు కోసం వేచి చూడాలి"}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* ============================================================
            PAGE 5 — THE ENDING (UNDER THE BANYAN TREE)
            Moral + 4-move visual recap + 4 mixed questions + Let's practice
        ============================================================ */}
        <section className="space-y-8 border-t border-[var(--line)] pt-12">
          <div>
            <p className="text-[12px] font-bold tracking-[0.12em] uppercase text-[var(--gold)]">
              {lang === "en" ? "Page 5 · Ending" : "పేజీ 5 · ముగింపు"}
            </p>
            <h2 className="mt-0.5 text-[24px] font-bold tracking-tight sm:text-[30px]">
              {lang === "en" ? "Under the Banyan Tree" : "మర్రిచెట్టు కింద"}
            </h2>
          </div>

          {/* Ending Panel: Paramanandayya & Sishyulu under the banyan tree */}
          <div className={panelFrameClass}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/learn/mango-santha/p5-panel1-under-tree.png"
              alt="Guru Paramanandayya sitting peacefully with Chinna, Raju, Bheemudu, and Subbu under the spreading banyan tree in warm evening light"
              className="block h-auto w-full object-cover"
            />
            <div className="pointer-events-none absolute inset-x-3 top-3 flex flex-wrap items-start justify-between gap-2 sm:inset-x-5 sm:top-5">
              <NarrationTag
                text={
                  lang === "en"
                    ? "Evening under the banyan tree. Each boy shares his mistake."
                    : "సాయంత్రం మర్రిచెట్టు కింద. ప్రతి ఒక్కరూ తమ తప్పు చెప్పారు."
                }
              />
              <SpeechBubble
                speaker={lang === "en" ? "Guru" : "గురువు"}
                text={
                  lang === "en"
                    ? "You saw all four moves today. What did you learn?"
                    : "ఈరోజు నాలుగు కదలికలూ చూశారు. ఏం నేర్చుకున్నారు?"
                }
                tail="bottom-left"
              />
            </div>
          </div>

          {/* Each Sishya Shares His Mistake (Open hairline grid, no nested boxes) */}
          <div className="grid grid-cols-1 gap-5 border-b border-[var(--line)] pb-7 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1">
              <p className="text-[13px] font-bold uppercase tracking-[0.06em]" style={{ color: p1Accent }}>
                {lang === "en" ? "Raju" : "రాజు"}
              </p>
              <p className="text-[14.5px] leading-snug text-[var(--ink)]">
                {lang === "en"
                  ? "“I jumped inside the ₹40–₹50 box too early.”"
                  : "“నేను ₹40–₹50 పెట్టెలోనే తొందరపడి దూకేశా.”"}
              </p>
            </div>
            <div className="space-y-1">
              <p className="text-[13px] font-bold uppercase tracking-[0.06em]" style={{ color: p2Accent }}>
                {lang === "en" ? "Bheemudu" : "భీముడు"}
              </p>
              <p className="text-[14.5px] leading-snug text-[var(--ink)]">
                {lang === "en"
                  ? "“I chased the fast ₹76 cart instead of waiting.”"
                  : "“వేగంగా వెళ్ళిన ₹76 బండి వెనక ఆగకుండా పరుగెత్తా.”"}
              </p>
            </div>
            <div className="space-y-1">
              <p className="text-[13px] font-bold uppercase tracking-[0.06em]" style={{ color: p4Accent }}>
                {lang === "en" ? "Subbu" : "సుబ్బు"}
              </p>
              <p className="text-[14.5px] leading-snug text-[var(--ink)]">
                {lang === "en"
                  ? "“I ran into the stops above ₹90 and got trapped.”"
                  : "“₹90 పైన స్టాప్స్ ఉచ్చులో తొందరపడి చిక్కుకున్నా.”"}
              </p>
            </div>
            <div className="space-y-1">
              <p className="text-[13px] font-bold uppercase tracking-[0.06em]" style={{ color: p3Accent }}>
                {lang === "en" ? "Chinna" : "చిన్న"}
              </p>
              <p className="text-[14.5px] leading-snug text-[var(--ink)]">
                {lang === "en"
                  ? "“I stayed calm, waited in the gap, and bought fair.”"
                  : "“నేను ప్రశాంతంగా ఉండి, ఖాళీలో ఆగి సరైన ధరకు కొన్నా.”"}
              </p>
            </div>
          </div>

          {/* The Moral */}
          <div className="border-l-4 border-[var(--gold)] pl-5 py-1">
            <p className="text-[12px] font-bold tracking-[0.12em] uppercase text-[var(--gold)]">
              {lang === "en" ? "Moral" : "నీతి"}
            </p>
            <p className="mt-1 text-[21px] font-bold leading-snug tracking-tight text-[var(--ink)] sm:text-[26px]">
              {lang === "en"
                ? "Don't run behind the shouting crowd. Know your price and wait."
                : "గోల చేసే గుంపు వెనక పరుగెత్తకు. నీ ధర తెలుసుకొని ఓపికగా ఆగు."}
            </p>
          </div>

          {/* One Open Visual Recap of All Four Moves & Tools */}
          <div className="space-y-4 border-y border-[var(--line)] py-7">
            <p className="text-[12px] font-bold tracking-[0.12em] uppercase text-[var(--gold)]">
              {lang === "en" ? "The Four Moves" : "నాలుగు కదలికలు"}
            </p>
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {([
                {
                  id: "consolidation" as MarketStateId,
                  accent: p1Accent,
                  name: { en: "Consolidation", te: "కన్సాలిడేషన్" },
                  line: { en: "Price stays in a box.", te: "ధర పెట్టెలోనే ఉంటుంది." },
                  tool: { en: "Use: Equilibrium", te: "వాడు: ఈక్విలిబ్రియం" },
                  action: { en: "Do: Wait.", te: "చెయ్యి: ఆగు." },
                },
                {
                  id: "expansion" as MarketStateId,
                  accent: p2Accent,
                  name: { en: "Expansion", te: "ఎక్స్‌పాన్షన్" },
                  line: { en: "Price shoots fast out.", te: "ధర వేగంగా దూసుకెళ్తుంది." },
                  tool: { en: "Use: Order Block", te: "వాడు: ఆర్డర్ బ్లాక్" },
                  action: { en: "Do: Wait for return.", te: "చెయ్యి: తిరిగి రానివ్వు." },
                },
                {
                  id: "retracement" as MarketStateId,
                  accent: p3Accent,
                  name: { en: "Retracement", te: "రీట్రేస్‌మెంట్" },
                  line: { en: "Price dips to a gap.", te: "ధర ఖాళీలోకి దిగుతుంది." },
                  tool: { en: "Use: Fair Value Gap", te: "వాడు: ఫెయిర్ వాల్యూ గ్యాప్" },
                  action: { en: "Do: Wait in the gap.", te: "చెయ్యి: ఖాళీలో ఆగు." },
                },
                {
                  id: "reversal" as MarketStateId,
                  accent: p4Accent,
                  name: { en: "Reversal", te: "రివర్సల్" },
                  line: { en: "Sweeps stops, turns hard.", te: "స్టాప్స్ తాకి తిరుగుతుంది." },
                  tool: { en: "Use: Liquidity Pool", te: "వాడు: లిక్విడిటీ పూల్" },
                  action: { en: "Do: Wait for the turn.", te: "చెయ్యి: మలుపు కోసం ఆగు." },
                },
              ]).map((item) => (
                <div key={item.id} className="space-y-2.5">
                  <div className="flex items-center gap-2">
                    <span style={{ color: item.accent }}>
                      <MarketStateIcon state={item.id} className="h-5 w-5" colored={false} />
                    </span>
                    <p className="text-[16px] font-bold" style={{ color: item.accent }}>
                      {t(item.name)}
                    </p>
                  </div>
                  <MiniMoveShape state={item.id} isDark={isDark} />
                  <p className="text-[14px] font-medium text-[var(--ink)]">{t(item.line)}</p>
                  <p className="text-[13px] text-[var(--muted)]">
                    {t(item.tool)} · <span className="font-bold text-[var(--gold)]">{t(item.action)}</span>
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* Four Mixed Questions — New Order, Brand-New Pictures, Missed -> Practice */}
          <div className="space-y-8">
            <div className="flex items-center gap-3.5">
              <CharacterAvatar
                who="guru"
                label={lang === "en" ? "Guru checking" : "గురువు పరీక్ష"}
              />
              <div>
                <p className="text-[12px] font-bold tracking-[0.08em] uppercase text-[var(--gold)]">
                  {lang === "en" ? "Quick Mix · 4 Fresh Pictures" : "కలగలిపిన 4 కొత్త ప్రశ్నలు"}
                </p>
                <h3 className="text-[20px] font-bold leading-snug sm:text-[23px]">
                  {lang === "en"
                    ? "Can you spot each move in a new order?"
                    : "కొత్త వరుసలో ప్రతి కదలికను గుర్తుపడతావా?"}
                </h3>
                <p className="text-[13.5px] text-[var(--muted)]">
                  {lang === "en"
                    ? "Any question you miss goes straight to Practice."
                    : "తప్పిన ప్రశ్న నేరుగా ప్రాక్టీస్ జాబితాలోకి వెళ్తుంది."}
                </p>
              </div>
            </div>

            {([
              {
                key: "q1" as const,
                num: "1",
                state: "retracement" as MarketStateId,
                ideaTitle: "Retracement & Fair Value Gap",
                question: {
                  en: "Price jumped from ₹110 to ₹150 and starts dipping. Where do you wait first?",
                  te: "ధర ₹110 నుండి ₹150కి ఎగిరి కిందకు దిగుతోంది. ముందు ఎక్కడ ఆగాలి?",
                },
                choices: [
                  { id: "a", right: false, text: { en: "Buy right away at ₹144", te: "వెంటనే ₹144 దగ్గర కొనాలి" } },
                  { id: "b", right: true, text: { en: "Wait in the ₹124–₹132 skipped gap", te: "₹124–₹132 వదిలేసిన ఖాళీలో ఆగాలి" } },
                  { id: "c", right: false, text: { en: "Ignore the gap and wait only at ₹110", te: "ఖాళీ వదిలేసి ₹110 దగ్గరే ఆగాలి" } },
                ],
                rightNote: {
                  en: "Right! Watch the ₹124–₹132 Fair Value Gap first during a retracement.",
                  te: "భేష్! రీట్రేస్‌మెంట్‌లో ముందు ₹124–₹132 ఫెయిర్ వాల్యూ గ్యాప్ చూడాలి.",
                },
                wrongNote: {
                  en: "Not quite—after a fast jump, watch the ₹124–₹132 skipped gap first.",
                  te: "కాదు—వేగంగా ఎగిరాక ముందు ₹124–₹132 వదిలేసిన ఖాళీని చూడాలి.",
                },
              },
              {
                key: "q2" as const,
                num: "2",
                state: "reversal" as MarketStateId,
                ideaTitle: "Reversal & Liquidity",
                question: {
                  en: "Price just poked above ₹200 into waiting stops. What should you do?",
                  te: "ధర ఇప్పుడే ₹200 దాటి స్టాప్స్‌లోకి వెళ్ళింది. నువ్వు ఏం చేయాలి?",
                },
                choices: [
                  { id: "a", right: false, text: { en: "Buy fast at ₹206 with the crowd", te: "గుంపుతో కలిసి ₹206 దగ్గర కొనాలి" } },
                  { id: "b", right: false, text: { en: "Sell at ₹201 before any drop", te: "దిగకముందే ₹201 దగ్గరే అమ్మాలి" } },
                  { id: "c", right: true, text: { en: "Wait for a strong turn back below ₹200", te: "₹200 కిందకు బలమైన మలుపు కోసం ఆగాలి" } },
                ],
                rightNote: {
                  en: "Right! A reversal needs the sweep AND a strong turn back down.",
                  te: "భేష్! రివర్సల్‌కి స్టాప్స్ తాకడం, ఆపై బలమైన మలుపు రెండూ కావాలి.",
                },
                wrongNote: {
                  en: "Careful—never chase stops or sell before the strong turn appears.",
                  te: "జాగ్రత్త—స్టాప్స్ వెంటపడకు, మలుపు చూడకుండా అమ్మకు.",
                },
              },
              {
                key: "q3" as const,
                num: "3",
                state: "consolidation" as MarketStateId,
                ideaTitle: "Consolidation & Equilibrium",
                question: {
                  en: "Price keeps bouncing inside ₹60–₹72 all morning. What is the smart move?",
                  te: "ధర ఉదయం నుండి ₹60–₹72 పెట్టెలోనే ఊగుతోంది. తెలివైన పని ఏంటి?",
                },
                choices: [
                  { id: "a", right: true, text: { en: "Wait outside until it leaves the box", te: "పెట్టె దాటే వరకు బయటే ఆగాలి" } },
                  { id: "b", right: false, text: { en: "Buy right in the ₹66 middle", te: "సరిగ్గా ₹66 మధ్యలో కొనాలి" } },
                  { id: "c", right: false, text: { en: "Buy near the ₹72 roof early", te: "పై ₹72 అంచు దగ్గర ముందే కొనాలి" } },
                ],
                rightNote: {
                  en: "Right! In consolidation, stay patient until price breaks out of the box.",
                  te: "భేష్! కన్సాలిడేషన్‌లో ధర పెట్టె దాటే వరకు ఓపికగా ఆగాలి.",
                },
                wrongNote: {
                  en: "Inside a box, both the middle and roof trap you—wait outside.",
                  te: "పెట్టె లోపల మధ్యలో అయినా పైన అయినా చిక్కుకుంటావ్—బయటే ఆగు.",
                },
              },
              {
                key: "q4" as const,
                num: "4",
                state: "expansion" as MarketStateId,
                ideaTitle: "Expansion & Order Block",
                question: {
                  en: "After dipping to ₹82, price blasts up to ₹118. What do you do?",
                  te: "₹82కి తగ్గాక ధర వేగంగా ₹118కి దూసుకెళ్ళింది. నువ్వు ఏం చేయాలి?",
                },
                choices: [
                  { id: "a", right: false, text: { en: "Chase and buy at ₹118 now", te: "ఇప్పుడే ₹118 దగ్గర వెంటపడి కొనాలి" } },
                  { id: "b", right: true, text: { en: "Mark ₹82 (Order Block) and wait for return", te: "₹82 (ఆర్డర్ బ్లాక్) గుర్తు పెట్టి తిరిగి రానివ్వాలి" } },
                  { id: "c", right: false, text: { en: "Sell against the jump at ₹102", te: "దూకుడుకు ఎదురుగా ₹102కి అమ్మాలి" } },
                ],
                rightNote: {
                  en: "Right! Never chase expansion—mark the last push down and wait.",
                  te: "భేష్! ఎక్స్‌పాన్షన్ వెనక పరుగెత్తకు—చివరి తగ్గుదలను గుర్తు పెట్టి ఆగు.",
                },
                wrongNote: {
                  en: "Never chase a fast jump or step in front of it—mark the ₹82 Order Block.",
                  te: "వేగమైన ఎగురు వెనక పరుగెత్తకు, అడ్డుపడకు—₹82 ఆర్డర్ బ్లాక్ గుర్తు పెట్టు.",
                },
              },
            ]).map((q) => {
              const picked = m5Answers[q.key];
              const pickedObj = q.choices.find((c) => c.id === picked) ?? null;
              const isRight = Boolean(pickedObj?.right);
              return (
                <div key={q.key} className="space-y-4 border-t border-[var(--line)] pt-6">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[16px] font-bold leading-snug text-[var(--ink)] sm:text-[18px]">
                      <span className="mr-2 text-[var(--gold)]">{q.num}.</span>
                      {t(q.question)}
                    </p>
                    {m5Queued[q.key] && (
                      <span className="rounded-full border border-[var(--loss)] px-2.5 py-0.5 text-[12px] font-semibold text-[var(--loss)]">
                        {lang === "en" ? "Added to Practice" : "ప్రాక్టీస్‌లో చేర్చాం"}
                      </span>
                    )}
                  </div>

                  <MixedQuizDiagram kind={q.state} lang={lang} isDark={isDark} />

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    {q.choices.map((c) => {
                      const state =
                        picked === c.id ? (c.right ? "right" : "wrong") : "idle";
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() =>
                            handleMixedChoice(q.key, c.id, c.right, q.state, q.ideaTitle)
                          }
                          className={choiceBtnClass(state)}
                        >
                          <div className="flex w-full items-center justify-between gap-2">
                            <span className="text-[14.5px] font-bold leading-snug">
                              {t(c.text)}
                            </span>
                            {picked === c.id && c.right && (
                              <CheckIcon className="h-4 w-4 shrink-0 text-[var(--profit)]" />
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {pickedObj && (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p
                        className="text-[14px] font-semibold"
                        style={{ color: isRight ? "var(--profit)" : "var(--loss)" }}
                      >
                        {isRight ? t(q.rightNote) : t(q.wrongNote)}
                      </p>
                      {!isRight && (
                        <button
                          type="button"
                          onClick={() => setM5Answers((prev) => ({ ...prev, [q.key]: null }))}
                          className="inline-flex items-center gap-1.5 rounded-full bg-[var(--gold-strong)] px-3 py-1 text-[12.5px] font-bold text-[var(--on-gold)] hover:bg-[var(--gold-strong-hover)]"
                        >
                          <RotateCcwIcon className="h-3.5 w-3.5" />
                          <span>{lang === "en" ? "Try again" : "మళ్ళీ చెప్పు"}</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Golden "Let's practice" CTA */}
          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[var(--line)] pt-8">
            <div>
              <p className="text-[12px] font-bold tracking-[0.12em] uppercase text-[var(--gold)]">
                {lang === "en" ? "Next Step" : "తర్వాతి అడుగు"}
              </p>
              <p className="mt-1 text-[16px] text-[var(--muted)]">
                {lang === "en"
                  ? "Ready to spot these moves on real market charts?"
                  : "నిజమైన మార్కెట్ చార్టులపై ఈ కదలికలు గుర్తుపట్టడానికి సిద్ధమా?"}
              </p>
            </div>
            <button
              type="button"
              onClick={handleGoToPractice}
              className="inline-flex h-12 items-center gap-2.5 rounded-full bg-[var(--gold-strong)] px-7 text-[15.5px] font-bold text-[var(--on-gold)] shadow-md transition-colors hover:bg-[var(--gold-strong-hover)] cursor-pointer"
            >
              <span>{lang === "en" ? "Let's practice" : "ప్రాక్టీస్ చేద్దాం"}</span>
              <ArrowRightIcon className="h-4 w-4" />
            </button>
          </div>
        </section>
      </main>
    </div>
  );
}
