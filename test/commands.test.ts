import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { describe, it } from "node:test";
import { main } from "../src/main.ts";
import {
  captureIo,
  completionBody,
  jsonResponse,
  okGit,
  recordingFetch,
  requestJson,
  scriptedGit,
  type RecordedRequest,
} from "./helpers.ts";

const STAGED_DIFF = [
  "diff --git a/src/a.ts b/src/a.ts",
  "--- a/src/a.ts",
  "+++ b/src/a.ts",
  "@@ -1 +1,2 @@",
  " export const ready = false;",
  "+export const ready = true;",
  "",
].join("\n");

const FENCED = "```\nfeat(cli): add parser\n\nAccept global flags before the command.\n```";
const CLEAN = "feat(cli): add parser\n\nAccept global flags before the command.\n";

function sse(content: string): Response {
  const frame = JSON.stringify({
    model: "grok-4.7",
    choices: [{ index: 0, delta: { content }, finish_reason: "stop" }],
    usage: { prompt_tokens: 20, completion_tokens: 12, total_tokens: 32 },
  });
  return new Response(`data: ${frame}\n\ndata: [DONE]\n`, {
    status: 200,
    headers: { "Content-Type": "text/event-stream" },
  });
}

function repoGit(staged = STAGED_DIFF, unstaged = "") {
  return scriptedGit((args) => {
    if (args.includes("--is-inside-work-tree")) return okGit("true\n");
    if (args.includes("--abbrev-ref")) return okGit("main\n");
    if (args.includes("log")) return okGit("chore: init\n");
    if (args.includes("diff") && args.includes("--stat")) {
      if (args.some((arg) => arg.includes("..."))) return okGit(" src/a.ts | 2 +-\n");
      if (args.includes("HEAD")) return okGit(" src/a.ts | 2 +-\n");
      if (args.includes("--cached")) return okGit(staged.trim() ? " src/a.ts | 2 +-\n" : "");
      return okGit(unstaged.trim() ? " src/a.ts | 2 +-\n" : "");
    }
    if (args.includes("diff") && args.includes("--cached")) return okGit(staged);
    if (args.includes("diff") && args.includes("HEAD")) return okGit(staged || unstaged);
    if (args.some((arg) => arg.includes("..."))) return okGit(staged);
    if (args.includes("diff")) return okGit(unstaged);
    if (args.includes("add")) return okGit("");
    if (args.includes("commit")) return okGit("[main abc1234] feat(cli): add parser\n");
    return { code: 1, stdout: "", stderr: `unexpected git ${args.join(" ")}` };
  });
}

function userContent(request: RecordedRequest | undefined): string {
  assert.ok(request);
  const body = requestJson(request);
  const messages = body.messages as { role: string; content: string }[];
  assert.equal(messages[0]?.role, "system");
  assert.equal(messages[1]?.role, "user");
  return messages[1]?.content ?? "";
}

