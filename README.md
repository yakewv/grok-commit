# grok-commit

`grok-commit` is a command-line tool for developers who use Grok. It sends a git diff, a source file, or piped command output to the [xAI Grok API](https://api.x.ai) and prints a Conventional Commit message, a review, or a plain-language explanation.

The default model is `grok-4.7`, the current public model xAI recommends for code. Requests go to the Chat Completions endpoint, `POST https://api.x.ai/v1/chat/completions`, and stream by default.

## Install

Node.js 20 or newer and git are required.

From a clone of this repository:

```bash
npm install
npm test
node dist/index.js --help
```

`npm install` builds `dist/`. You can link the command onto your `PATH` with `npm link`, then run `grok-commit`.

Once the package is published:

```bash
npm install -g grok-commit
npx grok-commit --help
```

## Configuration

The client reads an API key from the environment or from a JSON file. The environment wins when both are set. Keys stay on your machine: `.gitignore` ignores `.env`, and this repository does not contain a key.

```bash
export XAI_API_KEY="your_api_key"
```

Create a key in the [xAI console](https://console.x.ai). A copy-paste template lives in [`.env.example`](.env.example).

Alternatively, write either `~/.config/grok-commit/config.json` or `~/.grok-commit.json`:

```json
{
  "apiKey": "your_api_key",
  "model": "grok-4.7",
  "baseUrl": "https://api.x.ai/v1"
}
```

Restrict that file to your user (`chmod 600 ~/.config/grok-commit/config.json` on macOS and Linux).

| Variable | Purpose |
| --- | --- |
| `XAI_API_KEY` | API key. Overrides `apiKey` in the config file. |
| `GROK_COMMIT_MODEL` | Model id. Overridden by `--model`. |
| `GROK_COMMIT_BASE_URL` | API root. Default `https://api.x.ai/v1`. |
| `GROK_COMMIT_CONFIG` | Use this JSON file instead of the default paths. |
| `NO_COLOR` | Disable ANSI color when set. |

`--model` accepts any public model id the API serves, for example `grok-4.6`. The default is `grok-4.7`.

## What is sent

The staged diff, unstaged diff, file, or piped text is included in the prompt and posted to `api.x.ai`. Do not point the tool at secrets. The API key is sent only in the `Authorization` header and is redacted from error text.

## Commands

### Commit message

`grok-commit` and `grok-commit msg` do the same thing. They read the staged diff. If nothing is staged, they read unstaged changes to tracked files. Untracked files are ignored until you `git add` them.

```bash
git add src/parser.ts
grok-commit
```

Stdout is the message. A status line goes to stderr.

```bash
grok-commit --print
git commit -F - <<< "$(grok-commit --print)"
```

`--print` writes only the message, so scripts can capture it.

```bash
grok-commit --commit
grok-commit --commit --yes
grok-commit --staged --commit --yes
```

`--commit` asks `Commit with this message? [y/N]` and then runs `git commit`. `--yes` skips the question. If the draft came from unstaged changes, the tool runs `git add -u` first so the commit matches the diff you were shown. If that diff changes before the commit is created, the command stops and leaves the repository untouched.

`--print` does not prompt. A script that should commit passes all three flags: `grok-commit --print --commit --yes`.

### Review

```bash
grok-commit review
grok-commit review --staged
grok-commit review HEAD~3..HEAD
grok-commit review --range main...HEAD
```

With no range, review uses the same staged-then-unstaged choice as the commit command. A range is passed to `git diff`. Findings stream to stdout under `SUMMARY`, `FINDINGS`, and `NOTES`. Each finding is marked `[high]`, `[medium]`, `[low]`, or `[none]`.

### Explain

```bash
grok-commit explain src/server.ts
grok-commit explain --diff -q "what behavior changed?"
grok-commit explain --range HEAD~2..HEAD
git show HEAD | grok-commit explain
npm test 2>&1 | grok-commit explain -q "what failed and what should change?"
```

`--diff` explains tracked changes against `HEAD`. `--diff --staged` and `--diff --unstaged` narrow that to one side. With no file and no diff flags, a pipe is read to the end. `-` means stdin explicitly.

## Useful flags

```text
-h, --help             Help for the current command
-v, --version          Print the version
-p, --print            Message only (commit command)
-c, --commit           Create the commit after confirmation
-y, --yes              Skip the confirmation (requires --commit)
-q, --question <text>  Focus an explanation
    --model <id>       Model id (default grok-4.7)
    --no-stream        Wait for the full response
    --timeout <sec>    HTTP timeout (default 180, max 3600)
    --max-diff <chars> Characters of diff or file text to send (default 100000)
    --config <path>    Config file
    --verbose          Print token usage on stderr
    --color / --no-color
```

`grok-commit msg --help`, `grok-commit review --help`, and `grok-commit explain --help` list the flags that belong to each command.

## How requests are made

xAI documents Chat Completions at <https://docs.x.ai/developers/model-capabilities/legacy/chat-completions> and streaming at <https://docs.x.ai/developers/model-capabilities/text/streaming>. The model list is at <https://docs.x.ai/developers/models>.

This tool calls:

```http
POST /v1/chat/completions
Authorization: Bearer $XAI_API_KEY
Content-Type: application/json
```

```json
{
  "model": "grok-4.7",
  "stream": true,
  "messages": [
    { "role": "system", "content": "..." },
    { "role": "user", "content": "..." }
  ]
}
```

Streaming responses are server-sent events. Answer text is read from `choices[0].delta.content`. Reasoning deltas are ignored, so they never become part of a commit message. The stream ends at `data: [DONE]`.

xAI describes Chat Completions as a legacy, stateless, OpenAI-compatible API and recommends the Responses API for new agent features. `grok-commit` stays on Chat Completions because each invocation is one independent completion: a diff in, text out, with the documented streaming shape.

Reasoning models can take a while. The default timeout is 180 seconds. Raise it with `--timeout 600` if a request is aborted early.

## Development

```bash
npm install
npm test
node dist/index.js --help
```

`npm test` compiles TypeScript and runs the test suite. Tests cover argument parsing and the API client with mocked HTTP, including a split server-sent-event stream. They do not call `api.x.ai`.

The published `bin` is `dist/index.js`. Source files are run by Node's TypeScript support during tests; the build rewrites those imports for the compiled package.

## License

MIT. Copyright (c) 2026 yakewv.

## 中文简介

`grok-commit` 给使用 Grok 的开发者提供一个 git 工作流命令。它把暂存区 diff（若暂存区为空，则改看已跟踪文件的未暂存改动）、指定的提交范围、源文件，或管道里的命令输出，发给 xAI 的 Chat Completions 接口（`https://api.x.ai/v1/chat/completions`），默认模型是 `grok-4.7`，并支持流式输出。

配置 `XAI_API_KEY`，或在 `~/.config/grok-commit/config.json` 里写入 `apiKey`。不要把密钥提交进仓库。

```bash
grok-commit                  # 根据 diff 起草 Conventional Commits 说明
grok-commit --print          # 只在标准输出打印说明
grok-commit --commit         # 确认后执行 git commit
grok-commit review           # 审查当前 diff
grok-commit review main...HEAD
grok-commit explain src/app.ts
npm test 2>&1 | grok-commit explain -q "哪里失败了？"
```

diff、文件内容和命令输出会被发送到 `api.x.ai`。请不要对密钥或私密文件使用本工具。
