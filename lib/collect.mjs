// Collects raw activity from local Claude Code / Codex files and git history.
// Read-only: nothing here writes, deletes or sends anything.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import readline from 'node:readline';
import { execFileSync } from 'node:child_process';

const exists = p => { try { fs.accessSync(p); return true; } catch { return false; } };
export const toDate = v => {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return new Date(v > 1e12 ? v : v * 1000);
  if (typeof v === 'string') { const d = new Date(v); return isNaN(d) ? null : d; }
  return null;
};
export const dayKey = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function walk(dir, test, acc = []) {
  let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return acc; }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, test, acc); else if (test(p)) acc.push(p);
  }
  return acc;
}
async function eachLine(file, fn) {
  let input; try { input = fs.createReadStream(file); } catch { return; }
  const rl = readline.createInterface({ input, crlfDelay: Infinity });
  try {
    for await (const line of rl) { if (!line.trim()) continue; let o; try { o = JSON.parse(line); } catch { continue; } fn(o); }
  } catch { /* unreadable file: skip */ }
}

// Prompt store with de-duplication across sources (history file vs transcripts).
class Prompts {
  constructor() { this.list = []; this.idx = new Map(); }
  add(tool, t, text, project) {
    if (!t || typeof text !== 'string') return;
    const s = text.trim();
    if (!s || isNoise(s)) return;
    const k = tool + '|' + s.slice(0, 160);
    const times = this.idx.get(k) || [];
    if (times.some(x => Math.abs(x - t) < 180000)) return; // same prompt within 3 min = same event
    times.push(+t); this.idx.set(k, times);
    this.list.push({ tool, t, text: s, project: project || null });
  }
}
const isNoise = s => /^(<command-|<local-command|<system-reminder|<user-prompt-submit-hook|Caveat: The messages below|\[Request interrupted|<environment_context|<user_instructions|# AGENTS\.md)/.test(s) || /^\/[a-z-]+(\s|$)/i.test(s);

const textOf = c => {
  if (typeof c === 'string') return c;
  if (!Array.isArray(c)) return null;
  if (c.some(x => x && x.type === 'tool_result')) return null;
  const t = c.filter(x => x && (x.type === 'text' || x.type === 'input_text')).map(x => x.text).join('\n');
  return t || null;
};

export async function collect({ year, home = os.homedir(), git: doGit = true, github = false, roots = null, log = () => {} }) {
  // Claude Code has used ~/.claude and ~/.config/claude; CLAUDE_CONFIG_DIR overrides both.
  const claudeDirs = [...new Set([process.env.CLAUDE_CONFIG_DIR, path.join(home, '.claude'), path.join(home, '.config', 'claude')]
    .filter(Boolean).map(d => path.resolve(d)))].filter(exists);
  const CODEX = process.env.CODEX_HOME || path.join(home, '.codex');
  const P = new Prompts();
  const R = {
    sources: {}, tokensByDay: {}, modelTokensByDay: {}, claudeCostParts: {}, costDays: [], statsUsage: null, toolUses: {},
    absolutelyRight: 0, codexTokensByDay: {}, codexModels: {}, firstEver: null, git: null, warnings: [],
  };
  const guard = async (name, fn) => { try { await fn(); } catch (e) { R.warnings.push(`${name}: ${e.message}`); } };
  const noteFirst = d => { if (d && (!R.firstEver || d < R.firstEver)) R.firstEver = d; };

  for (const CLAUDE of claudeDirs) {
  await guard('claude transcripts', async () => {
  const tdir = path.join(CLAUDE, 'projects');
  if (exists(tdir)) {
    const files = walk(tdir, p => p.endsWith('.jsonl'));
    log(`Claude transcripts: ${files.length}`);
    const seen = new Set(); let minD = null;
    for (const f of files) await eachLine(f, o => {
      const t = toDate(o.timestamp); if (!t) return; noteFirst(t);
      if (!minD || t < minD) minD = t;
      const m = o.message;
      if (o.type === 'user' && !o.isMeta && !o.isCompactSummary && m) P.add('claude', t, textOf(m.content), o.cwd);
      if (o.type === 'assistant' && m) {
        const key = (m.id || '') + ':' + (o.requestId || '');
        if (seen.has(key)) return; seen.add(key);
        for (const c of Array.isArray(m.content) ? m.content : []) {
          if (c.type === 'tool_use') R.toolUses[c.name] = (R.toolUses[c.name] || 0) + 1;
          if (c.type === 'text' && /absolutely right/i.test(c.text || '')) R.absolutelyRight++;
        }
        const u = m.usage; if (!u || t.getFullYear() !== year) return;
        const dk = dayKey(t), model = m.model || 'unknown';
        if (model === '<synthetic>') return;
        const tot = (u.input_tokens || 0) + (u.output_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
        R.tokensByDay[dk] = (R.tokensByDay[dk] || 0) + tot;
        const md = (R.modelTokensByDay[dk] ||= {}); md[model] = (md[model] || 0) + tot;
        const cp = (R.claudeCostParts[model] ||= { in: 0, out: 0, cw: 0, cw1h: 0, cr: 0 });
        cp.in += u.input_tokens || 0; cp.out += u.output_tokens || 0; cp.cw += u.cache_creation_input_tokens || 0; cp.cr += u.cache_read_input_tokens || 0;
        cp.cw1h += Math.min(u.cache_creation?.ephemeral_1h_input_tokens || 0, u.cache_creation_input_tokens || 0);
        if (!R.costDays.length || dk < R.costDays[0]) R.costDays[0] = dk;
      }
    });
    R.sources.claudeTranscripts = { files: (R.sources.claudeTranscripts?.files || 0) + files.length, since: minD };
  }
  });

  await guard('claude history', async () => {
  const hf = path.join(CLAUDE, 'history.jsonl');
  if (exists(hf)) {
    let n = 0, minD = null;
    await eachLine(hf, o => {
      const t = toDate(o.timestamp); if (!t) return; n++; noteFirst(t);
      if (!minD || t < minD) minD = t;
      P.add('claude', t, o.display, o.project);
    });
    R.sources.claudeHistory = { entries: n, since: minD };
    log(`Claude history: ${n}`);
  }
  });

  await guard('claude stats cache', async () => {
  const sf = path.join(CLAUDE, 'stats-cache.json');
  if (exists(sf)) {
    try {
      const j = JSON.parse(fs.readFileSync(sf, 'utf8'));
      const daily = Array.isArray(j.dailyModelTokens) ? j.dailyModelTokens : [];
      let days = 0;
      // Claude Code keeps an all-time per-model breakdown (and its own cost estimate) here;
      // daily totals in the same file tell us which share of it falls in this year.
      const su = { usage: j.modelUsage && typeof j.modelUsage === 'object' ? j.modelUsage : null, yearTok: {}, allTok: {}, firstSession: j.firstSessionDate || null };
      for (const e of daily) {
        const d = toDate(e.date + 'T12:00:00'); if (!d) continue;
        const by = e.tokensByModel || e.tokens || {};
        for (const [m, v] of Object.entries(by)) { su.allTok[m] = (su.allTok[m] || 0) + (+v || 0); if (d.getFullYear() === year) su.yearTok[m] = (su.yearTok[m] || 0) + (+v || 0); }
        if (d.getFullYear() !== year) continue;
        const tot = Object.values(by).reduce((a, b) => a + (+b || 0), 0);
        const dk = dayKey(d); days++;
        if (tot > (R.tokensByDay[dk] || 0)) { R.tokensByDay[dk] = tot; R.modelTokensByDay[dk] = { ...by }; }
      }
      if (su.usage) R.statsUsage = su;
      for (const e of Array.isArray(j.dailyActivity) ? j.dailyActivity : []) { const d = toDate(e.date + 'T12:00:00'); if (d) noteFirst(d); }
      if (j.firstSessionDate) noteFirst(toDate(j.firstSessionDate));
      R.sources.statsCache = { days, keys: Object.keys(j) };
      log(`Claude stats cache: ${days} days`);
    } catch { R.sources.statsCache = { parseError: true }; }
  }
  });

  // --- ~/.claude.json: first start time
  for (const f of [path.join(home, '.claude.json'), path.join(CLAUDE, '.claude.json')]) {
    if (!exists(f)) continue;
    try { const j = JSON.parse(fs.readFileSync(f, 'utf8')); noteFirst(toDate(j.firstStartTime)); R.sources.claudeConfig = { numStartups: j.numStartups }; } catch {}
    break;
  }
  }

  // --- Codex sessions + history
  await guard('codex', async () => { if (exists(CODEX)) {
    const files = walk(path.join(CODEX, 'sessions'), p => p.endsWith('.jsonl'));
    const sessCwd = new Map(); let minD = null;
    log(`Codex sessions: ${files.length}`);
    for (const f of files) {
      let cwd = null, start = null, maxTok = 0, model = null, sid = null;
      await eachLine(f, o => {
        const t = toDate(o.timestamp ?? o.payload?.timestamp); const p = o.payload || o;
        if (t) { noteFirst(t); if (!start || t < start) start = t; if (!minD || t < minD) minD = t; }
        if (o.type === 'session_meta' || p.type === 'session_meta') { cwd = p.cwd || cwd; sid = p.id || sid; }
        if (o.type === 'turn_context') { cwd = p.cwd || cwd; model = p.model || model; }
        if (p.model && !model) model = p.model;
        if (p.type === 'user_message' && t) P.add('codex', t, p.message, cwd);
        const tt = p.info?.total_token_usage?.total_tokens;
        if (typeof tt === 'number' && tt > maxTok) maxTok = tt;
      });
      if (sid && cwd) sessCwd.set(sid, cwd);
      if (start && start.getFullYear() === year && maxTok) {
        const dk = dayKey(start);
        R.codexTokensByDay[dk] = (R.codexTokensByDay[dk] || 0) + maxTok;
        if (model) R.codexModels[model] = (R.codexModels[model] || 0) + maxTok;
      }
    }
    const ch = path.join(CODEX, 'history.jsonl'); let n = 0;
    if (exists(ch)) await eachLine(ch, o => { const t = toDate(o.ts ?? o.timestamp); if (!t) return; n++; noteFirst(t); P.add('codex', t, o.text, sessCwd.get(o.session_id)); });
    R.sources.codex = { sessions: files.length, historyEntries: n, since: minD };
  } });

  R.prompts = P.list.filter(p => p.t.getFullYear() === year).sort((a, b) => a.t - b.t);
  R.claudeDirs = claudeDirs;

  // --- git: commits made with Claude Code / Codex (never cleaned up)
  if (doGit) await guard('git', async () => { log('git...'); R.git = scanGit({ year, home, roots, github }); });
  return R;
}

function gitOut(args, cwd, timeout = 60000) {
  try { return execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'], timeout }).trim(); }
  catch { return ''; }
}

export function scanGit({ year, home, roots, github }) {
  const repos = [];
  const SKIP = new Set(['node_modules', 'Library', 'vendor', 'venv', 'target', 'dist', 'build', 'Pods', 'DerivedData']);
  const find = (dir, depth) => {
    if (depth > 5) return;
    let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    if (ents.some(e => e.name === '.git')) { repos.push(dir); return; }
    for (const e of ents) if (e.isDirectory() && !e.name.startsWith('.') && !SKIP.has(e.name)) find(path.join(dir, e.name), depth + 1);
  };
  for (const r of roots || [home]) find(r, 0);
  const AI = /co-authored-by:[^\n]*(claude|anthropic|codex)|generated with \[?claude code|claude\.ai\/code|chatgpt\.com\/codex/i;
  const out = { repos: repos.length, commits: 0, insertions: 0, deletions: 0, byMonth: Array(12).fill(0), byRepo: {}, prs: null };
  const seen = new Set();
  for (const repo of repos) {
    const email = gitOut(['config', 'user.email'], repo, 5000);
    const args = ['log', '--all', `--since=${year}-01-01`, `--until=${year + 1}-01-01`, '--format=%x1e%H%x1f%aI%x1f%B', '--shortstat'];
    if (email) args.push(`--author=${email}`);
    const log = gitOut(args, repo);
    for (const chunk of log.split('\x1e')) {
      const [h, date, body = ''] = chunk.split('\x1f');
      if (!h || seen.has(h) || !AI.test(body)) continue; seen.add(h);
      const d = toDate(date); if (!d || d.getFullYear() !== year) continue;
      const ins = +(body.match(/(\d+) insertions?\(\+\)/)?.[1] || 0), del = +(body.match(/(\d+) deletions?\(-\)/)?.[1] || 0);
      out.commits++; out.insertions += ins; out.deletions += del; out.byMonth[d.getMonth()] += ins;
      const name = path.basename(repo); out.byRepo[name] = (out.byRepo[name] || 0) + 1;
    }
  }
  // Opt-in (--github): PRs on GitHub that say "Generated with Claude Code" (needs gh CLI logged in; this is the only network call)
  if (github) try {
    const q = `is:pr author:@me created:${year}-01-01..${year}-12-31 "Generated with Claude Code"`;
    const r = execFileSync('gh', ['api', '-X', 'GET', 'search/issues', '-f', `q=${q}`, '-f', 'per_page=1', '--jq', '.total_count'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 15000 }).trim();
    if (/^\d+$/.test(r) && +r > 0) out.prs = +r;
  } catch { /* gh missing or not logged in */ }
  return out;
}
