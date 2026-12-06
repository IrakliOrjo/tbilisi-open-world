// Puts the game online on Cloudflare Pages.
//   npm run deploy                → builds `main` and publishes it as the live site
//   npm run deploy -- <branch>    → builds that branch and publishes a preview at <branch>.<site>.pages.dev
// It builds only what is committed on that branch, in a throwaway copy of the repo, so unfinished
// work in your own checkout never goes online. The world, the textures and the stand-in character
// are not in git (the pipeline makes them), so they are taken from public/ of this checkout:
// run the pipeline here first if the branch changed how the world is built.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, rmSync, statSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PROJECT = 'tbilisi-open-world';
const LIMIT = 25 * 1024 * 1024; // Cloudflare Pages refuses any single file larger than 25 MiB.
const GENERATED = ['public/world', 'public/textures', 'public/characters/standin'];

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const git = (...args: string[]): string => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();
const run = (cmd: string, args: string[], cwd: string): void => { execFileSync(cmd, args, { cwd, stdio: 'inherit' }); };

const branch = process.argv[2] ?? 'main';
const sha = git('rev-parse', '--verify', `${branch}^{commit}`);
const message = git('log', '-1', '--format=%s', sha);
for (const dir of GENERATED) {
  if (!existsSync(resolve(ROOT, dir))) throw new Error(`${dir} is missing: run the pipeline first (see README).`);
}

const work = mkdtempSync(join(tmpdir(), 'deploy-'));
console.log(`Building ${branch} (${sha.slice(0, 7)} "${message}") in ${work}`);
git('worktree', 'add', '--detach', work, sha);
try {
  symlinkSync(resolve(ROOT, 'node_modules'), join(work, 'node_modules'));
  for (const dir of GENERATED) cpSync(resolve(ROOT, dir), join(work, dir), { recursive: true });
  run('npm', ['run', 'build'], work);

  const dist = join(work, 'dist');
  const tooBig: string[] = [];
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name), s = statSync(path);
      if (s.isDirectory()) walk(path);
      else if (s.size > LIMIT) tooBig.push(`${relative(dist, path)} (${(s.size / 1048576).toFixed(1)} MB)`);
    }
  };
  walk(dist);
  if (tooBig.length) throw new Error(`Cloudflare Pages takes files up to 25 MB; these are larger:\n  ${tooBig.join('\n  ')}`);

  run(resolve(ROOT, 'node_modules/.bin/wrangler'), [
    'pages', 'deploy', dist, '--project-name', PROJECT, '--branch', branch,
    '--commit-hash', sha, '--commit-message', message, '--commit-dirty=true',
  ], ROOT);
} finally {
  git('worktree', 'remove', '--force', work);
  rmSync(work, { recursive: true, force: true });
}
