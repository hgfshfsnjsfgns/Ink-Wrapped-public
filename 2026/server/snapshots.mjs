import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdir, link, readFile, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getMemories } from '../src/memories.js';
import { privateMoment, withoutWallet } from '../src/private.js';
import { isAddress } from '../src/season.js';

export const dataDirectory = fileURLToPath(new URL('../.wrapped-data/', import.meta.url));
export const jsonText = value => JSON.stringify(value, (_, field) => typeof field === 'bigint' ? String(field) : field);
export const isSnapshotId = id => typeof id === 'string' && /^[0-9a-f]{64}$/.test(id);
const digest = data => createHash('sha256').update(data).digest('hex');

export class EditionError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// A reader sees either the whole previous file or the whole new file, including across processes.
export async function writeOnce(file, bytes) {
  const temp = `${file}.${randomBytes(12).toString('hex')}.tmp`;
  await writeFile(temp, bytes, { mode: 0o600, flag: 'wx' });
  try { await link(temp, file); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
  finally { await unlink(temp); }
}

export function createSnapshotStore(directory = process.env.WRAPPED_DATA_DIR || dataDirectory) {
  let keyPromise;
  async function loadKey() {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const path = join(directory, 'report-signing.key');
    try { return await readFile(path); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    await writeOnce(path, randomBytes(32));
    return readFile(path);
  }
  async function signature(body) {
    keyPromise ||= loadKey().catch(error => { keyPromise = undefined; throw error; });
    const key = await keyPromise;
    if (key.length !== 32) throw new Error('Invalid snapshot signing key');
    return createHmac('sha256', key).update('ink-wrapped/report/v1.').update(body).digest();
  }
  async function ticket(report) {
    const body = Buffer.from(jsonText(report)).toString('base64url');
    return `${body}.${(await signature(body)).toString('base64url')}`;
  }
  async function fromTicket(token) {
    if (typeof token !== 'string' || token.length > 48000 || !/^[\w-]+\.[\w-]{43}$/.test(token)) throw new EditionError(400, 'Reopen your recap to use this report.');
    const [body, mac] = token.split('.');
    if (!timingSafeEqual(await signature(body), Buffer.from(mac, 'base64url'))) throw new EditionError(400, 'Reopen your recap to use this report.');
    return JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  }
  // A private recap is stored without its wallet. The salt keeps its id from being guessed, the parent links it to a minted NFT.
  async function save(token, momentId, { hidden = false, nado = null, parent = null } = {}) {
    const report = await fromTicket(token);
    const moment = hidden ? privateMoment(report, momentId, nado) : getMemories(report, { nado }).find(item => item.id === momentId);
    if (report.demo !== false || !isAddress(report.address) || !moment) throw new EditionError(400, 'Choose a moment from this recap.');
    if (parent && (await get(parent)).report.address !== report.address) throw new EditionError(400, 'Choose a moment from this recap.');
    const data = jsonText(hidden ? { version: 1, hidden: true, salt: randomBytes(16).toString('hex'), parent, report: withoutWallet(report), momentId, moment } : { version: 1, report, momentId, moment });
    const id = digest(data);
    const folder = join(directory, 'snapshots', id.slice(0, 2));
    await mkdir(folder, { recursive: true, mode: 0o700 });
    await writeOnce(join(folder, `${id}.json`), data);
    return { id, momentId };
  }
  async function get(id) {
    if (!isSnapshotId(id)) throw new EditionError(404, 'Recap not found.');
    let body;
    try { body = await readFile(join(directory, 'snapshots', id.slice(0, 2), `${id}.json`)); }
    catch (error) { if (error.code === 'ENOENT') throw new EditionError(404, 'Recap not found.'); throw error; }
    if (digest(body) !== id) throw new Error('Stored recap has changed');
    return { ...JSON.parse(body), id };
  }
  async function bindCollection(identity) {
    const file = join(directory, 'collection.json');
    let encoded;
    try { encoded = await readFile(file, 'utf8'); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      if (!identity) return;
      await mkdir(directory, { recursive:true, mode:0o700 });
      await writeOnce(file, jsonText(identity));
      encoded = await readFile(file, 'utf8');
    }
    const pinned = JSON.parse(encoded);
    if (!identity || pinned.contract !== identity.contract || pinned.chainId !== identity.chainId) {
      throw new EditionError(503, 'The original collectible collection is unavailable.');
    }
  }
  return { ticket, fromTicket, save, get, bindCollection };
}
