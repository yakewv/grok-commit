import { UsageError, type ParsedArgs } from "../args.ts";
import { askModel } from "../ask.ts";
import type { Settings } from "../config.ts";
import {
  assertDiffUnchanged,
  assertGitRepo,
  assertIndexHasNoStagedDiff,
  collectWorkingDiff,
  createCommit,
  readRepoContext,
  workingSelection,
} from "../diff.ts";
import type { Io } from "../io.ts";
import { commitPrompt } from "../prompts.ts";
import { writeNote } from "../style.ts";
import { boundText, ensureTrailingNewline, isConventionalSubject, stripCommitMessage } from "../text.ts";
import { noteIfCut, reportUsage } from "./output.ts";

export async function runMessage(args: ParsedArgs, settings: Settings, io: Io): Promise<void> {
  await assertGitRepo(io.git, io.cwd);
  const collected = await collectWorkingDiff(io.git, io.cwd, workingSelection(args.staged, args.unstaged));
  if (args.commit && !args.yes && !io.stdinIsTTY) {
    throw new UsageError("Refusing to prompt because stdin is not a terminal. Pass --yes to commit.");
  }
  if (args.commit && collected.kind === "unstaged") {
    await assertIndexHasNoStagedDiff(io.git, io.cwd);
  }
  const context = await readRepoContext(io.git, io.cwd);
  const bounded = boundText(collected.diff, settings.maxDiff);

  if (!args.print) {
    writeNote(io.stderr, settings.color, `Drafting a commit message from ${collected.label} with ${settings.model}…`);
  }
  if (bounded.truncated) {
    writeNote(
      io.stderr,
      settings.color,
      `Diff truncated from ${bounded.originalLength} to ${settings.maxDiff} characters.`,
    );
  }

  const prompt = commitPrompt({
    branch: context.branch,
    recentSubjects: context.recentSubjects,
    label: collected.label,
    stat: collected.stat,
    diff: bounded.text,
    truncated: bounded.truncated,
  });
  const result = await askModel(settings, io, [
    { role: "system", content: prompt.system },
    { role: "user", content: prompt.user },
  ]);
  const message = stripCommitMessage(result.text);
  if (!message) throw new Error("The model returned an empty commit message.");

  io.stdout.write(ensureTrailingNewline(message));
  reportUsage(io, settings, result.usage);
  noteIfCut(io, settings, result.finishReason);
  if (!isConventionalSubject(message)) {
    writeNote(
      io.stderr,
      settings.color,
      "That subject does not match Conventional Commits (type(scope): summary). It was left unchanged.",
    );
  }
  if (!args.commit) return;

  if (!args.yes) {
    const question =
      collected.kind === "unstaged"
        ? "Nothing is staged. Stage tracked changes and commit? [y/N]"
        : "Commit with this message? [y/N]";
    const accepted = await io.confirm(question);
    if (!accepted) {
      writeNote(io.stderr, settings.color, "Not committed.");
      return;
    }
  } else if (collected.kind === "unstaged") {
    writeNote(io.stderr, settings.color, "Nothing is staged. Staging tracked changes with git add -u.");
  }

  await assertDiffUnchanged(io.git, io.cwd, collected);
  const committed = await createCommit(io.git, io.cwd, message, collected.kind === "unstaged");
  const gitOut = `${committed.stdout}${committed.stderr}`.trim();
  if (gitOut) io.stderr.write(`${gitOut}\n`);
}
