// Rewrites the "Recently active" block in README.md from the GitHub API:
// public, non-fork, non-archived repositories pushed in the last DAYS days,
// newest first, with each one's latest release when it has one.
// No dependencies; needs Node 18+ for fetch. GITHUB_TOKEN is optional locally
// and set by the workflow in Actions.

import { readFile, writeFile } from 'node:fs/promises';

const USER = process.env.PROFILE_USER ?? 'BeardedUnicorn';
const DAYS = Number(process.env.RECENT_DAYS ?? 60);
const LIMIT = Number(process.env.RECENT_LIMIT ?? 8);
const README = new URL('../README.md', import.meta.url);
const START = '<!-- RECENT:START -->';
const END = '<!-- RECENT:END -->';

async function gh(path) {
  const res = await fetch(`https://api.github.com${path}`, {
    headers: {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'profile-readme-updater',
      ...(process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}),
    },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GitHub API ${res.status} for ${path}`);
  return res.json();
}

const day = (iso) =>
  new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

// Keep the table cell on one line and stop a description from breaking the table.
const cell = (text) => (text ?? '').replace(/\s+/g, ' ').replace(/\|/g, '\\|').trim();

const since = Date.now() - DAYS * 24 * 60 * 60 * 1000;
const repos = (await gh(`/users/${USER}/repos?type=owner&sort=pushed&per_page=100`))
  .filter((r) => !r.fork && !r.archived && !r.private && r.name !== USER)
  .filter((r) => new Date(r.pushed_at).getTime() >= since)
  .slice(0, LIMIT);

const rows = [];
for (const r of repos) {
  const release = await gh(`/repos/${USER}/${r.name}/releases/latest`);
  const latest = release ? `[${cell(release.tag_name)}](${release.html_url})` : '';
  rows.push(`| [${r.name}](${r.html_url}) | ${cell(r.description)} | ${day(r.pushed_at)} | ${latest} |`);
}

const block = rows.length
  ? ['| Project | What it is | Last push | Latest release |', '|---|---|---|---|', ...rows].join('\n')
  : `_Nothing pushed in the last ${DAYS} days._`;

const readme = await readFile(README, 'utf8');
const startAt = readme.indexOf(START);
const endAt = readme.indexOf(END);
if (startAt === -1 || endAt === -1 || endAt < startAt) {
  throw new Error(`README.md needs ${START} and ${END} markers`);
}

const next = `${readme.slice(0, startAt + START.length)}\n${block}\n${readme.slice(endAt)}`;
if (next === readme) {
  console.log('Recently active block unchanged.');
} else {
  await writeFile(README, next);
  console.log(`Recently active block updated with ${rows.length} project(s).`);
}
