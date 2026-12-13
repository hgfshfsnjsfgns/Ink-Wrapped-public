// What happened, one JSON line at a time, so a problem can be understood after the fact.
// Every line goes to <data>/logs/YYYY-MM-DD.jsonl, kept 30 days. Warnings and errors also go to the journal.
// No IP address and no wallet address is ever written: a wallet becomes a short tag, the same for the whole season,
// made with a secret kept next to the logs. Transaction hashes and recap ids stay, because they are what a fix needs.
import { createHash, randomBytes } from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40, none: 99 };
const ADDRESS = /\b0x[0-9a-fA-F]{40}\b/g, SHORT = /\b0x[0-9a-fA-F]{4}(?:…|\.\.\.)[0-9a-fA-F]{4}\b/g;
const LONGEST = 600;
const RECENT = 2000;

let secret = randomBytes(32), directory = null, keepDays = 30, maxBytes = 64 * 1024 * 1024, echo = 'none', clock = Date.now;
let day = '', written = 0, dropped = 0;
const recent = [], listeners = new Set();

/** The tag that stands for a wallet in the logs. */
export function walletTag(address) {
  if (typeof address !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(address)) return null;
  return 'w:' + createHash('sha256').update(secret).update(address.toLowerCase()).digest('hex').slice(0, 10);
}

// Strings are shortened and addresses replaced; objects keep two levels, enough for an error and its context.
function clean(value, depth = 0) {
  if (value === null || typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? Math.round(value * 1000) / 1000 : String(value);
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'string') { const text = value.replace(ADDRESS, match => walletTag(match)).replace(SHORT, '0x…'); return text.length > LONGEST ? `${text.slice(0, LONGEST)}…` : text; }
  if (value instanceof Error) return clean({ name: value.name, message: value.message, code: value.code, status: value.status, stack: value.stack?.split('\n').slice(0, 6).join('\n') }, depth);
  if (depth > 2) return '[…]';
  if (Array.isArray(value)) return value.slice(0, 30).map(item => clean(item, depth + 1));
  if (typeof value === 'object') return Object.fromEntries(Object.entries(value).slice(0, 40).filter(([, item]) => item !== undefined && typeof item !== 'function').map(([key, item]) => [key.slice(0, 40), clean(item, depth + 1)]));
  return undefined;
}

function prune() {
  if (!directory) return;
  const oldest = new Date(clock() - keepDays * 86_400_000).toISOString().slice(0, 10);
  for (const name of readdirSync(directory)) if (/^\d{4}-\d{2}-\d{2}\.jsonl$/.test(name) && name.slice(0, 10) < oldest) try { unlinkSync(join(directory, name)); } catch { /* Next day. */ }
}

/** Writes one event. level: debug, info, warn or error. */
export function log(level, kind, fields = {}) {
  const { t: _t, level: _level, kind: _kind, ...rest } = clean(fields) ?? {};
  const line = { t: new Date(clock()).toISOString(), level, kind, ...rest };
  recent.push(line); if (recent.length > RECENT) recent.shift();
  for (const listener of listeners) try { listener(line); } catch { /* A listener never stops the log. */ }
  const text = JSON.stringify(line);
  if (LEVELS[level] >= LEVELS[echo]) (level === 'error' ? console.error : console.warn)(text);
  if (!directory) return line;
  const today = line.t.slice(0, 10);
  // After a restart the day's file already counts toward the limit.
  if (today !== day) { day = today; dropped = 0; try { written = statSync(join(directory, `${today}.jsonl`)).size; } catch { written = 0; } try { prune(); } catch { /* Kept for now. */ } }
  // A runaway loop must not fill the disk.
  if (written > maxBytes) { dropped += 1; if (dropped === 1) console.error(JSON.stringify({ t: line.t, level: 'error', kind: 'log.full', maxBytes })); return line; }
  try { appendFileSync(join(directory, `${today}.jsonl`), text + '\n', { mode: 0o600 }); written += Buffer.byteLength(text) + 1; }
  catch (error) { console.error('log:', error.message); }
  return line;
}
export const info = (kind, fields) => log('info', kind, fields);
export const warn = (kind, fields) => log('warn', kind, fields);
export const error = (kind, fields) => log('error', kind, fields);
export const debug = (kind, fields) => log('debug', kind, fields);

/** Starts writing to disk. Before this, and in tests, events only stay in memory. */
export function startLog({ dataDirectory, days = 30, limit = maxBytes, journal = 'warn', now = Date.now } = {}) {
  clock = now; keepDays = days; maxBytes = limit; echo = journal;
  if (!dataDirectory) return;
  directory = join(dataDirectory, 'logs');
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const file = join(directory, '.secret');
  try { secret = Buffer.from(readFileSync(file, 'utf8').trim(), 'hex'); if (secret.length !== 32) throw new Error('short'); }
  catch { secret = randomBytes(32); writeFileSync(file, secret.toString('hex'), { mode: 0o600 }); }
}
export function stopLog() { directory = null; day = ''; }

/** The last events in memory, for tests and the health check. */
export const recentLogs = (filter = () => true) => recent.filter(filter);
export function onLog(listener) { listeners.add(listener); return () => listeners.delete(listener); }
export const clearLogs = () => { recent.length = 0; };
