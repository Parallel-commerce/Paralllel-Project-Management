export const DEFAULT_SHOPIFY_SCOPES = [
  "read_orders",
  "read_themes",
  "read_reports",
] as const;

export const COLOUR_GROUP_SCOPES = [
  "write_products",
  "write_metaobjects",
  "write_metaobject_definitions",
] as const;

export const REPLENISHMENT_SCOPES = ["read_products", "read_inventory"] as const;

export function shopifyScopes() {
  const raw = process.env.SHOPIFY_SCOPES?.trim();
  if (!raw) return [...DEFAULT_SHOPIFY_SCOPES];
  const scopes = raw
    .split(/[,\s]+/)
    .map((scope) => scope.trim())
    .filter(Boolean);
  return scopes.length ? scopes : [...DEFAULT_SHOPIFY_SCOPES];
}

export function shopifyScopesParam() {
  return shopifyScopes().join(",");
}

export function scopesForStore(options: {
  colourGrouping?: boolean;
  replenishment?: boolean;
}) {
  const scopes = new Set(shopifyScopes());
  if (options.colourGrouping) {
    for (const scope of COLOUR_GROUP_SCOPES) scopes.add(scope);
  }
  if (options.replenishment) {
    for (const scope of REPLENISHMENT_SCOPES) scopes.add(scope);
  }
  return [...scopes].join(",");
}

export function scopesForColourGrouping(enabled: boolean) {
  return scopesForStore({ colourGrouping: enabled });
}

function grantedScopeSet(granted: string | null) {
  return new Set(
    (granted ?? "")
      .split(/[,\s]+/)
      .map((scope) => scope.trim())
      .filter(Boolean),
  );
}

export function missingColourGroupScopes(granted: string | null) {
  const have = grantedScopeSet(granted);
  return COLOUR_GROUP_SCOPES.filter((scope) => !have.has(scope));
}

export function missingReplenishmentScopes(granted: string | null) {
  const have = grantedScopeSet(granted);
  return REPLENISHMENT_SCOPES.filter((scope) => !have.has(scope));
}
