// A cost in dollars, in the language of the page. A million credits are a dollar.
const DOLLAR = 1_000_000;

function written(language: string, dollars: number, figures: number) {
  return new Intl.NumberFormat(language, {
    style: 'currency',
    currency: 'USD',
    currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: figures,
    maximumFractionDigits: figures,
  }).format(dollars);
}

/** Two figures, and four under one cent. A number that JSON has rounded would be wrong, so it is not shown. */
export function money(language: string, credits: number): string {
  if (!Number.isSafeInteger(credits)) return '-';
  const size = credits / DOLLAR;
  if (size > 0 && size < 0.0001) return `<${written(language, 0.0001, 4)}`;
  return written(language, size, size > 0 && size < 0.01 ? 4 : 2);
}

/** On an axis whose values are `step` apart: with the figures that tell two of them apart. */
export function axisMoney(language: string, credits: number, step: number): string {
  const size = step / DOLLAR;
  // The logarithm of a tenth is not always whole.
  const needed = size > 0 ? Math.max(0, -Math.floor(Math.log10(size) + 1e-9)) : 0;
  return written(language, credits / DOLLAR, needed === 1 ? 2 : Math.min(needed, 6));
}
