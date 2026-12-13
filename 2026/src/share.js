// Where a post goes: X, Telegram and Farcaster, from a normal browser or from a wallet app's own browser.
// Every post ends on the site, so whoever reads it can open their own recap.

export const SITE_URL = 'https://ink-wrapped.com/';

// A wallet's browser opens x.com inside itself, where nobody is signed in to X. It hands app links to the phone instead:
// MetaMask asks first, wallets built on React Native pass them straight through.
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
 * The same post on each network: `web` opens a page, `app` opens the installed app. X gets the link inside the text,
 * after the call, so it reads as the last line. Telegram and Farcaster show the link as a card of their own.
 */
export function shareTargets(text, site = SITE_URL, call = CALL) {
  const x = new URL('https://x.com/intent/post');
  x.searchParams.set('text', withSite(text, site, call));
  return {
    x: { web: x.href, app: `twitter://post?message=${encode(withSite(text, site, call))}` },
    telegram: { web: `https://t.me/share/url?url=${encode(site)}&text=${encode(text)}`, app: `tg://msg_url?url=${encode(site)}&text=${encode(text)}` },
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
 * Opens one target. From a wallet's browser the post is copied during the tap, while the browser still allows it, then
 * the app is asked to open; `onMissed` runs if the page is still on screen a moment later. Elsewhere the web page opens.
 */
export function openTarget(target, { inApp = false, copy = '', onMissed = null, agent = navigator.userAgent } = {}) {
  if (inApp && copy) void copyText(copy);
  if (inApp && target.app) {
    // Android shows an error page for an unknown link at the top, so it goes through a hidden frame there.
    if (/Android/i.test(agent)) {
      const frame = document.createElement('iframe');
      frame.hidden = true; frame.src = target.app; document.body.append(frame);
      setTimeout(() => frame.remove(), 3000);
    } else location.href = target.app;
    setTimeout(() => { if (document.visibilityState === 'visible') onMissed?.(); }, 1600);
    return 'app';
  }
  const opened = window.open('about:blank', '_blank');
  if (opened) { opened.opener = null; opened.location = target.web; } else location.href = target.web;
  return 'web';
}
