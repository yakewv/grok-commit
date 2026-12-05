import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { UsageError, parseArgs } from "../src/args.ts";

describe("parseArgs", () => {
  it("defaults to a streaming commit-message command", () => {
    const args = parseArgs([]);
    assert.equal(args.command, "msg");
    assert.equal(args.commandExplicit, false);
    assert.equal(args.stream, true);
    assert.equal(args.commit, false);
    assert.equal(args.print, false);
    assert.equal(args.help, false);
  });

  it("accepts msg and the message alias", () => {
    assert.equal(parseArgs(["msg"]).command, "msg");
    assert.equal(parseArgs(["msg"]).commandExplicit, true);
    assert.equal(parseArgs(["message"]).command, "msg");
  });

  it("parses commit flags in either position", () => {
    const args = parseArgs(["--print", "msg", "--commit", "--yes", "--staged"]);
    assert.equal(args.command, "msg");
    assert.equal(args.print, true);
    assert.equal(args.commit, true);
    assert.equal(args.yes, true);
    assert.equal(args.staged, true);
  });

  it("parses review ranges from a positional or --range", () => {
    assert.equal(parseArgs(["review", "main...HEAD"]).range, "main...HEAD");
    assert.equal(parseArgs(["review", "--range", "HEAD~3..HEAD"]).range, "HEAD~3..HEAD");
    assert.equal(parseArgs(["review", "--range=origin/main..HEAD"]).range, "origin/main..HEAD");
    const flagged = parseArgs(["--model", "grok-4.6", "review", "--unstaged"]);
    assert.equal(flagged.command, "review");
    assert.equal(flagged.model, "grok-4.6");
    assert.equal(flagged.unstaged, true);
  });

  it("parses explain targets and questions", () => {
    const file = parseArgs(["explain", "src/app.ts"]);
    assert.equal(file.command, "explain");
    assert.equal(file.file, "src/app.ts");

    const diff = parseArgs(["explain", "--diff", "--staged", "-q", "what changed?"]);
    assert.equal(diff.diff, true);
    assert.equal(diff.staged, true);
    assert.equal(diff.question, "what changed?");

    const equals = parseArgs(["explain", "--question=why did this fail", "--range", "HEAD~2..HEAD"]);
    assert.equal(equals.question, "why did this fail");
    assert.equal(equals.range, "HEAD~2..HEAD");

    assert.equal(parseArgs(["explain", "--", "-odd-name.ts"]).file, "-odd-name.ts");
    assert.equal(parseArgs(["explain", "-"]).file, "-");
  });

  it("parses global options", () => {
    const args = parseArgs([
      "--no-stream",
      "--no-color",
      "--verbose",
      "--timeout",
      "60",
      "--max-diff",
      "2000",
      "--config",
      "/tmp/grok.json",
      "--model=grok-4.7",
    ]);
    assert.equal(args.stream, false);
    assert.equal(args.noColor, true);
    assert.equal(args.verbose, true);
    assert.equal(args.timeoutSec, 60);
    assert.equal(args.maxDiff, 2000);
    assert.equal(args.configPath, "/tmp/grok.json");
    assert.equal(args.model, "grok-4.7");
  });

  it("selects help subjects", () => {
    assert.deepEqual(
      { help: parseArgs(["--help"]).help, subject: parseArgs(["--help"]).helpSubject },
      { help: true, subject: "root" },
    );
    assert.equal(parseArgs(["msg", "--help"]).helpSubject, "msg");
    assert.equal(parseArgs(["review", "-h"]).helpSubject, "review");
    assert.equal(parseArgs(["help", "explain"]).helpSubject, "explain");
    assert.equal(parseArgs(["help", "message"]).helpSubject, "msg");
    assert.equal(parseArgs(["--version"]).version, true);
  });

  it("rejects unknown commands, unknown flags, and illegal combinations", () => {
    const rejects = (argv: string[], pattern: RegExp): void => {
      assert.throws(() => parseArgs(argv), pattern);
    };
    rejects(["reviw"], /Unknown command "reviw"/);
    rejects(["--bogus"], /Unknown option "--bogus"/);
    rejects(["review", "--commit"], /not review/);
    rejects(["--yes"], /--yes only applies with --commit/);
    rejects(["--print", "--commit"], /--print does not prompt/);
    rejects(["--staged", "--unstaged"], /only one of --staged or --unstaged/);
    rejects(["explain", "a.ts", "--diff"], /file or --diff/);
    rejects(["review", "a..b", "--range", "c..d"], /Pass the range once/);
    rejects(["--timeout", "0"], /positive integer/);
    rejects(["--timeout", "99999"], /3600/);
    rejects(["--max-diff", "10"], /between 1000 and 500000/);
    rejects(["explain", "--staged"], /apply to explain --diff/);
    rejects(["--model"], /--model requires a value/);
    rejects(["review", "--range=-evil"], /must not start/);
    rejects(["msg", "extra"], /Unexpected argument "extra"/);
  });

  it("throws UsageError for usage mistakes", () => {
    assert.throws(() => parseArgs(["--help=true"]), UsageError);
  });
});
