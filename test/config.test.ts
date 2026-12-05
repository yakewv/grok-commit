import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { parseArgs } from "../src/args.ts";
import { loadConfigFile, missingKeyMessage, resolveSettings } from "../src/config.ts";
import { DEFAULT_MODEL } from "../src/constants.ts";

describe("config", () => {
  let home = "";

  before(async () => {
    home = await mkdtemp(join(tmpdir(), "grok-commit-config-"));
    await mkdir(join(home, ".config", "grok-commit"), { recursive: true });
    await writeFile(
      join(home, ".config", "grok-commit", "config.json"),
      JSON.stringify({ apiKey: "file-key-12345678", model: "grok-4.6", baseUrl: "https://example.test/v1/" }),
    );
  });

  after(async () => {
    if (home) await rm(home, { recursive: true, force: true });
  });

  it("prefers XAI_API_KEY and GROK_COMMIT_MODEL over the config file", () => {
    const loaded = loadConfigFile({ home, env: {} });
    assert.equal(loaded.path, join(home, ".config", "grok-commit", "config.json"));
    const settings = resolveSettings(parseArgs([]), loaded, { XAI_API_KEY: "env-key-12345678", GROK_COMMIT_MODEL: "grok-4.5" }, false);
    assert.equal(settings.apiKey, "env-key-12345678");
    assert.equal(settings.model, "grok-4.5");
    assert.equal(settings.baseUrl, "https://example.test/v1");
  });

  it("uses the config file when the environment is empty", () => {
    const loaded = loadConfigFile({ home, env: {} });
    const settings = resolveSettings(parseArgs([]), loaded, {}, true);
    assert.equal(settings.apiKey, "file-key-12345678");
    assert.equal(settings.model, "grok-4.6");
    assert.equal(settings.color, true);
  });

  it("lets a CLI model override the file and honors NO_COLOR", () => {
    const loaded = loadConfigFile({ home, env: {} });
    const settings = resolveSettings(parseArgs(["--model", "grok-4.7"]), loaded, { NO_COLOR: "" }, true);
    assert.equal(settings.model, "grok-4.7");
    assert.equal(settings.color, false);
    assert.equal(DEFAULT_MODEL, "grok-4.7");
  });

  it("falls back to ~/.grok-commit.json and reports bad files", async () => {
    const bare = await mkdtemp(join(tmpdir(), "grok-commit-home-"));
    try {
      await writeFile(join(bare, ".grok-commit.json"), JSON.stringify({ apiKey: "home-key-12345678" }));
      const loaded = loadConfigFile({ home: bare, env: {} });
      assert.equal(loaded.path, join(bare, ".grok-commit.json"));
      const settings = resolveSettings(parseArgs([]), loaded, { GROK_COMMIT_BASE_URL: "https://api.x.ai/v1" }, false);
      assert.equal(settings.apiKey, "home-key-12345678");
      assert.equal(settings.model, DEFAULT_MODEL);
      assert.equal(settings.baseUrl, "https://api.x.ai/v1");
    } finally {
      await rm(bare, { recursive: true, force: true });
    }

    const broken = await mkdtemp(join(tmpdir(), "grok-commit-bad-"));
    try {
      const path = join(broken, "bad.json");
      await writeFile(path, "{");
      assert.throws(() => loadConfigFile({ home: broken, env: {}, explicitPath: path }), /not valid JSON/);
      assert.throws(() => loadConfigFile({ home: broken, env: { GROK_COMMIT_CONFIG: join(broken, "missing.json") } }), /not found/);
    } finally {
      await rm(broken, { recursive: true, force: true });
    }
  });

  it("explains how to set a key without echoing a secret", () => {
    const loaded = loadConfigFile({ home: join(home, "empty"), env: {} });
    assert.throws(() => resolveSettings(parseArgs([]), loaded, {}, false), /Missing xAI API key/);
    const message = missingKeyMessage();
    assert.match(message, /XAI_API_KEY/);
    assert.match(message, /\.grok-commit\.json/);
    assert.equal(message.includes("file-key"), false);
  });
});
