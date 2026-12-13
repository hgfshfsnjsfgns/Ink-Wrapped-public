// IDs are permanent: the donation timeline stores them.
export const charities = Object.freeze([
  { id: 1, name: 'Make-A-Wish International', url: 'https://worldwish.org/' },
  { id: 2, name: 'Save the Children U.S.', url: 'https://www.savethechildren.org/' },
  // Its address is written in contracts/InkDonationBridge.sol.
  { id: 3, name: 'St. Jude Children’s Research Hospital', short: 'St. Jude', cause: 'childhood cancer', url: 'https://www.stjude.org/donate/crypto.html' },
]);
export const charityById = id => charities.find(charity => charity.id === id);

// Mint fees of the 2026 holiday season all go to one cause.
export const SEASON_CHARITY = charityById(3);
