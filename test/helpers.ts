import { Readable, Writable } from "node:stream";
import type { FetchLike } from "../src/client.ts";
import type { GitResult, GitRunner } from "../src/git.ts";
import type { Io } from "../src/io.ts";

export function memoryStream(): { stream: Writable; text: () => string } {
  let buf = "";
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      buf += typeof chunk === "string" ? chunk : chunk.toString();
      callback();
    },
  });
  return { stream, text: () => buf };
}

export function captureIo(overrides: Partial<Io> = {}): Io & { output: () => string; error: () => string } {
  const stdout = memoryStream();
  const stderr = memoryStream();
  return {
    stdin: Readable.from([]),
    stdout: stdout.stream,
    stderr: stderr.stream,
    env: {},
    cwd: "/repo",
    homedir: "/home/tester",
    fetch: async () => {
      throw new Error("fetch was not mocked");
    },
    git: async () => {
      throw new Error("git was not mocked");
    },
    confirm: async () => {
      throw new Error("confirm was not mocked");
    },
    stdinIsTTY: true,
    stdoutIsTTY: false,
    ...overrides,
    output: stdout.text,
    error: stderr.text,
  };
}

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export function chunkedResponse(chunks: readonly string[], status = 200): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  return new Response(stream, {
    status,
    headers: { "Content-Type": "text/event-stream" },
  });
}

export function completionBody(content: string): unknown {
  return {
    id: "chatcmpl-test",
    object: "chat.completion",
    model: "grok-4.7",
    choices: [
      {
        index: 0,
        message: { role: "assistant", content, refusal: null },
        finish_reason: "stop",
      },
    ],
    usage: { prompt_tokens: 12, completion_tokens: 6, total_tokens: 18 },
  };
}

export interface RecordedRequest {
  url: string;
  init: RequestInit;
}

export function recordingFetch(handler: (request: RecordedRequest) => Response | Promise<Response>): {
  fetch: FetchLike;
  requests: RecordedRequest[];
} {
  const requests: RecordedRequest[] = [];
  const fetch: FetchLike = async (url, init) => {
    const request = { url, init };
    requests.push(request);
    return handler(request);
  };
  return { fetch, requests };
}

export function requestJson(request: RecordedRequest): Record<string, unknown> {
  if (typeof request.init.body !== "string") throw new Error("expected a string request body");
  return JSON.parse(request.init.body) as Record<string, unknown>;
}

export function okGit(stdout: string): GitResult {
  return { code: 0, stdout, stderr: "" };
}

export function scriptedGit(
  handler: (args: readonly string[], input: string | undefined) => GitResult,
): { git: GitRunner; calls: { args: readonly string[]; input?: string }[] } {
  const calls: { args: readonly string[]; input?: string }[] = [];
  const git: GitRunner = async (args, options) => {
    const call: { args: readonly string[]; input?: string } = { args };
    if (options.input !== undefined) call.input = options.input;
    calls.push(call);
    return handler(args, options.input);
  };
  return { git, calls };
}
