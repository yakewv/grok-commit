import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { boundText, isConventionalSubject, stripCommitMessage } from "../src/text.ts";

describe("commit message cleanup", () => {
  it("strips fences, labels, and wrapping quotes", () => {
    assert.equal(
      stripCommitMessage("```\nfeat(cli): add parser\n\nAccept flags before the command.\n```"),
      "feat(cli): add parser\n\nAccept flags before the command.",
    );
    assert.equal(stripCommitMessage("Commit message:\nfix: handle an empty diff"), "fix: handle an empty diff");
    assert.equal(stripCommitMessage('"chore: ignore dist"'), "chore: ignore dist");
  });

  it("recognizes Conventional Commit subjects", () => {
    assert.equal(isConventionalSubject("feat: add parser"), true);
    assert.equal(isConventionalSubject("feat(cli): add parser"), true);
    assert.equal(isConventionalSubject("feat!: drop node 18"), true);
    assert.equal(isConventionalSubject("fix(api)!: handle 401"), true);
    assert.equal(isConventionalSubject("docs(readme): document install"), true);
    assert.equal(isConventionalSubject("feature: add"), false);
    assert.equal(isConventionalSubject("Feat: add parser"), false);
    assert.equal(isConventionalSubject("feat:"), false);
    assert.equal(isConventionalSubject("updated the parser"), false);
  });

  it("keeps short text and marks long text as truncated", () => {
    assert.deepEqual(boundText("abc", 10), { text: "abc", truncated: false, originalLength: 3 });
    const bounded = boundText("x".repeat(200), 80);
    assert.equal(bounded.truncated, true);
    assert.equal(bounded.originalLength, 200);
    assert.equal(bounded.text.length <= 80, true);
    assert.match(bounded.text, /truncated, original length 200/);
  });
});
