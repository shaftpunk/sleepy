/** Price facts taken unchanged from the App Store product (via RevenueCat). */
export type StorePrice = { priceString: string; price: number; currencyCode: string };

/**
 * Whole-percent saving of the annual plan versus twelve monthly payments, or null
 * when it cannot be stated truthfully: missing or non-positive prices, different
 * currencies (never converted on the client) or no saving. Rounded down so the
 * claim is never larger than the real saving.
 */
export function annualSavingsPercent(monthly: StorePrice, annual: StorePrice): number | null {
  if (![monthly.price, annual.price].every(value => Number.isFinite(value) && value > 0)) return null;
  if (!monthly.currencyCode || monthly.currencyCode !== annual.currencyCode) return null;
  const percent = Math.floor((1 - annual.price / (12 * monthly.price)) * 100);
  return percent >= 1 && percent < 100 ? percent : null;
}

export function storePrice(product: { priceString?: unknown; price?: unknown; currencyCode?: unknown } | undefined): StorePrice | null {
  if (!product || typeof product.priceString !== "string" || !product.priceString.trim()) return null;
  return {
    priceString: product.priceString,
    price: typeof product.price === "number" ? product.price : Number.NaN,
    currencyCode: typeof product.currencyCode === "string" ? product.currencyCode : "",
  };
}
