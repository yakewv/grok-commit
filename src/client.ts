import { CHAT_COMPLETIONS_PATH, packageVersion } from "./constants.ts";
import { clip, redactSecrets } from "./text.ts";

export class GrokApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "GrokApiError";
    this.status = status;
  }
}

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface Usage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface CompletionResult {
  text: string;
  usage?: Usage;
  finishReason?: string;
  model: string;
}

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export interface CompleteParams {
  apiKey: string;
  model: string;
  baseUrl: string;
  messages: readonly ChatMessage[];
  stream: boolean;
  timeoutMs: number;
  temperature?: number;
  fetch: FetchLike;
  onDelta?: (delta: string) => void;
}

export function chatCompletionsUrl(baseUrl: string): string {
  const base = baseUrl.replace(/\/+$/, "");
  if (base.endsWith(CHAT_COMPLETIONS_PATH)) return base;
  return `${base}${CHAT_COMPLETIONS_PATH}`;
}

export async function completeChat(params: CompleteParams): Promise<CompletionResult> {
  const url = chatCompletionsUrl(params.baseUrl);
  const payload: Record<string, unknown> = {
    model: params.model,
    messages: params.messages,
    stream: params.stream,
  };
  if (params.temperature !== undefined) payload.temperature = params.temperature;

  let response: Response;
  try {
    response = await params.fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${params.apiKey}`,
        "Content-Type": "application/json",
        Accept: params.stream ? "text/event-stream" : "application/json",
        "User-Agent": `grok-commit/${packageVersion()}`,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(params.timeoutMs),
    });
  } catch (err) {
    throw transportError(err, params);
  }

  if (!response.ok) {
    const message = await errorMessage(response, params.apiKey);
    throw new GrokApiError(response.status, `xAI API error (${response.status}): ${message}`);
  }

  const result = params.stream ? await readStream(response, params) : await readJson(response, params);
  if (!result.text.trim()) {
    throw new Error("The model returned no text. Retry, or pass --no-stream if the stream ended early.");
  }
  return result;
}

function transportError(err: unknown, params: CompleteParams): GrokApiError {
  const name = err instanceof Error ? err.name : "";
  if (name === "TimeoutError" || name === "AbortError") {
    const seconds = Math.round(params.timeoutMs / 1000);
    return new GrokApiError(
      0,
      `Request timed out after ${seconds}s. Reasoning models can be slow; retry with --timeout <seconds>.`,
    );
  }
  const detail = err instanceof Error ? err.message : String(err);
  return new GrokApiError(0, `Could not reach the xAI API at ${params.baseUrl}. ${redactSecrets(detail, [params.apiKey])}`.trim());
}

async function errorMessage(response: Response, apiKey: string): Promise<string> {
  let body = "";
  try {
    body = await response.text();
  } catch {
    body = "";
  }
  let message = body.trim();
  try {
    const parsed = JSON.parse(body) as unknown;
    if (parsed && typeof parsed === "object") {
      const error = (parsed as { error?: unknown }).error;
      if (typeof error === "string") message = error;
      else if (error && typeof error === "object") {
        const nested = (error as { message?: unknown }).message;
        if (typeof nested === "string") message = nested;
      }
    }
  } catch {
    // Keep the raw body when it is not JSON.
  }
  if (!message) message = response.statusText || "request failed";
  return clip(redactSecrets(message, [apiKey]), 500);
}

async function readJson(response: Response, params: CompleteParams): Promise<CompletionResult> {
  const raw = await response.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    throw new GrokApiError(response.status, "The API returned a response that was not valid JSON.");
  }
  const choice = firstChoice(parsed);
  const message = choice?.message;
  const content =
    message && typeof message === "object"
      ? contentToString((message as { content?: unknown }).content)
      : "";
  const finish = typeof choice?.finish_reason === "string" ? choice.finish_reason : undefined;
  return {
    text: content,
    usage: extractUsage(parsed),
    ...(finish ? { finishReason: finish } : {}),
    model: modelOf(parsed, params.model),
  };
}

async function readStream(response: Response, params: CompleteParams): Promise<CompletionResult> {
  if (!response.body) throw new GrokApiError(response.status, "The API returned an empty stream.");
  let text = "";
  let usage: Usage | undefined;
  let finishReason: string | undefined;
  let model = params.model;
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const consume = (data: string): void => {
    if (data === "[DONE]") return;
    const parsed = parseEvent(data, params.apiKey);
    model = modelOf(parsed, model);
    const choice = firstChoice(parsed);
    const delta = choice?.delta;
    const piece =
      delta && typeof delta === "object" ? contentToString((delta as { content?: unknown }).content) : "";
    if (piece) {
      text += piece;
      params.onDelta?.(piece);
    }
    const reason = choice?.finish_reason;
    if (typeof reason === "string" && reason.length > 0) finishReason = reason;
    const nextUsage = extractUsage(parsed);
    if (nextUsage) usage = nextUsage;
  };

  const emitLine = (line: string): void => {
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) return;
    consume(trimmed.slice("data:".length).trimStart());
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      buffer = buffer.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
      let newline = buffer.indexOf("\n");
      while (newline !== -1) {
        emitLine(buffer.slice(0, newline));
        buffer = buffer.slice(newline + 1);
        newline = buffer.indexOf("\n");
      }
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // The reader may already be released after a failed read.
    }
  }

  buffer += decoder.decode();
  if (buffer.trim()) emitLine(buffer);

  return {
    text,
    ...(usage ? { usage } : {}),
    ...(finishReason ? { finishReason } : {}),
    model,
  };
}

function parseEvent(data: string, apiKey: string): unknown {
  try {
    return JSON.parse(data) as unknown;
  } catch {
    throw new GrokApiError(
      200,
      `The API sent a stream event that was not valid JSON: ${clip(redactSecrets(data, [apiKey]), 180)}`,
    );
  }
}

function firstChoice(payload: unknown): Record<string, unknown> | undefined {
  if (!payload || typeof payload !== "object") return undefined;
  const choices = (payload as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || choices.length === 0) return undefined;
  const first = choices[0];
  if (!first || typeof first !== "object") return undefined;
  return first as Record<string, unknown>;
}

function contentToString(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  let out = "";
  for (const part of content) {
    if (typeof part === "string") {
      out += part;
      continue;
    }
    if (part && typeof part === "object" && typeof (part as { text?: unknown }).text === "string") {
      out += (part as { text: string }).text;
    }
  }
  return out;
}

function extractUsage(payload: unknown): Usage | undefined {
  if (!payload || typeof payload !== "object") return undefined;
  const usage = (payload as { usage?: unknown }).usage;
  if (!usage || typeof usage !== "object") return undefined;
  const prompt = (usage as { prompt_tokens?: unknown }).prompt_tokens;
  const completion = (usage as { completion_tokens?: unknown }).completion_tokens;
  const total = (usage as { total_tokens?: unknown }).total_tokens;
  if (typeof prompt !== "number" || typeof completion !== "number" || typeof total !== "number") return undefined;
  return { promptTokens: prompt, completionTokens: completion, totalTokens: total };
}

function modelOf(payload: unknown, fallback: string): string {
  if (payload && typeof payload === "object" && typeof (payload as { model?: unknown }).model === "string") {
    const model = (payload as { model: string }).model.trim();
    if (model) return model;
  }
  return fallback;
}
