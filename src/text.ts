const CONVENTIONAL_SUBJECT =
  /^(build|chore|ci|docs|feat|fix|perf|refactor|revert|style|test)(\([A-Za-z0-9_.\-/]+\))?(!)?: [^ ].*/;

export function isConventionalSubject(message: string): boolean {
  const subject = message.split("\n", 1)[0] ?? "";
  return CONVENTIONAL_SUBJECT.test(subject);
}

export function stripCommitMessage(raw: string): string {
  let text = raw.replace(/\r\n/g, "\n").trim();
  const fenced = text.match(/^```[^\n]*\n([\s\S]*?)\n```$/);
  const inner = fenced?.[1];
  if (inner) text = inner.trim();
  text = text.replace(/^(here(?:'s| is) (?:a |the )?(?:suggested )?commit message:?\s*)/i, "");
  text = text.replace(/^(commit message:?\s*)/i, "");
  const quoted =
    (text.startsWith('"') && text.endsWith('"') && text.length >= 2) ||
    (text.startsWith("'") && text.endsWith("'") && text.length >= 2);
  if (quoted && !text.slice(1, -1).includes("\n")) {
    text = text.slice(1, -1).trim();
  }
  return text.replace(/\n{3,}/g, "\n\n").trim();
}

export function boundText(
  text: string,
  maxChars: number,
): { text: string; truncated: boolean; originalLength: number } {
  if (text.length <= maxChars) {
    return { text, truncated: false, originalLength: text.length };
  }
  const note = `\n\n... [truncated, original length ${text.length} characters] ...\n\n`;
  const budget = Math.max(0, maxChars - note.length);
  const head = Math.floor(budget * 0.75);
  const tail = budget - head;
  return {
    text: `${text.slice(0, head)}${note}${text.slice(text.length - tail)}`,
    truncated: true,
    originalLength: text.length,
  };
}

export function ensureTrailingNewline(text: string): string {
  return text.endsWith("\n") ? text : `${text}\n`;
}

export function clip(text: string, max = 4000): string {
  const trimmed = text.trim();
  if (trimmed.length <= max) return trimmed;
  return `${trimmed.slice(0, max)}\n…`;
}

export function redactSecrets(text: string, secrets: readonly string[]): string {
  let out = text;
  for (const secret of secrets) {
    if (secret.length < 8) continue;
    out = out.split(secret).join("[redacted]");
  }
  return out;
}
