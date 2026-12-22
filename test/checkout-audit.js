import assert from "node:assert/strict";

const pi = "@earendil-works/pi-coding-agent";
const advisory = "https://github.com/advisories/GHSA-rfgr-cjwv-66j6";

// Remove this exception when Pi stops pinning semver 7.8.5. npm reports
// both the advisory and a second entry for the affected parent package.
export function checkCheckoutAudit(report, lock, t) {
  const counts = report.metadata.vulnerabilities;
  assert.equal(report.auditReportVersion, 2);
  const findings = Object.keys(report.vulnerabilities).filter(name =>
    !["low", "info"].includes(report.vulnerabilities[name].severity));
  const details = JSON.stringify(report.vulnerabilities, null, 2);
  assert.equal(counts.high + counts.critical, 0, details);
  assert.equal(counts.moderate, findings.length, details);
  if (!findings.length) return;

  assert.deepEqual(findings.sort(), [pi, "semver"], details);
  const { semver, [pi]: host } = report.vulnerabilities;
  assert.equal(host.severity, "moderate", details);
  assert.deepEqual(host.via, ["semver"], details);
  assert.equal(semver.severity, "moderate", details);
  assert.equal(semver.via.length, 1, details);
  assert.equal(semver.via[0].url, advisory, details);
  assert.deepEqual(semver.effects, [pi], details);
  const sdk = lock.packages[`node_modules/${pi}`];
  assert.equal(sdk.version, "1.11.0");
  assert.equal(sdk.dependencies.semver, "7.8.5");
  assert.equal(semver.nodes.length, 1, details);
  assert.equal(lock.packages[semver.nodes[0]].version, "7.8.5");
  t.diagnostic(`WARNING: Pi ${sdk.version} pins semver 7.8.5 (moderate): ${advisory}`);
}
