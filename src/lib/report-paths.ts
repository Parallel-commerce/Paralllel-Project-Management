export function projectReportsPath(projectId: string) {
  return `/reports/${projectId}`;
}

export function projectReportPath(projectId: string, reportId: string) {
  return `/reports/${projectId}/${reportId}`;
}

export function replenishmentReportPath(projectId: string, reportId?: string) {
  const base = `/reports/${projectId}/replenishment`;
  return reportId ? `${base}/${reportId}` : base;
}
