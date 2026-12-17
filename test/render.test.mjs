import test from 'node:test';
import assert from 'node:assert/strict';

import {
  demoChangelog,
  renderMarkdown,
  stripPrefix,
  categorize,
  prependToChangelog,
} from '../src/render.mjs';

const SAMPLE = `- feat(api): add streaming endpoint (#412)
- fix: prevent retry storm (#409)
- perf: cache metadata lookups
- docs: document the schema
- Merge branch 'release/1.4'
- wip
- chore: bump node in CI
`;

test('stripPrefix removes conventional-commit noise', () => {
  assert.equal(stripPrefix('- feat(api)!: add streaming'), 'add streaming');
  assert.equal(stripPrefix('  * fix: crash on empty input'), 'crash on empty input');
  assert.equal(stripPrefix('- plain message'), 'plain message');
});

test('categorize maps commit types to sections', () => {
  assert.equal(categorize('feat: x'), 'Added');
  assert.equal(categorize('fix: x'), 'Fixed');
  assert.equal(categorize('perf: x'), 'Performance');
  assert.equal(categorize('docs: x'), 'Documentation');
  assert.equal(categorize('chore: x'), 'Internal');
  assert.equal(categorize('something vague'), 'Changed');
});

test('demoChangelog groups, dedupes and drops noise', () => {
  const { summary, sections } = demoChangelog(SAMPLE, { version: '1.4.0' });

  const titles = sections.map((section) => section.title);
  assert.deepEqual(titles, ['Added', 'Fixed', 'Performance', 'Documentation', 'Internal']);

  const all = sections.flatMap((section) => section.items);
  assert.equal(all.length, 5);
  assert.ok(!all.some((item) => /merge|wip/i.test(item)), 'noise must be dropped');
  assert.ok(all.every((item) => /^[A-Z].*\.$/.test(item)), 'entries are sentences');
  assert.match(summary, /5 changes in 1\.4\.0/);
});

test('demoChangelog is deterministic', () => {
  assert.deepEqual(demoChangelog(SAMPLE, { version: '1.0.0' }), demoChangelog(SAMPLE, { version: '1.0.0' }));
});

test('renderMarkdown produces a readable section', () => {
  const markdown = renderMarkdown(
    demoChangelog(SAMPLE, { version: '1.4.0' }),
    { version: '1.4.0', date: new Date('2026-01-02T00:00:00Z') },
  );

  assert.match(markdown, /^## 1\.4\.0 — 2026-01-02/);
  assert.match(markdown, /^### Added\n\n- Add streaming endpoint \(#412\)\./m);
  assert.ok(markdown.endsWith('\n'));
});

test('renderMarkdown handles an empty changelog', () => {
  const markdown = renderMarkdown({ summary: '', sections: [] }, { version: null });
  assert.match(markdown, /## Unreleased/);
  assert.match(markdown, /_No changes\._/);
});

test('prependToChangelog keeps the existing title', () => {
  const merged = prependToChangelog('# Changelog\n\n## 1.0.0 — old\n', '## 1.1.0 — new\n');
  assert.match(merged, /^# Changelog\n\n## 1\.1\.0 — new\n\n## 1\.0\.0 — old/);
});

test('prependToChangelog creates a file from nothing', () => {
  assert.equal(prependToChangelog('', '## 1.0.0\n'), '# Changelog\n\n## 1.0.0\n');
});
