"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createConfiguredApiModelOptions } from "../api-settings/use-api-settings-model-options";
import { readApiSettingsForWorkspace } from "../api-settings/api-settings-client";

const AGENT_CHAT_MODEL_STORAGE_KEY = "minflow.agent.chatModel";

export type AgentChatModelOption = {
  id: string;
  label: string;
  model: string;
  modelConfigId?: string;
  providerId?: string;
  providerName?: string;
};

export type AgentChatModelSelection = Pick<AgentChatModelOption, "model" | "modelConfigId" | "providerId">;

export type AgentChatModelOptions = {
  options: AgentChatModelOption[];
  selected: AgentChatModelOption | null;
  loaded: boolean;
  error: string | null;
  select: (option: AgentChatModelOption) => void;
};

function createOptionId(input: { model: string; modelConfigId?: string; providerId?: string }) {
  return [input.providerId ?? "model", input.modelConfigId ?? input.model].join(":");
}

export function createAgentChatModelOptions(value: unknown) {
  const options: AgentChatModelOption[] = createConfiguredApiModelOptions(value).textModels.map((option) => ({
    id: createOptionId(option),
    label: option.label,
    model: option.model,
    providerId: option.providerId,
    providerName: option.providerName,
  }));

  return {
    options,
    defaultOptionId: options[0]?.id ?? null,
  };
}

function readStoredOptionId() {
  try {
    return window.localStorage.getItem(AGENT_CHAT_MODEL_STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeStoredOptionId(id: string) {
  try {
    window.localStorage.setItem(AGENT_CHAT_MODEL_STORAGE_KEY, id);
  } catch {
    // Storage is only a preference; a blocked browser storage must not stop Agent.
  }
}

export function useAgentChatModelOptions(enabled = true): AgentChatModelOptions {
  const [options, setOptions] = useState<AgentChatModelOption[]>([]);
  const [defaultOptionId, setDefaultOptionId] = useState<string | null>(null);
  const [storedOptionId, setStoredOptionId] = useState<string | null>(() =>
    typeof window === "undefined" ? null : readStoredOptionId()
  );
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let loadVersion = 0;

    const loadOptions = async () => {
      const version = ++loadVersion;
      try {
        const payload = await readApiSettingsForWorkspace();
        if (cancelled || version !== loadVersion) return;
        const result = createAgentChatModelOptions(payload.settings);
        setOptions(result.options);
        setDefaultOptionId(result.defaultOptionId);
        setError(null);
      } catch {
        if (!cancelled && version === loadVersion) setError("暂时无法读取模型列表，请稍后重开面板重试。");
      } finally {
        if (!cancelled && version === loadVersion) setLoaded(true);
      }
    };

    void loadOptions();

    let channel: BroadcastChannel | null = null;
    try {
      channel = new BroadcastChannel("studio-api");
      channel.onmessage = (event) => {
        if (event.data?.type === "providers-changed") void loadOptions();
      };
    } catch {
      channel = null;
    }

    const onMessage = (event: MessageEvent) => {
      if (event.data?.type === "providers-changed") void loadOptions();
    };
    window.addEventListener("message", onMessage);

    return () => {
      cancelled = true;
      channel?.close();
      window.removeEventListener("message", onMessage);
    };
  }, [enabled]);

  const selected = useMemo(() => {
    if (options.length === 0) return null;
    return options.find((option) => option.id === storedOptionId) ?? options.find((option) => option.id === defaultOptionId) ?? options[0];
  }, [defaultOptionId, options, storedOptionId]);

  const select = useCallback((option: AgentChatModelOption) => {
    setStoredOptionId(option.id);
    writeStoredOptionId(option.id);
  }, []);

  return useMemo(() => ({ options, selected, loaded, error, select }), [error, loaded, options, select, selected]);
}
