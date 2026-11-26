// Rewrites the "Recently active" block in README.md from the GitHub API:
// public, non-fork, non-archived repositories with at least MIN_COMMITS
// commits in the last DAYS days, most recent first, with each one's commit
// count and latest release.
// No dependencies; needs Node 18+ for fetch. GITHUB_TOKEN is optional locally
// and set by the workflow in Actions.

import { readFile, writeFile } from 'node:fs/promises';

const USER = process.env.PROFILE_USER ?? 'BeardedUnicorn';
const DAYS = Number(process.env.RECENT_DAYS ?? 60);
const LIMIT = Number(process.env.RECENT_LIMIT ?? 8);
const MIN_COMMITS = Number(process.env.RECENT_MIN_COMMITS ?? 3);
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
  // 404: no release yet. 409: an empty repository has no commits to list.
  if (res.status === 404 || res.status === 409) return null;
  if (!res.ok) throw new Error(`GitHub API ${res.status} for ${path}`);
  return res.json();
}

const day = (iso) =>
  new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

// Keep the table cell on one line and stop a description from breaking the table.
const cell = (text) => (text ?? '').replace(/\s+/g, ' ').replace(/\|/g, '\\|').trim();

const sinceIso = new Date(Date.now() - DAYS * 24 * 60 * 60 * 1000).toISOString();
const candidates = (await gh(`/users/${USER}/repos?type=owner&sort=pushed&per_page=100`))
  .filter((r) => !r.fork && !r.archived && !r.private && r.name !== USER)
  .filter((r) => r.pushed_at >= sinceIso);

// A one-off commit (a license, a README fix) shouldn't make an old project look
// active, so a repo needs MIN_COMMITS commits on its default branch in the window.
const active = [];
for (const r of candidates) {
  const commits = await gh(`/repos/${USER}/${r.name}/commits?since=${sinceIso}&per_page=100`);
  if (!commits || commits.length < MIN_COMMITS) continue;
  active.push({ repo: r, count: commits.length, last: commits[0].commit.committer.date });
}
active.sort((a, b) => b.last.localeCompare(a.last));

const rows = [];
for (const { repo: r, count, last } of active.slice(0, LIMIT)) {
  const release = await gh(`/repos/${USER}/${r.name}/releases/latest`);
  const latest = release ? `[${cell(release.tag_name)}](${release.html_url})` : '';
  const commits = count >= 100 ? '100+' : String(count);
  rows.push(`| [${r.name}](${r.html_url}) | ${cell(r.description)} | ${day(last)} | ${commits} | ${latest} |`);
}

const block = rows.length
  ? [
      `| Project | What it is | Last commit | Commits (${DAYS} days) | Latest release |`,
      '|---|---|---|---|---|',
      ...rows,
    ].join('\n')
  : `_No project has had ${MIN_COMMITS} or more commits in the last ${DAYS} days._`;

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
