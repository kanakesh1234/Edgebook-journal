import type { MarketStateId } from "@/components/practice/learn-icons";

export interface BridgeCallout {
  id: string;
  number: number;
  /** Pin position on the 16:9 illustration in percent (0–100) */
  pinX: number;
  pinY: number;
  /** Label anchor position in percent (0–100), placed outside main subjects */
  labelX: number;
  labelY: number;
  storyPart: string;
  ictTerm: string;
  state?: MarketStateId;
  accent?: "gold" | "muted";
  explanation: string;
}

export interface ChartStepSpec {
  step: 1 | 2 | 3 | 4;
  shortLabel: string;
  state?: MarketStateId;
  title: string;
  caption: string;
}

export interface ChartHotspotOption {
  id: string;
  label: string;
  shortTag: string;
  /** Candle index range & price range for direct tap-on-chart hit zone */
  startIndex: number;
  endIndex: number;
  priceTop: number;
  priceBottom: number;
  isCorrect: boolean;
  confusionNote: string;
}

export interface ConceptualOption {
  id: string;
  label: string;
  isCorrect: boolean;
  confusionNote: string;
}

export interface IdeaRetryQuestion {
  id: string;
  altAnalogyTitle: string;
  altAnalogyBody: string;
  prompt: string;
  options: ConceptualOption[];
  correctWhy: string;
}

export interface PracticeDrillQuestion {
  id: string;
  ideaId: string;
  ideaTitle: string;
  kind: "chart-tap" | "concept";
  prompt: string;
  /** For chart-tap questions */
  chartHotspots?: ChartHotspotOption[];
  /** For concept questions */
  options?: ConceptualOption[];
  correctWhy: string;
}

export interface IdeaUnit {
  id: string;
  lessonId: string;
  index: number;
  totalIdeasInLesson: number;
  title: string;
  transcriptRef: string;
  primaryState: MarketStateId;
  illustrationSrc: string;
  illustrationAlt: string;
  story: {
    eyebrow: string;
    headline: string;
    lines: string[];
  };
  bridge: {
    headline: string;
    intro: string;
    callouts: BridgeCallout[];
    whereAnalogyStops: string;
  };
  chart: {
    headline: string;
    steps: ChartStepSpec[];
    whyItMatters: string;
    howToCheck: string;
  };
  check: {
    id: string;
    prompt: string;
    instruction: string;
    chartHotspots: ChartHotspotOption[];
    correctWhy: string;
    retry: IdeaRetryQuestion;
  };
  practiceDrills: PracticeDrillQuestion[];
}

export const LESSON_M1L1_META = {
  id: "m1-l1",
  monthLabel: "Month 1",
  lessonNumber: 1,
  title: "Elements Of A Trade Setup",
  subtitle: "Why every real trade needs two parts working together: Market Context and an Institutional Reference Point.",
  sourceDuration: "20 min lecture",
  builtIdeaCount: 1,
  totalIdeaCount: 8,
};

/**
 * Month 1, Lesson 1 — Idea 1 ONLY (awaiting user audit before building Ideas 2–8).
 * Strictly grounded in transcript [01:21]–[01:47] and [03:03]–[03:44].
 */
