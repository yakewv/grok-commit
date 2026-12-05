import { spawn } from "node:child_process";
import { clip } from "./text.ts";

export interface GitResult {
  code: number;
  stdout: string;
  stderr: string;
}

export interface GitRunOptions {
  cwd: string;
  input?: string;
}

export type GitRunner = (args: readonly string[], options: GitRunOptions) => Promise<GitResult>;

export const GIT_PREFIX = ["-c", "color.ui=false", "-c", "core.quotepath=false"] as const;

export function runGit(args: readonly string[], options: GitRunOptions): Promise<GitResult> {
  return new Promise((resolve, reject) => {
    const child = spawn("git", [...args], {
      cwd: options.cwd,
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
    });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    child.stdout.on("data", (chunk: Buffer) => {
      stdout.push(chunk);
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr.push(chunk);
    });
    child.on("error", (err: NodeJS.ErrnoException) => {
      if (err.code === "ENOENT") {
        reject(new Error("git is not installed or not on PATH."));
        return;
      }
      reject(err);
    });
    child.on("close", (code) => {
      resolve({
        code: code ?? 1,
        stdout: Buffer.concat(stdout).toString("utf8"),
        stderr: Buffer.concat(stderr).toString("utf8"),
      });
    });
    if (options.input !== undefined) child.stdin.write(options.input);
    child.stdin.end();
  });
}

export async function gitOutput(git: GitRunner, args: readonly string[], cwd: string): Promise<GitResult> {
  return git([...GIT_PREFIX, ...args], { cwd });
}

export function gitFailure(command: string, result: GitResult): string {
  const detail = clip(result.stderr || result.stdout);
  return detail ? `git ${command} failed.\n${detail}` : `git ${command} failed with status ${result.code}.`;
}
