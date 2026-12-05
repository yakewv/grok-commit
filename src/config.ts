import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { ParsedArgs } from "./args.ts";
import { DEFAULT_BASE_URL, DEFAULT_MAX_DIFF, DEFAULT_MODEL, DEFAULT_TIMEOUT_SEC } from "./constants.ts";

export interface FileConfig {
  apiKey?: string;
  model?: string;
  baseUrl?: string;
}

export interface LoadedConfig {
  file: FileConfig;
  path: string | null;
}

export interface Settings {
  apiKey: string;
  model: string;
  baseUrl: string;
  stream: boolean;
  timeoutMs: number;
  maxDiff: number;
  verbose: boolean;
  color: boolean;
}

export function configCandidates(home: string): string[] {
  return [join(home, ".config", "grok-commit", "config.json"), join(home, ".grok-commit.json")];
}

export function loadConfigFile(options: {
  home: string;
  env: NodeJS.ProcessEnv;
  explicitPath?: string;
}): LoadedConfig {
  const explicit = options.explicitPath ?? blank(options.env.GROK_COMMIT_CONFIG);
  if (explicit) {
    if (!existsSync(explicit)) throw new Error(`Config file not found: ${explicit}`);
    return { file: readJsonConfig(explicit), path: explicit };
  }
  for (const candidate of configCandidates(options.home)) {
    if (existsSync(candidate)) return { file: readJsonConfig(candidate), path: candidate };
  }
  return { file: {}, path: null };
}

export function resolveSettings(
  args: ParsedArgs,
  loaded: LoadedConfig,
  env: NodeJS.ProcessEnv,
  stdoutIsTTY: boolean,
): Settings {
  const apiKey = blank(env.XAI_API_KEY) ?? loaded.file.apiKey;
  if (!apiKey) throw new Error(missingKeyMessage());

  const model = args.model ?? blank(env.GROK_COMMIT_MODEL) ?? loaded.file.model ?? DEFAULT_MODEL;
  if (!/^\S+$/.test(model)) throw new Error(`Invalid model id "${model}".`);

  const baseUrl = normalizeBaseUrl(blank(env.GROK_COMMIT_BASE_URL) ?? loaded.file.baseUrl ?? DEFAULT_BASE_URL);
  return {
    apiKey,
    model,
    baseUrl,
    stream: args.stream,
    timeoutMs: (args.timeoutSec ?? DEFAULT_TIMEOUT_SEC) * 1000,
    maxDiff: args.maxDiff ?? DEFAULT_MAX_DIFF,
    verbose: args.verbose,
    color: colorEnabled(args, env, stdoutIsTTY),
  };
}

export function missingKeyMessage(): string {
  return [
    "Missing xAI API key.",
    "",
    "Set XAI_API_KEY in the environment, or add apiKey to one of:",
    "  ~/.config/grok-commit/config.json",
    "  ~/.grok-commit.json",
    "",
    '{ "apiKey": "your_api_key", "model": "grok-4.7" }',
    "",
    "Create a key in the xAI console: https://console.x.ai",
  ].join("\n");
}

function readJsonConfig(path: string): FileConfig {
  let raw: string;
  try {
    raw = readFileSync(path, "utf8");
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(`Could not read config file ${path}: ${detail}`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    throw new Error(`Config file ${path} is not valid JSON.`);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`Config file ${path} must be a JSON object.`);
  }
  const record = parsed as Record<string, unknown>;
  const file: FileConfig = {};
  if ("apiKey" in record) file.apiKey = requiredString(path, "apiKey", record.apiKey);
  if ("model" in record) file.model = requiredString(path, "model", record.model);
  if ("baseUrl" in record) file.baseUrl = requiredString(path, "baseUrl", record.baseUrl);
  return file;
}

function requiredString(path: string, key: string, value: unknown): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`Config file ${path} has an invalid "${key}".`);
  }
  return value.trim();
}

function blank(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function normalizeBaseUrl(value: string): string {
  const trimmed = value.replace(/\/+$/, "");
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error(`Invalid API base URL "${value}".`);
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("API base URL must start with http:// or https://.");
  }
  return trimmed;
}

function colorEnabled(args: ParsedArgs, env: NodeJS.ProcessEnv, stdoutIsTTY: boolean): boolean {
  if (args.forceColor) return true;
  if (args.noColor) return false;
  if (Object.prototype.hasOwnProperty.call(env, "NO_COLOR")) return false;
  return stdoutIsTTY;
}
