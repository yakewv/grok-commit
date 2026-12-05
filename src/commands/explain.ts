import { UsageError, type ParsedArgs } from "../args.ts";
import type { Settings } from "../config.ts";
import { assertGitRepo, collectHeadDiff, collectRangeDiff, workingSelection } from "../diff.ts";
import { readSourceFile, readStdin } from "../input.ts";
import type { Io } from "../io.ts";
import { explainPrompt } from "../prompts.ts";
import { writeNote } from "../style.ts";
import { boundText } from "../text.ts";
import { noteIfCut, reportUsage, writeModelText } from "./output.ts";

export async function runExplain(args: ParsedArgs, settings: Settings, io: Io): Promise<void> {
  const source = await loadSource(args, settings, io);
  writeNote(io.stderr, settings.color, `Explaining ${source.label} with ${settings.model}…`);
  if (source.truncated) {
    writeNote(
      io.stderr,
      settings.color,
      `Input truncated from ${source.originalLength} to ${settings.maxDiff} characters.`,
    );
  }
  const prompt = explainPrompt({
    label: source.label,
    body: source.body,
    ...(args.question ? { question: args.question } : {}),
    truncated: source.truncated,
  });
  const result = await writeModelText(settings, io, [
    { role: "system", content: prompt.system },
    { role: "user", content: prompt.user },
  ]);
  reportUsage(io, settings, result.usage);
  noteIfCut(io, settings, result.finishReason);
}

interface ExplainSource {
  label: string;
  body: string;
  truncated: boolean;
  originalLength: number;
}

async function loadSource(args: ParsedArgs, settings: Settings, io: Io): Promise<ExplainSource> {
  if (args.diff) {
    await assertGitRepo(io.git, io.cwd);
    const collected = await collectHeadDiff(io.git, io.cwd, workingSelection(args.staged, args.unstaged));
    const bounded = boundText(collected.diff, settings.maxDiff);
    return {
      label: collected.label,
      body: `Stat:\n${collected.stat}\n\nDiff:\n${bounded.text}`,
      truncated: bounded.truncated,
      originalLength: bounded.originalLength,
    };
  }
  if (args.range) {
    await assertGitRepo(io.git, io.cwd);
    const collected = await collectRangeDiff(io.git, io.cwd, args.range);
    const bounded = boundText(collected.diff, settings.maxDiff);
    return {
      label: collected.label,
      body: `Stat:\n${collected.stat}\n\nDiff:\n${bounded.text}`,
      truncated: bounded.truncated,
      originalLength: bounded.originalLength,
    };
  }
  if (args.file && args.file !== "-") {
    const text = readSourceFile(io.cwd, args.file);
    const bounded = boundText(text, settings.maxDiff);
    return { label: args.file, body: bounded.text, truncated: bounded.truncated, originalLength: bounded.originalLength };
  }
  if (io.stdinIsTTY) {
    throw new UsageError(
      args.file === "-"
        ? "stdin is a terminal. Pipe input, or pass a file path."
        : "Pass a file, --diff, --range, or pipe text to explain.\nRun grok-commit explain --help for examples.",
    );
  }
  const stdinText = await readStdin(io.stdin, settings.maxDiff);
  if (!stdinText.trim()) throw new Error("No input on stdin to explain.");
  const bounded = boundText(stdinText, settings.maxDiff);
  return { label: "stdin", body: bounded.text, truncated: bounded.truncated, originalLength: bounded.originalLength };
}
