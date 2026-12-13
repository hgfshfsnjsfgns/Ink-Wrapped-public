// What happened during this visit, sent to the site in small batches so a problem can be understood later.
// Never a wallet address: the server would replace it anyway, and the page does not send it in the first place.
// With localStorage['ink-wrapped:debug'] = '1', or ?debug in the address, every event is also printed in the console.
// inkWrappedLog() returns this visit's events, to paste in a bug report.
const ADDRESS = /\b0x[0-9a-fA-F]{40}\b|\b0x[0-9a-fA-F]{4}…[0-9a-fA-F]{4}\b/g;
const started = globalThis.performance?.now() ?? 0;
const session = Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const queue = [], kept = [];
let timer = 0, sent = 0, debug = false;
try { debug = localStorage.getItem('ink-wrapped:debug') === '1' || new URLSearchParams(location.search).has('debug'); } catch { /* Private mode. */ }

/** Flat fields only: short strings, rounded numbers, no address. */
export function cleanFields(fields = {}) {
  const out = {};
  for (const [key, value] of Object.entries(fields).slice(0, 24)) {
    if (value === undefined || value === null) continue;
    if (typeof value === 'number') out[key] = Number.isFinite(value) ? Math.round(value * 100) / 100 : String(value);
    else if (typeof value === 'boolean') out[key] = value;
    else if (typeof value === 'bigint') out[key] = value.toString();
    else { const text = String(value instanceof Error ? value.message : value).replace(ADDRESS, '0x…'); out[key] = text.length > (key === 'stack' ? 1200 : 300) ? `${text.slice(0, key === 'stack' ? 1200 : 300)}…` : text; }
  }
  return out;
}
/** What an error says, whatever threw it: a wallet, the network or the page. */
export function describe(error) {
  if (!error || typeof error !== 'object') return { message: String(error) };
  return cleanFields({ name: error.name, code: error.code ?? error.data?.originalError?.code, message: error.shortMessage ?? error.message, stack: error.stack?.split('\n').slice(0, 6).join('\n') });
}

function send(final = false) {
  clearTimeout(timer); timer = 0;
  if (!queue.length || sent > 400) return;
  const events = queue.splice(0, 50), body = JSON.stringify({ session, events });
  sent += events.length;
  // While the page is open, fetch says whether the site took the batch, and a batch that failed is tried once more.
  // When it closes, only a beacon still leaves; a plain string is the form every browser sends reliably.
  if (final) { try { if (navigator.sendBeacon?.('/api/log', body)) { if (queue.length) send(true); return; } } catch { /* Then fetch. */ } }
  void fetch('/api/log', { method: 'POST', body, headers: { 'content-type': 'text/plain;charset=UTF-8' }, keepalive: true, credentials: 'same-origin' })
    .then(response => { if (!response.ok && response.status !== 429) throw new Error(String(response.status)); })
    .catch(() => { const again = events.filter(event => !event.retry); if (again.length && !final) { queue.unshift(...again.map(event => ({ ...event, retry: true }))); sent -= again.length; if (!timer) timer = setTimeout(send, 8000); } });
  if (queue.length) send(final);
}

/** Records one event. level: info, warn or error. */
export function track(kind, fields = {}, level = 'info') {
  // The event's own kind and level always win over a field of the same name.
  const event = { at: Math.round((globalThis.performance?.now() ?? 0) - started), ...cleanFields(fields), kind, level };
  kept.push(event); if (kept.length > 300) kept.shift();
  if (debug) (level === 'error' ? console.error : level === 'warn' ? console.warn : console.debug)('[ink-wrapped]', kind, event);
  if (typeof window === 'undefined') return event;
  if (sent > 400) return event;
  queue.push(event); if (queue.length > 120) queue.shift();
  if (queue.length >= 20 || level === 'error') send(); else if (!timer) timer = setTimeout(send, 8000);
  return event;
}
export const fail = (kind, error, fields = {}) => track(kind, { ...fields, ...describe(error) }, 'error');

if (typeof window !== 'undefined') {
  window.inkWrappedLog = () => ({ session, events: kept.slice() });
  addEventListener('pagehide', () => send(true));
  document.addEventListener('visibilitychange', () => { if (document.hidden) send(true); });
  addEventListener('error', event => {
    if (event.target && event.target !== window) { track('resource.error', { tag: event.target.tagName, src: event.target.src || event.target.href }, 'warn'); return; }
    track('page.error', { message: event.message, file: event.filename?.replace(location.origin, ''), line: event.lineno, column: event.colno, stack: event.error?.stack }, 'error');
  }, true);
  addEventListener('unhandledrejection', event => fail('page.rejection', event.reason));
  const view = () => `${innerWidth}x${innerHeight}`, calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  track('visit', { page: location.pathname.replace(/[0-9a-f]{64}/, ':id'), agent: navigator.userAgent, view: view(), ratio: devicePixelRatio, touch: matchMedia('(pointer: coarse)').matches, reduced: calm, language: navigator.language, wallet: Boolean(window.ethereum), referrer: document.referrer ? new URL(document.referrer).host : '' });
}
