import { completeChat, type ChatMessage, type CompletionResult } from "./client.ts";
import type { Settings } from "./config.ts";
import type { Io } from "./io.ts";

export function askModel(
  settings: Settings,
  io: Io,
  messages: readonly ChatMessage[],
  onDelta?: (delta: string) => void,
): Promise<CompletionResult> {
  return completeChat({
    apiKey: settings.apiKey,
    model: settings.model,
    baseUrl: settings.baseUrl,
    messages,
    stream: settings.stream,
    timeoutMs: settings.timeoutMs,
    temperature: 0.2,
    fetch: io.fetch,
    ...(onDelta ? { onDelta } : {}),
  });
}
