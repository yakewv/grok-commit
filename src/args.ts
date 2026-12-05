import { MAX_MAX_DIFF, MAX_TIMEOUT_SEC, MIN_MAX_DIFF } from "./constants.ts";

export class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UsageError";
  }
}

export type CommandName = "msg" | "review" | "explain";
export type HelpSubject = "root" | CommandName;

export interface ParsedArgs {
  command: CommandName;
  commandExplicit: boolean;
  help: boolean;
  helpSubject: HelpSubject;
  version: boolean;
  model?: string;
  stream: boolean;
  noColor: boolean;
  forceColor: boolean;
  timeoutSec?: number;
  configPath?: string;
  maxDiff?: number;
  verbose: boolean;
  commit: boolean;
  yes: boolean;
  print: boolean;
  staged: boolean;
  unstaged: boolean;
  diff: boolean;
  range?: string;
  question?: string;
  file?: string;
  positionals: string[];
}

const COMMANDS = new Set(["msg", "message", "review", "explain", "help"]);

export function parseArgs(argv: readonly string[]): ParsedArgs {
  const args = blankArgs();
  const positionals: string[] = [];
  let command: string | undefined;
  let optionsEnded = false;

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === undefined) break;
    if (optionsEnded) {
      positionals.push(token);
      continue;
    }
    if (token === "--") {
      optionsEnded = true;
      continue;
    }
    if (token.startsWith("-") && token !== "-") {
      i = applyFlag(token, argv, i, args);
      continue;
    }
    if (!command && COMMANDS.has(token)) {
      command = token;
      continue;
    }
    positionals.push(token);
  }

  if (command === "help") {
    args.help = true;
    args.commandExplicit = true;
    args.helpSubject = helpSubjectFrom(positionals);
    return args;
  }

  if (command === "message") command = "msg";
  if (command) {
    args.command = command as CommandName;
    args.commandExplicit = true;
  }

  if (args.help) {
    if (!args.commandExplicit) {
      args.helpSubject = helpSubjectFrom(positionals);
    } else if (positionals.length > 0) {
      throw new UsageError("No arguments expected with --help.");
    } else {
      args.helpSubject = args.command;
    }
    return args;
  }

  if (args.version) return args;

  args.positionals = positionals;
  validate(args);
  return args;
}

function blankArgs(): ParsedArgs {
  return {
    command: "msg",
    commandExplicit: false,
    help: false,
    helpSubject: "root",
    version: false,
    stream: true,
    noColor: false,
    forceColor: false,
    verbose: false,
    commit: false,
    yes: false,
    print: false,
    staged: false,
    unstaged: false,
    diff: false,
    positionals: [],
  };
}

function helpSubjectFrom(positionals: readonly string[]): HelpSubject {
  if (positionals.length > 1) {
    throw new UsageError("help accepts at most one command name.");
  }
  const subject = positionals[0];
  if (!subject) return "root";
  if (subject === "msg" || subject === "message") return "msg";
  if (subject === "review" || subject === "explain") return subject;
  throw new UsageError(`Unknown command "${subject}".\nRun grok-commit --help for the command list.`);
}

function applyFlag(token: string, argv: readonly string[], index: number, args: ParsedArgs): number {
  const eq = token.indexOf("=");
  const name = eq === -1 ? token : token.slice(0, eq);
  const inline = eq === -1 ? undefined : token.slice(eq + 1);

  const booleanFlag = (apply: () => void): number => {
    if (inline !== undefined) throw new UsageError(`${name} does not take a value.`);
    apply();
    return index;
  };

  switch (name) {
    case "-h":
    case "--help":
      return booleanFlag(() => {
        args.help = true;
      });
    case "-v":
    case "--version":
      return booleanFlag(() => {
        args.version = true;
      });
    case "--no-stream":
      return booleanFlag(() => {
        args.stream = false;
      });
    case "--no-color":
      return booleanFlag(() => {
        args.noColor = true;
        args.forceColor = false;
      });
    case "--color":
      return booleanFlag(() => {
        args.forceColor = true;
        args.noColor = false;
      });
    case "--verbose":
      return booleanFlag(() => {
        args.verbose = true;
      });
    case "-c":
    case "--commit":
      return booleanFlag(() => {
        args.commit = true;
      });
    case "-y":
    case "--yes":
      return booleanFlag(() => {
        args.yes = true;
      });
    case "-p":
    case "--print":
      return booleanFlag(() => {
        args.print = true;
      });
    case "--staged":
      return booleanFlag(() => {
        args.staged = true;
      });
    case "--unstaged":
      return booleanFlag(() => {
        args.unstaged = true;
      });
    case "--diff":
      return booleanFlag(() => {
        args.diff = true;
      });
    case "--model": {
      const taken = takeValue(name, inline, argv, index);
      if (!/^\S+$/.test(taken.value)) throw new UsageError("--model expects a model id, for example grok-4.7.");
      args.model = taken.value;
      return taken.index;
    }
    case "--timeout": {
      const taken = takeValue(name, inline, argv, index);
      const seconds = positiveInt("--timeout", taken.value);
      if (seconds > MAX_TIMEOUT_SEC) {
        throw new UsageError(`--timeout must be between 1 and ${MAX_TIMEOUT_SEC} seconds.`);
      }
      args.timeoutSec = seconds;
      return taken.index;
    }
    case "--max-diff": {
      const taken = takeValue(name, inline, argv, index);
      const chars = positiveInt("--max-diff", taken.value);
      if (chars < MIN_MAX_DIFF || chars > MAX_MAX_DIFF) {
        throw new UsageError(`--max-diff must be between ${MIN_MAX_DIFF} and ${MAX_MAX_DIFF} characters.`);
      }
      args.maxDiff = chars;
      return taken.index;
    }
    case "--config": {
      const taken = takeValue(name, inline, argv, index);
      args.configPath = taken.value;
      return taken.index;
    }
    case "--range": {
      const taken = takeValue(name, inline, argv, index);
      args.range = taken.value;
      return taken.index;
    }
    case "-q":
    case "--question": {
      const taken = takeValue(name, inline, argv, index);
      if (!taken.value.trim()) throw new UsageError("--question requires text.");
      args.question = taken.value;
      return taken.index;
    }
    default:
      throw new UsageError(`Unknown option "${name}".\nRun grok-commit --help for usage.`);
  }
}

