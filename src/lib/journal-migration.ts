import type { JournalEntry } from "./types";

export const CURRENT_JOURNAL_SCHEMA_VERSION = 3;

/**
 * Backward-compatible migration for EdgeBook JournalEntry records (v1/v2 -> v3).
 * Preserves every legacy field while ensuring v3 silent-capture fields and required
 * invariants (`images` array, numeric timestamps, `rr` normalization) are always valid.
 */
export function migrateJournalEntry(raw: JournalEntry): JournalEntry {
  if (!raw || typeof raw !== "object") return raw;

  const createdAt =
    typeof raw.createdAt === "number" && Number.isFinite(raw.createdAt)
      ? raw.createdAt
      : typeof raw.createdAt === "string"
        ? Date.parse(raw.createdAt) || Date.now()
        : Date.now();

  const updatedAt =
    typeof raw.updatedAt === "number" && Number.isFinite(raw.updatedAt)
      ? raw.updatedAt
      : typeof raw.updatedAt === "string"
        ? Date.parse(raw.updatedAt) || createdAt
        : createdAt;

  const images = Array.isArray(raw.images) ? raw.images : [];
  const rr =
    raw.rr !== undefined
      ? raw.rr
      : typeof raw.rMultiple === "number" && Number.isFinite(raw.rMultiple)
        ? raw.rMultiple
        : null;

  const quantity =
    raw.quantity !== undefined
      ? raw.quantity
      : typeof raw.size === "number" && Number.isFinite(raw.size)
        ? raw.size
        : null;

  return {
    ...raw,
    schemaVersion: CURRENT_JOURNAL_SCHEMA_VERSION,
    images,
    rr,
    quantity,
    createdAt,
    updatedAt,
  };
}

export function migrateJournalEntries(entries: JournalEntry[] | undefined | null): JournalEntry[] {
  if (!Array.isArray(entries)) return [];
  return entries.map(migrateJournalEntry);
}
