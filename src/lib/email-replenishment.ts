import { appUrl } from "@/lib/app-url";
import { escapeHtml } from "@/lib/email-report";
import { replenishmentReportPath } from "@/lib/report-paths";
import {
  formatCount,
  formatDaysRemaining,
  type ReplenishmentLineInput,
} from "@/lib/replenishment-math";

const FONT = "ui-sans-serif,system-ui,-apple-system,Segoe UI,sans-serif";
const CHARCOAL = "#111111";
const MUTED = "#6F5C50";
const SAND = "#C7BCB1";
const BONE = "#EAE6DE";
const ACCENT = "#A53328";

function absoluteUrl(path: string) {
  const origin = appUrl().startsWith("http") ? appUrl() : `https://${appUrl()}`;
  return `${origin}${path.startsWith("/") ? path : `/${path}`}`;
}

function groupLines(lines: ReplenishmentLineInput[]) {
  const groups: { vendor: string; lines: ReplenishmentLineInput[] }[] = [];
  for (const line of lines) {
    const last = groups[groups.length - 1];
    if (last && last.vendor === line.vendor) last.lines.push(line);
    else groups.push({ vendor: line.vendor, lines: [line] });
  }
  return groups;
}

export function buildReplenishmentEmail(input: {
  projectId: string;
  projectName: string;
  reportId: string;
  reportDateLabel: string;
  lines: ReplenishmentLineInput[];
}): { subject: string; text: string; html: string } {
  const groups = groupLines(input.lines);
  const reportUrl = absoluteUrl(replenishmentReportPath(input.projectId, input.reportId));
  const subject =
    input.lines.length === 0
      ? `Replenishment report · nothing to order · ${input.projectName}`
      : `Replenishment report · ${input.lines.length} product${input.lines.length === 1 ? "" : "s"} · ${input.projectName}`;

  const intro =
    input.lines.length === 0
      ? `Nothing needs ordering on ${input.reportDateLabel}. Every tracked product with recent sales has at least 30 days of cover, counting available and incoming stock.`
      : `${input.lines.length} product${input.lines.length === 1 ? "" : "s"} across ${groups.length} vendor${groups.length === 1 ? "" : "s"} ${input.lines.length === 1 ? "is" : "are"} under 30 days of cover on ${input.reportDateLabel}. The suggested quantity is enough to reach 60 days. This does not place an order.`;

  const rule =
    "Sales are units sold in the last 30 complete days. If those 30 days sold nothing, the last 90 complete days are used instead. Available and incoming stock both count as already covered.";

  const textParts = [
    input.projectName,
    `Replenishment report · ${input.reportDateLabel}`,
    "",
    intro,
    rule,
    "",
  ];

  for (const group of groups) {
    textParts.push(group.vendor, "");
    for (const line of group.lines) {
      textParts.push(
        `${line.product_name}${line.sku ? ` (${line.sku})` : ""}`,
        `  Available ${formatCount(line.available)} · Incoming ${formatCount(line.incoming)} · 30 days ${formatCount(line.sold_30)} · 90 days ${formatCount(line.sold_90)} · ${formatDaysRemaining(line.days_remaining)} days left · Reorder ${formatCount(line.suggested_qty)}`,
      );
    }
    textParts.push("");
  }

  textParts.push(`View in Parallel: ${reportUrl}`, "", "— Parallel");

  const tables = groups
    .map((group) => {
      const rows = group.lines
        .map(
          (line) => `
          <tr>
            <td style="padding:8px 10px;border-top:1px solid ${SAND};vertical-align:top;">${escapeHtml(line.product_name)}</td>
            <td style="padding:8px 10px;border-top:1px solid ${SAND};vertical-align:top;font-family:ui-monospace,monospace;font-size:12px;">${escapeHtml(line.sku || "—")}</td>
            <td style="padding:8px 10px;border-top:1px solid ${SAND};text-align:right;">${formatCount(line.available)}</td>
            <td style="padding:8px 10px;border-top:1px solid ${SAND};text-align:right;">${formatCount(line.incoming)}</td>
            <td style="padding:8px 10px;border-top:1px solid ${SAND};text-align:right;">${formatCount(line.sold_30)}</td>
            <td style="padding:8px 10px;border-top:1px solid ${SAND};text-align:right;">${formatCount(line.sold_90)}</td>
            <td style="padding:8px 10px;border-top:1px solid ${SAND};text-align:right;">${formatDaysRemaining(line.days_remaining)}</td>
            <td style="padding:8px 10px;border-top:1px solid ${SAND};text-align:right;font-weight:600;">${formatCount(line.suggested_qty)}</td>
          </tr>`,
        )
        .join("");
      return `
        <h2 style="margin:28px 0 8px;font-size:16px;color:${CHARCOAL};">${escapeHtml(group.vendor)}</h2>
        <p style="margin:0 0 8px;font-size:13px;color:${MUTED};">${group.lines.length} product${group.lines.length === 1 ? "" : "s"}</p>
        <table style="width:100%;border-collapse:collapse;font-size:13px;color:${CHARCOAL};">
          <thead>
            <tr style="background:${BONE};text-align:left;">
              <th style="padding:8px 10px;font-weight:600;">Product</th>
              <th style="padding:8px 10px;font-weight:600;">SKU</th>
              <th style="padding:8px 10px;font-weight:600;text-align:right;">Available</th>
              <th style="padding:8px 10px;font-weight:600;text-align:right;">Incoming</th>
              <th style="padding:8px 10px;font-weight:600;text-align:right;">30 days</th>
              <th style="padding:8px 10px;font-weight:600;text-align:right;">90 days</th>
              <th style="padding:8px 10px;font-weight:600;text-align:right;">Days left</th>
              <th style="padding:8px 10px;font-weight:600;text-align:right;">Reorder</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>`;
    })
    .join("");

  const html = `
  <div style="font-family:${FONT};line-height:1.5;color:${CHARCOAL};background:#ffffff;max-width:920px;margin:0 auto;padding:24px;">
    <p style="font-size:20px;font-weight:700;margin:0 0 20px;color:${CHARCOAL};">Parallel</p>
    <p style="margin:0 0 4px;font-size:13px;color:${MUTED};">${escapeHtml(input.projectName)}</p>
    <p style="margin:0 0 16px;font-size:16px;font-weight:600;">Replenishment report · ${escapeHtml(input.reportDateLabel)}</p>
    <p style="margin:0 0 8px;font-size:15px;">${escapeHtml(intro)}</p>
    <p style="margin:0 0 8px;font-size:13px;color:${MUTED};">${escapeHtml(rule)}</p>
    ${tables}
    <p style="margin:24px 0 0;">
      <a href="${escapeHtml(reportUrl)}" style="display:inline-block;background:${ACCENT};color:#ffffff;text-decoration:none;padding:12px 18px;border-radius:8px;font-weight:600;">
        View in Parallel
      </a>
    </p>
    <p style="margin:28px 0 0;font-size:13px;color:${MUTED};">— Parallel</p>
  </div>
  `.trim();

  return {
    subject,
    text: textParts.join("\n").replace(/\n{3,}/g, "\n\n"),
    html,
  };
}
