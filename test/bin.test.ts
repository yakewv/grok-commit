import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function run(entry: string, args: readonly string[]) {
  return spawnSync(process.execPath, [entry, ...args], {
    cwd: root,
    encoding: "utf8",
  });
}

describe("bin", () => {
  it("serves --help and --version from the TypeScript entry", () => {
    const help = run("src/index.ts", ["--help"]);
    assert.equal(help.status, 0, help.stderr);
    assert.match(help.stdout, /grok-commit review/);
    assert.match(help.stdout, /Chat Completions/);

    const review = run("src/index.ts", ["review", "--help"]);
    assert.equal(review.status, 0, review.stderr);
    assert.match(review.stdout, /--range/);

    const explain = run("src/index.ts", ["explain", "--help"]);
    assert.equal(explain.status, 0, explain.stderr);
    assert.match(explain.stdout, /--diff/);

    const message = run("src/index.ts", ["msg", "--help"]);
    assert.equal(message.status, 0, message.stderr);
    assert.match(message.stdout, /--commit/);

    const version = run("src/index.ts", ["--version"]);
    assert.equal(version.status, 0, version.stderr);
    assert.equal(version.stdout.trim(), "0.1.0");
  });

  it("serves --help from the compiled bin", () => {
    const entry = join(root, "dist", "index.js");
    assert.equal(existsSync(entry), true, "dist/index.js is missing. Run npm run build.");
    const help = run(entry, ["--help"]);
    assert.equal(help.status, 0, help.stderr);
    assert.match(help.stdout, /grok-commit explain/);
    const version = run(entry, ["--version"]);
    assert.equal(version.stdout.trim(), "0.1.0");
  });
});
