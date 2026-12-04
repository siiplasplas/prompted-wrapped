// Builds a fake home directory with Claude Code, Codex and git data for tests.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

export const YEAR = 2026;
const J = a => a.map(o => JSON.stringify(o)).join('\n') + '\n';

export function makeHome(dir, { claude = true, transcripts = true, stats = true, codex = true, git = true } = {}) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  let s = 7; const r = () => (s = s * 16807 % 2147483647) / 2147483647;
  const projs = [path.join(dir, 'code', 'api-gateway'), path.join(dir, 'code', 'mobile-app'), path.join(dir, 'dotfiles')];
  const texts = ['fix the failing test please', 'neden bu çalışmıyor?', 'still not working, check logs', 'refactor auth module', 'lütfen README güncelle', 'thanks! now deploy', '/clear'];
  const hist = [];
  if (claude) {
    const C = path.join(dir, '.claude');
    fs.mkdirSync(C, { recursive: true });
    // previous year (must not count, but sets "known since")
    hist.push({ display: 'hello from last year', timestamp: +new Date(YEAR - 1, 5, 2, 10), project: projs[0] });
    // first prompt of the year: contains a secret and an HTML breakout attempt
    hist.push({ display: 'deploy with key sk-ant-api03-SECRETSECRETSECRET </script><img src=x onerror=alert(1)>', timestamp: +new Date(YEAR, 0, 3, 1, 15), project: projs[0] });
    for (let d = 60; d < 337; d++) {
      if (r() < .35) continue;
      const n = 1 + Math.floor(r() * 10);
      for (let k = 0; k < n; k++) {
        const hr = [1, 2, 2, 3, 10, 14, 15, 22, 23][Math.floor(r() * 9)];
        hist.push({ display: texts[Math.floor(r() * texts.length)], pastedContents: {}, timestamp: +new Date(YEAR, 0, 1 + d, hr, Math.floor(r() * 60)), project: projs[Math.floor(r() * r() * 3)] });
      }
    }
    fs.writeFileSync(path.join(C, 'history.jsonl'), J(hist) + '{not json\n');
    if (transcripts) {
      const pd = path.join(C, 'projects', '-code-api'); fs.mkdirSync(pd, { recursive: true });
      const tl = [];
      for (const h of hist.filter(h => h.timestamp > +new Date(YEAR, 10, 3))) {
        const t = new Date(h.timestamp + 1500);
        tl.push({ type: 'user', timestamp: t.toISOString(), cwd: h.project, message: { role: 'user', content: h.display } });
        tl.push({ type: 'user', timestamp: t.toISOString(), message: { role: 'user', content: [{ type: 'tool_result', content: 'ok' }] } });
        const id = 'msg_' + Math.floor(r() * 1e9);
        const as = { type: 'assistant', requestId: 'req_' + id, timestamp: new Date(+t + 4000).toISOString(), message: { id, model: r() < .7 ? 'claude-opus-5-5' : 'claude-sonnet-5-5', role: 'assistant', content: [{ type: 'text', text: r() < .2 ? "You're absolutely right!" : 'Done.' }, { type: 'tool_use', name: ['Edit', 'Bash', 'Read'][Math.floor(r() * 3)], input: {} }], usage: { input_tokens: 800, output_tokens: 1500, cache_creation_input_tokens: 4000, cache_read_input_tokens: 60000 } } };
        tl.push(as, as); // streaming duplicates must be counted once
      }
      fs.writeFileSync(path.join(pd, 's1.jsonl'), J(tl));
    }
    if (stats) {
      const dmt = [];
      for (let d = 60; d < 300; d += 2) dmt.push({ date: new Date(Date.UTC(YEAR, 0, 1 + d)).toISOString().slice(0, 10), tokensByModel: { 'claude-opus-4-8': 500000, 'claude-sonnet-4-6': 50000 } });
      fs.writeFileSync(path.join(C, 'stats-cache.json'), JSON.stringify({ version: 1, dailyModelTokens: dmt, firstSessionDate: `${YEAR - 1}-06-01T10:00:00Z`, modelUsage: {
        'claude-opus-4-8': { inputTokens: 1e6, outputTokens: 2e6, cacheReadInputTokens: 50e6, cacheCreationInputTokens: 4e6, costUSD: 0 },
        'claude-sonnet-4-6': { inputTokens: 1, outputTokens: 1, costUSD: 12.5 } } }));
    }
    fs.writeFileSync(path.join(dir, '.claude.json'), JSON.stringify({ numStartups: 812, firstStartTime: `${YEAR - 1}-06-01T09:00:00Z` }));
  }
  if (codex) {
    const X = path.join(dir, '.codex'), sd = path.join(X, 'sessions', String(YEAR), '09', '10');
    fs.mkdirSync(sd, { recursive: true });
    const ch = [];
    for (let k = 0; k < 25; k++) {
      const t = new Date(YEAR, 8, 10 + k, 21, 5), id = 'sess' + k;
      fs.writeFileSync(path.join(sd, `rollout-${k}.jsonl`), J([
        { timestamp: t.toISOString(), type: 'session_meta', payload: { id, cwd: projs[1] } },
        { timestamp: t.toISOString(), type: 'turn_context', payload: { cwd: projs[1], model: 'gpt-5-codex' } },
        { timestamp: new Date(+t + 1000).toISOString(), type: 'event_msg', payload: { type: 'user_message', message: 'fix flaky e2e test #' + k } },
        { timestamp: new Date(+t + 9000).toISOString(), type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { total_tokens: 100000 } } } },
        { timestamp: new Date(+t + 9500).toISOString(), type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { total_tokens: 150000 } } } },
      ]));
      ch.push({ session_id: id, ts: Math.floor((+t + 1000) / 1000), text: 'fix flaky e2e test #' + k }); // duplicate of the session prompt
    }
    fs.writeFileSync(path.join(X, 'history.jsonl'), J(ch));
  }
  if (git) {
    const g = projs[0]; fs.mkdirSync(g, { recursive: true });
    const run = (args, env = {}) => execFileSync('git', ['-C', g, ...args], { env: { ...process.env, ...env }, stdio: 'ignore' });
    run(['init', '-q']); run(['config', 'user.email', 'me@example.com']); run(['config', 'user.name', 'Me']); run(['config', 'commit.gpgsign', 'false']);
    let c = 0;
    const commit = (m, msg, author) => {
      fs.writeFileSync(path.join(g, `f${c++}.txt`), 'x\n'.repeat(100 * m));
      run(['add', '.']);
      const date = new Date(Date.UTC(YEAR, m, 12, 12)).toISOString();
      run(['commit', '-qm', msg, '--date', date, ...(author ? ['--author', author] : [])], { GIT_COMMITTER_DATE: date });
    };
    for (let m = 2; m < 12; m++) commit(m, `feat ${m}\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`);
    commit(5, 'teammate work\n\nCo-Authored-By: Claude <noreply@anthropic.com>', 'Other <other@example.com>'); // not mine
    commit(6, 'plain commit'); // not AI
  }
  return { projs, historyCount: hist.length };
}
