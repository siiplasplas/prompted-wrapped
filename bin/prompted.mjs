#!/usr/bin/env node
// Prompted: your year with Claude Code & Codex, as a story. Runs 100% locally.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { collect } from '../lib/collect.mjs';
import { compute } from '../lib/compute.mjs';
import { render } from '../lib/render.mjs';

const argv = process.argv.slice(2);
const flag = f => argv.includes(f);
const opt = (f, d) => { const i = argv.indexOf(f); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d; };
const pkg = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'package.json'), 'utf8'));

const envLang = (process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || Intl.DateTimeFormat().resolvedOptions().locale || 'en').toLowerCase();
const lang = (opt('--lang') || (envLang.startsWith('tr') ? 'tr' : 'en')).toLowerCase().startsWith('tr') ? 'tr' : 'en';
const M = {
  en: {
    help: `prompted ${pkg.version}: your year with Claude Code & Codex, as a story (100% local)

Usage: npx prompted-wrapped [options]
  --year 2026          Which year (default: this year)
  --out file.html      Output file (default: ./prompted-<year>.html)
  --lang en|tr         Story language (default: from your system)
  --no-open            Don't open the browser
  --no-git             Skip scanning git repositories
  --roots a,b          Only scan these folders for git repos (default: home)
  --github             Also count your Claude Code PRs on GitHub (uses gh CLI; the only network call)
  --hide-first         Don't show the text of your first prompt
  --json               Also write the computed summary as JSON
  --doctor             Show which data sources were found, then exit
  --keep-history       Stop Claude Code from deleting transcripts after 30 days
                       (sets cleanupPeriodDays: 3650 in ~/.claude/settings.json, backs it up first)
  -v, --version`,
    reading: g => `Prompted: reading local data (nothing leaves your machine${g ? ', except --github' : ''})`,
    none: y => `No prompts found for ${y}. Do you have ~/.claude or ~/.codex? Try: npx prompted-wrapped --doctor`,
    lines: { prompts: 'Prompts', days: 'active days', tokens: 'Tokens', notFound: 'not found', since: d => `logs since ${d}`, peak: 'Peak hour', repo: 'Top repo', code: 'Code together', nogit: 'no git data', lines: 'lines', commits: 'commits', arch: 'Coder type' },
    ready: f => `Your story is ready: ${f}`, tip: 'Tip: Claude Code deletes transcripts after 30 days. For a complete story next year: npx prompted-wrapped --keep-history',
    keep: (b, f) => `cleanupPeriodDays: ${b ?? 'default (30)'} → 3650. Next year's story will be complete.${f ? `\nBackup: ${f}` : ''}`,
    badJson: f => `${f} is not valid JSON; left untouched.`, warn: 'Some sources could not be read:',
    arch: { night: 'Midnight Architect', dawn: 'Dawn Sprinter', weekend: 'Weekend Warrior', novelist: 'Prompt Novelist', ninja: 'One-Word Ninja', diplomat: 'Two-Worlds Diplomat', marathon: 'Marathon Runner', loyal: 'One-Repo Romantic' },
  },
  tr: {
    help: `prompted ${pkg.version}: Claude Code ve Codex yıl özetin, story formatında (tamamen yerel)

Kullanım: npx prompted-wrapped [seçenekler]
  --year 2026          Hangi yıl (varsayılan: bu yıl)
  --out dosya.html     Çıktı dosyası (varsayılan: ./prompted-<yıl>.html)
  --lang en|tr         Hikaye dili (varsayılan: sistem dilin)
  --no-open            Tarayıcıda açma
  --no-git             Git repolarını tarama
  --roots a,b          Git için sadece bu klasörleri tara (varsayılan: ev dizini)
  --github             GitHub'daki Claude Code PR'larını da say (gh CLI ile; tek internet isteği)
  --hide-first         İlk prompt'unun metnini gösterme
  --json               Hesaplanan özeti JSON olarak da yaz
  --doctor             Hangi veri kaynaklarının bulunduğunu göster ve çık
  --keep-history       Claude Code'un transcriptleri 30 günde silmesini kapat
                       (~/.claude/settings.json içinde cleanupPeriodDays: 3650, önce yedek alır)
  -v, --version`,
    reading: g => `Prompted: yerel veriler okunuyor (hiçbir şey dışarı gönderilmez${g ? ', --github hariç' : ''})`,
    none: y => `${y} yılına ait prompt bulunamadı. ~/.claude veya ~/.codex klasörün var mı? Dene: npx prompted-wrapped --doctor`,
    lines: { prompts: 'Prompt', days: 'aktif gün', tokens: 'Token', notFound: 'bulunamadı', since: d => `kayıtlar ${d} itibarıyla`, peak: 'Zirve saat', repo: '1 numara repo', code: 'Birlikte kod', nogit: 'git verisi yok', lines: 'satır', commits: 'commit', arch: 'Coder tipin' },
    ready: f => `Hikayen hazır: ${f}`, tip: 'İpucu: Claude Code transcriptleri 30 günde siler. Gelecek yıl eksiksiz özet için: npx prompted-wrapped --keep-history',
    keep: (b, f) => `cleanupPeriodDays: ${b ?? 'varsayılan (30)'} → 3650. Gelecek yılki özetin eksiksiz olacak.${f ? `\nYedek: ${f}` : ''}`,
    badJson: f => `${f} geçerli JSON değil, dokunmadım.`, warn: 'Bazı kaynaklar okunamadı:',
    arch: { night: 'Gece Yarısı Mimarı', dawn: 'Şafak Sprinteri', weekend: 'Hafta Sonu Savaşçısı', novelist: 'Prompt Romancısı', ninja: 'Tek Kelime Ninjası', diplomat: 'İki Dünya Diplomatı', marathon: 'Maraton Koşucusu', loyal: 'Tek Repo Aşığı' },
  },
}[lang];

