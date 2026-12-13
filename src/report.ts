import type { CheckResult } from './schema.js';

export function formatReport(report: CheckResult) {
  const lines = [
    `${report.status.toUpperCase()} — ${JSON.stringify(report.funnel)}`,
    ...report.steps.map(
      step => `${step.step}. ${JSON.stringify(step.event)} — ` +
        `baseline ${step.baselinePosition ?? '–'} / candidate ${step.candidatePosition ?? '–'}`,
    ),
    report.summary,
  ];
  if (report.suggestion) lines.push(report.suggestion);
  return lines.join('\n');
}
