#!/bin/sh
# Installs our own IPFS node on the server, in place of Pinata: sudo sh setup.sh
# Kubo is checked against its published SHA-512 before it runs. The API (5101) and the gateway (8180) listen on
# 127.0.0.1 only. The "server" profile keeps the node from probing private networks, which hosting providers report.
# Run again at any time: each step checks what is already there.
set -eu
VERSION=v0.43.2
HERE=$(cd "$(dirname "$0")" && pwd)
export IPFS_PATH=/var/lib/ink-ipfs

if ! /usr/local/bin/ipfs version 2>/dev/null | grep -q "${VERSION#v}"; then
  work=$(mktemp -d)
  cd "$work"
  curl -fsSLO "https://github.com/ipfs/kubo/releases/download/$VERSION/kubo_${VERSION}_linux-amd64.tar.gz"
  curl -fsSLO "https://github.com/ipfs/kubo/releases/download/$VERSION/kubo_${VERSION}_linux-amd64.tar.gz.sha512"
  sha512sum -c "kubo_${VERSION}_linux-amd64.tar.gz.sha512"
  tar -xzf "kubo_${VERSION}_linux-amd64.tar.gz"
  install -m 0755 kubo/ipfs /usr/local/bin/ipfs
  cd /
fi

id ink-ipfs >/dev/null 2>&1 || useradd --system --home-dir /var/lib/ink-ipfs --shell /usr/sbin/nologin ink-ipfs
install -d -o ink-ipfs -g ink-ipfs -m 0700 /var/lib/ink-ipfs
as_node() { runuser -u ink-ipfs -- env IPFS_PATH=/var/lib/ink-ipfs /usr/local/bin/ipfs "$@"; }
if [ ! -f /var/lib/ink-ipfs/config ]; then
  as_node init --profile server
  as_node config Addresses.API /ip4/127.0.0.1/tcp/5101
  as_node config Addresses.Gateway /ip4/127.0.0.1/tcp/8180
  as_node config --json Swarm.ResourceMgr.MaxMemory '"512MB"'
fi

install -m 0644 "$HERE/ink-wrapped-ipfs.service" /etc/systemd/system/ink-wrapped-ipfs.service
systemctl daemon-reload
systemctl enable --now ink-wrapped-ipfs
ufw allow 4001/tcp comment 'Ink Wrapped IPFS node'
ufw allow 4001/udp comment 'Ink Wrapped IPFS node (QUIC)'

# Wait for the API, then put back every file the site already keeps: the addresses come out identical.
for _ in $(seq 30); do as_node id >/dev/null 2>&1 && break; sleep 1; done
for file in /var/lib/ink-wrapped/ipfs/*; do
  [ -f "$file" ] || continue
  cid=$(as_node add --cid-version=1 -Q --pin=true < "$file")
  [ "$cid" = "$(basename "$file")" ] || { echo "Different address for $file: $cid" >&2; exit 1; }
done

grep -q '^WRAPPED_IPFS_API=' /etc/ink-wrapped.env || echo 'WRAPPED_IPFS_API=http://127.0.0.1:5101' >> /etc/ink-wrapped.env
systemctl restart ink-wrapped
echo "IPFS node $(as_node id -f '<id>') is running. Pinned files: $(as_node pin ls --type=recursive -q | wc -l)."
