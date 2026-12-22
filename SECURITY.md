# Security policy

## Supported versions

Security fixes target the latest published release.
See [CHANGELOG.md](CHANGELOG.md) for the changes and release history.

## Host dependency security

The checkout locks Pi/TUI **1.11.0**, including `minimatch@11.0.13`
([GHSA-3924-r96c-gp9w](https://github.com/advisories/GHSA-3924-r96c-gp9w)).
Pi pins `semver@7.8.5`, affected by
[GHSA-rfgr-cjwv-66j6](https://github.com/advisories/GHSA-rfgr-cjwv-66j6)
(fixed in 7.8.6). We do not override host dependencies. The full checkout
audit reports this moderate advisory and its Pi parent as a warning only
for Pi 1.11.0. Other moderate or higher findings still fail CI. Remove the
exception when Pi updates semver. Run `npm audit` after `npm ci` to see
the unfiltered results, including peers.

Pi **1.7.0** and earlier 1.x releases still declare `cross-spawn@7.0.6` and
`minimatch@11.0.3`. The cross-spawn advisory is
[GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m).
The minimatch advisories are
[GHSA-cf2h-pxjq-68xw](https://github.com/advisories/GHSA-cf2h-pxjq-68xw),
[GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4), and
[GHSA-hqmv-qgp3-jx75](https://github.com/advisories/GHSA-hqmv-qgp3-jx75).

The public peer range stays **>= 0.99.0, < 2.0.0** for API compatibility,
including the older Pi versions used for testing. Those older hosts are not
patched by this package. A normal Pi npm install and this extension's
installer use `--legacy-peer-deps` in separate extension trees. An audit of
either tree covers its dependencies. The installed Pi SDK and the prebuilt
Pi CLI bundle come from the host distribution, so a vulnerable host remains
vulnerable until that host is updated to Pi 1.8.0 or newer and its CLI is
rebuilt from those dependencies.

## Reporting a vulnerability

Do **not** disclose vulnerabilities, credentials, or private tool results in a
public issue or pull request.

Use GitHub's private vulnerability reporting form:

https://github.com/hyein-cbio/pi-opencode-mode/security/advisories/new

If the form is unavailable, open an issue asking only for a private reporting
channel, with no technical details or sensitive data. Wait for the maintainer
to arrange private contact before sending your report.

Include the affected commit/version, Node and Pi versions, a minimal reproducer
using safe mock tools, expected/actual behavior, and likely impact. Do not test
against other people's systems or include real secrets. Response times are
best-effort; this project has no guaranteed security-response SLA.

## Trust boundary

- Installing this extension executes trusted extension code in Pi's host process.
- Guest programs can invoke the tools already callable in their session, through
  Pi's validation and permission/result hooks. Review the tools you enable.
- The OpenCode interpreter is **not** an OS sandbox or memory-isolation boundary.
  Preflight limits only check compatibility; they do not choose tools or authorize calls.
- Cancellation is cooperative, and cannot undo completed side effects. A host
  tool that never settles can prevent result delivery beyond the nominal deadline.
- Text-output limits do not bound host allocations, the complete transcript, or
  diagnostic/audit metadata outside the documented budgets.

See the [README execution contract](README.md#execution-and-output-contract)
for exact limits.
