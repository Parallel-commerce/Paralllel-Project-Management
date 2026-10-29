import {
  isAccessDenied,
  shopifyGraphql,
  type GraphQlError,
  type GraphQlResponse,
} from "@/lib/shopify/admin";
import {
  NO_VENDOR,
  productLabel,
  suggestReorder,
  wholeUnits,
  type ReplenishmentLineInput,
} from "@/lib/replenishment-math";

const SALES_ROW_CAP = 1000;
const MAX_VARIANTS = 20000;

export class ReplenishmentScopeError extends Error {
  constructor() {
    super(
      "Add read_products and read_inventory on the Star Action Figures custom app, then reconnect the store from project settings.",
    );
    this.name = "ReplenishmentScopeError";
  }
}

type QuantityNode = { name?: string | null; quantity?: number | null };
type LevelNode = { quantities?: QuantityNode[] | null };
type LevelConnection = {
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
  nodes: LevelNode[];
};

type VariantNode = {
  id: string;
  sku?: string | null;
  title?: string | null;
  product?: {
    title?: string | null;
    vendor?: string | null;
    status?: string | null;
  } | null;
  inventoryItem?: {
    id?: string | null;
    tracked?: boolean | null;
    inventoryLevels?: LevelConnection | null;
  } | null;
};

type VariantsPage = {
  productVariants?: {
    pageInfo: { hasNextPage: boolean; endCursor: string | null };
    nodes: VariantNode[];
  } | null;
};

type LevelsPage = {
  inventoryItem?: {
    inventoryLevels?: LevelConnection | null;
  } | null;
};

type ShopPage = {
  shop?: { ianaTimezone?: string | null } | null;
};

type TableColumn = { name?: string | null };
type ShopifyQlPayload = {
  shopifyqlQuery?: {
    parseErrors?: string[] | null;
    tableData?: {
      columns?: TableColumn[] | null;
      rows?: unknown;
    } | null;
  } | null;
};

const SHOP_QUERY = /* GraphQL */ `
  query ReplenishmentShop {
    shop {
      ianaTimezone
    }
  }
`;

const VARIANTS_QUERY = /* GraphQL */ `
  query ReplenishmentVariants($cursor: String) {
    productVariants(first: 80, after: $cursor, query: "product_status:active") {
      pageInfo {
        hasNextPage
        endCursor
      }
      nodes {
        id
        sku
        title
        product {
          title
          vendor
          status
        }
        inventoryItem {
          id
          tracked
          inventoryLevels(first: 50) {
            pageInfo {
              hasNextPage
              endCursor
            }
            nodes {
              quantities(names: ["available", "incoming"]) {
                name
                quantity
              }
            }
          }
        }
      }
    }
  }
`;

const LEVELS_QUERY = /* GraphQL */ `
  query ReplenishmentInventoryLevels($id: ID!, $cursor: String) {
    inventoryItem(id: $id) {
      inventoryLevels(first: 50, after: $cursor) {
        pageInfo {
          hasNextPage
          endCursor
        }
        nodes {
          quantities(names: ["available", "incoming"]) {
            name
            quantity
          }
        }
      }
    }
  }
`;

const SHOPIFYQL = /* GraphQL */ `
  query ReplenishmentShopifyQL($q: String!) {
    shopifyqlQuery(query: $q) {
      parseErrors
      tableData {
        columns {
          name
          dataType
          displayName
        }
        rows
      }
    }
  }
`;

type CatalogItem = {
  sku: string;
  productName: string;
  vendor: string;
  shopVendor: string;
  available: number;
  incoming: number;
  nameWeight: number;
};

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isThrottled(errors: GraphQlError[] | undefined) {
  return (errors ?? []).some((error) => {
    const code = error.extensions?.code?.toUpperCase() ?? "";
    return code === "THROTTLED" || error.message.toLowerCase().includes("throttl");
  });
}

