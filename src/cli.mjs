export const USAGE = `changelog-forge — git history in, clean CHANGELOG.md out (OpenAI Responses API)

Usage
  changelog-forge [options]

Options
  -f, --file <path>     Read raw commits/notes from a file instead of git log
  -m, --model <id>      OpenAI model (default: $OPENAI_MODEL or gpt-4.1-mini)
  -o, --out <path>      Write markdown to a file instead of stdout
      --since <ref>     Only take commits since this ref/tag (git log <ref>..HEAD)
      --version <v>     Version heading, e.g. 1.4.0
      --json            Print the raw structured JSON instead of markdown
      --demo            Offline mode: no API key needed, deterministic output
  -q, --quiet           Suppress progress messages on stderr
  -h, --help            Show this help

Environment
  OPENAI_API_KEY        Required unless --demo is used
  OPENAI_MODEL          Default model override
  OPENAI_BASE_URL       Optional API base (default: https://api.openai.com/v1)

Examples
  changelog-forge --demo --file examples/commits.txt --version 1.4.0
  git log -n 80 --pretty="- %s" | changelog-forge --version 2.0.0
  changelog-forge --since v1.3.0 --version 1.4.0 -o CHANGELOG.md
`;

export function parseArgs(argv) {
  const opts = {
    model: process.env.OPENAI_MODEL || 'gpt-4.1-mini',
    demo: false,
    json: false,
    quiet: false,
    help: false,
    out: null,
    file: null,
    since: null,
    version: null,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const value = () => {
      if (i + 1 >= argv.length) throw new Error(`Missing value for ${arg}`);
      return argv[++i];
    };

    if (arg === '-h' || arg === '--help') opts.help = true;
    else if (arg === '--demo') opts.demo = true;
    else if (arg === '--json') opts.json = true;
    else if (arg === '-q' || arg === '--quiet') opts.quiet = true;
    else if (arg === '-m' || arg === '--model') opts.model = value();
    else if (arg === '-o' || arg === '--out') opts.out = value();
    else if (arg === '-f' || arg === '--file') opts.file = value();
    else if (arg === '--since') opts.since = value();
    else if (arg === '--version') opts.version = value();
    else if (arg.startsWith('--model=')) opts.model = arg.slice('--model='.length);
    else if (arg.startsWith('--out=')) opts.out = arg.slice('--out='.length);
    else if (arg.startsWith('--file=')) opts.file = arg.slice('--file='.length);
    else if (arg.startsWith('--version=')) opts.version = arg.slice('--version='.length);
    else if (arg.startsWith('--since=')) opts.since = arg.slice('--since='.length);
    else throw new Error(`Unknown argument: ${arg} (try --help)`);
  }

  return opts;
}
