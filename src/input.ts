import { readFileSync, statSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { Readable } from "node:stream";
import { MAX_SOURCE_BYTES } from "./constants.ts";

export function readSourceFile(cwd: string, file: string): string {
  const full = isAbsolute(file) ? file : resolve(cwd, file);
  let info;
  try {
    info = statSync(full);
  } catch {
    throw new Error(`File not found: ${file}`);
  }
  if (!info.isFile()) throw new Error(`${file} is not a file.`);
  if (info.size > MAX_SOURCE_BYTES) {
    throw new Error(`${file} is ${info.size} bytes. grok-commit reads source files up to ${MAX_SOURCE_BYTES} bytes.`);
  }
  const buffer = readFileSync(full);
  if (buffer.includes(0)) throw new Error(`Refusing to send binary file ${file}.`);
  return buffer.toString("utf8");
}

export async function readStdin(stdin: NodeJS.ReadableStream, maxChars: number): Promise<string> {
  if (!(stdin instanceof Readable)) throw new Error("stdin cannot be read.");
  const chunks: Buffer[] = [];
  let total = 0;
  const limit = Math.max(maxChars, 1) * 4 + 1;
  for await (const chunk of stdin) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
    if (buffer.includes(0)) throw new Error("Refusing to send binary stdin.");
    chunks.push(buffer);
    total += buffer.length;
    if (total > limit) break;
  }
  return Buffer.concat(chunks).subarray(0, limit).toString("utf8");
}
