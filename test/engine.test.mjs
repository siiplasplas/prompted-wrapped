import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { makeHome, YEAR } from './fixture.mjs';
import { collect } from '../lib/collect.mjs';
import { compute, redact } from '../lib/compute.mjs';
import { render } from '../lib/render.mjs';

delete process.env.CLAUDE_CONFIG_DIR; delete process.env.CODEX_HOME;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'prompted-'));
const CLI = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'prompted.mjs');
const run = async (name, opts) => {
  const home = path.join(tmp, name); makeHome(home, opts);
  const raw = await collect({ year: YEAR, home, roots: [home] });
  return { home, raw, D: compute(raw, { year: YEAR, home }) };
};

test('full data: every source merges correctly', async () => {
  const { raw, D } = await run('full');
  assert.equal(raw.warnings.length, 0, raw.warnings.join());
  // no slash commands, no tool_results, no last-year prompts, no duplicate transcript/codex copies
  assert.ok(raw.prompts.every(p => !p.text.startsWith('/') && p.t.getFullYear() === YEAR));
  const keys = raw.prompts.map(p => p.tool + p.t.getTime() + p.text);
  assert.equal(new Set(keys).size, keys.length);
  assert.equal(raw.prompts.filter(p => p.tool === 'codex').length, 25);
  assert.equal(D.days.length, 365);
  assert.equal(D.days.reduce((a, b) => a + b, 0), D.prompts);
  assert.equal(D.hours.reduce((a, b) => a + b, 0), D.prompts);
  assert.ok(D.tokens > 25 * 150000, 'codex tokens use per-session max');
  assert.equal(D.tokensSince, `${YEAR}-03-02`, 'token logs start after the first prompt, so the story says so');
  // stats cache modelUsage: opus-4-8 priced (5 + 50 + 25 + 25) + sonnet's own costUSD 12.5; transcripts are cheaper
  assert.equal(D.cost, 118);
  assert.equal(D.costSince, null);
  assert.deepEqual(D.models.map(m => m[0]).sort(), ['Codex', 'Opus', 'Sonnet']);
  assert.ok(Math.abs(D.models.reduce((a, m) => a + m[1], 0) - 100) <= 2);
  assert.equal(D.codexDays, 25);
  assert.equal(D.commits, 10, 'only my AI-assisted commits');
  assert.equal(D.lines, [2, 3, 4, 5, 6, 7, 8, 9, 10, 11].reduce((a, m) => a + 100 * m, 0));
  assert.equal(D.repos[0][0], 'api-gateway');
  assert.equal(D.everFirst, `${YEAR - 1}-06-01`);
  assert.ok(D.arch.key && D.arch.s.peak);
  assert.equal(D.quirks.length, 4);
});

test('first prompt is redacted and cannot break out of the page', async () => {
  const { D } = await run('redact');
  assert.ok(!D.first.prompt.includes('SECRET'), D.first.prompt);
  const html = render(D);
  const data = html.slice(html.indexOf('window.PROMPTED_DATA='), html.indexOf(';</script>', html.indexOf('window.PROMPTED_DATA=')));
  assert.ok(!/<\/script|<img/i.test(data));
  const back = JSON.parse(data.replace('window.PROMPTED_DATA=', ''));
  assert.equal(back.first.prompt, D.first.prompt);
});

test('redact covers common secret shapes', () => {
  for (const s of ['sk-ant-api03-abcdefghijkl', 'ghp_abcdefghijklmnopqrstuvwxyz123', 'AKIAABCDEFGHIJKLMNOP', 'password=hunter2', 'me@example.com', 'deadbeef'.repeat(5)])
    assert.ok(!redact(`x ${s} y`).includes(s.slice(-6)), s);
  assert.equal(redact('fix the login bug'), 'fix the login bug');
});

test('only Claude history (transcripts cleaned up, no stats, codex, git)', async () => {
  const { D } = await run('minimal', { transcripts: false, stats: false, codex: false, git: false });
  assert.ok(D.prompts > 100);
  assert.equal(D.tokens, null);
  assert.equal(D.cost, null);
  assert.equal(D.lines, null);
  assert.equal(D.models.length, 1);
});

test('only Codex', async () => {
  const { D } = await run('codexonly', { claude: false, git: false });
  assert.equal(D.prompts, 25);
  assert.deepEqual(D.models.map(m => m[0]), ['Codex']);
  assert.equal(D.tokens, 25 * 150000);
});

test('nothing at all', async () => {
  const { D } = await run('empty', { claude: false, codex: false, git: false });
  assert.equal(D, null);
});

test('CLI: renders HTML, JSON, and exits 1 on empty', () => {
  const home = path.join(tmp, 'cli'); makeHome(home);
  const env = { ...process.env, HOME: home, USERPROFILE: home, LANG: 'en_US.UTF-8' };
  const out = path.join(tmp, 'story.html');
  const r = spawnSync(process.execPath, [CLI, '--year', String(YEAR), '--no-open', '--json', '--roots', home, '--out', out], { env, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Your story is ready/);
  const html = fs.readFileSync(out, 'utf8');
  assert.ok(html.includes('window.PROMPTED_DATA='));
  assert.equal(JSON.parse(fs.readFileSync(out.replace('.html', '.json'), 'utf8')).lang, 'en');
  const tr = spawnSync(process.execPath, [CLI, '--year', String(YEAR), '--no-open', '--no-git', '--lang', 'tr', '--out', out], { env, encoding: 'utf8' });
  assert.match(tr.stdout, /Hikayen hazır/);
  const empty = path.join(tmp, 'cli-empty'); fs.mkdirSync(empty, { recursive: true });
  const e = spawnSync(process.execPath, [CLI, '--no-open', '--no-git'], { env: { ...env, HOME: empty, USERPROFILE: empty }, encoding: 'utf8' });
  assert.equal(e.status, 1);
  const doc = spawnSync(process.execPath, [CLI, '--doctor', '--no-git', '--year', String(YEAR)], { env, encoding: 'utf8' });
  assert.equal(doc.status, 0); assert.match(doc.stdout, /history/i);
});

test('CLI: --keep-history backs up and sets cleanupPeriodDays', () => {
  const home = path.join(tmp, 'keep'); fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(home, '.claude', 'settings.json'), JSON.stringify({ model: 'opus' }));
  const r = spawnSync(process.execPath, [CLI, '--keep-history'], { env: { ...process.env, HOME: home, USERPROFILE: home }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const j = JSON.parse(fs.readFileSync(path.join(home, '.claude', 'settings.json'), 'utf8'));
  assert.deepEqual(j, { model: 'opus', cleanupPeriodDays: 3650 });
  assert.ok(fs.existsSync(path.join(home, '.claude', 'settings.json.prompted-backup')));
});

test('pricing: cache reads and 1-hour writes use the right rates', async () => {
  const { costOf } = await import('../lib/compute.mjs');
  assert.equal(costOf('claude-opus-5-5', { cr: 1e6 }), 0.2);
  assert.equal(costOf('claude-sonnet-5-5', { cr: 1e6 }), 0.1);
  assert.equal(costOf('claude-fable-5-2', { cr: 1e6 }), 0.2);
  assert.equal(costOf('claude-opus-5-5', { cw: 2e6, cw1h: 1e6 }), 4 * 1.25 + 4 * 2);
  assert.equal(costOf('claude-opus-4-8', { in: 1e6, out: 1e6 }), 30);
  assert.equal(costOf('some-unknown-model', { in: 1e9 }), 0);
});
