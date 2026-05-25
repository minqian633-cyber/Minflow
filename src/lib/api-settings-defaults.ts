export type ApiSettingsTab = "chat" | "image" | "video";

export type ApiSettingsDefaultModel = {
  id: string;
  displayName: string;
  defaultModelId: string;
  capability: ApiSettingsTab;
};

export const API_SETTINGS_TABS: Array<{ id: ApiSettingsTab; label: string; count: number }> = [
  { id: "chat", label: "Chat", count: 3 },
  { id: "image", label: "Image", count: 3 },
  { id: "video", label: "Video", count: 0 },
];

export const API_SETTINGS_DEFAULT_MODELS: Record<ApiSettingsTab, ApiSettingsDefaultModel[]> = {
  chat: [
    { id: "chat-gemini-3-1-pro", displayName: "Gemini 3.1 Pro", defaultModelId: "gemini-3.1-pro", capability: "chat" },
    { id: "chat-gpt-5-4", displayName: "GPT 5.4", defaultModelId: "gpt-5.4", capability: "chat" },
    { id: "chat-gpt-5-5", displayName: "GPT 5.5", defaultModelId: "gpt-5.5", capability: "chat" },
  ],
  image: [
    { id: "image-gpt-image-2", displayName: "GPT Image 2", defaultModelId: "gpt-image-2", capability: "image" },
    { id: "image-nano-banana-pro", displayName: "Nano Banana Pro", defaultModelId: "nano banana pro", capability: "image" },
    { id: "image-nano-banana-2", displayName: "Nano Banana 2", defaultModelId: "nano banana 2", capability: "image" },
  ],
  video: [],
};

export function isApiSettingsTab(value: unknown): value is ApiSettingsTab {
  return value === "chat" || value === "image" || value === "video";
}
