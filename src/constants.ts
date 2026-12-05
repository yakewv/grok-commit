import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Public flagship model xAI recommends for code and chat.
 * https://docs.x.ai/developers/models
 */
export const DEFAULT_MODEL = "grok-4.7";

/**
 * OpenAI-compatible API root. Chat completions live at `/chat/completions`.
 * https://docs.x.ai/developers/model-capabilities/legacy/chat-completions
 */
export const DEFAULT_BASE_URL = "https://api.x.ai/v1";

export const CHAT_COMPLETIONS_PATH = "/chat/completions";

export const DEFAULT_TIMEOUT_SEC = 180;
export const MAX_TIMEOUT_SEC = 3600;
export const DEFAULT_MAX_DIFF = 100_000;
export const MIN_MAX_DIFF = 1_000;
export const MAX_MAX_DIFF = 500_000;
export const MAX_SOURCE_BYTES = 2_000_000;

export function packageVersion(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [join(here, "..", "package.json"), join(here, "package.json")];
  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(readFileSync(candidate, "utf8")) as { version?: unknown };
      if (typeof parsed.version === "string" && parsed.version.length > 0) return parsed.version;
    } catch {
      // Try the next location. dist/ and src/ both sit one level below package.json.
    }
  }
  return "0.0.0";
}
