#!/usr/bin/env node
// Reads the site's logs and says what went wrong, where people stop when they mint, and how fast things are.
//   node scripts/logs.mjs                         summary of the last 24 hours
//   node scripts/logs.mjs --since 2h              --since 30m, 7d or a date like 2026-12-11
//   node scripts/logs.mjs --kind mint.            only kinds that start with this
//   node scripts/logs.mjs --level warn            warnings and errors only
//   node scripts/logs.mjs --session k3j2h1g9f8    one visit, line by line
//   node scripts/logs.mjs --hash 0xabc…           everything about one transaction
//   node scripts/logs.mjs --tail 40               the last 40 matching lines
//   node scripts/logs.mjs --json                  the summary as JSON
//   journalctl -u ink-wrapped -o cat | node scripts/logs.mjs -     warnings and errors from the journal
// --dir points to another logs folder; by default <WRAPPED_DATA_DIR or .wrapped-data>/logs.
import { createReadStream, existsSync, readdirSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };

export function parseArguments(argv) {
  const options = { since: '24h', kind: '', level: 'debug', session: '', hash: '', tail: 0, json: false, stdin: false, dir: '' };
  for (let i = 0; i < argv.length; i += 1) {
    const name = argv[i], next = () => argv[++i] ?? '';
    if (name === '-') options.stdin = true;
    else if (name === '--json') options.json = true;
    else if (name === '--tail') options.tail = Number(next()) || 40;
    else if (['--since', '--kind', '--level', '--session', '--hash', '--dir'].includes(name)) options[name.slice(2)] = next();
    else if (name === '--help' || name === '-h') options.help = true;
    else throw new Error(`Unknown option ${name}`);
  }
  return options;
}

/** "2h", "30m", "7d" or a date, to a time in milliseconds. */
export function sinceTime(text, now = Date.now()) {
  const span = /^(\d+(?:\.\d+)?)([mhd])$/.exec(text ?? '');
  if (span) return now - Number(span[1]) * { m: 60_000, h: 3_600_000, d: 86_400_000 }[span[2]];
  const time = Date.parse(text);
  if (Number.isNaN(time)) throw new Error(`--since: ${text} is neither 2h, 30m, 7d nor a date`);
  return time;
}

export const percentile = (values, k) => { if (!values.length) return null; const sorted = values.slice().sort((a, b) => a - b); return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * k))]; };
const spread = values => values.length ? { n: values.length, p50: Math.round(percentile(values, .5)), p95: Math.round(percentile(values, .95)), max: Math.round(Math.max(...values)) } : null;
// Paths with a wallet tag or an id are counted together.
export const route = path => String(path ?? '').replace(/w:[0-9a-f]{10}/g, ':wallet').replace(/0x[0-9a-fA-F]{64}/g, ':hash').replace(/\b[0-9a-f]{32,64}\b/g, ':id').replace(/\/(ipfs)\/[A-Za-z0-9]+/, '/$1/:cid');
export function browser(agent = '') {
  const phone = /iPhone|iPad|Android|Mobile/.test(agent) ? ' mobile' : '';
  const name = /EdgA?\//.test(agent) ? 'Edge' : /OPR\//.test(agent) ? 'Opera' : /SamsungBrowser/.test(agent) ? 'Samsung' : /Firefox\/|FxiOS/.test(agent) ? 'Firefox' : /CriOS|Chrome\//.test(agent) ? 'Chrome' : /Safari\//.test(agent) ? 'Safari' : 'other';
  const app = /MetaMaskMobile/.test(agent) ? ' (MetaMask app)' : /Rabby/.test(agent) ? ' (Rabby)' : /CoinbaseWallet|Coinbase/.test(agent) ? ' (Coinbase app)' : /Trust/.test(agent) ? ' (Trust app)' : '';
  return name + phone + app;
}
const why = line => String(line.error?.message ?? line.message ?? line.reason ?? line.error ?? '').replace(/\s+/g, ' ').replace(/0x[0-9a-fA-F]{64}/g, ':hash').replace(/w:[0-9a-f]{10}/g, ':wallet').replace(/\d{4,}/g, 'N').slice(0, 110);
const count = (map, key, by = 1) => map.set(key, (map.get(key) ?? 0) + by);
const top = (map, n = 12) => [...map].sort((a, b) => b[1] - a[1]).slice(0, n);

