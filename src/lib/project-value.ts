import type {
  ProspectValueMode,
  SupportPackage,
} from "@/types/database";

const PROJECT_VALUE_MAX = 9_999_999_999.99;

export const SUPPORT_PACKAGES: {
  value: SupportPackage;
  label: string;
  monthly: number;
}[] = [
  { value: "maintain", label: "Maintain", monthly: 400 },
  { value: "optimise", label: "Optimise", monthly: 1000 },
  { value: "accelerate", label: "Accelerate", monthly: 2000 },
  { value: "growth", label: "Growth", monthly: 3000 },
  { value: "growth_plus", label: "Growth Plus", monthly: 5500 },
];

const PACKAGE_ALIASES: Record<string, SupportPackage> = {
  maintain: "maintain",
  optimise: "optimise",
  optimize: "optimise",
  accelerate: "accelerate",
  growth: "growth",
  growth_plus: "growth_plus",
  growthplus: "growth_plus",
  growth_plus_plan: "growth_plus",
};

export type ProspectValueFields = {
  value_mode: ProspectValueMode | null;
  project_value: number | null;
  support_package: SupportPackage | null;
};

export function supportPackageById(value: unknown) {
  if (typeof value !== "string") return null;
  return SUPPORT_PACKAGES.find((item) => item.value === value) ?? null;
}

export function supportPackageLabel(value: unknown) {
  return supportPackageById(value)?.label ?? null;
}

export function packageYearValue(value: unknown) {
  const item = supportPackageById(value);
  return item ? item.monthly * 12 : null;
}

export function parseSupportPackage(raw: string): SupportPackage | null {
  const slug = raw
    .trim()
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
  if (!slug) return null;
  return PACKAGE_ALIASES[slug] ?? null;
}

export function coerceProjectValue(value: unknown): number | null {
  if (value == null || value === "") return null;
  const amount = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(amount)) return null;
  return Math.round(amount * 100) / 100;
}

export function projectValuesEqual(left: unknown, right: unknown) {
  const a = coerceProjectValue(left);
  const b = coerceProjectValue(right);
  if (a == null || b == null) return a === b;
  return Math.round(a * 100) === Math.round(b * 100);
}

export function formatProjectValue(value: unknown): string | null {
  const amount = coerceProjectValue(value);
  if (amount == null) return null;
  const digits = Number.isInteger(amount) ? 0 : 2;
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency: "GBP",
    minimumFractionDigits: digits,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function formatProjectValueInput(value: unknown) {
  const amount = coerceProjectValue(value);
  if (amount == null) return "";
  return Number.isInteger(amount) ? String(amount) : amount.toFixed(2);
}

export function parseProjectValue(
  raw: string,
): number | null | { error: string } {
  const trimmed = raw.trim().replace(/£/g, "").replace(/,/g, "").replace(/\s/g, "");
  if (!trimmed) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
    return {
      error:
        "Project value must be a number in pounds, with up to 2 decimal places.",
    };
  }
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value > PROJECT_VALUE_MAX) {
    return { error: "Project value must be £9,999,999,999.99 or less." };
  }
  return Math.round(value * 100) / 100;
}

export function sumProjectValues(values: readonly unknown[]) {
  const total = values.reduce<number>((sum, value) => {
    const amount = coerceProjectValue(value);
    return amount == null ? sum : sum + amount;
  }, 0);
  return Math.round(total * 100) / 100;
}

export function prospectPipelineAmount(fields: {
  value_mode?: string | null;
  project_value?: unknown;
  support_package?: unknown;
}) {
  if (
    fields.value_mode === "package" ||
    (fields.support_package && fields.value_mode !== "fixed")
  ) {
    return packageYearValue(fields.support_package);
  }
  if (fields.value_mode === "fixed" || fields.project_value != null) {
    return coerceProjectValue(fields.project_value);
  }
  return null;
}

export function describeProspectValue(fields: {
  value_mode?: string | null;
  project_value?: unknown;
  support_package?: unknown;
}) {
  if (
    fields.value_mode === "package" ||
    (fields.support_package && fields.value_mode !== "fixed")
  ) {
    const label = supportPackageLabel(fields.support_package);
    const year = formatProjectValue(packageYearValue(fields.support_package));
    if (label && year) return `${label} (${year} a year)`;
    return label;
  }
  return formatProjectValue(fields.project_value);
}

export function prospectValuesEqual(
  left: ProspectValueFields,
  right: ProspectValueFields,
) {
  return (
    left.value_mode === right.value_mode &&
    left.support_package === right.support_package &&
    projectValuesEqual(left.project_value, right.project_value)
  );
}

export function parseProspectValueFields(
  formData: FormData,
): ProspectValueFields | { error: string } | undefined {
  if (
    !formData.has("value_mode") &&
    !formData.has("project_value") &&
    !formData.has("support_package")
  ) {
    return undefined;
  }

  const mode = String(formData.get("value_mode") ?? "").trim();
  if (!mode) {
    return {
      value_mode: null,
      project_value: null,
      support_package: null,
    };
  }
  if (mode === "fixed") {
    const amount = parseProjectValue(String(formData.get("project_value") ?? ""));
    if (amount && typeof amount === "object") return amount;
    return {
      value_mode: "fixed",
      project_value: amount,
      support_package: null,
    };
  }
  if (mode === "package") {
    const supportPackage = parseSupportPackage(
      String(formData.get("support_package") ?? ""),
    );
    if (!supportPackage) return { error: "Choose a support package." };
    return {
      value_mode: "package",
      project_value: null,
      support_package: supportPackage,
    };
  }
  return { error: "Choose a fixed project value or a support package." };
}
