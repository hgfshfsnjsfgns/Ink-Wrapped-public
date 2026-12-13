// What a careful tester notices on a screen, run inside the page. Each finding names the element, so the same problem
// seen by many testers is counted once. Decorations (aria-hidden, the WebGL stage) are left out.
export function audit({ touch }) {
  const W = innerWidth, H = innerHeight, found = [], seen = new Set();
  const add = (kind, el, detail = '') => {
    const who = el ? path(el) : '';
    const key = `${kind}|${who}|${detail}`;
    if (seen.has(key) || found.length > 60) return;
    seen.add(key);
    const r = el?.getBoundingClientRect?.();
    found.push({ kind, who, detail, text: el ? label(el).slice(0, 80) : '', rect: r ? { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) } : null });
  };
  function path(el) {
    const parts = [];
    for (let node = el; node && node.nodeType === 1 && parts.length < 4; node = node.parentElement) {
      let part = node.tagName.toLowerCase();
      if (node.id) { parts.unshift(`${part}#${node.id}`); break; }
      const classes = [...node.classList].filter(name => !/^(is-|seen|rise|line)/.test(name)).slice(0, 2);
      if (classes.length) part += `.${classes.join('.')}`;
      const action = node.getAttribute('data-action');
      if (action) part += `[data-action=${action}]`;
      parts.unshift(part);
    }
    return parts.join(' > ');
  }
  function label(el) {
    return (el.getAttribute?.('aria-label') || el.getAttribute?.('title') || el.innerText || el.textContent || el.getAttribute?.('alt') || el.value || '').trim().replace(/\s+/g, ' ');
  }
  const hiddenByTree = el => Boolean(el.closest('[hidden],[aria-hidden="true"],dialog:not([open]),template,noscript,details:not([open]) > :not(summary)'));
  // A modal window makes the rest of the page inert: only what is inside it counts.
  const modal = [...document.querySelectorAll('dialog[open]')].find(dialog => { try { return dialog.matches(':modal'); } catch { return false; } });
  const inScope = el => !modal || modal.contains(el);
  // Content in a box that scrolls can be reached by scrolling it.
  const scrolls = el => { for (let node = el.parentElement; node && node !== document.documentElement; node = node.parentElement) { const s = getComputedStyle(node); if (/(auto|scroll)/.test(s.overflowY + s.overflowX) && (node.scrollHeight > node.clientHeight + 1 || node.scrollWidth > node.clientWidth + 1)) return true; } return false; };
  const pinned = el => { for (let node = el; node && node.nodeType === 1; node = node.parentElement) if (/(fixed|sticky)/.test(getComputedStyle(node).position)) return true; return false; };
  function visible(el) {
    if (hiddenByTree(el)) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    for (let node = el; node && node.nodeType === 1; node = node.parentElement) {
      const s = getComputedStyle(node);
      if (s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) < 0.05) return false;
    }
    return true;
  }
  const scroller = document.scrollingElement;
  const pageScrolls = scroller.scrollHeight > H + 2 && getComputedStyle(document.body).overflowY !== 'hidden' && getComputedStyle(document.documentElement).overflowY !== 'hidden';

  // The page is wider than the screen.
  if (scroller.scrollWidth > W + 1) {
    const culprits = [...document.body.querySelectorAll('*')].filter(el => !hiddenByTree(el) && el.getBoundingClientRect().right > W + 1 && el.getBoundingClientRect().width > 0)
      .filter(el => ![...el.children].some(child => child.getBoundingClientRect().right > W + 1)).slice(0, 3);
    if (culprits.length) culprits.forEach(el => add('page-wider-than-screen', el, `${scroller.scrollWidth}px > ${W}px`));
    else add('page-wider-than-screen', null, `${scroller.scrollWidth}px > ${W}px`);
  }

  // Values a person should never read.
  const words = document.body.innerText;
  for (const [bad, pattern] of [['undefined', /\bundefined\b/], ['NaN', /\bNaN\b/], ['[object Object]', /\[object Object\]/], ['Infinity', /\bInfinity\b/], ['null', /\bnull\b/]]) {
    if (!pattern.test(words)) continue;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) if (pattern.test(node.textContent) && node.parentElement && visible(node.parentElement)) { add('bad-value', node.parentElement, bad); break; }
  }

  // A skip link waits above the screen until it gets the focus: that is where it belongs.
  const parked = el => { const r = el.getBoundingClientRect(); return r.bottom <= 0 && /absolute|fixed/.test(getComputedStyle(el).position) && document.activeElement !== el; };
  // Buttons and links.
  const controls = [...document.querySelectorAll('a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=switch],[role=tab]')].filter(el => inScope(el) && visible(el) && !parked(el));
  for (const el of controls) {
    const r = el.getBoundingClientRect();
    const named = label(el) || el.getAttribute('aria-labelledby') || el.labels?.length || el.querySelector('img[alt]:not([alt=""])');
    if (!named) add('control-without-name', el);
    if (r.left < -1 || r.right > W + 1) add('control-cut-off-sideways', el, `${Math.round(r.left)}..${Math.round(r.right)} of ${W}`);
    if (!pageScrolls && (r.top < -1 || r.bottom > H + 1) && !scrolls(el)) add('control-below-the-screen', el, `${Math.round(r.top)}..${Math.round(r.bottom)} of ${H}`);
    // A one-pixel control is hidden on purpose, for screen readers and keyboards.
    if (r.width <= 2 || r.height <= 2) continue;
    const inline = el.tagName === 'A' && getComputedStyle(el).display === 'inline' && el.closest('p,li,dd');
    // A control that lets taps through (pointer-events: none) is not a touch target: a finger reaches what lies under it.
    if (touch && !inline && !el.disabled && getComputedStyle(el).pointerEvents !== 'none' && (r.width < 24 || r.height < 24)) add('small-touch-target', el, `${Math.round(r.width)}×${Math.round(r.height)}`);
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    if (cx > 0 && cy > 0 && cx < W && cy < H && !el.disabled) {
      const hit = document.elementFromPoint(cx, cy);
      // A floating bar passing over the page while it scrolls is not a fault.
      if (hit && hit !== el && !el.contains(hit) && !hit.contains(el) && !hit.closest('[aria-hidden="true"]') && getComputedStyle(el).pointerEvents !== 'none' && !(pinned(hit) && !pinned(el))) add('control-covered', el, `by ${path(hit)}`);
    }
  }

  // Text that is cut: by a box that hides overflow, or by the edge of a screen that does not scroll.
  const clipping = el => { for (let node = el.parentElement; node && node !== document.body; node = node.parentElement) { const s = getComputedStyle(node), both = s.overflowX + s.overflowY; if (/(auto|scroll)/.test(both)) return null; if (/(hidden|clip)/.test(both) && s.position !== 'fixed') return node; } return null; };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let checked = 0;
  for (let node = walker.nextNode(); node && checked < 1500; node = walker.nextNode()) {
    const text = node.textContent.trim(), el = node.parentElement;
    if (!text || !el || !inScope(el) || !visible(el) || parked(el) || el.closest('.visually-hidden,svg,.roll,.reel,script,style')) continue;
    checked += 1;
    const range = document.createRange(); range.selectNodeContents(node);
    const r = range.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    const box = clipping(el)?.getBoundingClientRect();
    // The line box is taller than the letters: a little past the bottom or the top is only empty space.
    const slack = Math.max(3, r.height * .35);
    if (box && box.width > 0 && box.height > 0 && (r.right > box.right + 3 || r.left < box.left - 3 || r.bottom > box.bottom + slack || r.top < box.top - slack) && getComputedStyle(el).textOverflow !== 'ellipsis') add('text-cut-by-its-box', el, text.slice(0, 40));
    else if ((r.right > W + 2 || r.left < -2) && !scrolls(el) && getComputedStyle(el).textOverflow !== 'ellipsis') add('text-off-the-side', el, text.slice(0, 40));
    else if (!pageScrolls && !scrolls(el) && (r.bottom > H + slack || r.top < -slack)) add('text-below-the-screen', el, text.slice(0, 40));
  }

  // Pictures.
  for (const img of document.images) {
    if (!img.hasAttribute('alt')) add('image-without-alt', img);
    if (img.complete && img.naturalWidth === 0 && visible(img) && img.getAttribute('src')) add('broken-image', img, img.getAttribute('src').slice(0, 60));
  }
  const ids = new Map();
  for (const el of document.querySelectorAll('[id]')) ids.set(el.id, (ids.get(el.id) ?? 0) + 1);
  for (const [id, count] of ids) if (count > 1) add('duplicate-id', document.getElementById(id), `#${id} ×${count}`);

  // Contrast, only where the background is a plain color.
  const rgba = value => { const m = value.match(/rgba?\(([^)]+)\)/); if (!m) return null; const [r, g, b, a = 1] = m[1].split(/[,\s/]+/).filter(Boolean).map(Number); return [r, g, b, a]; };
  const lum = ([r, g, b]) => { const f = c => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const stage = document.getElementById('stage'), stageOn = stage && visible(stage) && !document.getElementById('story')?.hidden;
  function background(el) {
    for (let node = el; node && node.nodeType === 1; node = node.parentElement) {
      const s = getComputedStyle(node);
      if (s.backgroundImage !== 'none' || s.backdropFilter !== 'none' && s.backdropFilter) return null;
      const c = rgba(s.backgroundColor);
      if (c && c[3] >= 0.98) return c;
      if (c && c[3] > 0.05) return null;
    }
    return stageOn ? null : [255, 255, 255, 1];
  }
  let contrastChecked = 0;
  for (const el of document.querySelectorAll('h1,h2,h3,p,li,dt,dd,button,a,label,span,strong,b,small,em,time,figcaption,legend,code')) {
    if (contrastChecked > 400) break;
    if (![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) || !inScope(el) || !visible(el)) continue;
    contrastChecked += 1;
    const s = getComputedStyle(el), fg = rgba(s.color), bg = background(el);
    if (!fg || !bg || fg[3] < 0.5) continue;
    const [a, b] = [lum(fg), lum(bg)].sort((x, y) => y - x), ratio = (a + 0.05) / (b + 0.05);
    const size = parseFloat(s.fontSize), bold = Number(s.fontWeight) >= 700, large = size >= 24 || (bold && size >= 18.6);
    if (ratio < (large ? 3 : 4.5)) add('low-contrast', el, `${ratio.toFixed(2)}:1 at ${Math.round(size)}px`);
  }
  return found;
}

/** Where the first person to meet a problem saw it: a red frame drawn over the element, for the screenshot. */
export function frame(rect) {
  const box = document.createElement('div');
  box.id = '__fleet-frame';
  Object.assign(box.style, { position: 'fixed', left: `${rect.x - 4}px`, top: `${rect.y - 4}px`, width: `${rect.w + 8}px`, height: `${rect.h + 8}px`, border: '3px solid #ff2d55', borderRadius: '6px', zIndex: 2147483647, pointerEvents: 'none', boxShadow: '0 0 0 9999px rgba(0,0,0,.18)' });
  document.documentElement.append(box);
}
export function unframe() { document.getElementById('__fleet-frame')?.remove(); }