/** Everything worth knowing from a list of lines. */
export function summarize(lines) {
  const levels = new Map(), kinds = new Map(), problems = new Map(), statuses = new Map(), failing = new Map(), missing = new Map(), browsers = new Map(), views = new Map(), wallets = new Map();
  const timing = { recapServer: [], recapPage: [], prepare: [], receipt: [], settled: [], frame: [], frameP95: [] }, routes = new Map(), effects = new Map(), stages = new Map(), refused = new Map(), sessions = new Set();
  const funnel = { visits: 0, panels: 0, submits: 0, nfts: 0, prepared: 0, sent: 0, cancelled: 0, failed: 0, receipts: 0, reverted: 0, settled: 0, slow: 0, retried: 0, refused: 0 };
  let first = null, last = null; const panelVisits = new Set();
  for (const line of lines) {
    first ??= line.t; last = line.t;
    count(levels, line.level); count(kinds, line.kind);
    if (line.session) sessions.add(line.session);
    if (LEVELS[line.level] >= LEVELS.warn) {
      const key = `${line.level === 'error' ? 'E' : 'W'} ${line.kind}${line.stage ? ` [${line.stage}]` : ''}${line.kind === 'http' ? ` ${line.status} ${route(line.path)}` : ''} ${why(line)}`.trim();
      const seen = problems.get(key) ?? { n: 0, first: line.t, last: line.t, example: line.hash ?? line.session ?? line.snapshot ?? '' };
      seen.n += 1; seen.last = line.t; problems.set(key, seen);
    }
    switch (line.kind) {
      case 'http': {
        count(statuses, line.status);
        const where = `${line.method} ${route(line.path)}`;
        if (line.status >= 500) count(failing, `${line.status} ${where}`);
        if (line.status === 404) count(missing, route(line.path));
        if (String(line.path).startsWith('/api/')) { const list = routes.get(where) ?? []; list.push(line.ms); routes.set(where, list); }
        break;
      }
      case 'recap.done': timing.recapServer.push(line.ms); break;
      case 'mint.prepared': funnel.prepared += 1; timing.prepare.push(line.ms); break;
      case 'mint.refused': funnel.refused += 1; count(refused, why(line) || String(line.status)); break;
      case 'client.visit': funnel.visits += 1; count(browsers, browser(line.agent)); count(views, line.touch ? 'touch' : 'pointer'); count(wallets, line.wallet ? 'wallet in the page' : 'no wallet in the page'); break;
      case 'client.recap.ready': timing.recapPage.push(line.ms); break;
      case 'client.mint.panel': panelVisits.add(line.session); funnel.panels = panelVisits.size; break;
      case 'client.mint.submit': funnel.submits += 1; funnel.nfts += Number(line.quantity) || 0; break;
      case 'client.mint.sent': funnel.sent += 1; break;
      case 'client.mint.cancelled': funnel.cancelled += 1; break;
      case 'client.mint.error': funnel.failed += 1; count(stages, `${line.stage ?? '?'}: ${why(line)}`); break;
      case 'client.mint.receipt': if (line.level === 'info') { funnel.receipts += 1; timing.receipt.push(line.sinceSentMs); } break;
      case 'client.mint.reverted': funnel.reverted += 1; break;
      case 'client.mint.settled': funnel.settled += 1; timing.settled.push(line.sinceSentMs); break;
      case 'client.mint.slow': funnel.slow += 1; break;
      case 'client.mint.retry': funnel.retried += 1; break;
      case 'client.effect.end': count(effects, `${line.reason}${line.webgl === false ? ' (no WebGL)' : ''}`); if (line.median) timing.frame.push(line.median); if (line.p95) timing.frameP95.push(line.p95); break;
      case 'client.effect.none': count(effects, `none: ${line.reason}`); break;
      default:
    }
  }
  return {
    from: first, to: last, lines: lines.length, sessions: sessions.size,
    levels: Object.fromEntries(levels), kinds: top(kinds, 40), problems: [...problems].sort((a, b) => b[1].n - a[1].n).slice(0, 25).map(([key, value]) => ({ key, ...value })),
    funnel, mintErrors: top(stages), refused: top(refused),
    timing: Object.fromEntries(Object.entries(timing).map(([key, values]) => [key, spread(values.filter(Number.isFinite))])),
    http: { statuses: Object.fromEntries(statuses), failing: top(failing), missing: top(missing, 10), slowest: [...routes].map(([where, list]) => ({ where, ...spread(list) })).sort((a, b) => b.p95 - a.p95).slice(0, 10) },
    browsers: top(browsers), views: top(views), wallets: top(wallets), effects: top(effects),
  };
}

const short = line => {
  const { t, level, kind, session, ...rest } = line;
  const text = Object.entries(rest).map(([key, value]) => `${key}=${typeof value === 'object' ? JSON.stringify(value) : value}`).join(' ');
  return `${t.slice(5, 19).replace('T', ' ')} ${level === 'error' ? 'ERR ' : level === 'warn' ? 'WARN' : level === 'debug' ? 'dbg ' : '    '} ${kind}${session ? ` ·${session.slice(0, 6)}` : ''}  ${text.length > 220 ? `${text.slice(0, 220)}…` : text}`;
};

