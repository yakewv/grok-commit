import { homedir } from "node:os";
import { createInterface } from "node:readline/promises";
import type { FetchLike } from "./client.ts";
import { runGit, type GitRunner } from "./git.ts";

export interface Io {
  stdin: NodeJS.ReadableStream;
  stdout: NodeJS.WritableStream;
  stderr: NodeJS.WritableStream;
  env: NodeJS.ProcessEnv;
  cwd: string;
  homedir: string;
  fetch: FetchLike;
  git: GitRunner;
  confirm: (prompt: string) => Promise<boolean>;
  stdinIsTTY: boolean;
  stdoutIsTTY: boolean;
}

export function createDefaultIo(): Io {
  return {
    stdin: process.stdin,
    stdout: process.stdout,
    stderr: process.stderr,
    env: process.env,
    cwd: process.cwd(),
    homedir: homedir(),
    fetch: (url, init) => fetch(url, init),
    git: runGit,
    confirm: confirmOnTerminal,
    stdinIsTTY: Boolean(process.stdin.isTTY),
    stdoutIsTTY: Boolean(process.stdout.isTTY),
  };
}

async function confirmOnTerminal(prompt: string): Promise<boolean> {
  if (!process.stdin.isTTY) return false;
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = (await rl.question(`${prompt} `)).trim().toLowerCase();
    return answer === "y" || answer === "yes";
  } finally {
    rl.close();
  }
}
