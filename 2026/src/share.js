// Where a post goes: X, Telegram and Farcaster, from a normal browser or from a wallet app's own browser.
// Every post ends on the site, so whoever reads it can open their own recap.

export const SITE_URL = 'https://ink-wrapped.com/';

// A wallet's browser does not open the X app from a link of its own making, but a real link to x.com in a new tab works.
const WALLET_AGENTS = /MetaMaskMobile|CoinbaseWallet|CoinbaseBrowser|Trust\/|TrustWallet|Rabby|Phantom|OKApp|OKEx|Bitget|BitKeep|TokenPocket|imToken|Rainbow|Zerion|Uniswap|SafePal|Exodus|Backpack|Family/i;

/** True in a phone's wallet app: its browser holds a wallet or names itself in the user agent. */
export function inWalletApp({ agent = '', coarse = false, ethereum = null } = {}) {
  return Boolean(coarse && (ethereum || WALLET_AGENTS.test(agent)));
}

const encode = encodeURIComponent;

/** What precedes the link on the last line: whoever reads the post knows where to make their own. */
export const CALL = 'Check yours 👇';

/**
 * The post with the call and the link last: on X, in a copy, a phone's share panel or an app that takes one text.
 * A call that points down puts the link on the line below, as last year.
 */
export const withSite = (text, site = SITE_URL, call = CALL) => `${text}\n\n${call ? `${call}${call.endsWith('👇') ? '\n' : ' '}` : ''}${site}`;

/**
 * The same post on each network, as the page that writes it. X gets the link inside the text, after the call, so it
 * reads as the last line. Telegram and Farcaster show the link as a card of their own.
 */
export function shareTargets(text, site = SITE_URL, call = CALL) {
  const x = new URL('https://x.com/intent/post');
  x.searchParams.set('text', withSite(text, site, call));
  return {
    x: { web: x.href },
    telegram: { web: `https://t.me/share/url?url=${encode(site)}&text=${encode(text)}` },
    farcaster: { web: `https://farcaster.xyz/~/compose?text=${encode(text)}&embeds[]=${encode(site)}` },
  };
}

/** Copies text, even where the clipboard API is missing or refused (older in-app browsers). */
export async function copyText(text, doc = globalThis.document) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* Next way below. */ }
  try {
    const field = doc.createElement('textarea');
    field.value = text; field.setAttribute('readonly', ''); field.style.cssText = 'position:fixed;top:0;left:0;opacity:0;';
    doc.body.append(field); field.select(); field.setSelectionRange(0, text.length);
    const done = doc.execCommand('copy'); field.remove();
    return done;
  } catch { return false; }
}

/**
 * Points a tapped link at the network's page, and lets the browser follow it: only a real link reaches the X app or a
 * signed-in x.com. In a new tab on a computer and in a wallet's browser (where it is the way that works); in the same
 * tab on an ordinary phone, so iOS or Android can hand it to the app.
 */
export function aimLink(link, web, { newTab = true } = {}) {
  link.href = web;
  if (newTab) { link.target = '_blank'; link.rel = 'noopener'; } else { link.removeAttribute('target'); link.removeAttribute('rel'); }
}