export const IDEA_1: IdeaUnit = {
  id: "idea-1",
  lessonId: "m1-l1",
  index: 1,
  totalIdeasInLesson: 8,
  title: "Two Parts of Every Trade Setup",
  transcriptRef: "Transcript 01:21–01:47 · 03:03–03:44",
  primaryState: "expansion",
  illustrationSrc: "/learn/month1-lesson1/idea-1-scene.png",
  illustrationAlt:
    "Nadia and Devon watch a harbor lock channel at night where a surging tidal current meets a glowing gold buoy and propels a pilot skiff forward, while a second boat sits stalled beside a red buoy in dead-calm water.",
  story: {
    eyebrow: "Idea 1 of 8 · The Story",
    headline: "A buoy alone cannot move a boat.",
    lines: [
      "On the left, a small boat ties up beside a red buoy in dead-still water. The marker is clear, yet nothing happens — there is no current.",
      "In the center, the harbor lock opens and a live tidal surge pours down the channel. The pilot waits until that current reaches the gold buoy, then lets go.",
      "Only when the moving water and the exact marker meet does the skiff glide forward.",
    ],
  },
  bridge: {
    headline: "From the harbor channel to ICT price delivery",
    intro:
      "Every high-probability trade setup pairs two things together: the market condition pushing price, and the exact institutional reference point coupled to it.",
    callouts: [
      {
        id: "current",
        number: 1,
        pinX: 60.5,
        pinY: 54,
        labelX: 59,
        labelY: 16,
        storyPart: "The surging tidal current",
        ictTerm: "Market Context (Condition)",
        state: "expansion",
        explanation:
          "The active state of the market — here, Expansion breaking out of Consolidation — that tells you which direction institutions are repricing.",
      },
      {
        id: "gold-buoy",
        number: 2,
        pinX: 51.8,
        pinY: 48,
        labelX: 35,
        labelY: 22,
        storyPart: "The glowing gold buoy",
        ictTerm: "Institutional Reference Point",
        accent: "gold",
        explanation:
          "The specific ICT tool coupled to that condition — such as an Order Block — that marks where you actually wait to engage.",
      },
      {
        id: "skiff",
        number: 3,
        pinX: 67.2,
        pinY: 44.5,
        labelX: 82,
        labelY: 22,
        storyPart: "The skiff riding the surge past the buoy",
        ictTerm: "Complete Trade Setup",
        state: "expansion",
        explanation:
          "Context plus Reference Point working together. You are no longer guessing from an indicator or a random line.",
      },
      {
        id: "stalled-boat",
        number: 4,
        pinX: 22,
        pinY: 45.5,
        labelX: 16,
        labelY: 24,
        storyPart: "Stalled boat by the red buoy",
        ictTerm: "Random S&R or Indicator Alone",
        accent: "muted",
        explanation:
          "A price level with no supporting market condition behind it. Without context, a support line or indicator has no force to push price.",
      },
    ],
    whereAnalogyStops:
      "Water obeys gravity continuously until the basin levels out. Markets are delivered electronically by an algorithm in discrete candles — price can pause abruptly or reverse the moment resting liquidity is taken, even when a level looks clean.",
  },
  chart: {
    headline: "Watch both elements come together on a chart",
    steps: [
      {
        step: 1,
        shortLabel: "1 · Context",
        state: "consolidation",
        title: "First, read the background: 135 candles of Consolidation",
        caption:
          "Price spends hours cycling inside a tight range around 50% Equilibrium (measured from candle bodies). Orders are building on both sides — your job here is to wait, not trade random touches.",
      },
      {
        step: 2,
        shortLabel: "2 · Event",
        state: "expansion",
        title: "The event: 28 candles of upward Expansion reveal direction",
        caption:
          "Price surges cleanly out of the consolidation range. Now you have Element 1 — Market Context. Institutions just showed their hand to the upside.",
      },
      {
        step: 3,
        shortLabel: "3 · ICT Tool",
        state: "retracement",
        title: "Pair the condition with its tool: the Bullish Order Block",
        caption:
          "Now mark Element 2 — the Institutional Reference Point coupled to Expansion: the last down-close candle right before the upward impulse. Do not chase the high.",
      },
      {
        step: 4,
        shortLabel: "4 · Entry",
        state: "expansion",
        title: "Context + Reference Point meet on the pullback",
        caption:
          "Over 42 candles, price retraces cleanly into the Bullish Order Block near Equilibrium and rejects upward. Check the zoom inset to see the exact tap and confirmation candle.",
      },
    ],
    whyItMatters:
      "Before clicking buy or sell, ask yourself two questions: what market condition am I in right now, and which single ICT reference point belongs to that condition?",
    howToCheck:
      "If you can name a price level (Order Block, support, moving average) but cannot state the market condition that preceded it, you only have half a setup — skip it.",
  },
  check: {
    id: "cp-idea-1",
    prompt: "Tap the zone on this chart where Market Context and an Institutional Reference Point meet.",
    instruction:
      "Tap directly on Zone A, Zone B, or Zone C on the chart, choose how sure you are, then check your answer.",
    chartHotspots: [
      {
        id: "zone-a",
        label: "Zone A · Mid-consolidation dip",
        shortTag: "A",
        startIndex: 48,
        endIndex: 88,
        priceTop: 1.08535,
        priceBottom: 1.08445,
        isCorrect: false,
        confusionNote:
          "Zone A sits inside Consolidation before any Expansion happened. That is a random support touch with no directional context — like the boat tied to a buoy in dead water.",
      },
      {
        id: "zone-b",
        label: "Zone B · Bullish Order Block pullback",
        shortTag: "B",
        startIndex: 184,
        endIndex: 204,
        priceTop: 1.08585,
        priceBottom: 1.08472,
        isCorrect: true,
        confusionNote: "",
      },
      {
        id: "zone-c",
        label: "Zone C · Top of the Expansion push",
        shortTag: "C",
        startIndex: 146,
        endIndex: 170,
        priceTop: 1.09165,
        priceBottom: 1.0902,
        isCorrect: false,
        confusionNote:
          "Zone C has Expansion context, but buying the peak chases price with no Institutional Reference Point beneath you — you are missing Element 2.",
      },
    ],
    correctWhy:
      "Zone B combines Element 1 (the 28-candle upward Expansion proving bullish context) with Element 2 (price returning to the Bullish Order Block near Equilibrium).",
    retry: {
      id: "cp-idea-1-retry",
      altAnalogyTitle: "Try a different picture: a glider and a ridge wind",
      altAnalogyBody:
        "A glider pilot does not launch just because a hilltop looks steep. They need two things at once: an active wind blowing up the ridge (Context) and the exact launch ledge facing into it (Reference Point). A ledge with dead air goes nowhere; wind with no ledge is unsafe to enter.",
      prompt:
        "You spot a textbook Bullish Order Block on a 15-minute chart, but price has been drifting sideways inside Consolidation all morning with no Expansion yet. What is missing?",
      options: [
        {
          id: "r1",
          label: "Element 1 — Market Context (no Expansion has revealed institutional direction yet)",
          isCorrect: true,
          confusionNote: "",
        },
        {
          id: "r2",
          label: "An RSI or moving-average confirmation underneath the candle",
          isCorrect: false,
          confusionNote:
            "ICT explicitly rejects stacking indicators onto an isolated level. What is missing is the Market Condition (Expansion out of Consolidation).",
        },
        {
          id: "r3",
          label: "Nothing — a textbook Order Block is always enough to enter on its own",
          isCorrect: false,
          confusionNote:
            "An Order Block is only Element 2 (the Reference Point). Without Element 1 (the supporting market condition), it has no framework.",
        },
      ],
      correctWhy:
        "An Order Block only becomes a trade setup when paired with the Expansion context that proves institutions are repricing in that direction.",
    },
  },
  practiceDrills: [
    {
      id: "pr-idea-1-chart",
      ideaId: "idea-1",
      ideaTitle: "Two Parts of Every Trade Setup",
      kind: "chart-tap",
      prompt:
        "Spot the complete trade setup: tap the zone where Expansion context and the Bullish Order Block reference point meet.",
      chartHotspots: [
        {
          id: "zone-a",
          label: "Zone A · Mid-consolidation dip",
          shortTag: "A",
          startIndex: 48,
          endIndex: 88,
          priceTop: 1.08535,
          priceBottom: 1.08445,
          isCorrect: false,
          confusionNote:
            "Inside Consolidation there is no directional Expansion yet — touching the range low alone lacks Market Context.",
        },
        {
          id: "zone-b",
          label: "Zone B · Bullish Order Block pullback",
          shortTag: "B",
          startIndex: 184,
          endIndex: 204,
          priceTop: 1.08585,
          priceBottom: 1.08472,
          isCorrect: true,
          confusionNote: "",
        },
        {
          id: "zone-c",
          label: "Zone C · Top of Expansion peak",
          shortTag: "C",
          startIndex: 146,
          endIndex: 170,
          priceTop: 1.09165,
          priceBottom: 1.0902,
          isCorrect: false,
          confusionNote:
            "Buying the extended high chases Expansion without waiting for an Institutional Reference Point.",
        },
      ],
      correctWhy:
        "Zone B pairs confirmed bullish Expansion (Context) with a clean return into the Bullish Order Block (Reference Point).",
    },
    {
      id: "pr-idea-1-concept",
      ideaId: "idea-1",
      ideaTitle: "Two Parts of Every Trade Setup",
      kind: "concept",
      prompt:
        "Why does ICT say basic support/resistance lines or indicators fail on their own?",
      options: [
        {
          id: "c1",
          label: "They mark a price level without pairing it to the active market condition pushing institutional order flow",
          isCorrect: true,
          confusionNote: "",
        },
        {
          id: "c2",
          label: "They only work on daily charts and break down on 15-minute charts",
          isCorrect: false,
          confusionNote:
            "Timeframe is not the core issue — a level without Market Context fails on any timeframe.",
        },
        {
          id: "c3",
          label: "They need at least three indicators agreeing before you can enter",
          isCorrect: false,
          confusionNote:
            "Stacking more indicators still lacks Market Context + Institutional Reference Point.",
        },
      ],
      correctWhy:
        "Every setup requires both Context (the market condition) and the coupled Institutional Reference Point.",
    },
  ],
};

export const BUILT_IDEAS: IdeaUnit[] = [IDEA_1];
