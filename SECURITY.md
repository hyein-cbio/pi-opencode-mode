# Security policy

## Supported versions

Security fixes target the latest published release.
See [CHANGELOG.md](CHANGELOG.md) for the changes and release history.

## Host dependency security

The default source-checkout lockfile selects matching Pi/TUI **1.7.0**.
The checkout's npm overrides select `minimatch@11.0.8` for Pi's exact
`11.0.3` dependency and preserve `cross-spawn@7.1.2`. Run `npm audit` after
`npm ci` to check the complete checkout dependency tree, including peers.

Pi 1.7.0 still declares `minimatch@11.0.3`. The advisories covering that release
are [GHSA-cf2h-pxjq-68xw](https://github.com/advisories/GHSA-cf2h-pxjq-68xw),
[GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4), and
[GHSA-hqmv-qgp3-jx75](https://github.com/advisories/GHSA-hqmv-qgp3-jx75).
Version `11.0.8` is the first minimatch release containing all three fixes.

npm applies overrides from the root project. With Pi 1.7.0, both the normal
Pi npm install and this extension's installer use `--legacy-peer-deps` in
separate extension trees. An audit of either tree covers its dependencies.
The installed Pi SDK and the prebuilt Pi CLI bundle get their code from the
host distribution. In particular, a checkout override updates the resolved
SDK dependency and leaves the `minimatch` code embedded in Pi's CLI intact.
Full host remediation depends on an upstream Pi release that updates the
SDK dependency and rebuilds the CLI with the fix. Update the matching Pi/TUI
pair independently when that release is available. The supported peer range
describes API compatibility, including the older Pi versions used for testing.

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
