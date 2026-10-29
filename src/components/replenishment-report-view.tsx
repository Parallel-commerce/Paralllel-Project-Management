import Link from "next/link";

import { RunReplenishmentButton } from "@/components/run-replenishment-button";
import { formatDate, formatDateTime } from "@/lib/format-date";
import { replenishmentReportPath } from "@/lib/report-paths";
import {
  formatCount,
  formatDaysRemaining,
  type ReplenishmentLineInput,
} from "@/lib/replenishment-math";
import type { ReplenishmentReport, ReplenishmentReportLine } from "@/types/database";

type HistoryItem = Pick<
  ReplenishmentReport,
  "id" | "report_date" | "status" | "line_count" | "emailed_at" | "error"
>;

function asNumber(value: number | string) {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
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

export function ReplenishmentReportView({
  projectId,
  projectName,
  report,
  lines,
  history,
}: {
  projectId: string;
  projectName: string;
  report: ReplenishmentReport | null;
  lines: ReplenishmentReportLine[];
  history: HistoryItem[];
}) {
  const displayLines: ReplenishmentLineInput[] = lines.map((line) => ({
    vendor: line.vendor,
    product_name: line.product_name,
    sku: line.sku,
    available: line.available,
    incoming: line.incoming,
    sold_30: line.sold_30,
    sold_90: line.sold_90,
    days_remaining: asNumber(line.days_remaining),
    suggested_qty: line.suggested_qty,
  }));
  const groups = groupLines(displayLines);
  const otherReports = history.filter((item) => item.id !== report?.id);
  const failed = report?.status === "failed";

  return (
    <div>
      <Link
        href={`/reports/${projectId}`}
        className="text-sm text-[var(--muted)] hover:text-[var(--foreground)]"
      >
        ← {projectName}
      </Link>
      <h1 className="mt-2 font-display text-2xl tracking-tight sm:text-3xl">
        Replenishment
      </h1>
      <p className="mt-1 text-sm text-[var(--muted)]">
        Products under 30 days of cover. The suggested quantity reaches 60
        days, counting available and incoming stock. Ordering stays manual.
      </p>

      <div className="mt-6">
        <RunReplenishmentButton projectId={projectId} />
      </div>

      {report ? (
        <section className="mt-8">
          <h2 className="font-medium">{formatDate(report.report_date)}</h2>
          <p className="mt-1 text-sm text-[var(--muted)]">
            {failed
              ? "This run stopped before the reorder list was finished."
              : report.line_count === 0
                ? "Nothing to reorder."
                : `${formatCount(report.line_count)} product${report.line_count === 1 ? "" : "s"} across ${formatCount(report.vendor_count)} vendor${report.vendor_count === 1 ? "" : "s"}.`}
            {report.emailed_at
              ? ` Emailed ${formatDateTime(report.emailed_at)}.`
              : failed
                ? ""
                : " Not emailed yet."}
          </p>
          {report.error ? (
            <p className="mt-3 text-sm text-[var(--danger)]" role="alert">
              {report.error}
            </p>
          ) : null}

          {failed ? null : groups.length === 0 ? (
            <p className="mt-6 text-sm text-[var(--muted)]">
              Every tracked product with recent sales has at least 30 days of
              cover.
            </p>
          ) : (
            groups.map((group) => (
              <div key={group.vendor} className="mt-8">
                <h3 className="font-medium">{group.vendor}</h3>
                <p className="mt-1 text-sm text-[var(--muted)]">
                  {group.lines.length} product{group.lines.length === 1 ? "" : "s"}
                </p>
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full min-w-[760px] border-collapse text-left text-sm">
                    <thead>
                      <tr className="text-xs text-[var(--muted)]">
                        <th className="px-2 py-2 font-medium">Product</th>
                        <th className="px-2 py-2 font-medium">SKU</th>
                        <th className="px-2 py-2 text-right font-medium">Available</th>
                        <th className="px-2 py-2 text-right font-medium">Incoming</th>
                        <th className="px-2 py-2 text-right font-medium">30 days</th>
                        <th className="px-2 py-2 text-right font-medium">90 days</th>
                        <th className="px-2 py-2 text-right font-medium">Days left</th>
                        <th className="px-2 py-2 text-right font-medium">Reorder</th>
                      </tr>
                    </thead>
                    <tbody>
                      {group.lines.map((line, index) => (
                        <tr key={`${group.vendor}-${line.sku}-${index}`} className="border-t border-[var(--border)]">
                          <td className="px-2 py-2">{line.product_name}</td>
                          <td className="px-2 py-2 font-mono text-xs">{line.sku || "—"}</td>
                          <td className="px-2 py-2 text-right tabular-nums">{formatCount(line.available)}</td>
                          <td className="px-2 py-2 text-right tabular-nums">{formatCount(line.incoming)}</td>
                          <td className="px-2 py-2 text-right tabular-nums">{formatCount(line.sold_30)}</td>
                          <td className="px-2 py-2 text-right tabular-nums">{formatCount(line.sold_90)}</td>
                          <td className="px-2 py-2 text-right tabular-nums">{formatDaysRemaining(line.days_remaining)}</td>
                          <td className="px-2 py-2 text-right font-medium tabular-nums">{formatCount(line.suggested_qty)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))
          )}
        </section>
      ) : (
        <p className="mt-8 text-sm text-[var(--muted)]">
          No replenishment report yet. Run one to see what needs ordering.
        </p>
      )}

      {otherReports.length > 0 ? (
        <section className="mt-10">
          <h2 className="font-medium">Other reports</h2>
          <ul className="mt-3 divide-y divide-[var(--border)] border-y border-[var(--border)]">
            {otherReports.map((item) => (
              <li key={item.id}>
                <Link
                  href={replenishmentReportPath(projectId, item.id)}
                  className="flex items-center justify-between gap-4 px-1 py-3 hover:bg-[var(--surface)]/60"
                >
                  <span>
                    <span className="font-medium">{formatDate(item.report_date)}</span>
                    <span className="mt-1 block text-xs text-[var(--muted)]">
                      {item.line_count} product{item.line_count === 1 ? "" : "s"}
                      {item.emailed_at ? " · Emailed" : " · Not emailed"}
                      {item.status === "failed" ? " · Failed" : ""}
                    </span>
                  </span>
                  <span className="text-sm text-[var(--accent)]">Open</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
