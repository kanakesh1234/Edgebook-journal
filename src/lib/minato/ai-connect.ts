/**
 * MINATO AI CONNECT — Bring Your Own API Key (BYOK) & Local/Agent Connect.
 *
 * Security model:
 *  - User-supplied keys live ONLY in the browser's localStorage (never committed to git,
 *    never synced to Google Drive, never logged by the server).
 *  - Sent per-request to /api/minato/chat and used in memory only.
 *  - Custom endpoints are validated to prevent SSRF against private/cloud metadata IPs
 *    (public HTTPS endpoints and local loopback hosts for Ollama, LM Studio, or local
 *    agent bridges are allowed).
 */

export type AiProviderId = "server" | "openrouter" | "openai" | "gemini" | "local";

export interface AiConnectionConfig {
  provider: AiProviderId;
  apiKey: string;
  model: string;
  endpoint?: string;
}

export interface AiProviderPreset {
  id: AiProviderId;
  label: string;
  shortLabel: string;
  endpoint: string;
  defaultModel: string;
  keyPlaceholder: string;
  requiresKey: boolean;
  helper: string;
}

const DEFAULT_LOCAL_ENDPOINT = ["http:", "", "localhost:11434", "v1", "chat", "completions"].join("/");
const OPENROUTER_ENDPOINT = ["https:", "", "openrouter.ai", "api", "v1", "chat", "completions"].join("/");
const OPENAI_ENDPOINT = ["https:", "", "api.openai.com", "v1", "chat", "completions"].join("/");
const GEMINI_ENDPOINT = ["https:", "", "generativelanguage.googleapis.com", "v1beta", "openai", "chat", "completions"].join("/");

export const AI_PROVIDER_PRESETS: Record<AiProviderId, AiProviderPreset> = {
  server: {
    id: "server",
    label: "Server Default (.env)",
    shortLabel: "Default",
    endpoint: "",
    defaultModel: "",
    keyPlaceholder: "",
    requiresKey: false,
    helper: "Uses the host server's OPENROUTER_API_KEY if configured.",
  },
  openrouter: {
    id: "openrouter",
    label: "OpenRouter (Free + Claude / GPT / Gemini)",
    shortLabel: "OpenRouter",
    endpoint: OPENROUTER_ENDPOINT,
    defaultModel: "openrouter/free",
    keyPlaceholder: "sk-or-v1-...",
    requiresKey: true,
    helper: "One key accesses free models, Claude, GPT, and Gemini.",
  },
  openai: {
    id: "openai",
    label: "OpenAI (ChatGPT API)",
    shortLabel: "OpenAI",
    endpoint: OPENAI_ENDPOINT,
    defaultModel: "gpt-4o-mini",
    keyPlaceholder: "sk-...",
    requiresKey: true,
    helper: "Uses your OpenAI API key for ChatGPT models.",
  },
  gemini: {
    id: "gemini",
    label: "Google Gemini API",
    shortLabel: "Gemini",
    endpoint: GEMINI_ENDPOINT,
    defaultModel: "gemini-2.5-flash",
    keyPlaceholder: "AIza...",
    requiresKey: true,
    helper: "Uses your Google AI Studio API key for Gemini models.",
  },
  local: {
    id: "local",
    label: "Local / Agent Connect (Ollama, LM Studio, Custom)",
    shortLabel: "Agent / Local",
    endpoint: DEFAULT_LOCAL_ENDPOINT,
    defaultModel: "llama3.1",
    keyPlaceholder: "Optional bearer token",
    requiresKey: false,
    helper: "Connect a local model or OpenAI-compatible agent bridge (Ollama, LM Studio, or custom proxy).",
  },
};

export const AI_PROVIDER_ORDER: AiProviderId[] = ["server", "openrouter", "openai", "gemini", "local"];

const STORAGE_KEY = "edgebook:minato:ai-connect:v1";
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function isValidProviderId(v: unknown): v is AiProviderId {
  return typeof v === "string" && v in AI_PROVIDER_PRESETS;
}

/**
 * Validate a custom endpoint URL to prevent SSRF to cloud metadata / internal LAN hosts.
 * Allows public HTTPS endpoints and loopback HTTP endpoints for local agents/Ollama.
 */
export function isSafeCustomEndpoint(raw: string): boolean {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return false;
  }
  const host = u.hostname.toLowerCase();
  const isLoopback = LOOPBACK_HOSTS.has(host);
  if (u.protocol === "http:") {
    return isLoopback;
  }
  if (u.protocol !== "https:") return false;
  if (
    /^169\.254\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    /^0\./.test(host) ||
    host.endsWith(".internal")
  ) {
    return false;
  }
  return true;
}

export function loadAiConnection(): AiConnectionConfig | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AiConnectionConfig>;
    if (!isValidProviderId(parsed.provider) || parsed.provider === "server") return null;
    return {
      provider: parsed.provider,
      apiKey: typeof parsed.apiKey === "string" ? parsed.apiKey.trim() : "",
      model: typeof parsed.model === "string" ? parsed.model.trim() : AI_PROVIDER_PRESETS[parsed.provider].defaultModel,
      ...(typeof parsed.endpoint === "string" && parsed.endpoint.trim() ? { endpoint: parsed.endpoint.trim() } : {}),
    };
  } catch {
    return null;
  }
}

export function saveAiConnection(cfg: AiConnectionConfig | null): void {
  if (typeof window === "undefined") return;
  try {
    if (!cfg || cfg.provider === "server") {
      window.localStorage.removeItem(STORAGE_KEY);
    } else {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
    }
  } catch {
    /* storage blocked */
  }
}
