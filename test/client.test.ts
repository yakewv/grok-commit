import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { GrokApiError, chatCompletionsUrl, completeChat } from "../src/client.ts";
import { chunkedResponse, completionBody, jsonResponse, recordingFetch, requestJson } from "./helpers.ts";

const base = {
  apiKey: "xai-secret-key-123456",
  model: "grok-4.7",
  baseUrl: "https://api.x.ai/v1/",
  messages: [
    { role: "system" as const, content: "system" },
    { role: "user" as const, content: "user" },
  ],
  timeoutMs: 5000,
  temperature: 0.2,
};

describe("chatCompletionsUrl", () => {
  it("points at the documented chat completions path", () => {
    assert.equal(chatCompletionsUrl("https://api.x.ai/v1"), "https://api.x.ai/v1/chat/completions");
    assert.equal(chatCompletionsUrl("https://api.x.ai/v1/"), "https://api.x.ai/v1/chat/completions");
    assert.equal(
      chatCompletionsUrl("https://api.x.ai/v1/chat/completions"),
      "https://api.x.ai/v1/chat/completions",
    );
  });
});

describe("completeChat", () => {
  it("posts a non-streaming chat completion and returns message content", async () => {
    const recorded = recordingFetch(() => jsonResponse(completionBody("feat: add parser")));
    const result = await completeChat({ ...base, stream: false, fetch: recorded.fetch });

    assert.equal(recorded.requests[0]?.url, "https://api.x.ai/v1/chat/completions");
    const headers = recorded.requests[0]?.init.headers as Record<string, string>;
    assert.equal(headers.Authorization, "Bearer xai-secret-key-123456");
    assert.equal(headers["Content-Type"], "application/json");
    const body = requestJson(recorded.requests[0]!);
    assert.equal(body.model, "grok-4.7");
    assert.equal(body.stream, false);
    assert.equal(body.temperature, 0.2);
    assert.deepEqual(body.messages, base.messages);
    assert.equal(result.text, "feat: add parser");
    assert.equal(result.finishReason, "stop");
    assert.deepEqual(result.usage, { promptTokens: 12, completionTokens: 6, totalTokens: 18 });
    assert.equal(JSON.stringify(body).includes(base.apiKey), false);
  });

  it("assembles streamed content, ignores reasoning, and stops at [DONE]", async () => {
    const deltas: string[] = [];
    const recorded = recordingFetch(() =>
      chunkedResponse([
        'data: {"id":"c1","object":"chat.completion.chunk","model":"grok-4.7","choices":[{"index":0,"delta":{"reasoning_content":"Think","role":"assistant"}}]}\n\n',
        'data: {"choices":[{"index":0,"delta":{"content":"fe',
        'at: add parser"}}]}\n',
        'data: {"choices":[{"index":0,"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":8,"completion_tokens":4,"total_tokens":12}}\n\n',
        "data: [DONE]\n",
      ]),
    );

    const result = await completeChat({
      ...base,
      stream: true,
      fetch: recorded.fetch,
      onDelta: (delta) => deltas.push(delta),
    });

    assert.equal(requestJson(recorded.requests[0]!).stream, true);
    assert.equal(result.text, "feat: add parser");
    assert.deepEqual(deltas, ["feat: add parser"]);
    assert.equal(result.finishReason, "stop");
    assert.equal(result.model, "grok-4.7");
    assert.deepEqual(result.usage, { promptTokens: 8, completionTokens: 4, totalTokens: 12 });
    assert.equal(result.text.includes("Think"), false);
  });

  it("redacts the API key from error bodies", async () => {
    const recorded = recordingFetch(() =>
      jsonResponse({ error: { message: `rejected ${base.apiKey}`, type: "invalid_request_error" } }, 401),
    );
    await assert.rejects(
      () => completeChat({ ...base, stream: false, fetch: recorded.fetch }),
      (err: unknown) => {
        assert.ok(err instanceof GrokApiError);
        assert.equal(err.status, 401);
        assert.match(err.message, /xAI API error \(401\): rejected \[redacted\]/);
        assert.equal(err.message.includes(base.apiKey), false);
        return true;
      },
    );
  });

  it("turns timeouts and invalid payloads into clear errors", async () => {
    await assert.rejects(
      () =>
        completeChat({
          ...base,
          stream: false,
          fetch: async () => {
            const err = new Error("The operation was aborted due to timeout");
            err.name = "TimeoutError";
            throw err;
          },
        }),
      /timed out after 5s/,
    );

    await assert.rejects(
      () =>
        completeChat({
          ...base,
          stream: false,
          fetch: async () => new Response("nope", { status: 200, headers: { "Content-Type": "application/json" } }),
        }),
      /not valid JSON/,
    );

    await assert.rejects(
      () =>
        completeChat({
          ...base,
          stream: false,
          fetch: async () => jsonResponse(completionBody("   ")),
        }),
      /returned no text/,
    );
  });
});
