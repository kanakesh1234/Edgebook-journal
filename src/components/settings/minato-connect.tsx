"use client";

import { useEffect, useState } from "react";
import {
  AI_PROVIDER_ORDER,
  AI_PROVIDER_PRESETS,
  isSafeCustomEndpoint,
  loadAiConnection,
  saveAiConnection,
  type AiProviderId,
} from "@/lib/minato/ai-connect";
import { haptic } from "@/lib/haptics";
import { toast } from "@/components/ui/toast";
import { FieldRow, Group, Row, SaveSlot, type SaveState } from "./primitives";

export function MinatoConnect() {
  const [provider, setProvider] = useState<AiProviderId>("server");
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState("");
  const [endpoint, setEndpoint] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [error, setError] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    const existing = loadAiConnection();
    if (existing) {
      setProvider(existing.provider);
      setApiKey(existing.apiKey);
      setModel(existing.model);
      setEndpoint(existing.endpoint ?? AI_PROVIDER_PRESETS[existing.provider].endpoint);
    }
    setHydrated(true);
  }, []);

  const preset = AI_PROVIDER_PRESETS[provider];

  const onProviderChange = (next: AiProviderId) => {
    setProvider(next);
    setError(null);
    const p = AI_PROVIDER_PRESETS[next];
    if (next === "server") {
      setApiKey("");
      setModel("");
      setEndpoint("");
    } else {
      setModel(p.defaultModel);
      setEndpoint(p.endpoint);
    }
  };

  const save = () => {
    setError(null);
    if (provider === "server") {
      saveAiConnection(null);
      setSaveState("saved");
      haptic.success();
      toast.success("Using server default AI", "Cleared browser API key.");
      setTimeout(() => setSaveState("idle"), 1500);
      return;
    }

    const cleanKey = apiKey.trim();
    const cleanModel = model.trim() || preset.defaultModel;
    const cleanEndpoint = provider === "local" ? endpoint.trim() || preset.endpoint : preset.endpoint;

    if (preset.requiresKey && !cleanKey) {
      setError(`Enter your ${preset.shortLabel} API key to connect.`);
      haptic.error();
      return;
    }
    if (provider === "local" && !isSafeCustomEndpoint(cleanEndpoint)) {
      setError("Endpoint must be a public HTTPS URL or a local loopback URL.");
      haptic.error();
      return;
    }

    saveAiConnection({
      provider,
      apiKey: cleanKey,
      model: cleanModel,
      ...(provider === "local" ? { endpoint: cleanEndpoint } : {}),
    });
    setSaveState("saved");
    haptic.success();
    toast.success("Minato AI connected", `${preset.shortLabel} · ${cleanModel}`);
    setTimeout(() => setSaveState("idle"), 1500);
  };

  const clear = () => {
    saveAiConnection(null);
    setProvider("server");
    setApiKey("");
    setModel("");
    setEndpoint("");
    setError(null);
    haptic.selection();
    toast.success("AI connection cleared", "Reverted to server default.");
  };

  if (!hydrated) return null;

  return (
    <Group
      title="AI Connection (BYOK & Agent Connect)"
      footerTone={error ? "error" : "default"}
      footer={
        error ??
        `${preset.helper} Keys stay only in this browser and are never saved to the repository or Google Drive.`
      }
    >
      <FieldRow label="Provider" htmlFor="minato-provider">
        <select
          id="minato-provider"
          className="st-input bg-transparent"
          value={provider}
          onChange={(e) => onProviderChange(e.target.value as AiProviderId)}
        >
          {AI_PROVIDER_ORDER.map((id) => (
            <option key={id} value={id}>
              {AI_PROVIDER_PRESETS[id].label}
            </option>
          ))}
        </select>
      </FieldRow>

      {provider !== "server" && (
        <>
          <FieldRow
            label="API Key"
            htmlFor="minato-api-key"
            trailing={
              <button
                type="button"
                className="st-text-btn text-[12px]"
                onClick={() => setShowKey((v) => !v)}
              >
                {showKey ? "Hide" : "Show"}
              </button>
            }
          >
            <input
              id="minato-api-key"
              type={showKey ? "text" : "password"}
              className="st-input font-mono"
              placeholder={preset.keyPlaceholder}
              value={apiKey}
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => {
                setApiKey(e.target.value);
                if (error) setError(null);
              }}
            />
          </FieldRow>

          <FieldRow label="Model" htmlFor="minato-model">
            <input
              id="minato-model"
              className="st-input font-mono"
              placeholder={preset.defaultModel}
              value={model}
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => setModel(e.target.value)}
            />
          </FieldRow>

          {provider === "local" && (
            <FieldRow label="Endpoint" htmlFor="minato-endpoint">
              <input
                id="minato-endpoint"
                className="st-input font-mono"
                placeholder={preset.endpoint}
                value={endpoint}
                autoComplete="off"
                spellCheck={false}
                onChange={(e) => {
                  setEndpoint(e.target.value);
                  if (error) setError(null);
                }}
              />
            </FieldRow>
          )}
        </>
      )}

      <Row
        title="Save AI Connection"
        value={provider === "server" ? "Default" : preset.shortLabel}
        trailing={<SaveSlot state={saveState} dirty onSave={save} label="AI connection" />}
        onClick={save}
      />

      {provider !== "server" && (
        <Row
          centered
          destructive
          title="Disconnect & Clear Key"
          onClick={clear}
        />
      )}
    </Group>
  );
}
