"use client";

import { create } from "zustand";
import {
  clearSmtFeedbackProfile,
  createEmptySmtFeedbackProfile,
  loadSmtFeedbackProfile,
  recordSmtFeedback,
  saveSmtFeedbackProfile,
  type SmtFeedbackProfile,
  type SmtFeedbackRecordInput,
} from "./smt-feedback";

interface SmtFeedbackStoreState {
  sessionId: string;
  profile: SmtFeedbackProfile;
  bindSession: (sessionId: string) => void;
  recordFeedback: (input: SmtFeedbackRecordInput) => SmtFeedbackProfile;
  resetFeedback: () => SmtFeedbackProfile;
}

export const useSmtFeedback = create<SmtFeedbackStoreState>((set, get) => ({
  sessionId: "",
  profile: createEmptySmtFeedbackProfile(""),
  bindSession: (sessionId) => {
    const clean = (sessionId || "").trim();
    if (!clean) {
      set({ sessionId: "", profile: createEmptySmtFeedbackProfile("") });
      return;
    }
    const loaded = loadSmtFeedbackProfile(clean);
    set({ sessionId: clean, profile: loaded });
  },
  recordFeedback: (input) => {
    const cur = get();
    const base = cur.profile.sessionId === cur.sessionId
      ? cur.profile
      : createEmptySmtFeedbackProfile(cur.sessionId);
    const next = recordSmtFeedback(base, input);
    if (cur.sessionId) saveSmtFeedbackProfile(next);
    set({ profile: next });
    return next;
  },
  resetFeedback: () => {
    const sid = get().sessionId;
    const fresh = clearSmtFeedbackProfile(sid);
    set({ profile: fresh });
    return fresh;
  },
}));