function failGraphql(errors: GraphQlError[] | undefined, fallback: string): never {
  if (isAccessDenied(errors)) throw new ReplenishmentScopeError();
  const message = errors?.map((error) => error.message).filter(Boolean).join(" ");
  throw new Error(message || fallback);
}

async function queryShopify<T>(
  shop: string,
  accessToken: string,
  document: string,
  variables?: Record<string, unknown>,
): Promise<GraphQlResponse<T>> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const result = await shopifyGraphql<T>(shop, accessToken, document, variables);
    if (!isThrottled(result.errors) || attempt >= 4) return result;
    await wait(1000 * (attempt + 1));
  }
  throw new Error("Shopify is busy. Try the report again.");
}

function addQuantities(
  target: { available: number; incoming: number },
  levels: LevelNode[] | null | undefined,
) {
  for (const level of levels ?? []) {
    for (const quantity of level.quantities ?? []) {
      const amount = quantity.quantity ?? 0;
      if (!Number.isFinite(amount)) continue;
      if (quantity.name === "available") target.available += amount;
      if (quantity.name === "incoming") target.incoming += amount;
    }
  }
}

function shopYmd(timeZone: string, now: Date) {
  const zone = timeZone.trim() || "UTC";
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);
  } catch {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);
  }
}

function addCalendarDays(ymd: string, days: number) {
  const [year, month, day] = ymd.split("-").map(Number);
  return new Date(Date.UTC(year, (month ?? 1) - 1, (day ?? 1) + days))
    .toISOString()
    .slice(0, 10);
}

function completeDayWindow(timeZone: string, now: Date) {
  const end = addCalendarDays(shopYmd(timeZone, now), -1);
  return {
    end,
    start30: addCalendarDays(end, -29),
    start90: addCalendarDays(end, -89),
  };
}

function qlString(value: string) {
  return `'${value.replaceAll("\\", "\\\\").replaceAll("'", "''")}'`;
}

function salesQuery(start: string, end: string, shopVendor?: string) {
  const where =
    shopVendor === undefined
      ? ""
      : shopVendor
        ? `WHERE product_vendor = ${qlString(shopVendor)}\n`
        : "WHERE product_vendor = ''\n";
  return `
FROM sales
SHOW net_items_sold
${where}GROUP BY product_variant_sku
SINCE ${start} UNTIL ${end}
ORDER BY net_items_sold DESC
LIMIT ${SALES_ROW_CAP}
`.trim();
}

function parseTableRows(columns: TableColumn[], rows: unknown) {
  if (!Array.isArray(rows)) return [];
  return rows.map((row) => {
    if (row && typeof row === "object" && !Array.isArray(row)) {
      return row as Record<string, unknown>;
    }
    if (Array.isArray(row)) {
      const object: Record<string, unknown> = {};
      columns.forEach((column, index) => {
        if (column.name) object[column.name] = row[index];
      });
      return object;
    }
    return {};
  });
}

function cell(row: Record<string, unknown>, ...keys: string[]) {
  const lowered = new Map(
    Object.entries(row).map(([key, value]) => [key.toLowerCase(), value]),
  );
  for (const key of keys) {
    const value = lowered.get(key.toLowerCase());
    if (value != null && value !== "") return value;
  }
  return null;
}

