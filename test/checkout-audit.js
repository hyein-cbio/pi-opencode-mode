import assert from "node:assert/strict";

export function checkCheckoutAudit(report) {
  assert.equal(report.auditReportVersion, 2);
  const { moderate, high, critical } = report.metadata.vulnerabilities;
  const details = JSON.stringify(report.vulnerabilities, null, 2);
  assert.equal(moderate + high + critical, 0, details);
  for (const finding of Object.values(report.vulnerabilities)) {
    assert.ok(["low", "info"].includes(finding.severity), details);
  }
}