describe("commands", () => {
  it("prints only the cleaned commit message", async () => {
    const git = repoGit();
    const recorded = recordingFetch(() => sse(FENCED));
    const io = captureIo({
      env: { XAI_API_KEY: "test-key-12345678" },
      fetch: recorded.fetch,
      git: git.git,
    });

    const code = await main(["--print"], io);

    assert.equal(code, 0);
    assert.equal(io.output(), CLEAN);
    assert.equal(io.error().includes("Drafting"), false);
    const body = requestJson(recorded.requests[0]!);
    assert.equal(body.model, "grok-4.7");
    assert.equal(body.stream, true);
    assert.equal(body.temperature, 0.2);
    assert.match(userContent(recorded.requests[0]), /export const ready = true/);
    assert.equal(git.calls.some((call) => call.args.includes("commit")), false);
  });

  it("commits staged changes after confirmation and refuses when declined", async () => {
    const git = repoGit();
    const recorded = recordingFetch(() => sse(FENCED));
    const io = captureIo({
      env: { XAI_API_KEY: "test-key-12345678" },
      fetch: recorded.fetch,
      git: git.git,
      stdinIsTTY: true,
      confirm: async () => true,
    });

    assert.equal(await main(["--commit"], io), 0);
    const commit = git.calls.find((call) => call.args.includes("commit"));
    assert.ok(commit?.input?.startsWith("feat(cli): add parser\n"));
    assert.equal(git.calls.some((call) => call.args.includes("add")), false);
    assert.match(io.error(), /\[main abc1234\]/);

    const declinedGit = repoGit();
    const declined = captureIo({
      env: { XAI_API_KEY: "test-key-12345678" },
      fetch: recordingFetch(() => sse(FENCED)).fetch,
      git: declinedGit.git,
      stdinIsTTY: true,
      confirm: async () => false,
    });
    assert.equal(await main(["msg", "--commit"], declined), 0);
    assert.match(declined.error(), /Not committed/);
    assert.equal(declinedGit.calls.some((call) => call.args.includes("commit")), false);
  });

  it("stages tracked files when the message came from an unstaged diff", async () => {
    const git = repoGit("", STAGED_DIFF);
    const io = captureIo({
      env: { XAI_API_KEY: "test-key-12345678" },
      fetch: recordingFetch(() => sse(FENCED)).fetch,
      git: git.git,
    });

    assert.equal(await main(["--commit", "--yes"], io), 0);
    assert.equal(
      git.calls.some((call) => call.args.includes("add") && call.args.includes("-u")),
      true,
    );
    assert.match(io.error(), /git add -u/);
    assert.equal(io.output(), CLEAN);
  });

  it("does not call the API when there is nothing to commit or no git repo", async () => {
    const empty = repoGit("", "");
    const emptyIo = captureIo({
      env: { XAI_API_KEY: "test-key-12345678" },
      fetch: async () => {
        throw new Error("fetch should not run");
      },
      git: empty.git,
    });
    assert.equal(await main([], emptyIo), 2);
    assert.match(emptyIo.error(), /No staged or unstaged/);

    const outside = scriptedGit(() => ({ code: 128, stdout: "", stderr: "fatal: not a git repository" }));
    const outsideIo = captureIo({
      env: { XAI_API_KEY: "test-key-12345678" },
      fetch: async () => {
        throw new Error("fetch should not run");
      },
      git: outside.git,
    });
    assert.equal(await main(["review"], outsideIo), 2);
    assert.match(outsideIo.error(), /Not a git repository/);
  });

  it("reviews a commit range and explains a file, stdin, or a non-streaming reply", async () => {
    const reviewGit = repoGit();
    const reviewIo = captureIo({
      env: { XAI_API_KEY: "test-key-12345678" },
      fetch: recordingFetch(() => sse("SUMMARY\nAdds a flag.\n\nFINDINGS\n- [none] — No issues found.\n")).fetch,
      git: reviewGit.git,
    });
    assert.equal(await main(["review", "main...HEAD"], reviewIo), 0);
    assert.equal(
      reviewGit.calls.some((call) => call.args.includes("main...HEAD")),
      true,
    );
    assert.match(reviewIo.output(), /No issues found/);
    assert.match(reviewIo.error(), /Reviewing range main\.\.\.HEAD/);

    const dir = await mkdtemp(join(tmpdir(), "grok-commit-explain-"));
    try {
      await writeFile(join(dir, "app.ts"), "export const port = 43123;\n");
      await writeFile(join(dir, "blob.bin"), Buffer.from([0, 1, 2, 3]));
      const recorded = recordingFetch(() => sse("It exports the number 43123."));
      const explainIo = captureIo({
        cwd: dir,
        env: { XAI_API_KEY: "test-key-12345678" },
        fetch: recorded.fetch,
        git: async () => {
          throw new Error("git should not run");
        },
      });
      assert.equal(await main(["explain", "app.ts", "-q", "what is exported?"], explainIo), 0);
      assert.match(explainIo.output(), /43123/);
      assert.match(userContent(recorded.requests[0]), /export const port = 43123/);
      assert.match(userContent(recorded.requests[0]), /what is exported\?/);

      const missing = captureIo({
        cwd: dir,
        env: { XAI_API_KEY: "test-key-12345678" },
        fetch: async () => {
          throw new Error("fetch should not run");
        },
      });
      assert.equal(await main(["explain", "missing.ts"], missing), 2);
      assert.match(missing.error(), /File not found/);

      const binary = captureIo({
        cwd: dir,
        env: { XAI_API_KEY: "test-key-12345678" },
        fetch: async () => {
          throw new Error("fetch should not run");
        },
      });
      assert.equal(await main(["explain", "blob.bin"], binary), 2);
      assert.match(binary.error(), /binary file/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }

    const stdinIo = captureIo({
      env: { XAI_API_KEY: "test-key-12345678" },
      stdin: Readable.from(["panic: nil pointer\n"]),
      stdinIsTTY: false,
      fetch: recordingFetch(() => sse("The process hit a nil pointer.")).fetch,
    });
    assert.equal(await main(["explain"], stdinIo), 0);
    assert.match(stdinIo.output(), /nil pointer/);

    const quiet = repoGit();
    const quietFetch = recordingFetch(() => jsonResponse(completionBody("docs: note the default model")));
    const quietIo = captureIo({
      env: { XAI_API_KEY: "test-key-12345678" },
      fetch: quietFetch.fetch,
      git: quiet.git,
    });
    assert.equal(await main(["--no-stream", "--print", "--verbose"], quietIo), 0);
    assert.equal(requestJson(quietFetch.requests[0]!).stream, false);
    assert.equal(quietIo.output(), "docs: note the default model\n");
    assert.match(quietIo.error(), /tokens: prompt 12, completion 6, total 18/);
  });

  it("refuses a non-interactive commit prompt and a mixed index", async () => {
    const git = repoGit();
    const piped = captureIo({
      env: { XAI_API_KEY: "test-key-12345678" },
      fetch: async () => {
        throw new Error("fetch should not run");
      },
      git: git.git,
      stdinIsTTY: false,
    });
    assert.equal(await main(["--commit"], piped), 1);
    assert.match(piped.error(), /not a terminal/);
    assert.equal(git.calls.some((call) => call.args.includes("commit")), false);

    const mixed = repoGit(STAGED_DIFF, STAGED_DIFF);
    let called = false;
    const mixedIo = captureIo({
      env: { XAI_API_KEY: "test-key-12345678" },
      fetch: async () => {
        called = true;
        throw new Error("fetch should not run");
      },
      git: mixed.git,
    });
    assert.equal(await main(["--unstaged", "--commit", "--yes"], mixedIo), 2);
    assert.equal(called, false);
    assert.match(mixedIo.error(), /index has staged files/);
  });

  it("fails before any network call when the API key is missing", async () => {
    let called = false;
    const io = captureIo({
      env: {},
      homedir: join(tmpdir(), "grok-commit-no-home"),
      fetch: async () => {
        called = true;
        throw new Error("fetch should not run");
      },
      git: repoGit().git,
    });
    assert.equal(await main(["--print"], io), 2);
    assert.equal(called, false);
    assert.match(io.error(), /XAI_API_KEY/);
  });

  it("shows help and version without calling git or the API", async () => {
    let called = false;
    const io = captureIo({
      fetch: async () => {
        called = true;
        throw new Error("no fetch");
      },
      git: async () => {
        called = true;
        return okGit("");
      },
    });
    assert.equal(await main(["--help"], io), 0);
    assert.equal(called, false);
    assert.match(io.output(), /grok-commit review/);
    assert.match(io.output(), /grok-commit explain/);

    const review = captureIo();
    assert.equal(await main(["review", "--help"], review), 0);
    assert.match(review.output(), /--range/);
    const explain = captureIo();
    assert.equal(await main(["explain", "--help"], explain), 0);
    assert.match(explain.output(), /--diff/);
    const message = captureIo();
    assert.equal(await main(["msg", "--help"], message), 0);
    assert.match(message.output(), /--commit/);

    const version = captureIo();
    assert.equal(await main(["--version"], version), 0);
    assert.equal(version.output().trim(), "0.1.0");

    const bad = captureIo();
    assert.equal(await main(["nope"], bad), 1);
    assert.match(bad.error(), /Unknown command "nope"/);
  });
});
