import { gitFailure, gitOutput, type GitResult, type GitRunner } from "./git.ts";

export type WorkingSelection = "auto" | "staged" | "unstaged";
export type DiffKind = "staged" | "unstaged" | "range" | "head";

export interface CollectedDiff {
  kind: DiffKind;
  label: string;
  stat: string;
  diff: string;
  range?: string;
}

export function workingSelection(staged: boolean, unstaged: boolean): WorkingSelection {
  if (staged) return "staged";
  if (unstaged) return "unstaged";
  return "auto";
}

export async function assertGitRepo(git: GitRunner, cwd: string): Promise<void> {
  let result;
  try {
    result = await gitOutput(git, ["rev-parse", "--is-inside-work-tree"], cwd);
  } catch (err) {
    throw new Error(err instanceof Error ? err.message : String(err));
  }
  if (result.code !== 0 || result.stdout.trim() !== "true") {
    throw new Error("Not a git repository. Run grok-commit inside a working tree.");
  }
}

export async function readRepoContext(git: GitRunner, cwd: string): Promise<{ branch: string; recentSubjects: string }> {
  const branch = await gitOutput(git, ["rev-parse", "--abbrev-ref", "HEAD"], cwd);
  const log = await gitOutput(git, ["log", "-8", "--pretty=format:%s"], cwd);
  return {
    branch: branch.code === 0 && branch.stdout.trim() ? branch.stdout.trim() : "(unknown)",
    recentSubjects: log.code === 0 ? log.stdout.trim() : "",
  };
}

export async function collectWorkingDiff(
  git: GitRunner,
  cwd: string,
  which: WorkingSelection,
): Promise<CollectedDiff> {
  if (which !== "unstaged") {
    const staged = await readSide(git, cwd, "staged");
    if (which === "staged") {
      if (!staged.diff.trim()) {
        throw new Error("Nothing is staged. Stage files with git add, or drop --staged.");
      }
      return { kind: "staged", label: "staged changes", ...staged };
    }
    if (staged.diff.trim()) return { kind: "staged", label: "staged changes", ...staged };
  }

  const unstaged = await readSide(git, cwd, "unstaged");
  if (!unstaged.diff.trim()) {
    if (which === "unstaged") throw new Error("No unstaged changes to tracked files.");
    throw new Error(
      "No staged or unstaged changes to tracked files.\nUntracked files are not included until you git add them.",
    );
  }
  return { kind: "unstaged", label: "unstaged changes", ...unstaged };
}

export async function collectHeadDiff(
  git: GitRunner,
  cwd: string,
  which: WorkingSelection,
): Promise<CollectedDiff> {
  if (which === "staged" || which === "unstaged") return collectWorkingDiff(git, cwd, which);
  const statResult = await gitOutput(git, ["diff", "HEAD", "--stat", "--no-ext-diff"], cwd);
  if (statResult.code !== 0) throw new Error(gitFailure("diff", statResult));
  const diffResult = await gitOutput(git, ["diff", "HEAD", "--no-ext-diff", "--unified=3", "-M"], cwd);
  if (diffResult.code !== 0) throw new Error(gitFailure("diff", diffResult));
  if (!diffResult.stdout.trim()) throw new Error("Working tree matches HEAD. There is no diff to explain.");
  return {
    kind: "head",
    label: "changes against HEAD",
    stat: statResult.stdout.trim(),
    diff: diffResult.stdout,
  };
}

export async function collectRangeDiff(git: GitRunner, cwd: string, range: string): Promise<CollectedDiff> {
  const statResult = await gitOutput(git, ["diff", "--stat", "--no-ext-diff", range], cwd);
  if (statResult.code !== 0) throw new Error(gitFailure("diff", statResult));
  const diffResult = await gitOutput(git, ["diff", "--no-ext-diff", "--unified=3", "-M", range], cwd);
  if (diffResult.code !== 0) throw new Error(gitFailure("diff", diffResult));
  if (!diffResult.stdout.trim()) throw new Error(`git diff ${range} is empty.`);
  return {
    kind: "range",
    label: `range ${range}`,
    stat: statResult.stdout.trim(),
    diff: diffResult.stdout,
    range,
  };
}

export async function assertIndexHasNoStagedDiff(git: GitRunner, cwd: string): Promise<void> {
  const staged = await readSide(git, cwd, "staged");
  if (staged.diff.trim()) {
    throw new Error(
      "Refusing to commit. This message describes unstaged changes only, but the index has staged files. Nothing was committed.",
    );
  }
}

export async function assertDiffUnchanged(git: GitRunner, cwd: string, original: CollectedDiff): Promise<void> {
  if (original.kind === "staged") {
    const again = await readSide(git, cwd, "staged");
    if (again.diff !== original.diff) {
      throw new Error("Staged changes changed while the message was drafted. Nothing was committed.");
    }
    return;
  }
  if (original.kind === "unstaged") {
    await assertIndexHasNoStagedDiff(git, cwd);
    const unstaged = await readSide(git, cwd, "unstaged");
    if (unstaged.diff !== original.diff) {
      throw new Error("Unstaged changes changed while the message was drafted. Nothing was committed.");
    }
  }
}

export async function createCommit(
  git: GitRunner,
  cwd: string,
  message: string,
  stageTracked: boolean,
): Promise<GitResult> {
  if (stageTracked) {
    const added = await gitOutput(git, ["add", "-u"], cwd);
    if (added.code !== 0) throw new Error(gitFailure("add", added));
  }
  const body = message.endsWith("\n") ? message : `${message}\n`;
  const committed = await git(["-c", "color.ui=false", "-c", "core.quotepath=false", "commit", "-F", "-"], {
    cwd,
    input: body,
  });
  if (committed.code !== 0) throw new Error(gitFailure("commit", committed));
  return committed;
}

async function readSide(
  git: GitRunner,
  cwd: string,
  side: "staged" | "unstaged",
): Promise<{ stat: string; diff: string }> {
  const cached = side === "staged" ? ["--cached"] : [];
  const statResult = await gitOutput(git, ["diff", ...cached, "--stat", "--no-ext-diff"], cwd);
  if (statResult.code !== 0) throw new Error(gitFailure("diff", statResult));
  const diffResult = await gitOutput(git, ["diff", ...cached, "--no-ext-diff", "--unified=3", "-M"], cwd);
  if (diffResult.code !== 0) throw new Error(gitFailure("diff", diffResult));
  return { stat: statResult.stdout.trim(), diff: diffResult.stdout };
}
