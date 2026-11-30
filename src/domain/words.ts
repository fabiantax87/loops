/**
 * Counts inside a row's facts ("chased three times") are spelled out as far
 * as anyone would say them aloud; past a hundred the digit is honest about
 * being a lot.
 */
const SPELLED = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
];

const TENS = [
  "",
  "",
  "twenty",
  "thirty",
  "forty",
  "fifty",
  "sixty",
  "seventy",
  "eighty",
  "ninety",
];

export function spell(n: number): string {
  if (n < 0 || !Number.isInteger(n)) return String(n);
  if (n < SPELLED.length) return SPELLED[n];
  if (n < 100) {
    const tens = TENS[Math.floor(n / 10)];
    const units = n % 10;
    return units === 0 ? tens : `${tens}-${SPELLED[units]}`;
  }
  return String(n);
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return n === 1 ? one : many;
}

/** "2 days late", "1 day late" — the mono time-fact on a row. */
export function countOf(n: number, one: string, many = `${one}s`): string {
  return `${n} ${plural(n, one, many)}`;
}
