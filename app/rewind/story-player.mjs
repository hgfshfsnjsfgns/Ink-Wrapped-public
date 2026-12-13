const transitionMs = 400;
const interactive = [
  'a', 'button', 'input', 'textarea', 'select', 'label', 'details', 'summary',
  '[contenteditable]:not([contenteditable="false"])', 'audio[controls]', 'video[controls]',
  '[role="button"]', '[role="link"]', '[role="slider"]', '[role="tab"]',
  '[role="checkbox"]', '[role="switch"]', '[data-no-story-nav]',
].join(',');

/**
 * The Rewind player reserves the left third for back and the rest for next.
 * Bind once per chapter so an incoming scene ignores the tap that opened it.
 * When the visible card is narrower than the surface (a phone-shaped story centred on a
 * landscape tablet or a desktop), `zone` names that card: thirds are taken from it, and the
 * margins beside it count as its left and right edges.
 * @param {HTMLElement} surface
 * @param {{ previous: () => void, next: () => void, zone?: () => Element | null | undefined }} actions
 * @returns {() => void}
 */
export function bindStoryPlayer(surface, { previous, next, zone }) {
  const doc = surface.ownerDocument;
  const listeners = new AbortController();
  const options = { signal: listeners.signal, passive: true };
  const readyAt = performance.now() + transitionMs;
  let gesture;

  function isControl(target) {
    return Boolean(target?.closest?.(interactive));
  }

  function hasSelection() {
    return doc.getSelection()?.isCollapsed === false;
  }

  function begin(event) {
    if (!event.isPrimary || event.button !== 0 || performance.now() < readyAt) return;
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (isControl(event.target) || hasSelection()) return;
    gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, time: performance.now(), moved: false };
  }

  function track(event) {
    if (!gesture || event.pointerId !== gesture.id) return;
    const dx = Math.abs(event.clientX - gesture.x);
    const dy = Math.abs(event.clientY - gesture.y);
    if (dy > 12 && dy >= dx) {
      gesture = undefined;
      return;
    }
    if (Math.max(dx, dy) > 10) gesture.moved = true;
  }

  function finish(event) {
    track(event);
    if (!gesture || event.pointerId !== gesture.id) return;
    const start = gesture;
    gesture = undefined;
    const target = doc.elementFromPoint(event.clientX, event.clientY);
    if (!surface.contains(target) || isControl(target) || hasSelection()) return;
    const bounds = surface.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      (dx < 0 ? next : previous)();
    } else if (!start.moved && performance.now() - start.time < 500) {
      const card = zone?.()?.getBoundingClientRect();
      const area = card?.width ? card : bounds;
      (event.clientX - area.left < area.width / 3 ? previous : next)();
    }
  }

  function cancel() {
    gesture = undefined;
  }

  // Capture a second contact even when it lands on a control outside the scene.
  doc.addEventListener('pointerdown', event => {
    if (gesture && gesture.id !== event.pointerId) cancel();
  }, { ...options, capture: true });
  surface.addEventListener('pointerdown', begin, options);
  doc.addEventListener('pointermove', track, options);
  doc.addEventListener('pointerup', finish, options);
  doc.addEventListener('pointercancel', cancel, options);
  doc.addEventListener('scroll', cancel, { ...options, capture: true });
  surface.addEventListener('contextmenu', cancel, options);
  doc.addEventListener('visibilitychange', cancel, options);
  // Navigation belongs to the pointer sequence. Its following click is left to native controls.
  return () => listeners.abort();
}
