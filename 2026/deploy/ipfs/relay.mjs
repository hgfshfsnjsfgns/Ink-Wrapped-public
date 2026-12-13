// Gives deploy.mjs and testnet.mjs the server's IPFS node on 127.0.0.1:5101. The server refuses SSH port forwarding
// (AllowTcpForwarding no), so each request is replayed there by curl, over ssh, and the answer comes back the same way.
//   node 2026/deploy/ipfs/relay.mjs &      then WRAPPED_IPFS_API=http://127.0.0.1:5101 for the script that uploads
// Only POSTs to the Kubo API pass, with a plain content type: nothing typed into the request reaches the remote shell.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';

const host = process.env.WRAPPED_HOST || 'vps-ovh', port = Number(process.env.WRAPPED_IPFS_RELAY_PORT || 5101);
const PATH = /^\/api\/v0\/[a-z/]+(\?[\w=&.-]*)?$/, TYPE = /^[\w/.+-]+(; *boundary=[\w'()+,./:=?-]+)?$/i;
const quote = text => `'${text.replaceAll("'", `'\\''`)}'`;

const server = createServer((req, res) => {
  const type = String(req.headers['content-type'] || 'application/octet-stream');
  if (req.method !== 'POST' || !PATH.test(req.url) || !TYPE.test(type)) { res.writeHead(404).end(); return; }
  const remote = `curl -sS -X POST -H ${quote(`content-type: ${type}`)} --data-binary @- -w '\\n%{http_code}' ${quote(`http://127.0.0.1:5101${req.url}`)}`;
  const ssh = spawn('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15', host, remote], { stdio: ['pipe', 'pipe', 'inherit'] });
  const out = [];
  ssh.stdout.on('data', chunk => out.push(chunk));
  req.pipe(ssh.stdin);
  ssh.on('close', code => {
    const text = Buffer.concat(out).toString(), cut = text.lastIndexOf('\n'), status = Number(text.slice(cut + 1));
    if (code !== 0 || !status) { res.writeHead(502, { 'content-type': 'text/plain' }).end('The IPFS node on the server did not answer.'); return; }
    res.writeHead(status, { 'content-type': 'application/json' }).end(text.slice(0, cut));
  });
});
server.listen(port, '127.0.0.1', () => console.log(`IPFS relay to ${host} on http://127.0.0.1:${port}`));
