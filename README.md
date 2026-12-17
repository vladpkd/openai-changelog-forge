# openai-changelog-forge

> Turn a pile of messy commits into a clean `CHANGELOG.md` — powered by the **OpenAI Responses API** and **Structured Outputs**.

[![CI](https://github.com/vladpkd/openai-changelog-forge/actions/workflows/ci.yml/badge.svg)](https://github.com/vladpkd/openai-changelog-forge/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D20-brightgreen.svg)](package.json)

Zero dependencies. One command. No prompt-wrangling, no regex-on-JSON.

```bash
npm install -g .
changelog-forge --since v1.3.0 --version 1.4.0 -o CHANGELOG.md
```

## Why it exists

`git log` is for machines. A changelog is for humans. LLMs are great at the
translation, but they're bad at *shape*: you ask for markdown and get prose,
you ask for JSON and get ```` ```json ```` fences and a polite apology.

This tool fixes that by using OpenAI's **strict Structured Outputs** — the model
is constrained by a JSON Schema at decode time, so the output is *guaranteed* to
match. No parsing, no retries-on-garbage, no "here is your JSON:".

## Quickstart

```bash
git clone https://github.com/vladpkd/openai-changelog-forge
cd openai-changelog-forge

# 1. See it work with zero setup (offline, deterministic, no API key)
node index.mjs --demo --file examples/commits.txt --version 1.4.0
```

```markdown
## 1.4.0 — 2026-01-02

> 9 changes in 1.4.0, grouped by area.

### Added

- Add streaming responses endpoint (#412).
- Support --json output flag.

### Changed

- Extract render helpers into src/render.mjs.

### Fixed

- Prevent retry storm when rate limited (#409).
- Align changelog table on narrow screens (#407).

### Performance

- Cache model metadata lookups for 10 minutes.

### Security

- Mask API keys in verbose logs.
```

(`--demo` uses a deterministic local conventional-commits classifier — handy for
CI and for eyeballing the output before spending tokens.)

```bash
# 2. Then with the real model
export OPENAI_API_KEY=sk-...
node index.mjs --since v1.3.0 --version 1.4.0 -o CHANGELOG.md
```

## Usage

```
changelog-forge [options]

  -f, --file <path>     Read raw commits/notes from a file instead of git log
  -m, --model <id>      OpenAI model (default: $OPENAI_MODEL or gpt-4.1-mini)
  -o, --out <path>      Write markdown to a file instead of stdout
      --since <ref>     Only take commits since this ref/tag
      --version <v>     Version heading, e.g. 1.4.0
      --json            Print raw structured JSON instead of markdown
      --demo            Offline mode, no API key needed
  -q, --quiet           Suppress progress messages
  -h, --help            Show help
```

Three ways to feed it:

```bash
changelog-forge --file notes.txt --version 2.0.0     # from a file
git log -n 80 --pretty="- %s" | changelog-forge -q   # from a pipe
changelog-forge --since v1.3.0                       # straight from git
```

## How it works

1. **Collect** — the CLI reads `git log --no-merges`, a file, or stdin.
2. **Constrain** — a JSON Schema (`src/openai.mjs`) describes the exact shape we
   want: `{ summary, sections: [{ title, items[] }] }`, every object closed with
   `additionalProperties: false`.
3. **Generate** — one call to `POST /v1/responses` with
   `text.format = { type: "json_schema", strict: true, schema }`.
4. **Render** — deterministic markdown, or raw JSON with `--json`.

### The API bit, in full

```js
const res = await fetch('https://api.openai.com/v1/responses', {
  method: 'POST',
  headers: {
    'content-type': 'application/json',
    authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
  },
  body: JSON.stringify({
    model: 'gpt-4.1-mini',
    input: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: buildUserPrompt(commits, { version }) },
    ],
    text: {
      format: {
        type: 'json_schema',
        name: 'changelog',
        strict: true,
        schema: CHANGELOG_SCHEMA,
      },
    },
  }),
});
```

Reading the result out of the Responses payload (no SDK, so it's explicit):

```js
function extractText(response) {
  if (typeof response.output_text === 'string') return response.output_text;
  const parts = [];
  for (const item of response.output ?? []) {
    if (item.type !== 'message') continue;
    for (const content of item.content ?? []) {
      if (content.type === 'output_text') parts.push(content.text);
    }
  }
  return parts.join('');
}
```

## Engineering details worth stealing

| Concern | What this repo does |
| --- | --- |
| Bad keys | `401/403` fail immediately, no retry storm |
| Rate limits | exponential backoff `500ms → 4s`, honours `Retry-After` |
| Flaky network | `fetch` throws are retried, capped at 4 attempts |
| Model refusals | surfaces `content.type === "refusal"` as a real error |
| Token spend | prints `input / output` token usage to stderr |
| Determinism | `--demo` needs no network, so CI can assert on output |
| No key? | clear error telling you to use `--demo` |

## In GitHub Actions

Generate notes automatically when you tag a release:

```yaml
name: Release notes
on:
  push:
    tags: ['v*']
permissions:
  contents: write
jobs:
  changelog:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with: { fetch-depth: 0 }
      - uses: actions/setup-node@v4
        with: { node-version: 20 }
      - run: node index.mjs --since "$(git describe --tags --abbrev=0 HEAD^)" \
               --version "${GITHUB_REF_NAME#v}" -o CHANGELOG.md -q
        env:
          OPENAI_API_KEY: ${{ secrets.OPENAI_API_KEY }}
      - run: gh release create "$GITHUB_REF_NAME" --notes-file CHANGELOG.md
        env:
          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}
```

## Development

```bash
npm test     # node:test, no test framework, no dependencies
npm run demo # offline end-to-end run
npm run lint # syntax check
```

The test suite mocks `fetch`, so it never calls OpenAI and never needs a key.

## Project layout

```
index.mjs           CLI entry: input → generate → render
src/cli.mjs         argument parsing + --help text
src/prompt.mjs      system + user prompt construction
src/openai.mjs      Responses API client, schema, retries, error handling
src/render.mjs      markdown renderer + offline/demo fallback
test/               unit tests (node:test)
examples/           sample commit log for --demo
```

## License

MIT — see [LICENSE](LICENSE). Do whatever you want, no attribution needed.
