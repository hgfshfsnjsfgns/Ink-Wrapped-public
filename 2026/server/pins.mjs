import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { EditionError, dataDirectory, writeOnce } from './snapshots.mjs';
import { error as logError, info } from './log.mjs';

const UPLOAD = 'https://uploads.pinata.cloud/v3/files';
// Kubo's own defaults with version 1 addresses, so any IPFS node given the same bytes finds the same address again.
const KUBO_ADD = '/api/v0/add?cid-version=1&pin=true&quieter=true';
const HOUR = 3_600_000;
const CID = /^baf[a-z2-7]{50,60}$/, kept = (directory, cid) => join(directory, 'ipfs', cid);

/** Puts a file on IPFS: on our own node when WRAPPED_IPFS_API names it, on Pinata otherwise. Returns its address. */
export async function upload(name, type, bytes, { jwt = process.env.PINATA_JWT, api = process.env.WRAPPED_IPFS_API, fetcher = fetch } = {}) {
  const form = new FormData();
  if (api) {
    form.set('file', new Blob([bytes], { type }), name);
    const reply = await fetcher(`${api.replace(/\/$/, '')}${KUBO_ADD}`, { method: 'POST', body: form, signal: AbortSignal.timeout(25_000) });
    let cid = null;
    try { cid = reply.ok && JSON.parse((await reply.text()).trim().split('\n').at(-1))?.Hash; } catch {}
    if (!CID.test(cid)) throw new Error(`The IPFS node answered ${reply.status}`);
    return cid;
  }
  form.set('network', 'public'); form.set('name', name); form.set('file', new Blob([bytes], { type }), name);
  const reply = await fetcher(UPLOAD, { method: 'POST', headers: { authorization: `Bearer ${jwt}` }, body: form, signal: AbortSignal.timeout(25_000) });
  const cid = reply.ok && (await reply.json())?.data?.cid;
  if (!CID.test(cid)) throw new Error(`Pinata answered ${reply.status}`);
  return cid;
}

/** Our own copy of a pinned file, byte for byte, or null. Its address holds the same fingerprint as on IPFS. */
export async function readPinned(cid, directory = process.env.WRAPPED_DATA_DIR || dataDirectory) {
  const bytes = CID.test(cid) && await readFile(kept(directory, cid)).catch(() => null);
  return bytes ? { bytes, type: bytes[0] === 0x7b ? 'application/json' : 'image/jpeg' } : null;
}

/** Puts the picture of a recap, then its metadata, on IPFS. Each recap is pinned once. */
export function createPins({ jwt = process.env.PINATA_JWT, api = process.env.WRAPPED_IPFS_API, directory = process.env.WRAPPED_DATA_DIR || dataDirectory, hourly = 600, fetcher = fetch, now = Date.now } = {}) {
  const open = new Map(), service = { jwt, api, fetcher }, via = api ? 'node' : 'pinata';
  let recent = [];

  async function create(id, file, make) {
    try { return JSON.parse(await readFile(file, 'utf8')).cid; }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    recent = recent.filter(time => now() - time < HOUR);
    if (recent.length >= hourly) throw new EditionError(429, 'Many people are minting. Try again in a few minutes.');
    recent.push(now());
    const began = Date.now();
    try {
      const { png, metadata, site } = await make();
      const picture = await sharp(png).jpeg({ quality: 91, chromaSubsampling: '4:4:4', mozjpeg: true }).toBuffer(), image = await upload('ink-wrapped-2026.jpg', 'image/jpeg', picture, service);
      // Ink's explorer reads `image_url` first. Without it, it asks a public gateway that stopped answering in 2026.
      const card = Buffer.from(JSON.stringify({ ...metadata, image: `ipfs://${image}`, ...(site && { image_url: `${site}/ipfs/${image}` }) })), cid = await upload('ink-wrapped-2026.json', 'application/json', card, service);
      for (const folder of ['pins', 'ipfs']) await mkdir(join(directory, folder), { recursive: true, mode: 0o700 });
      await writeOnce(kept(directory, image), picture); await writeOnce(kept(directory, cid), card);
      await writeOnce(file, JSON.stringify({ cid, image }));
      info('ipfs.pinned', { snapshot: id, cid, image, via, ms: Date.now() - began, bytes: picture.byteLength });
      return cid;
    } catch (error) {
      logError('ipfs.failed', { snapshot: id, via, ms: Date.now() - began, error });
      throw new EditionError(503, 'The NFT image could not be saved. Try again in a moment.');
    }
  }
  return api || jwt ? (id, make) => {
    if (!open.has(id)) open.set(id, create(id, join(directory, 'pins', `${id}.json`), make).finally(() => open.delete(id)));
    return open.get(id);
  } : null;
}
