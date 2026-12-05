import { UsageError, parseArgs, type ParsedArgs } from "./args.ts";
import { runExplain } from "./commands/explain.ts";
import { runMessage } from "./commands/message.ts";
import { runReview } from "./commands/review.ts";
import { loadConfigFile, resolveSettings } from "./config.ts";
import { packageVersion } from "./constants.ts";
import { helpText } from "./help.ts";
import type { Io } from "./io.ts";

export async function main(argv: readonly string[], io: Io): Promise<number> {
  let parsed: ParsedArgs;
  try {
    parsed = parseArgs(argv);
  } catch (err) {
    return fail(io, err);
  }

  if (parsed.help) {
    io.stdout.write(helpText(parsed.helpSubject));
    return 0;
  }
  if (parsed.version) {
    io.stdout.write(`${packageVersion()}\n`);
    return 0;
  }

  try {
    const loaded = loadConfigFile({
      home: io.homedir,
      env: io.env,
      ...(parsed.configPath ? { explicitPath: parsed.configPath } : {}),
    });
    const settings = resolveSettings(parsed, loaded, io.env, io.stdoutIsTTY);
    if (parsed.command === "msg") await runMessage(parsed, settings, io);
    else if (parsed.command === "review") await runReview(parsed, settings, io);
    else await runExplain(parsed, settings, io);
    return 0;
  } catch (err) {
    return fail(io, err);
  }
}

function fail(io: Io, err: unknown): number {
  const message = err instanceof Error ? err.message : String(err);
  io.stderr.write(message.endsWith("\n") ? message : `${message}\n`);
  return err instanceof UsageError ? 1 : 2;
}
