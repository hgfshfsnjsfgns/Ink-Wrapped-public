import { randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { charityById } from '../src/charities.js';
import { X_HANDLE } from '../src/post.js';
import { EditionError } from './snapshots.mjs';

// Milestones are announced on X. Each announcement is added by its link,
// read once through X's public oEmbed service, then served from here without any X script.
const OEMBED = 'https://publish.x.com/oembed';
const EPOCH = 1288834974657n;
const fail = (status, message) => { throw new EditionError(status, message); };
const entities = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ', mdash: '—', hellip: '…' };
const decode = text => text.replace(/&(#\d+|#x[\da-f]+|\w+);/gi, (all, name) => entities[name] ?? (name[0] === '#' ? String.fromCodePoint(name[1].toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1))) : all));

export function readPostUrl(value) {
  const match = /^https:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/(\w{1,15})\/status\/(\d{1,20})(?:[/?#].*)?$/.exec(String(value ?? '').trim());
  return match && { handle: match[1], id: match[2] };
}

/** The words of a post, with its links kept as data. Pictures stay on X. */
export function readPostHtml(html) {
  const body = /<p[^>]*>([\s\S]*?)<\/p>/.exec(String(html))?.[1];
  if (!body) return null;
  const parts = [];
  for (const piece of body.replace(/<br\s*\/?>/gi, '\n').split(/(<a [^>]*>[\s\S]*?<\/a>)/)) {
    const text = decode(piece.replace(/<[^>]+>/g, '')), href = decode(/^<a [^>]*href="([^"]*)"/.exec(piece)?.[1] ?? '');
    if (!text || /^pic\.(?:twitter|x)\.com\//.test(text)) continue;
    parts.push(/^https:\/\/t\.co\/\w+$/.test(href) && /^https?:\/\/t\.co\//.test(text) ? { text: 'link', href } : { text });
  }
  if (parts.length) parts.at(-1).text = parts.at(-1).text.trimEnd();
  return parts.length && parts.some(part => part.text) ? parts.slice(0, 60) : null;
}

export function createDonations({ directory = process.env.WRAPPED_DATA_DIR || fileURLToPath(new URL('../.wrapped-data/', import.meta.url)), handle = process.env.WRAPPED_X_HANDLE || X_HANDLE, fetcher = fetch } = {}) {
  const file = join(directory, 'donations.json'), secret = join(directory, 'donations.key');
  let queue = Promise.resolve();
  async function list() {
    try { return JSON.parse(await readFile(file, 'utf8')); }
    catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  }
  async function write(rows) {
    const temp = `${file}.${randomBytes(6).toString('hex')}.tmp`;
    await writeFile(temp, JSON.stringify(rows), { mode: 0o600 }); await rename(temp, file);
  }
  async function key() {
    try { return (await readFile(secret, 'utf8')).trim(); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const value = randomBytes(18).toString('base64url');
    try { await writeFile(secret, value, { mode: 0o600, flag: 'wx' }); return value; }
    catch (error) { if (error.code !== 'EEXIST') throw error; return (await readFile(secret, 'utf8')).trim(); }
  }
  async function check(value) {
    const real = Buffer.from(await key()), given = Buffer.from(String(value ?? ''));
    if (given.length !== real.length || !timingSafeEqual(given, real)) { await new Promise(resolve => setTimeout(resolve, 400)); fail(403, 'Wrong key.'); }
  }
  // Writes run one after the other, so two quick additions both stay.
  const change = job => { const run = queue.then(job); queue = run.catch(() => {}); return run; };
  async function add({ url, amount, charity }) {
    const post = readPostUrl(url);
    if (!post) fail(400, 'Paste the link of a post on X.');
    if (post.handle.toLowerCase() !== handle.toLowerCase()) fail(400, `Only posts from @${handle} appear here.`);
    const cash = amount === undefined || amount === '' ? null : Number(amount);
    if (cash !== null && !(Number.isFinite(cash) && cash > 0 && cash < 1e9)) fail(400, 'Enter the amount as a number.');
    const query = new URLSearchParams({ url: `https://x.com/${handle}/status/${post.id}`, omit_script: '1', dnt: 'true' });
    let found;
    try {
      const reply = await fetcher(`${OEMBED}?${query}`, { signal: AbortSignal.timeout(12_000), headers: { accept: 'application/json' } });
      if (reply.status === 404 || reply.status === 403) fail(404, 'X can’t find this post.');
      if (!reply.ok) fail(503, 'X did not answer. Try again in a minute.');
      found = await reply.json();
    } catch (error) { if (error instanceof EditionError) throw error; fail(503, 'X did not answer. Try again in a minute.'); }
    // X redirects any name to the real author, so the author is checked on its answer.
    if (String(found.author_url).split('/').pop().toLowerCase() !== handle.toLowerCase()) fail(400, `Only posts from @${handle} appear here.`);
    const text = readPostHtml(found.html);
    if (!text) fail(503, 'This post could not be read.');
    const row = { id: post.id, time: Number((BigInt(post.id) >> 22n) + EPOCH), name: String(found.author_name).slice(0, 60), text, amount: cash === null ? null : Math.round(cash * 100) / 100, charity: charityById(Number(charity))?.id ?? null };
    await change(async () => { await mkdir(directory, { recursive: true, mode: 0o700 }); await write([row, ...(await list()).filter(item => item.id !== row.id)].sort((a, b) => b.time - a.time)); });
    return row;
  }
  const remove = id => change(async () => write((await list()).filter(item => item.id !== String(id))));
  async function view() { return { handle, posts: (await list()).map(row => ({ ...row, url: `https://x.com/${handle}/status/${row.id}` })) }; }
  return { view, add, remove, check, key };
}

// `node server/donations.mjs` prints the private key that unlocks the add form.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) console.log(await createDonations().key());