function numeric(value: unknown) {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number.parseFloat(value.replace(/,/g, ""));
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

async function runShopifyQl(
  shop: string,
  accessToken: string,
  query: string,
) {
  const result = await queryShopify<ShopifyQlPayload>(shop, accessToken, SHOPIFYQL, {
    q: query,
  });
  if (result.errors?.length && !result.data?.shopifyqlQuery) {
    failGraphql(result.errors, "ShopifyQL failed.");
  }
  const payload = result.data?.shopifyqlQuery;
  const parseErrors = (payload?.parseErrors ?? []).filter(Boolean);
  if (parseErrors.length) {
    throw new Error(parseErrors.join(" "));
  }
  const table = payload?.tableData;
  if (!table) throw new Error("ShopifyQL returned no table data.");
  return parseTableRows(table.columns ?? [], table.rows);
}

function rowsToUnits(rows: Record<string, unknown>[]) {
  const units = new Map<string, number>();
  for (const row of rows) {
    const sku = String(cell(row, "product_variant_sku", "sku") ?? "").trim();
    if (sku.toLowerCase() === "total") continue;
    const sold = numeric(cell(row, "net_items_sold", "items_sold"));
    const key = sku.toLowerCase();
    units.set(key, (units.get(key) ?? 0) + sold);
  }
  return units;
}

async function unitsSold(
  shop: string,
  accessToken: string,
  start: string,
  end: string,
  vendors: string[],
  shopVendor?: string,
) {
  const rows = await runShopifyQl(
    shop,
    accessToken,
    salesQuery(start, end, shopVendor),
  );
  if (rows.length >= SALES_ROW_CAP && shopVendor === undefined) {
    const merged = new Map<string, number>();
    for (const vendor of vendors) {
      const part = await unitsSold(shop, accessToken, start, end, vendors, vendor);
      for (const [sku, units] of part) {
        merged.set(sku, (merged.get(sku) ?? 0) + units);
      }
    }
    return merged;
  }
  if (rows.length >= SALES_ROW_CAP) {
    const label = shopVendor ? `vendor ${shopVendor}` : "products with no vendor";
    throw new Error(
      `Shopify returned ${SALES_ROW_CAP} sales rows for ${label}, so the reorder list would be incomplete.`,
    );
  }
  return rowsToUnits(rows);
}

async function loadCatalog(shop: string, accessToken: string) {
  const raw: {
    id: string;
    sku: string;
    title: string;
    productTitle: string;
    shopVendor: string;
    status: string;
    tracked: boolean;
    available: number;
    incoming: number;
    inventoryItemId: string | null;
    levelsCursor: string | null;
  }[] = [];

  let cursor: string | null = null;
  for (;;) {
    const result: GraphQlResponse<VariantsPage> = await queryShopify<VariantsPage>(
      shop,
      accessToken,
      VARIANTS_QUERY,
      { cursor },
    );
    const page = result.data?.productVariants;
    if (!page) failGraphql(result.errors, "Shopify returned no products.");
    if (result.errors?.length) failGraphql(result.errors, "Could not read products.");

    for (const node of page.nodes) {
      const levels = node.inventoryItem?.inventoryLevels;
      const stock = { available: 0, incoming: 0 };
      addQuantities(stock, levels?.nodes);
      raw.push({
        id: node.id,
        sku: node.sku?.trim() ?? "",
        title: node.title?.trim() ?? "",
        productTitle: node.product?.title?.trim() ?? "",
        shopVendor: node.product?.vendor?.trim() ?? "",
        status: node.product?.status ?? "ACTIVE",
        tracked: node.inventoryItem?.tracked === true,
        available: stock.available,
        incoming: stock.incoming,
        inventoryItemId: node.inventoryItem?.id ?? null,
        levelsCursor:
          levels?.pageInfo.hasNextPage && levels.pageInfo.endCursor
            ? levels.pageInfo.endCursor
            : null,
      });
    }

    if (raw.length > MAX_VARIANTS) {
      throw new Error("This store has more products than the report can read in one run.");
    }
    if (!page.pageInfo.hasNextPage || !page.pageInfo.endCursor) break;
    cursor = page.pageInfo.endCursor;
    await wait(150);
  }

  for (const item of raw) {
    let levelsCursor = item.levelsCursor;
    const inventoryItemId = item.inventoryItemId;
    if (!levelsCursor || !inventoryItemId) continue;
    while (levelsCursor) {
      const result: GraphQlResponse<LevelsPage> = await queryShopify<LevelsPage>(
        shop,
        accessToken,
        LEVELS_QUERY,
        { id: inventoryItemId, cursor: levelsCursor },
      );
      const levels = result.data?.inventoryItem?.inventoryLevels;
      if (!levels) failGraphql(result.errors, "Could not read incoming stock.");
      addQuantities(item, levels.nodes);
      levelsCursor =
        levels.pageInfo.hasNextPage && levels.pageInfo.endCursor
          ? levels.pageInfo.endCursor
          : null;
      if (levelsCursor) await wait(150);
    }
  }

  const catalog = new Map<string, CatalogItem>();
  let blankSkuCount = 0;
  for (const item of raw) {
    if (!item.tracked || item.status !== "ACTIVE") continue;
    const key = item.sku ? item.sku.toLowerCase() : `id:${item.id}`;
    if (!item.sku) blankSkuCount += 1;
    const name = productLabel(item.productTitle, item.title);
    const vendor = item.shopVendor || NO_VENDOR;
    const incoming = Math.max(0, item.incoming);
    const existing = catalog.get(key);
    if (!existing) {
      catalog.set(key, {
        sku: item.sku,
        productName: name,
        vendor,
        shopVendor: item.shopVendor,
        available: item.available,
        incoming,
        nameWeight: item.available,
      });
      continue;
    }
    existing.available += item.available;
    existing.incoming += incoming;
    if (item.available > existing.nameWeight) {
      existing.productName = name;
      existing.vendor = vendor;
      existing.shopVendor = item.shopVendor;
      existing.sku = item.sku || existing.sku;
      existing.nameWeight = item.available;
    }
  }

  return { catalog: [...catalog.values()], blankSkuCount };
}

export async function fetchReplenishmentLines(
  shop: string,
  accessToken: string,
  now = new Date(),
): Promise<ReplenishmentLineInput[]> {
  const shopResult = await queryShopify<ShopPage>(shop, accessToken, SHOP_QUERY);
  const timeZone = shopResult.data?.shop?.ianaTimezone?.trim() || "UTC";
  if (!shopResult.data?.shop) {
    failGraphql(shopResult.errors, "Could not read the shop.");
  }

  const { catalog, blankSkuCount } = await loadCatalog(shop, accessToken);
  if (catalog.length === 0) return [];

  const window = completeDayWindow(timeZone, now);
  const vendors = [...new Set(catalog.map((item) => item.shopVendor))];
  const [sold30, sold90] = await Promise.all([
    unitsSold(shop, accessToken, window.start30, window.end, vendors),
    unitsSold(shop, accessToken, window.start90, window.end, vendors),
  ]);

  const lines: ReplenishmentLineInput[] = [];
  for (const item of catalog) {
    const skuKey = item.sku.toLowerCase();
    const blankSales =
      !item.sku && blankSkuCount === 1
        ? { sold30: sold30.get("") ?? 0, sold90: sold90.get("") ?? 0 }
        : null;
    const units30 = blankSales ? blankSales.sold30 : (sold30.get(skuKey) ?? 0);
    const units90 = blankSales ? blankSales.sold90 : (sold90.get(skuKey) ?? 0);
    const available = Math.round(item.available);
    const incoming = Math.round(item.incoming);
    const suggestion = suggestReorder({
      available,
      incoming,
      sold30: units30,
      sold90: units90,
    });
    if (!suggestion) continue;
    lines.push({
      vendor: item.vendor,
      product_name: item.productName,
      sku: item.sku,
      available,
      incoming,
      sold_30: wholeUnits(units30),
      sold_90: wholeUnits(units90),
      days_remaining: suggestion.daysRemaining,
      suggested_qty: suggestion.suggestedQty,
    });
  }

  lines.sort((a, b) => {
    const vendor = a.vendor.localeCompare(b.vendor, "en-GB", { sensitivity: "base" });
    if (vendor) return vendor;
    if (a.days_remaining !== b.days_remaining) return a.days_remaining - b.days_remaining;
    if (a.suggested_qty !== b.suggested_qty) return b.suggested_qty - a.suggested_qty;
    return a.product_name.localeCompare(b.product_name, "en-GB", { sensitivity: "base" });
  });

  return lines;
}