if (flag('-h') || flag('--help')) { console.log(M.help); process.exit(0); }
if (flag('-v') || flag('--version')) { console.log(pkg.version); process.exit(0); }

const year = +opt('--year', new Date().getFullYear());
if (!Number.isInteger(year) || year < 2023 || year > 2100) { console.error(`--year: ${opt('--year')}`); process.exit(2); }
const out = path.resolve(opt('--out', `prompted-${year}.html`));
const say = s => process.stderr.write(`  · ${s}\n`);

if (flag('--keep-history')) {
  const dir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  const f = path.join(dir, 'settings.json');
  let j = {}, backup = null;
  if (fs.existsSync(f)) {
    try { j = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { console.error(M.badJson(f)); process.exit(1); }
    backup = f + '.prompted-backup'; fs.copyFileSync(f, backup);
  }
  const before = j.cleanupPeriodDays;
  j.cleanupPeriodDays = 3650;
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(f, JSON.stringify(j, null, 2) + '\n');
  console.log(M.keep(before, backup));
  if (argv.filter(a => a !== '--keep-history' && a !== '--lang' && a !== opt('--lang')).length === 0) process.exit(0);
}

process.stderr.write(`\n${M.reading(flag('--github'))}\n`);
const raw = await collect({
  year, git: !flag('--no-git'), github: flag('--github'), log: say,
  roots: opt('--roots') ? opt('--roots').split(',').map(s => path.resolve(s.trim().replace(/^~(?=$|[\\/])/, os.homedir()))) : null,
});

if (flag('--doctor')) {
  const d = v => v instanceof Date ? v.toISOString().slice(0, 10) : v;
  console.log('\nclaude dirs:', raw.claudeDirs.length ? raw.claudeDirs.join(', ') : '-');
  for (const [k, v] of Object.entries(raw.sources)) console.log(`${k.padEnd(18)} ${JSON.stringify(v, (_, x) => d(x))}`);
  console.log(`${'prompts ' + year}`.padEnd(18), raw.prompts.length);
  console.log('token days'.padEnd(18), Object.keys(raw.tokensByDay).length, '+ codex', Object.keys(raw.codexTokensByDay).length);
  if (raw.git) console.log('git'.padEnd(18), JSON.stringify({ repos: raw.git.repos, commits: raw.git.commits, insertions: raw.git.insertions }));
  if (raw.warnings.length) console.log(M.warn, '\n  ' + raw.warnings.join('\n  '));
  process.exit(0);
}

const D = compute(raw, { year, hideFirst: flag('--hide-first'), lang });
if (!D) { console.error(`\n${M.none(year)}`); process.exit(1); }

fs.writeFileSync(out, render(D));
if (flag('--json')) fs.writeFileSync(out.replace(/\.html?$/i, '') + '.json', JSON.stringify(D, null, 2));

const L = lang === 'tr' ? 'tr-TR' : 'en-US', W = M.lines;
const n = v => v == null ? '-' : Math.round(v).toLocaleString(L);
const pad = s => s.padEnd(14);
console.log(`
  ${pad(W.prompts)}${n(D.prompts)}  (${D.days.filter(Boolean).length} ${W.days})
  ${pad(W.tokens)}${D.tokens ? n(D.tokens) : W.notFound}${D.tokensSince ? `  (${W.since(D.tokensSince)})` : ''}
  ${pad(W.peak)}${String(D.hours.indexOf(Math.max(...D.hours))).padStart(2, '0')}:00
  ${pad(W.repo)}${D.repos[0]?.[0] ?? '-'}
  ${pad(W.code)}${D.lines != null ? `+${n(D.lines)} ${W.lines}, ${n(D.commits)} ${W.commits}` : W.nogit}
  ${pad(W.arch)}${M.arch[D.arch.key]}

  ${M.ready(out)}`);
if (raw.warnings.length) console.log(`\n  ${M.warn}\n    ${raw.warnings.join('\n    ')}`);
if (D.tokensSince || (raw.sources.claudeTranscripts && !raw.sources.statsCache)) console.log(`  ${M.tip}`);

if (!flag('--no-open')) {
  const [cmd, args] = process.platform === 'darwin' ? ['open', [out]] : process.platform === 'win32' ? ['cmd', ['/c', 'start', '""', `"${out}"`]] : ['xdg-open', [out]];
  try { spawn(cmd, args, { stdio: 'ignore', detached: true, windowsVerbatimArguments: process.platform === 'win32' }).on('error', () => {}).unref(); } catch {}
}
