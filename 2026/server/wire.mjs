const HASH = /^0x[0-9a-f]{64}$/i;
const DECIMAL = /^\d{1,78}$/;
const HEX = /^0x[\da-f]{1,64}$/i;

export function hash(value) {
  return typeof value === 'string' && HASH.test(value) ? value.toLowerCase() : null;
}

export function quantity(value) {
  return typeof value === 'string' && (DECIMAL.test(value) || HEX.test(value)) ? BigInt(value) : null;
}

export function integer(value) {
  const number = typeof value === 'number' ? value : Number(quantity(value) ?? NaN);
  return Number.isSafeInteger(number) && number >= 0 ? number : null;
}
