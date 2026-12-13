/** Runs a few tasks at a time. The others wait in line, up to a limit, and may leave it. */
export function createGate(limit, longest = Infinity) {
  let active = 0;
  const line = [];
  const advance = () => {
    while (active < limit && line.length) { active += 1; line.shift().enter(); }
    line.forEach((place, ahead) => place.onWait?.(ahead));
  };
  return {
    get active() { return active; },
    get waiting() { return line.length; },
    get busy() { return active >= limit; },
    get full() { return active >= limit && line.length >= longest; },
    async run(task, { signal, onWait } = {}) {
      signal?.throwIfAborted();
      if (active < limit) active += 1;
      else await new Promise((resolve, reject) => {
        const leave = () => { const at = line.indexOf(place); if (at >= 0) { line.splice(at, 1); reject(signal.reason); advance(); } };
        const place = { onWait, enter() { signal?.removeEventListener('abort', leave); resolve(); } };
        signal?.addEventListener('abort', leave, { once: true });
        line.push(place);
        onWait?.(line.length - 1);
      });
      try { return await task(); } finally { active -= 1; advance(); }
    },
  };
}
