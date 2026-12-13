// Node 22 can lose a combined AbortSignal (AbortSignal.any over another one) to the garbage collector, and the time
// limit then never comes: a server that goes silent in the middle of a reply would hold a recap for ever.
// These use an ordinary timer and an ordinary controller, which stay alive.
const late = () => new DOMException('The operation timed out.', 'TimeoutError');

/** A controller that stops with its parent, and by itself after `ms`. */
export function linked(parent, ms) {
  const controller = new AbortController();
  const timer = ms && setTimeout(() => controller.abort(late()), ms);
  timer?.unref();
  const stop = () => { clearTimeout(timer); controller.abort(parent.reason); };
  if (parent?.aborted) stop();
  else parent?.addEventListener('abort', stop, { once: true });
  return controller;
}

/** Runs one request with a time limit. It ends on time even if the request ignores its signal. */
export async function within(ms, parent, task) {
  parent.throwIfAborted();
  const controller = new AbortController();
  const stop = () => controller.abort(parent.reason);
  const timer = setTimeout(() => controller.abort(late()), ms);
  parent.addEventListener('abort', stop, { once: true });
  const over = new Promise((_, reject) => { controller.signal.addEventListener('abort', () => reject(controller.signal.reason), { once: true }); });
  try { return await Promise.race([task(controller.signal), over]); }
  finally { clearTimeout(timer); parent.removeEventListener('abort', stop); }
}
