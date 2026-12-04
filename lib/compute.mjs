// Turns raw collected activity into the data object the story template renders.
// Language-neutral: returns numbers and keys; the template owns all wording.
import path from 'node:path';
import os from 'node:os';
import { dayKey } from './collect.mjs';

// Anthropic API list prices, USD per million tokens: [input, output, cache read].
// Cache writes: 1.25x input (5-minute TTL), 2x input (1-hour TTL). First match wins.
const PRICES = [
  [/(fable|mythos)-5-2/, 8, 40, 0.2], [/(fable|mythos)-5-1/, 10, 50, 0.25], [/fable|mythos/, 10, 50, 1],
  [/opus-5-5/, 4, 20, 0.2], [/opus-(5|4-[5-9])/, 5, 25, 0.5], [/opus/, 15, 75, 1.5],
  [/sonnet-5-5/, 2, 10, 0.1], [/sonnet-5/, 2, 10, 0.2], [/sonnet/, 3, 15, 0.3],
  [/haiku-5/, 0.1, 0.5, 0.01], [/haiku-4/, 1, 5, 0.1], [/haiku-3-5|3-5-haiku/, 0.8, 4, 0.08], [/haiku/, 0.25, 1.25, 0.03],
];
const price = m => { for (const [re, i, o, r] of PRICES) if (re.test(m)) return [i, o, r]; return null; };
export const costOf = (m, { in: i = 0, out = 0, cw = 0, cw1h = 0, cr = 0 }) => {
  const pr = price(m); if (!pr) return 0;
  const [pi, po, pc] = pr;
  return (i * pi + out * po + (cw - cw1h) * pi * 1.25 + cw1h * pi * 2 + cr * pc) / 1e6;
};

const FAMILY = [[/opus/i, 'Opus', '#d97757', '#fff'], [/sonnet/i, 'Sonnet', '#f0a37a', '#0a0a0c'], [/haiku/i, 'Haiku', '#ffd9b8', '#0a0a0c'], [/fable|mythos/i, 'Fable', '#a34a2c', '#fff']];
const family = m => FAMILY.find(([re]) => re.test(m)) || null;

export const QUIRKS = [
  ['please', /\b(please|pls|plz)\b|lütfen/i],
  ['notworking', /(still|hala|hâlâ|yine)\s+(not working|doesn'?t work|çalışmıyor|olmadı|olmuyor)|\bnot working\b|\bdoesn'?t work\b|çalışmıyor/i],
  ['fix', /\bfix\b|düzelt/i],
  ['why', /\bwhy\b|\bneden\b|\bniye\b/i],
  ['thanks', /\bthanks\b|thank you|teşekkür|sağ ?ol/i],
  ['rage', /\bwtf\b|\bf+u+c+k|\bamk\b|\baq\b|\blan\b/i],
  ['ultrathink', /ultrathink|think hard|derin düşün/i],
];

// Masks things that look like secrets before any prompt text is shown.
export function redact(s) {
  return s
    .replace(/\b(sk-[a-z0-9-]{8,}|sk_(live|test)_[a-z0-9]{8,}|gh[pousr]_[a-z0-9]{20,}|github_pat_[a-z0-9_]{20,}|xox[abpr]-[a-z0-9-]{10,}|AKIA[0-9A-Z]{16}|AIza[0-9a-z_-]{30,}|eyJ[a-z0-9_-]{10,}\.[a-z0-9_-]{10,}\.[a-z0-9_-]{10,})/gi, '•••')
    .replace(/\b[a-f0-9]{32,}\b/gi, '•••')
    .replace(/\b(password|passwd|pwd|token|secret|api[_-]?key)\s*[:=]\s*\S+/gi, '$1=•••')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '•••@•••');
}
const clip = (s, k) => { s = s.replace(/\s+/g, ' ').trim(); return s.length > k ? s.slice(0, k - 1) + '…' : s; };
const pct = (a, b) => b ? Math.round(a / b * 100) : 0;
function shiftDay(k, n) { const d = new Date(k + 'T12:00:00'); d.setDate(d.getDate() + n); return dayKey(d); }

