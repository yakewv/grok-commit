import type { Usage } from "../client.ts";
import type { Settings } from "../config.ts";
import type { Io } from "../io.ts";
import { writeNote } from "../style.ts";
import { ensureTrailingNewline } from "../text.ts";
import { askModel } from "../ask.ts";
import type { ChatMessage, CompletionResult } from "../client.ts";

export function reportUsage(io: Io, settings: Settings, usage: Usage | undefined): void {
  if (!settings.verbose || !usage) return;
  writeNote(
    io.stderr,
    settings.color,
    `tokens: prompt ${usage.promptTokens}, completion ${usage.completionTokens}, total ${usage.totalTokens}`,
  );
}

export function noteIfCut(io: Io, settings: Settings, finishReason: string | undefined): void {
  if (finishReason !== "length") return;
  writeNote(io.stderr, settings.color, "The model stopped at the output limit. The text above may be incomplete.");
}

export async function writeModelText(
  settings: Settings,
  io: Io,
  messages: readonly ChatMessage[],
): Promise<CompletionResult> {
  let written = 0;
  const result = await askModel(settings, io, messages, (delta) => {
    written += delta.length;
    io.stdout.write(delta);
  });
  if (written === 0) io.stdout.write(ensureTrailingNewline(result.text));
  else if (!result.text.endsWith("\n")) io.stdout.write("\n");
  return result;
}
