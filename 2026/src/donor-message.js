// The words a donor signs to leave the donor board, or to come back. The server writes the same text again to check the
// signature, so a signature only ever means what it says: one choice, for one wallet, at one moment.
export const BOARD_PAGE = 'ink-wrapped.com/donations';

/** The address in lower case and the time as an ISO string, exactly as the server rebuilds them. */
export function boardMessage(address, hidden, signedAt) {
  return [
    'Ink Wrapped donor board',
    '',
    hidden ? 'Hide my wallet from the donor board.' : 'Show my wallet on the donor board again.',
    '',
    `Wallet: ${String(address).toLowerCase()}`,
    `Signed: ${signedAt}`,
    `Page: ${BOARD_PAGE}`,
    '',
    'This signature is free. It moves no funds and approves nothing.',
  ].join('\n');
}
