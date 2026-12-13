// The NFTs of a mint, held like a hand of cards: small in the panel, large when the mint is confirmed.
export const MOST = 7;
export const HEART = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 20.500C9.500 18.500 3 14.500 3 8.800 3 5.800 5.200 4 7.500 4c2 0 3.500 1.200 4.500 3 1-1.800 2.500-3 4.500-3C18.800 4 21 5.800 21 8.800c0 5.700-6.500 9.700-9 11.700z"/></svg>';

/** Where card i of n sits, in card widths and degrees. The cards turn around a point below them. */
export function pose(i, n, open = 1) {
  const turn = (i - (n - 1) / 2) * Math.min(12, 52 / n) * open, a = turn * Math.PI / 180;
  return { x: Math.sin(a) * 2.2, y: (1 - Math.cos(a)) * 2.2, turn };
}
export const place = ({ x, y, turn }, scale = 1) => `translate(${(x * 100).toFixed(2)}%, ${(y * 100).toFixed(2)}%) rotate(${turn.toFixed(2)}deg) scale(${scale})`;
export const fanCards = art => Array.from({ length: MOST }, () => { const card = new Image(); card.className = 'fan-card'; card.alt = ''; card.draggable = false; if (art) card.src = art; return card; });

export function createFan() {
  const element = document.createElement('div'), count = document.createElement('b'), stamp = document.createElement('span'), cards = fanCards();
  element.className = 'fan'; element.setAttribute('aria-hidden', 'true'); count.className = 'fan-count'; stamp.className = 'fan-stamp'; stamp.innerHTML = HEART;
  element.append(...cards, stamp, count);
  return {
    element,
    // While the large hand of cards is on its way back here, this one waits out of sight.
    away(quantity) { this.show(quantity, { stamped: true }); element.classList.add('is-away'); },
    arrive(quantity) { element.classList.remove('is-away'); this.show(quantity, { stamped: true }); },
    paint(art) { for (const card of cards) card.src = art; element.classList.add('is-ready'); },
    /** quantity: cards in hand. gathered: one neat pile, while the mint is on its way. stamped: the charity's heart is on it. */
    show(quantity, { gathered = false, stamped = false } = {}) {
      const n = Math.max(1, Math.min(MOST, quantity));
      cards.forEach((card, i) => {
        const held = i < n;
        card.style.transform = place(pose(Math.min(i, n - 1), n, gathered ? .16 : 1), held ? 1 : .72);
        card.style.opacity = held ? 1 : 0;
      });
      element.dataset.state = gathered ? 'gathered' : stamped ? 'stamped' : 'open';
      if (count.textContent !== `×${quantity}`) {
        count.textContent = `×${quantity}`;
        if (quantity > 1 && !count.hidden && !matchMedia('(prefers-reduced-motion: reduce)').matches) count.animate([{ transform: 'scale(1.22)' }, { transform: 'none' }], { duration: 240, easing: 'cubic-bezier(.16, 1, .3, 1)' });
      }
      count.hidden = quantity < 2;
    },
  };
}
