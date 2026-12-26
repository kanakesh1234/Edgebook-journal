/**
 * Persistent state for Edgebook > Analytics > Strategies > Practice (Learn + unified Practice).
 * Stored in localStorage under `edgebook:learn:v2`.
 * Non-destructive: never modifies or removes legacy Practice/Journal data.
 */

export type ConfidenceLevel = "unsure" | "somewhat" | "sure";

export interface PracticeQueueItem {
  id: string;
  lessonId: string;
  ideaId: string;
  ideaTitle: string;
  reason: "missed" | "unsure" | "review";
  /** Priority score: missed (3) > unsure (2) > review (1) */
  priority: number;
  addedAt: string;
  /** YYYY-MM-DD when this item is next due in Practice */
  nextDueDate: string;
  /** 0 = due now, 1 = +3d, 2 = +7d, 3 = +14d, 4 = +30d, 5 = mastered */
  stage: number;
  variantIndex: number;
  timesCorrect: number;
  timesMissed: number;
}

export interface CheckpointState {
  status: "unanswered" | "retry" | "correct" | "flagged";
  attempts: number;
  confidence?: ConfidenceLevel;
  selectedOptionId?: string;
  retrySelectedOptionId?: string;
}

export interface LessonProgress {
  lessonId: string;
  /** Last visited scene ID (e.g. "idea-1:story", "idea-1:bridge", "idea-1:chart", "idea-1:check") */
  lastSceneId: string;
  /** Scene IDs the student has scrolled into view */
  visitedSceneIds: string[];
  /** Idea IDs whose checkpoint the student completed (right or continued after 2 misses) */
  completedIdeaIds: string[];
  checkpoints: Record<string, CheckpointState>;
  updatedAt: string;
}

export interface LearnStore {
  version: 2;
  lessons: Record<string, LessonProgress>;
  practiceQueue: PracticeQueueItem[];
}

const STORAGE_KEY = "edgebook:learn:v2";
const STAGE_DAYS = [0, 3, 7, 14, 30];

export function todayIsoDate(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function addDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) + days);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

export function emptyLearnStore(): LearnStore {
  return { version: 2, lessons: {}, practiceQueue: [] };
}

export function loadLearnStore(): LearnStore {
  if (typeof window === "undefined") return emptyLearnStore();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return emptyLearnStore();
    const parsed = JSON.parse(raw) as Partial<LearnStore>;
    if (parsed.version !== 2) return emptyLearnStore();
    return {
      version: 2,
      lessons: parsed.lessons && typeof parsed.lessons === "object" ? parsed.lessons : {},
      practiceQueue: Array.isArray(parsed.practiceQueue) ? parsed.practiceQueue : [],
    };
  } catch {
    return emptyLearnStore();
  }
}

export function saveLearnStore(store: LearnStore): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    /* ignore quota errors */
  }
}

export function getLessonProgress(store: LearnStore, lessonId: string, defaultSceneId: string): LessonProgress {
  const existing = store.lessons[lessonId];
  if (existing) return existing;
  return {
    lessonId,
    lastSceneId: defaultSceneId,
    visitedSceneIds: [],
    completedIdeaIds: [],
    checkpoints: {},
    updatedAt: new Date().toISOString(),
  };
}

export function saveLessonProgress(lessonId: string, updater: (prev: LessonProgress) => LessonProgress, defaultSceneId: string): LearnStore {
  const store = loadLearnStore();
  const prev = getLessonProgress(store, lessonId, defaultSceneId);
  const nextLesson: LessonProgress = {
    ...updater(prev),
    lessonId,
    updatedAt: new Date().toISOString(),
  };
  const nextStore: LearnStore = {
    ...store,
    lessons: {
      ...store.lessons,
      [lessonId]: nextLesson,
    },
  };
  saveLearnStore(nextStore);
  return nextStore;
}

/**
 * Adds or updates an idea in the unified Practice queue.
 * Missed or unsure ideas jump to the front (due immediately); clean passes enter for later recall.
 */
