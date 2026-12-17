const CATEGORY_MAP = [
  { title: 'Added', test: /^(feat|feature|add|new)\b/i },
  { title: 'Fixed', test: /^(fix|bugfix|hotfix|bug|repair)\b/i },
  { title: 'Performance', test: /^(perf|performance|speed|optimi[sz]e)\b/i },
  { title: 'Security', test: /^(security|sec|cve|auth)\b/i },
  { title: 'Documentation', test: /^(docs?|documentation|readme)\b/i },
  { title: 'Changed', test: /^(refactor|change|update|improve|tweak)\b/i },
  { title: 'Internal', test: /^(chore|build|ci|test|tests|deps|dependencies|release)\b/i },
];

const NOISE = /^(merge |merge branch|wip\b|bump (the )?version|v?\d+\.\d+\.\d+$|\.+$)/i;

/** Strip conventional-commit prefixes: "feat(api)!: add thing" -> "add thing". */
export function stripPrefix(line) {
  return line
    .replace(/^[\s\-*•]+/, '')
    .replace(/^[a-z]+(\([^)]*\))?!?:\s*/i, '')
    .trim();
}

/** Extract the leading type token of a commit: "feat(api)!: x" -> "feat". */
export function commitType(line) {
  const match = String(line).trim().match(/^[\s\-*•]*([a-zA-Z]+)(\([^)]*\))?!?:/);
  if (match) return match[1];
  return stripPrefix(line).split(/\s+/)[0] || '';
}

export function categorize(line) {
  const token = commitType(line);
  for (const { title, test } of CATEGORY_MAP) {
    if (test.test(token)) return title;
  }
  return 'Changed';
}

function sentence(text) {
  const cleaned = String(text).replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  const capitalized = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  return /[.!?]$/.test(capitalized) ? capitalized : `${capitalized}.`;
}

/**
 * Deterministic, offline changelog builder. Used by --demo and as a fallback,
 * so the CLI always produces something useful without a network call.
 */
export function demoChangelog(rawText, { version } = {}) {
  const buckets = new Map();
  const seen = new Set();

  for (const rawLine of String(rawText).split(/\r?\n/)) {
    const body = stripPrefix(rawLine);
    if (!body || NOISE.test(body)) continue;

    const key = body.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    const title = categorize(rawLine);
    if (!buckets.has(title)) buckets.set(title, []);
    buckets.get(title).push(sentence(body));
  }

  const order = [
    'Added',
    'Changed',
    'Fixed',
    'Performance',
    'Security',
    'Documentation',
    'Internal',
  ];

  const sections = order
    .filter((title) => buckets.has(title))
    .map((title) => ({ title, items: buckets.get(title) }));

  const total = sections.reduce((sum, section) => sum + section.items.length, 0);
  const summary = total
    ? `${total} change${total === 1 ? '' : 's'}${version ? ` in ${version}` : ''}, grouped by area.`
    : 'No changes detected in the provided input.';

  return { summary, sections };
}

export function renderMarkdown({ summary, sections }, { version, date = new Date() } = {}) {
  const heading = version ? `## ${version}` : '## Unreleased';
  const stamp = date.toISOString().slice(0, 10);
  const lines = [`${heading} — ${stamp}`, ''];

  if (summary) lines.push(`> ${summary}`, '');

  if (!sections || sections.length === 0) {
    lines.push('_No changes._');
  } else {
    for (const section of sections) {
      if (!section.items || section.items.length === 0) continue;
      lines.push(`### ${section.title}`, '');
      for (const item of section.items) lines.push(`- ${sentence(item)}`);
      lines.push('');
    }
  }

  return `${lines.join('\n').trimEnd()}\n`;
}

/** Insert a new release block right under the "# Changelog" title of a file. */
export function prependToChangelog(existing, block) {
  if (!existing || !existing.trim()) return `# Changelog\n\n${block}`;

  const lines = existing.replace(/\r\n/g, '\n').split('\n');
  const firstHeading = lines.findIndex((line) => /^#\s+/.test(line));

  if (firstHeading === -1) return `# Changelog\n\n${block}\n${existing}`;

  const head = lines.slice(0, firstHeading + 1);
  const rest = lines.slice(firstHeading + 1).join('\n').replace(/^\n+/, '');
  return `${head.join('\n')}\n\n${block}${rest ? `\n${rest}` : ''}`;
}
