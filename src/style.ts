export function paint(enabled: boolean, code: string, text: string): string {
  if (!enabled || text.length === 0) return text;
  return `\u001b[${code}m${text}\u001b[0m`;
}

export function dim(enabled: boolean, text: string): string {
  return paint(enabled, "2", text);
}

export function writeNote(stderr: NodeJS.WritableStream, enabled: boolean, text: string): void {
  stderr.write(`${dim(enabled, text)}\n`);
}