export function enqueuePracticeItem(params: {
  lessonId: string;
  ideaId: string;
  ideaTitle: string;
  reason: "missed" | "unsure" | "review";
}): LearnStore {
  const store = loadLearnStore();
  const today = todayIsoDate();
  const id = `${params.lessonId}:${params.ideaId}`;
  const priority = params.reason === "missed" ? 3 : params.reason === "unsure" ? 2 : 1;
  const dueNow = params.reason === "missed" || params.reason === "unsure";
  const existingIdx = store.practiceQueue.findIndex((i) => i.id === id);

  const nextQueue = [...store.practiceQueue];
  if (existingIdx >= 0) {
    const cur = nextQueue[existingIdx];
    nextQueue[existingIdx] = {
      ...cur,
      reason: params.reason === "missed" ? "missed" : cur.reason === "missed" ? "missed" : params.reason,
      priority: Math.max(cur.priority, priority),
      stage: dueNow ? 0 : Math.max(cur.stage, 1),
      nextDueDate: dueNow ? today : cur.nextDueDate,
      timesMissed: params.reason === "missed" ? cur.timesMissed + 1 : cur.timesMissed,
    };
  } else {
    nextQueue.push({
      id,
      lessonId: params.lessonId,
      ideaId: params.ideaId,
      ideaTitle: params.ideaTitle,
      reason: params.reason,
      priority,
      addedAt: new Date().toISOString(),
      nextDueDate: dueNow ? today : addDays(today, STAGE_DAYS[1]),
      stage: dueNow ? 0 : 1,
      variantIndex: 0,
      timesCorrect: 0,
      timesMissed: params.reason === "missed" ? 1 : 0,
    });
  }

  const nextStore: LearnStore = { ...store, practiceQueue: nextQueue };
  saveLearnStore(nextStore);
  return nextStore;
}

export function isPracticeItemDue(item: PracticeQueueItem, today = todayIsoDate()): boolean {
  return item.stage < STAGE_DAYS.length && item.nextDueDate <= today;
}

/** Returns Practice queue sorted with missed/unsure due items first, then upcoming recall items. */
export function getOrderedPracticeItems(store: LearnStore, today = todayIsoDate()): {
  dueNow: PracticeQueueItem[];
  upcoming: PracticeQueueItem[];
  mastered: PracticeQueueItem[];
} {
  const dueNow: PracticeQueueItem[] = [];
  const upcoming: PracticeQueueItem[] = [];
  const mastered: PracticeQueueItem[] = [];

  for (const item of store.practiceQueue) {
    if (item.stage >= STAGE_DAYS.length) {
      mastered.push(item);
    } else if (isPracticeItemDue(item, today)) {
      dueNow.push(item);
    } else {
      upcoming.push(item);
    }
  }

  dueNow.sort((a, b) => b.priority - a.priority || a.nextDueDate.localeCompare(b.nextDueDate));
  upcoming.sort((a, b) => a.nextDueDate.localeCompare(b.nextDueDate) || b.priority - a.priority);
  return { dueNow, upcoming, mastered };
}

export function recordPracticeAttempt(itemId: string, correct: boolean, confidence: ConfidenceLevel): LearnStore {
  const store = loadLearnStore();
  const today = todayIsoDate();
  const nextQueue = store.practiceQueue.map((item) => {
    if (item.id !== itemId) return item;
    if (!correct) {
      return {
        ...item,
        reason: "missed" as const,
        priority: 3,
        stage: 0,
        nextDueDate: today,
        variantIndex: item.variantIndex + 1,
        timesMissed: item.timesMissed + 1,
      };
    }
    if (confidence === "unsure") {
      return {
        ...item,
        reason: "unsure" as const,
        priority: 2,
        stage: 1,
        nextDueDate: addDays(today, STAGE_DAYS[1]),
        variantIndex: item.variantIndex + 1,
        timesCorrect: item.timesCorrect + 1,
      };
    }
    const nextStage = Math.min(STAGE_DAYS.length, item.stage + 1);
    const days = nextStage < STAGE_DAYS.length ? STAGE_DAYS[nextStage] : 60;
    return {
      ...item,
      reason: "review" as const,
      priority: 1,
      stage: nextStage,
      nextDueDate: addDays(today, days),
      variantIndex: item.variantIndex + 1,
      timesCorrect: item.timesCorrect + 1,
    };
  });
  const nextStore: LearnStore = { ...store, practiceQueue: nextQueue };
  saveLearnStore(nextStore);
  return nextStore;
}
