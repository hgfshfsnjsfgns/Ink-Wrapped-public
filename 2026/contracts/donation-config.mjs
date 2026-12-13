// Where the Ink Wrapped mint fees go. InkDonationBridge has the same values written in its code; the fork tests
// check both against the live contracts, the ENS name and each other.
export const DONATION = Object.freeze({
  charity: 'St. Jude Children’s Research Hospital',
  ein: '62-0646012',
  address: '0x92EE2370b56DC32794A6CD72585dC01d4288D314',
  ens: 'nft.stjude.eth',
  // The official page that publishes the address, and an independent dated copy of it.
  page: 'https://www.stjude.org/donate/crypto.html',
  archive: 'https://web.archive.org/web/20261208035536/https://www.stjude.org/donate/crypto.html',
  archiveDate: '2026-12-08',
  rules: Object.freeze({ sendAtWei: 2n * 10n ** 16n, minSendWei: 10n ** 16n, feeBps: 25, maxFeeBps: 100 }),
  ink: Object.freeze({
    chainId: 57073,
    spokePool: '0xeF684C38F94F48775959ECf2012D7E864ffb9dd4',
    weth: '0x4200000000000000000000000000000000000006',
  }),
  ethereum: Object.freeze({
    chainId: 1,
    rpc: 'https://ethereum-rpc.publicnode.com',
    spokePool: '0x5c7BCd6E7De5423a257D81B442095A1a6ced35C5',
    weth: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
    ensRegistry: '0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e',
  }),
});
