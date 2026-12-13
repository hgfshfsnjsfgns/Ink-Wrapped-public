import { createHash } from 'node:crypto';
import { lookup } from 'node:dns';
import { request } from 'node:https';
import { BlockList, isIP } from 'node:net';
import sharp from 'sharp';
import { linked } from './limit.mjs';
import { info } from './log.mjs';

// NFT images come from addresses chosen by token creators. Visitors never contact those hosts:
// this server reads images it has seen in a recap, refuses private networks, and sends a small WebP.
const GATEWAYS = ['https://ipfs.filebase.io/ipfs/', 'https://ipfs.raribleuserdata.com/ipfs/', 'https://gateway.pinata.cloud/ipfs/'];
const MAX_BYTES = 12_000_000;
// Animated GIFs can weigh 30 MB. Their first frame is enough, and it comes first in the file.
const GIF_BYTES = 4_000_000;
const TIMEOUT = 12_000;

const blocked = new BlockList();
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3]]) blocked.addSubnet(net, bits, 'ipv4');
const globalV6 = new BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');
for (const [net, bits] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16]]) blocked.addSubnet(net, bits, 'ipv6');

export function isPublicIp(address) {
  const family = isIP(address);
  if (family === 4) return !blocked.check(address, 'ipv4');
  return family === 6 && globalV6.check(address, 'ipv6') && !blocked.check(address, 'ipv6');
}

// The socket connects to the exact address that was checked.
function publicLookup(host, options, done) {
  lookup(host, { ...options, all: true }, (error, found) => {
    if (error) return done(error);
    if (!found.length || found.some(row => !isPublicIp(row.address))) return done(new Error('Private address'));
    return options.all ? done(null, found) : done(null, found[0].address, found[0].family);
  });
}

/** Collections named like an advert stay off the wall. */
export const isAdvert = name => /https?:|www\.|\b[\w-]+\.(?:com|xyz|io|net|org|app|site|online|live|vip|top)\b|\b(?:claim|airdrop|voucher|reward|giveaway|visit|would you|donate|support me)\b|\$\s?\d/i.test(String(name ?? ''));

export function galleryImage(instance) {
  const source = instance?.image_url ?? instance?.metadata?.image;
  if (typeof source !== 'string' || source.length > 400) return null;
  const path = /^ipfs:\/\/(?:ipfs\/)?(.+)$/.exec(source)?.[1];
  let url;
  try { url = new URL(path ? `https://ipfs.io/ipfs/${path}` : source); } catch { return null; }
  if (url.protocol !== 'https:' || url.username || url.password || url.port || isIP(url.hostname.replace(/[[\]]/g, '')) || /\.(mp4|webm|mov|mp3|glb)$/i.test(url.pathname)) return null;
  return url.href.length <= 400 ? url.href : null;
}

function download(address, signal, hops = 3) {
  return new Promise((resolve, reject) => {
    const url = new URL(address);
    if (url.protocol !== 'https:' || url.port || isIP(url.hostname.replace(/[[\]]/g, ''))) { reject(new Error('Unsupported address')); return; }
    const call = request(url, { lookup: publicLookup, signal, headers: { accept: 'image/*', 'user-agent': 'Mozilla/5.0 (compatible; image-fetch)' } }, reply => {
      const location = reply.headers.location;
      if (reply.statusCode >= 300 && reply.statusCode < 400 && location && hops > 0) {
        reply.resume();
        try { resolve(download(new URL(location, url).href, signal, hops - 1)); } catch (error) { reject(error); }
        return;
      }
      if (reply.statusCode !== 200 || !/^(image\/|application\/octet-stream)/.test(reply.headers['content-type'] ?? '')) { reply.resume(); reject(new Error('No image')); return; }
      const parts = [], gif = /^image\/gif/.test(reply.headers['content-type']);
      let size = 0;
      reply.on('data', part => {
        size += part.length;
        if (gif && size > GIF_BYTES) { resolve(Buffer.concat([...parts, part])); reply.destroy(); }
        else if (size > MAX_BYTES) reply.destroy(new Error('Image too large'));
        else parts.push(part);
      });
      reply.on('end', () => resolve(Buffer.concat(parts)));
      reply.on('error', reject);
    });
    call.on('error', reject);
    call.end();
  });
}

async function fetchThumbnail(source) {
  const path = /\/ipfs\/(.+)$/.exec(source)?.[1];
  const addresses = path ? GATEWAYS.map(gateway => gateway + path) : [source];
  const stop = linked(null, TIMEOUT), { signal } = stop;
  try {
    const bytes = await Promise.any(addresses.map(address => download(address, signal)));
    return await sharp(bytes, { limitInputPixels: 60_000_000 }).rotate().resize(520, 520, { fit: 'cover', withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
  } finally { stop.abort(); }
}

export const imageId = source => createHash('sha256').update(source).digest('hex').slice(0, 32);

export function createGallery({ read = fetchThumbnail, limit = 400, concurrency = 8 } = {}) {
  const sources = new Map();
  const images = new Map();
  let active = 0;
  function remember(report) {
    if (!Array.isArray(report?.gallery)) return;
    for (const { image } of report.gallery) {
      if (galleryImage({ image_url: image }) !== image) continue;
      sources.set(imageId(image), image);
      if (sources.size > 5000) sources.delete(sources.keys().next().value);
    }
  }
  function get(id) {
    if (images.has(id)) return images.get(id);
    const source = sources.get(id);
    if (!source || active >= concurrency * 4) { if (source) info('gallery.busy', { active }); return Promise.resolve(null); }
    active++;
    const began = Date.now();
    // Dead NFT pictures are common: the reason is kept, as information rather than a warning.
    const job = read(source).catch(error => { info('gallery.failed', { host: /\/ipfs\//.test(source) ? 'ipfs' : (() => { try { return new URL(source).host; } catch { return '?'; } })(), ms: Date.now() - began, error: error?.errors?.[0]?.message ?? error?.message }); return null; }).finally(() => { active--; });
    images.set(id, job);
    // A host that failed once can be asked again a minute later.
    void job.then(bytes => { if (!bytes) setTimeout(() => images.delete(id), 60_000).unref(); });
    if (images.size > limit) images.delete(images.keys().next().value);
    return job;
  }
  return { remember, get };
}