export function compute(R, { year, hideFirst = false, lang = 'en', home = os.homedir() }) {
  const P = R.prompts || [];
  if (!P.length) return null;
  const start = new Date(year, 0, 1);
  const nDays = Math.round((new Date(year + 1, 0, 1) - start) / 864e5);
  const dayIdx = d => Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - start) / 864e5);

  const days = Array(nDays).fill(0), hours = Array(24).fill(0);
  const repoCount = {}, codexDaySet = new Set();
  let codexPrompts = 0, words = 0, longest = 0, weekend = 0, night = 0, dawn = 0;
  const qc = Object.fromEntries(QUIRKS.map(([k]) => [k, 0]));
  for (const p of P) {
    const i = dayIdx(p.t); if (i < 0 || i >= nDays) continue;
    days[i]++; const h = p.t.getHours(); hours[h]++;
    if (h < 5) night++; else if (h < 10) dawn++;
    const wd = p.t.getDay(); if (wd === 0 || wd === 6) weekend++;
    if (p.tool === 'codex') { codexPrompts++; codexDaySet.add(dayKey(p.t)); }
    if (p.project) {
      const norm = String(p.project).replace(/[\\/]+$/, '');
      const name = norm === home.replace(/[\\/]+$/, '') ? '~' : (norm.split(/[\\/]/).pop() || norm);
      repoCount[name] = (repoCount[name] || 0) + 1;
    }
    const w = p.text.split(/\s+/).filter(Boolean).length; words += w; if (w > longest) longest = w;
    for (const [k, re] of QUIRKS) if (re.test(p.text)) qc[k]++;
  }
  const n = P.length;

  let streak = 0, run = 0; for (const v of days) { run = v ? run + 1 : 0; if (run > streak) streak = run; }

  // Tokens: Claude (max of transcripts vs stats cache per day, done in collect) + Codex
  const claudeTok = Object.values(R.tokensByDay || {}).reduce((a, b) => a + b, 0);
  const codexTok = Object.values(R.codexTokensByDay || {}).reduce((a, b) => a + b, 0);
  const tokens = claudeTok + codexTok;
  const tokDays = [...Object.keys(R.tokensByDay || {}), ...Object.keys(R.codexTokensByDay || {})].sort();
  const firstPromptDay = dayKey(P[0].t);
  const tokensSince = tokDays.length && tokDays[0] > shiftDay(firstPromptDay, 7) ? tokDays[0] : null;

  // Cost: exact from this year's transcripts. Claude Code's stats cache keeps an all-time
  // per-model breakdown; its yearly share (by its own daily totals) covers deleted transcripts.
  let tCost = 0;
  for (const [m, c] of Object.entries(R.claudeCostParts || {})) tCost += costOf(m, c);
  let sCost = 0;
  const su = R.statsUsage;
  if (su && su.usage) {
    const allYear = !su.firstSession || new Date(su.firstSession).getFullYear() >= year;
    for (const [m, u] of Object.entries(su.usage)) {
      if (!u || typeof u !== 'object') continue;
      const c = +u.costUSD > 0 ? +u.costUSD : costOf(m, { in: +u.inputTokens || 0, out: +u.outputTokens || 0, cw: +u.cacheCreationInputTokens || 0, cr: +u.cacheReadInputTokens || 0 });
      const share = su.allTok[m] ? (su.yearTok[m] || 0) / su.allTok[m] : allYear ? 1 : 0;
      sCost += c * Math.min(1, share);
    }
  }
  const cost = Math.max(tCost, sCost);
  const costDay = R.costDays?.[0];
  const costSince = sCost >= tCost && sCost > 0 ? null : costDay && costDay > shiftDay(firstPromptDay, 7) ? costDay : null;

  // Model mix: Claude vs Codex by prompts; Claude split by token share per family
  const famTok = {};
  for (const md of Object.values(R.modelTokensByDay || {})) for (const [m, t] of Object.entries(md)) {
    const f = family(m); if (f) famTok[f[1]] = (famTok[f[1]] || 0) + t;
  }
  const famSum = Object.values(famTok).reduce((a, b) => a + b, 0);
  const claudeShare = 1 - codexPrompts / n;
  let models = famSum ? FAMILY.filter(([, name]) => famTok[name]).map(([, name, c, k]) => [name, claudeShare * famTok[name] / famSum, c, k]) : [];
  if (!famSum && claudeShare > 0) models.push(['Claude', claudeShare, '#d97757', '#fff']);
  if (codexPrompts) models.push(['Codex', codexPrompts / n, '#fff', '#0a0a0c']);
  models = models.map(([a, s, c, k]) => [a, Math.round(s * 100), c, k]).filter(m => m[1] >= 1).sort((a, b) => b[1] - a[1]).slice(0, 4);

  // Quirks: top 3 non-zero, then longest prompt
  const qs = Object.entries(qc).filter(([, v]) => v > 0);
  if (R.absolutelyRight) qs.push(['absright', R.absolutelyRight]);
  qs.sort((a, b) => b[1] - a[1]);
  const quirks = qs.slice(0, 3).map(([k, v]) => [v, k]);
  if (quirks.length < 3) quirks.push([Math.round(words / n), 'avg']);
  quirks.push([longest, 'longest']);

  const repos = Object.entries(repoCount).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const peakH = hours.indexOf(Math.max(...hours));
  const tu = R.toolUses || {};
  const toolTot = Object.values(tu).reduce((a, b) => a + b, 0);
  const editShare = toolTot ? ((tu.Edit || 0) + (tu.MultiEdit || 0) + (tu.Write || 0)) / toolTot : 0;

  const S = {
    peak: String(peakH).padStart(2, '0') + ':00', nightPct: pct(night, n), weekendPct: pct(weekend, n),
    avgWords: Math.round(words / n), codexPct: pct(codexPrompts, n), streak,
    topRepo: repos[0]?.[0] || '', topRepoPct: pct(repos[0]?.[1] || 0, n),
  };
  const cx = codexPrompts / n;
  const score = {
    night: night / n * 4, dawn: dawn / n * 3.2, weekend: (weekend / n - .29) * 5,
    novelist: S.avgWords > 50 ? S.avgWords / 45 : 0, ninja: S.avgWords < 9 ? (12 - S.avgWords) / 5 : 0,
    diplomat: cx > .2 && cx < .8 ? 1.4 - Math.abs(cx - .5) * 2 : 0,
    marathon: streak >= 14 ? streak / 16 : 0, loyal: S.topRepoPct > 55 && repos.length > 1 ? S.topRepoPct / 55 : 0,
  };
  const archKey = Object.entries(score).sort((a, b) => b[1] - a[1])[0][0];
  const topFam = models[0];
  const chips = [
    night / n > .15 && 'night', dawn / n > .25 && 'dawn', weekend / n > .3 && 'weekend',
    editShare > .3 && 'refactor', streak >= 10 && 'streak', S.avgWords > 40 && 'long',
    S.avgWords < 10 && 'short', codexPrompts && claudeShare > 0 && 'dual', topFam && topFam[1] >= 55 && 'fan:' + topFam[0],
    qc.please > n * .05 && 'polite',
  ].filter(Boolean).filter(c => !(archKey === 'night' && c === 'night') && !(archKey === 'dawn' && c === 'dawn')).slice(0, 3);

  const first = P[0];
  const git = R.git && R.git.commits ? R.git : null;
  return {
    v: 1, year, lang, demo: false,
    first: { date: firstPromptDay, time: `${String(first.t.getHours()).padStart(2, '0')}:${String(first.t.getMinutes()).padStart(2, '0')}`, prompt: hideFirst ? null : clip(redact(first.text), 90) },
    everFirst: R.firstEver ? dayKey(R.firstEver) : null,
    prompts: n, tokens: tokens || null, tokensSince, cost: cost >= 1 ? Math.round(cost) : null, costSince: cost >= 1 ? costSince : null,
    hours, days, repos, models, codexDays: codexDaySet.size, quirks,
    months: git ? git.byMonth : null, lines: git ? git.insertions : null, commits: git ? git.commits : null,
    prs: git ? git.prs : null, gitRepos: git ? Object.keys(git.byRepo).length : null,
    arch: { key: archKey, s: S, chips },
  };
}
