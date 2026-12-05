import {
  DEFAULT_BASE_URL,
  DEFAULT_MAX_DIFF,
  DEFAULT_MODEL,
  DEFAULT_TIMEOUT_SEC,
  MAX_TIMEOUT_SEC,
  packageVersion,
} from "./constants.ts";
import type { HelpSubject } from "./args.ts";

export function helpText(subject: HelpSubject): string {
  if (subject === "msg") return messageHelp();
  if (subject === "review") return reviewHelp();
  if (subject === "explain") return explainHelp();
  return rootHelp();
}

function rootHelp(): string {
  return `
grok-commit ${packageVersion()} — commit messages, reviews, and explanations with Grok

Usage:
  grok-commit [msg] [options]
  grok-commit review [range] [options]
  grok-commit explain [file] [options]

Grok reads a git diff, a file, or text you pipe in, and calls the xAI
Chat Completions API (${DEFAULT_BASE_URL}/chat/completions).
Nothing is committed unless you pass --commit and confirm.

Commands:
  msg       Propose a Conventional Commit message (default)
  review    Review the current diff or a commit range
  explain   Explain a file, a diff, or piped output

Global options:
  -h, --help             Show help
  -v, --version          Show version
      --model <id>       Model id (default: ${DEFAULT_MODEL})
      --no-stream        Wait for the full response instead of streaming
      --timeout <sec>    HTTP timeout (default: ${DEFAULT_TIMEOUT_SEC}, max: ${MAX_TIMEOUT_SEC})
      --max-diff <chars> Max characters of diff or file text to send
                         (default: ${DEFAULT_MAX_DIFF})
      --config <path>    Config file instead of the default locations
      --verbose          Print token usage on stderr
      --color            Colorize even when stdout is not a terminal
      --no-color         Disable color (also honored when NO_COLOR is set)

Configuration:
  XAI_API_KEY            API key (overrides the config file)
  GROK_COMMIT_MODEL      Default model override
  GROK_COMMIT_BASE_URL   API root (default: ${DEFAULT_BASE_URL})
  GROK_COMMIT_CONFIG     Explicit config file path

  The first existing file is used:
    ~/.config/grok-commit/config.json
    ~/.grok-commit.json

    { "apiKey": "your_api_key", "model": "${DEFAULT_MODEL}" }

Examples:
  grok-commit
  grok-commit --print
  grok-commit --commit
  grok-commit review main...HEAD
  grok-commit explain src/server.ts

Run grok-commit <command> --help for command options.
`.replace(/^\n/, "");
}

function messageHelp(): string {
  return `
grok-commit msg — propose a Conventional Commit message

Usage:
  grok-commit [msg] [options]

Reads the staged diff. If nothing is staged, uses unstaged changes to
tracked files. Untracked files are skipped until you git add them.
The message is printed on stdout. Status is printed on stderr.

Options:
  -p, --print      Print only the message on stdout
  -c, --commit     Create the commit after you confirm
  -y, --yes        Skip the confirmation prompt (requires --commit)
      --staged     Use the staged diff only
      --unstaged   Use the unstaged diff only

--print does not prompt. Combine it with --commit --yes when a script
should both print the message and create the commit.

When the message was drafted from unstaged changes, --commit runs
git add -u before git commit so the commit matches that diff.
If the diff changes while you confirm, the commit is aborted.

Examples:
  grok-commit
  grok-commit msg --print
  grok-commit --commit
  grok-commit --staged --commit --yes
`.replace(/^\n/, "");
}

function reviewHelp(): string {
  return `
grok-commit review — review a diff

Usage:
  grok-commit review [range] [options]
  grok-commit review --range <range>

With no range, reviews staged changes, or unstaged changes to tracked
files when the index is empty. A range is passed to git diff, for
example main...HEAD or HEAD~3..HEAD.

Findings are written to stdout as they stream. A short status line and
the diff stat go to stderr.

Options:
      --range <rev>   Commit range or revision passed to git diff
      --staged        Review the staged diff only
      --unstaged      Review unstaged changes to tracked files only

Examples:
  grok-commit review
  grok-commit review HEAD~3..HEAD
  grok-commit review --range main...HEAD
  grok-commit review --staged
`.replace(/^\n/, "");
}

function explainHelp(): string {
  return `
grok-commit explain — explain code or output in plain language

Usage:
  grok-commit explain [file]
  grok-commit explain --diff
  grok-commit explain --range <range>
  <command> | grok-commit explain -q "what happened?"

A file path explains that file. --diff explains tracked changes against
HEAD (staged and unstaged). With no file and no diff, stdin is read when
it is a pipe. Pass - as the file to read stdin explicitly.

Options:
  -q, --question <text>   Ask a focused question about the input
      --diff              Explain tracked changes against HEAD
      --range <rev>       Explain git diff <rev>
      --staged            With --diff, only staged changes
      --unstaged          With --diff, only unstaged changes

Examples:
  grok-commit explain src/auth.ts
  grok-commit explain --diff -q "what behavior changed?"
  git show HEAD | grok-commit explain
  npm test 2>&1 | grok-commit explain -q "what failed?"
`.replace(/^\n/, "");
}