function takeValue(
  flag: string,
  inline: string | undefined,
  argv: readonly string[],
  index: number,
): { value: string; index: number } {
  if (inline !== undefined) {
    if (inline.length === 0) throw new UsageError(`${flag} requires a value.`);
    return { value: inline, index };
  }
  const next = argv[index + 1];
  if (next === undefined || (next.startsWith("-") && next !== "-")) {
    throw new UsageError(`${flag} requires a value.`);
  }
  return { value: next, index: index + 1 };
}

function positiveInt(flag: string, value: string): number {
  if (!/^[1-9]\d*$/.test(value)) throw new UsageError(`${flag} expects a positive integer, got "${value}".`);
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) throw new UsageError(`${flag} is too large.`);
  return parsed;
}

function assertRange(range: string): void {
  if (!range.trim()) throw new UsageError("Commit range is empty.");
  if (range.startsWith("-")) throw new UsageError('A commit range must not start with "-".');
  if (range.includes("\0")) throw new UsageError("Invalid commit range.");
}

function validate(args: ParsedArgs): void {
  if (args.staged && args.unstaged) {
    throw new UsageError("Pass only one of --staged or --unstaged.");
  }

  if (args.command === "msg") {
    if (!args.commandExplicit && args.positionals.length > 0) {
      throw new UsageError(
        `Unknown command "${args.positionals[0]}".\nRun grok-commit --help for the command list.`,
      );
    }
    if (args.diff) {
      throw new UsageError("--diff is an explain option. A commit message uses the staged diff automatically.");
    }
    if (args.range) throw new UsageError("--range is not used when drafting a commit message.");
    if (args.question) throw new UsageError("--question is an explain option.");
    if (args.positionals.length > 0) {
      throw new UsageError(`Unexpected argument "${args.positionals[0]}".`);
    }
    if (args.print && args.commit && !args.yes) {
      throw new UsageError("--print does not prompt. Pass --yes to commit, or omit --print.");
    }
    if (args.yes && !args.commit) throw new UsageError("--yes only applies with --commit.");
    return;
  }

  if (args.command === "review") {
    if (args.commit || args.yes || args.print) {
      throw new UsageError("--commit, --yes, and --print apply to commit messages, not review.");
    }
    if (args.diff) throw new UsageError("review already reads a diff. Pass a range, or drop --diff.");
    if (args.question) throw new UsageError("--question is an explain option.");
    if (args.positionals.length > 1) throw new UsageError("review accepts at most one commit range.");
    if (args.range && args.positionals.length > 0) {
      throw new UsageError("Pass the range once, either as an argument or with --range.");
    }
    const range = args.range ?? args.positionals[0];
    if (range && (args.staged || args.unstaged)) {
      throw new UsageError("Pass a commit range or --staged/--unstaged, not both.");
    }
    if (range) {
      assertRange(range);
      args.range = range;
    }
    args.positionals = [];
    return;
  }

  if (args.commit || args.yes || args.print) {
    throw new UsageError("--commit, --yes, and --print apply to commit messages, not explain.");
  }
  if (args.positionals.length > 1) throw new UsageError("explain accepts at most one file.");
  const file = args.positionals[0];
  if (file) args.file = file;
  if (args.file && args.diff) throw new UsageError("Pass a file or --diff, not both.");
  if (args.file && args.range) throw new UsageError("Pass a file or --range, not both.");
  if (args.diff && args.range) throw new UsageError("Pass --diff or --range, not both.");
  if ((args.staged || args.unstaged) && !args.diff) {
    throw new UsageError("--staged and --unstaged apply to explain --diff.");
  }
  if (args.range) assertRange(args.range);
  args.positionals = [];
}
