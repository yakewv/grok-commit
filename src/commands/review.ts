import type { ParsedArgs } from "../args.ts";
import type { Settings } from "../config.ts";
import { assertGitRepo, collectRangeDiff, collectWorkingDiff, workingSelection } from "../diff.ts";
import type { Io } from "../io.ts";
import { reviewPrompt } from "../prompts.ts";
import { writeNote } from "../style.ts";
import { boundText } from "../text.ts";
import { noteIfCut, reportUsage, writeModelText } from "./output.ts";

export async function runReview(args: ParsedArgs, settings: Settings, io: Io): Promise<void> {
  await assertGitRepo(io.git, io.cwd);
  const collected = args.range
    ? await collectRangeDiff(io.git, io.cwd, args.range)
    : await collectWorkingDiff(io.git, io.cwd, workingSelection(args.staged, args.unstaged));
  const bounded = boundText(collected.diff, settings.maxDiff);

  writeNote(io.stderr, settings.color, `Reviewing ${collected.label} with ${settings.model}…`);
  if (collected.stat) io.stderr.write(`${collected.stat}\n`);
  if (bounded.truncated) {
    writeNote(
      io.stderr,
      settings.color,
      `Diff truncated from ${bounded.originalLength} to ${settings.maxDiff} characters.`,
    );
  }

  const prompt = reviewPrompt({
    label: collected.label,
    stat: collected.stat,
    diff: bounded.text,
    truncated: bounded.truncated,
  });
  const result = await writeModelText(settings, io, [
    { role: "system", content: prompt.system },
    { role: "user", content: prompt.user },
  ]);
  reportUsage(io, settings, result.usage);
  noteIfCut(io, settings, result.finishReason);
}
