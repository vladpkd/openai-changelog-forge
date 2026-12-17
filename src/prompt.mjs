export const SYSTEM_PROMPT = `You are a meticulous release manager writing a changelog for developers.

Rules:
- Group the raw commits into a small number of sections with clear titles.
- Prefer these section titles when they apply: "Added", "Changed", "Fixed", "Performance", "Security", "Documentation", "Internal".
- Rewrite each entry as a short, user-facing sentence. Never copy raw commit noise.
- Drop merge commits, version bumps, CI-only tweaks, "wip", and anything unreadable.
- Merge duplicates. Never invent features that are not implied by the input.
- No emoji, no marketing, no version numbers inside entries.
- If a commit mentions an issue or PR reference like (#123), keep it at the end of the entry.`;

export function buildUserPrompt(rawText, { version } = {}) {
  const header = version
    ? `Write the changelog for version ${version}.`
    : 'Write the changelog for the next release.';

  return `${header}

Raw commit log:
"""
${rawText.trim()}
"""

Return JSON matching the schema: a one-paragraph summary, then sections.`;
}
