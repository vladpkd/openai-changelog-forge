#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import process from 'node:process';

import { parseArgs, USAGE } from './src/cli.mjs';
import { demoChangelog, renderMarkdown } from './src/render.mjs';
import { generateChangelog, ApiError } from './src/openai.mjs';

const run = promisify(execFile);

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

async function readGitLog(since) {
  const args = ['log', '--no-merges', '--pretty=- %s (%h)'];
  if (since) args.splice(1, 0, `${since}..HEAD`);
  else args.push('-n', '120');

  const { stdout } = await run('git', args, { maxBuffer: 8 * 1024 * 1024 });
  return stdout;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));

  if (opts.help) {
    process.stdout.write(USAGE);
    return 0;
  }

  const log = opts.quiet ? () => {} : (message) => process.stderr.write(`${message}\n`);

  let rawText;
  if (opts.file) {
    rawText = await readFile(opts.file, 'utf8');
    log(`› input: ${opts.file}`);
  } else if (!process.stdin.isTTY) {
    rawText = await readStdin();
    log('› input: stdin');
  } else {
    rawText = await readGitLog(opts.since);
    log(`› input: git log${opts.since ? ` ${opts.since}..HEAD` : ''}`);
  }

  if (!rawText.trim()) {
    process.stderr.write('No commits found. Pass --file, pipe stdin, or run inside a git repo.\n');
    return 1;
  }

  let changelog;
  let usage = null;

  if (opts.demo) {
    changelog = demoChangelog(rawText, { version: opts.version });
    log('› mode: demo (offline, deterministic)');
  } else {
    log(`› mode: ${opts.model}`);
    ({ changelog, usage } = await generateChangelog(rawText, {
      model: opts.model,
      version: opts.version,
    }));
    if (usage) log(`› tokens: ${usage.inputTokens} in / ${usage.outputTokens} out`);
  }

  const output = opts.json
    ? `${JSON.stringify(changelog, null, 2)}\n`
    : renderMarkdown(changelog, { version: opts.version });

  if (opts.out) {
    await writeFile(opts.out, output, 'utf8');
    log(`› wrote ${opts.out}`);
  } else {
    process.stdout.write(output);
  }

  return 0;
}

main()
  .then((code) => process.exit(code))
  .catch((error) => {
    const prefix = error instanceof ApiError ? 'OpenAI error' : 'Error';
    process.stderr.write(`${prefix}: ${error.message}\n`);
    if (!(error instanceof ApiError) && /Unknown argument/.test(error.message)) {
      process.stderr.write('Run changelog-forge --help for usage.\n');
    }
    process.exit(1);
  });
