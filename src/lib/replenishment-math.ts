/** List a product when cover is under this many days. */
export const REPLENISHMENT_COVER_DAYS = 30;

/** Suggested quantity aims for this many days of cover. */
export const REPLENISHMENT_TARGET_DAYS = 60;

export const NO_VENDOR = "No vendor";

export type ReplenishmentLineInput = {
  vendor: string;
  product_name: string;
  sku: string;
  available: number;
  incoming: number;
  sold_30: number;
  sold_90: number;
  days_remaining: number;
  suggested_qty: number;
};

export function wholeUnits(value: number) {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.round(value);
}

/**
 * Daily rate is the last 30 days of unit sales, or the last 90 when those
 * 30 days sold nothing. Available and incoming both count as stock already
 * covered. Returns null when the product should stay off the reorder list.
 */
export function suggestReorder(input: {
  available: number;
  incoming: number;
  sold30: number;
  sold90: number;
}): { daysRemaining: number; suggestedQty: number } | null {
  const sold30 = wholeUnits(input.sold30);
  const sold90 = wholeUnits(input.sold90);
  const rate = sold30 > 0 ? sold30 / 30 : sold90 > 0 ? sold90 / 90 : 0;
  if (rate <= 0) return null;

  const covered = input.available + Math.max(0, input.incoming);
  const daysExact = covered / rate;
  const daysRemaining = Math.max(0, Math.round(daysExact * 10) / 10);
  if (daysRemaining >= REPLENISHMENT_COVER_DAYS) return null;

  const suggestedQty = Math.max(
    1,
    Math.ceil(rate * REPLENISHMENT_TARGET_DAYS - covered),
  );
  return { daysRemaining, suggestedQty };
}

export function formatCount(value: number) {
  return new Intl.NumberFormat("en-GB").format(value);
}

export function formatDaysRemaining(days: number) {
  const rounded = Math.round(days * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

export function productLabel(productTitle: string, variantTitle: string) {
  const product = productTitle.trim() || "Untitled";
  const variant = variantTitle.trim();
  if (!variant || variant.toLowerCase() === "default title") return product;
  return `${product} — ${variant}`;
}
