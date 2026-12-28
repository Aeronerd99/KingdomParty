// Installs, then lints, checks formatting, type-checks, tests, builds, and tests in a browser.
// Works on a fresh clone with only Node installed: node tools/verify/verify.mjs
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../..');
const { packageManager } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));

function pnpm(args) {
  return new Promise((resolve) => {
    // Every argument is a fixed string from this file, so using a shell is safe.
    // Windows needs one to run npx.
    const child = spawn(`npx --yes ${packageManager} ${args}`, { cwd: root, shell: true });
    let output = '';
    child.stdout.on('data', (chunk) => (output += chunk));
    child.stderr.on('data', (chunk) => (output += chunk));
    child.on('error', (error) => resolve({ ok: false, output: String(error) }));
    child.on('close', (code) => resolve({ ok: code === 0, output }));
  });
}

async function step(name, args) {
  const started = performance.now();
  const { ok, output } = await pnpm(args);
  const seconds = ((performance.now() - started) / 1000).toFixed(1);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} (${seconds}s)`);
  if (!ok) console.log(output);
  return ok;
}

let ok = await step('install', 'install --frozen-lockfile');
if (ok) {
  const results = await Promise.all([
    step('lint', 'lint'),
    step('format', 'format:check'),
    step('typecheck', 'typecheck'),
    step('test', 'test'),
    // Real browsers, against the pages and games just built.
    Promise.all([
      step('build', 'build'),
      step(
        'browser',
        '--filter @kingdom-party/harness exec playwright install --only-shell chromium',
      ),
    ]).then((ready) => ready.every(Boolean) && step('e2e', 'e2e')),
  ]);
  ok = results.every(Boolean);
}
console.log(ok ? '\nEverything passed.' : '\nSomething failed; see above.');
process.exitCode = ok ? 0 : 1;
