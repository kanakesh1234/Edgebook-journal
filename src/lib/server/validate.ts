/* SERVER-ONLY runtime input validation & rate-limit response helpers. Zero external dependencies. */
import { NextResponse } from "next/server";

export type ValidationResult<T> = { ok: true; value: T } | { ok: false; error: string; status: number };

/** Standard 429 response with Retry-After header. */
export function tooManyRequestsResponse(
  retryAfterSeconds = 60,
  extraHeaders?: Record<string, string>,
): NextResponse {
  return NextResponse.json(
    { error: "rate_limited", message: "Too many requests. Please wait a moment and try again." },
    { status: 429, headers: { "Retry-After": String(retryAfterSeconds), ...extraHeaders } },
  );
}

/** Parse a JSON request body with a strict UTF-8 byte ceiling. */
export async function readBoundedJson<T = Record<string, unknown>>(
  request: Request,
  maxBytes = 256 * 1024,
): Promise<ValidationResult<T>> {
  let raw: string;
  try {
    raw = await request.text();
  } catch {
    return { ok: false, error: "Could not read request body.", status: 400 };
  }
  if (Buffer.byteLength(raw, "utf8") > maxBytes) {
    return { ok: false, error: `Request body exceeds ${maxBytes} byte limit.`, status: 413 };
  }
  try {
    const parsed = JSON.parse(raw) as T;
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ok: false, error: "Request body must be a JSON object.", status: 400 };
    }
    return { ok: true, value: parsed };
  } catch {
    return { ok: false, error: "Request body must be valid JSON.", status: 400 };
  }
}

export function assertPlainObject(val: unknown, field: string): ValidationResult<Record<string, unknown>> {
  if (!val || typeof val !== "object" || Array.isArray(val)) {
    return { ok: false, error: `${field} must be an object.`, status: 400 };
  }
  return { ok: true, value: val as Record<string, unknown> };
}

export function assertString(
  val: unknown,
  field: string,
  opts?: { min?: number; max?: number; pattern?: RegExp; trim?: boolean },
): ValidationResult<string> {
  if (typeof val !== "string") {
    return { ok: false, error: `${field} must be a string.`, status: 400 };
  }
  const s = opts?.trim ? val.trim() : val;
  if (opts?.min != null && s.length < opts.min) {
    return { ok: false, error: `${field} must be at least ${opts.min} characters.`, status: 400 };
  }
  if (opts?.max != null && s.length > opts.max) {
    return { ok: false, error: `${field} exceeds maximum length of ${opts.max}.`, status: 400 };
  }
  if (opts?.pattern && !opts.pattern.test(s)) {
    return { ok: false, error: `${field} has an invalid format.`, status: 400 };
  }
  return { ok: true, value: s };
}

export function assertFiniteNumber(
  val: unknown,
  field: string,
  opts?: { min?: number; max?: number },
): ValidationResult<number> {
  if (typeof val !== "number" || !Number.isFinite(val)) {
    return { ok: false, error: `${field} must be a finite number.`, status: 400 };
  }
  if (opts?.min != null && val < opts.min) {
    return { ok: false, error: `${field} must be >= ${opts.min}.`, status: 400 };
  }
  if (opts?.max != null && val > opts.max) {
    return { ok: false, error: `${field} must be <= ${opts.max}.`, status: 400 };
  }
  return { ok: true, value: val };
}

export function assertEnum<const T extends readonly string[]>(
  val: unknown,
  field: string,
  allowed: T,
): ValidationResult<T[number]> {
  if (typeof val !== "string" || !allowed.includes(val)) {
    return { ok: false, error: `${field} must be one of: ${allowed.join(", ")}.`, status: 400 };
  }
  return { ok: true, value: val as T[number] };
}