export function render(summary) {
  const out = [], pct = (a, b) => b ? ` (${Math.round(a / b * 100)} %)` : '';
  const ms = value => value ? `p50 ${value.p50} ms · p95 ${value.p95} ms · max ${value.max} ms · ${value.n}` : '—';
  out.push(`${summary.lines} lines, ${summary.sessions} visits seen, ${summary.from ?? '—'} → ${summary.to ?? '—'}`);
  out.push(`levels: ${Object.entries(summary.levels).map(([k, v]) => `${k} ${v}`).join(' · ') || '—'}`, '');
  out.push('Problems (most frequent first)');
  if (!summary.problems.length) out.push('  none');
  for (const p of summary.problems) out.push(`  ${String(p.n).padStart(5)}× ${p.key}${p.example ? `  e.g. ${p.example}` : ''}  [${p.first.slice(5, 16)} → ${p.last.slice(5, 16)}]`);
  const f = summary.funnel;
  out.push('', 'Mint funnel');
  out.push(`  visits ${f.visits} → panel opened ${f.panels} → Mint pressed ${f.submits}${pct(f.submits, f.panels)} (${f.nfts} NFTs asked)`);
  out.push(`  server prepared ${f.prepared} · refused ${f.refused} → sent from the wallet ${f.sent}${pct(f.sent, f.submits)} → receipt ${f.receipts} → shown as minted ${f.settled}${pct(f.settled, f.sent)}`);
  out.push(`  cancelled in the wallet ${f.cancelled} · failed ${f.failed} · reverted ${f.reverted} · slow ${f.slow} · started again ${f.retried}`);
  for (const [key, n] of summary.mintErrors) out.push(`    ${String(n).padStart(4)}× ${key}`);
  for (const [key, n] of summary.refused) out.push(`    ${String(n).padStart(4)}× refused: ${key}`);
  const t = summary.timing;
  out.push('', 'Timing');
  out.push(`  recap on the server   ${ms(t.recapServer)}`, `  recap in the page     ${ms(t.recapPage)}`, `  mint prepare          ${ms(t.prepare)}`, `  sent → receipt        ${ms(t.receipt)}`, `  sent → shown minted   ${ms(t.settled)}`, `  effect frame median   ${ms(t.frame)}`, `  effect frame p95      ${ms(t.frameP95)}`);
  out.push('', `HTTP: ${Object.entries(summary.http.statuses).map(([k, v]) => `${k} ${v}`).join(' · ') || '—'}`);
  for (const [key, n] of summary.http.failing) out.push(`  ${String(n).padStart(5)}× ${key}`);
  if (summary.http.missing.length) out.push(`  404: ${summary.http.missing.map(([key, n]) => `${key} (${n})`).join(', ')}`);
  for (const r of summary.http.slowest.slice(0, 6)) out.push(`  ${r.where.padEnd(44)} ${ms(r)}`);
  const list = (title, rows) => { if (rows.length) out.push('', title, ...rows.map(([key, n]) => `  ${String(n).padStart(5)}  ${key}`)); };
  list('Browsers', summary.browsers); list('Screens', summary.views); list('Wallets', summary.wallets); list('Mint effect', summary.effects);
  list('Kinds', summary.kinds.slice(0, 20));
  return out.join('\n');
}

async function* readLines(files, stdin) {
  const sources = stdin ? [process.stdin] : files.map(file => createReadStream(file, 'utf8'));
  for (const source of sources) for await (const text of createInterface({ input: source, crlfDelay: Infinity })) {
    const start = text.indexOf('{"t":'); if (start < 0) continue;
    try { yield JSON.parse(text.slice(start)); } catch { /* A cut line. */ }
  }
}

export function matcher(options, now = Date.now()) {
  const since = sinceTime(options.since, now), floor = LEVELS[options.level] ?? 0, hash = options.hash.toLowerCase();
  return line => Date.parse(line.t) >= since && (LEVELS[line.level] ?? 0) >= floor && (!options.kind || line.kind.startsWith(options.kind)) && (!options.session || line.session === options.session) && (!hash || JSON.stringify(line).toLowerCase().includes(hash));
}

async function main() {
  const options = parseArguments(process.argv.slice(2));
  if (options.help) { console.log(readFileHead()); return; }
  const dir = options.dir || join(process.env.WRAPPED_DATA_DIR || fileURLToPath(new URL('../.wrapped-data/', import.meta.url)), 'logs');
  const since = sinceTime(options.since);
  const files = options.stdin ? [] : existsSync(dir) ? readdirSync(dir).filter(name => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(name) && name.slice(0, 10) >= new Date(since).toISOString().slice(0, 10)).sort().map(name => join(dir, name)) : [];
  if (!options.stdin && !files.length) { console.error(`No log file in ${dir} since ${new Date(since).toISOString()}.`); process.exitCode = 1; return; }
  const keep = matcher(options), lines = [];
  for await (const line of readLines(files, options.stdin)) if (keep(line)) lines.push(line);
  if (options.session || options.hash || options.tail) { for (const line of options.tail ? lines.slice(-options.tail) : lines) console.log(options.json ? JSON.stringify(line) : short(line)); return; }
  const summary = summarize(lines);
  console.log(options.json ? JSON.stringify(summary, null, 2) : render(summary));
}
function readFileHead() { return 'Usage: node scripts/logs.mjs [-] [--since 24h] [--kind mint.] [--level warn] [--session id] [--hash 0x…] [--tail 40] [--json] [--dir folder]'; }

// Run, not imported. In production the path goes through the `current` link, hence the real path.
const launched = (() => { try { return realpathSync(process.argv[1] ?? ''); } catch { return ''; } })();
if (launched && fileURLToPath(import.meta.url) === launched) main().catch(error => { console.error(error.message); process.exitCode = 1; });
