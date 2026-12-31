# Changelog

## Unreleased

- Update the verified `@opencode/codemode` endpoint and checkout lockfile from
  **2.6.7** to **2.7.0**. Keep the **2.3.0** baseline, Effect **4.1.0**, Acorn
  **8.15.0**, TypeBox **1.3.27**, and matching Pi/TUI **1.12.0**. **2.7.0**
  depends on `psychoscript@0.22.0` (still Node.js **>= 24**). It still drops
  custom tool-input `toJSON()` methods. New interpreter globals
  `AbortController`, `AbortSignal`, and `DOMException` are not added to the
  constructor allowlist; `new AbortController()` and `new DOMException()` stay
  rejected. Switch-scope search coverage and an interruptible
  `AbortSignal.timeout` probe were added.

- Lock development and test peers to Pi/TUI **1.12.0** with **semver 7.8.6**
  and remove the checkout audit exception for GHSA-rfgr-cjwv-66j6. The public
  Pi peer range is unchanged.

## 0.2.6 — 2026-12-27

- Recognize initialized block-local Pi names in preflight, including array and
  object destructuring such as `const [settings, models] = await Promise.all(tasks)`.
  Keep rejecting free globals, premature reads, and restricted runtime names.

- Update the verified CodeMode endpoint to **2.6.7** and lock Pi/TUI **1.11.0**
  with **minimatch 11.0.13**. Report Pi's pinned **semver 7.8.5** advisory as
  a warning without overriding host dependencies. Keep the **2.3.0** baseline.

- Move the verified CodeMode endpoint from **2.6.4** to **2.6.6**. Keep
  **2.3.0** as the baseline. Compile accepted JavaScript with CodeMode's own
  interpreter in JavaScript mode on **2.6.6**, so chained comparisons cannot
  turn into generic function calls, including unintended host tool calls.

- Update the verified `@opencode/codemode` endpoint and checkout lockfile from
  **2.6.1** to **2.6.4**. Keep the **2.3.0** baseline, Effect **4.1.0**, Acorn
  **8.15.0**, TypeBox **1.3.27**, and matching Pi/TUI **1.10.0**. The published
  **2.6.4** artifact differs from **2.6.1** only in the package version; runtime
  files, types, and dependencies are unchanged. **2.6.4** still drops custom
  tool-input `toJSON()` methods and still requires Node.js **>= 24**.

## 0.2.5 — 2026-12-17

- Move the checkout to OpenCode CodeMode **2.6.1** (Node.js **>= 24**) and
  matching Pi/TUI **1.10.0**. Replace **2.5.1** in the runtime allowlist while
  retaining **2.3.0** for Node.js **>= 22.19.0**. Effect stays at **4.1.0**.
  For tool inputs, **2.6.1** drops custom `toJSON()` methods; **2.3.0** runs them.
- Allow local `let text` and `const text` string literals in preflight without
  admitting Pi’s global `text()`, ambiguous bindings or out-of-scope references.
- Test pending Pi namespaces and grapheme-safe truncation. Keep the Pi/TUI
  peer range, tool budgets and class restrictions unchanged.
- Refresh the [registered-tool benchmark](README.md#benchmark-snapshot):
  lower warm median and p95 latency than native Pi in all 70 shared timed
  cases on the December 17 run.

## 0.2.4 — 2026-12-09

- Reject references to Pi 1.9.0's native `api()` discovery global in
  `codemode_o` before any host calls. OpenCode's `search(...)`, native
  `codemode`, and the supported Pi version range are unchanged.
- Support `@opencode/codemode` **2.5.1** as the verified npm `latest` endpoint,
  replacing **2.4.5** and retaining the locked **2.3.0** baseline (Node.js
  **>= 22.19.0**). The latest endpoint uses `psychoscript@0.16.0` (Node.js
  **>= 24**) and retains exact `acorn@8.15.0` and `effect@4.1.0`.
  Host results nested past 32 levels still fail on **2.3.0**; **2.5.1** accepts
  them through 256 levels. The bridge uses only `execute()` and does not use
  2.5.1's experimental sessions, suspend runs, or forward tool-context fields
  to Pi. The full suite also exercises the renderer and session on Pi/TUI **1.9.0**.
- Refresh the default development/test lockfile from matching Pi/TUI **1.5.0**
  to **1.8.0** (`cross-spawn@7.1.2`, `minimatch@11.0.9`, and `undici@8.12.4`),
  while keeping the previously locked `standardwebhooks@1.3.0` and the public
  **>= 0.99.0, < 2.0.0** peer compatibility range, Effect **4.1.0**, Acorn
  **8.15.0**, and TypeBox **1.3.27** unchanged. Derive the upper Pi/TUI test
  endpoint from `package-lock.json` instead of hard-coding it, allow
  `PI_OPENCODE_TEST_VERSION` to test any exact stable version in
  `>=0.99.0 <2.0.0`, resolve npm `latest` Pi/TUI alongside CodeMode in Modal CI,
  and add a renderer regression verifying `CachedContainer` treats
  `Container.render()` line arrays as read-only under `pi-tui` 1.6.0+.
- Add an opt-in installer that checks for an existing CodeMode runtime before
  dependency resolution. It saves exactly **2.3.0** if it finds **2.3.0 or
  older**, or the exact npm **latest** version otherwise, if verified. An
  unverified latest leaves the existing installation unchanged. The source
  lockfile stays on **2.3.0**.
- Intermediate installs must upgrade through the installer. CodeMode **2.3.0**
  invokes custom tool-input `toJSON()` methods; **2.5.1** drops them before Pi
  validates the input. Pass plain argument objects for portable behavior.
- Run up to six post-merge CI cells. The locked CodeMode lane uses the minimum
  and locked Pi/TUI versions; the npm-latest lane uses the minimum and current
  npm-latest Pi/TUI versions on Node 24. The weekly check runs only the latter
  lane.

## 0.2.3 — 2026-11-24

- Support `@opencode/codemode` **2.4.0** and **2.4.1** in addition to the
  three **2.3.x** releases already supported. The checkout lockfile stays on
  **2.3.0** to keep that baseline covered. For CodeMode 2.4.x, use Node.js
  **24 or newer** to meet the new `psychoscript` dependency’s engine requirement.
  Like 2.3.1 and 2.3.2, the new releases discard custom tool-input `toJSON()` methods.
- Align `codemode_o` with Pi's native `codemode`: tools that declare
  `outputSchema` return `structuredContent` even on error. Nested failures
  still appear in the call log. Scripts that relied on rejection for a
  non-zero `bash` exit should check the returned `exit_code`.
- Skip malformed tool names and register tools without prototype mutation.
  Keep error diagnostics bounded when thrown values cannot be converted to text.
- List up to 64 callable tools inline, omit deferred tools when Pi exposes
  that metadata, and point to `search({ query: "" })` for longer lists.
- Handle malformed result content in the terminal renderer.

## 0.2.2 — 2026-11-22

- Support the installed `@opencode/codemode` **2.3.0, 2.3.1, or 2.3.2**
  without a mode setting. The checkout lockfile still uses **2.3.0**; a fresh
  install without a lockfile can select **2.3.2**. Unverified versions are
  still rejected before guest execution.
- Preserve each runtime’s tool-input behavior: **2.3.0** invokes custom
  `toJSON()` methods; **2.3.1 and 2.3.2** discard them before Pi validates
  the arguments. Build a plain argument object explicitly for portable calls.
- Run the full suite, including real Pi sessions and version-specific
  serialization assertions, on all three CodeMode releases.

## 0.2.1 — 2026-11-19

### Dependency update

- Keep `@opencode/codemode` pinned to **2.3.0**, the only verified runtime.
  Resolve and inspect its actual ESM package lazily; reject other or unreadable
  versions with `UnsupportedCodeModeVersion` before running guest code.
  Published **2.3.1 and 2.3.2** intentionally drop custom `toJSON` methods
  before the Pi bridge receives input. The public API offers no equivalent
  pre-conversion hook, so these releases are not supported. See the
  [serialization comparison](TESTING.md#codemode-tool-input-serialization).
- Test the locked Pi/TUI **1.5.0** pair as well as the three older Pi baselines
  on both Node versions in Modal CI. Also install **2.3.1** and **2.3.2** in
  separate cells and verify refusal through Pi’s real extension loader. The
  independent npm-latest compatibility check still fails if latest is refused.
- Bump the exact `@opencode/codemode` pin from **2.2.7** to **2.3.0**. Effect
  stays the published exact dependency **4.1.0**, and Acorn stays **8.15.0**.
  The extension and CodeMode still load one shared Effect module.
- 2.3.0 removes the legacy AST interpreter. `CodeMode.make` is the bytecode
  runtime and also exposes `program` and `resume`. This extension still calls
  only `runtime.execute`. It does not suspend or resume runs, and it does not
  use `Tool.idempotent`, `Tool.durable`, freeform tools, or extension snapshot
  hooks.
- Host calls still receive a `<runId>:<callId>` idempotency key. The bridge
  still forwards only the decoded input to Pi, counts each admitted call once,
  and does not store the key. `for...in` and `require` behavior is unchanged
  from 2.2.7 and stays rejected before runtime construction or host effects.
- Search ranking now uses a word index. Exact path lookup, empty-query
  pagination, and the callable-only catalog are unchanged. A missing flat tool
  still fails as `UnknownTool` with the same search suggestion. Namespace
  wording can name child tools; this extension registers only flat tools.
- Replace the obsolete "legacy runtime has no `program` or `resume`" assertions
  with the bytecode runtime shape. Keep the key, budget, and decoded-input
  assertions, and assert the bridge source still does not suspend.

### Development baseline and host security

- Refresh the default development/test lockfile from Pi/TUI **1.3.0** to
  **1.5.0**, including the host's fixed `minimatch` and `undici` dependencies.
  That refresh did not itself change CodeMode (then **2.2.6**), Effect
  **4.1.0**, Acorn **8.15.0**, package version, or the public
  **>= 0.99.0, < 2.0.0** peer compatibility range.
- Check the complete default lockfile tree (including peers) for moderate/high
  audit findings before each isolated legacy-SDK override. Retain the existing
  **0.99.0 / 1.3.0 / 1.4.0** compatibility matrix without audit-fixing its
  deliberately old fixtures or changing the source manifest/lockfile.
- Add default-host lockfile and peer-range regression assertions. Distinguish
  compatibility testing from security guidance: recommend an up-to-date host,
  and clarify that unbundled peers can still expose a real older Pi installation.

### Dependency update

- Bump the exact `@opencode/codemode` pin from **2.2.6** to **2.2.7**. Effect
  stays the published exact dependency **4.1.0**, and Acorn stays **8.15.0**.
  The extension and CodeMode still load one shared Effect module. The default
  engine remains the legacy interpreter. This checkout does not enable
  `engine: "vm"`, `Tool.idempotent`, `Tool.durable`, or extension snapshot hooks.
- On the legacy engine, 2.2.7 passes `execute` a `<runId>:<callId>` idempotency
  key and includes that key on CodeMode hook payloads. The bridge still forwards
  only the decoded input to Pi, counts each admitted call once, and does not
  store the key. `for...in` and `require` behavior is unchanged from 2.2.6 and
  stays rejected before runtime construction or host effects.
- Cover that legacy key contract with a real CodeMode/Effect regression. The
  clean-copy harness now reports each inner suite's pass, fail, and skip counts
  and accepts the Node 22 and Node 24 summary formats.

## 0.2.0 — 2026-11-07

CodeMode **2.2.6** support and local rendering/loading performance improvements,
with the existing execution, permission, cancellation and output contracts
preserved. See the verification scope and intentional display changes below.

### Dependency support and execution safety

- Upgrade the exact runtime pins to **`@opencode/codemode` 2.2.6** and
  **Effect 4.1.0**, with **Acorn 8.15.0** unchanged. This includes the previously
  unreleased 2.2.1/2.2.5 compatibility work; the final supported pin is 2.2.6.
  The extension and CodeMode resolve the same Effect module, preserving the
  shared interruption/cleanup behavior of the bridge.
- Retain PR #6's dependency and compatibility changes. The default engine is
  still the legacy interpreter: the experimental bytecode VM, suspend/resume
  and snapshot APIs are **not enabled** by this release.
- Reject `require` before backend loading, runtime construction or host effects.
  CodeMode 2.2.6 now binds this name and can load `url`, `util` and `crypto`;
  preflight conservatively rejects references and shadowed bindings, including
  references after a would-be host call. A noncomputed property named `require`
  remains ordinary data and is not rejected for its name alone.
- Keep dynamic `import()` outside the syntax allowlist even though the new
  interpreter can execute it. Static imports remain script-mode syntax errors.
  Keep `for...in` rejected because inherited keys and keys deleted during
  iteration do not match the supported JavaScript behavior.
- Preserve model-only invocation, the fresh runtime and callable catalog for
  every execution, Pi validation/permissions/result hooks and nested-call audit,
  the 64-call budget, bounded diagnostics/output, and awaited host cleanup.
  No automatic fallback, retry or replay is introduced.

### Rendering and responsiveness

- Cache source highlighting and output components **per tool row** instead of
  rebuilding unchanged text on every nested-call update. Expensive highlighting
  is deferred until an actual render. Stable output children retain TUI Text's
  width-aware wrapping cache when only timers or call records change.
- Invalidate embedded ANSI/highlight strings when the component/theme changes,
  including palette changes behind a stable theme Proxy. Source replacement,
  expansion/collapse, resize, partial/final transitions and hook-replaced output
  still update correctly. Cache entries retain only the current children, not
  an unbounded history of sources or outputs.
- Coalesce presentation notifications on a **16ms timer**, independently of Pi's
  terminal paint scheduler. Host dispatch and record/status mutation remain
  immediate. Completion flushes pending state synchronously and removes the
  timer on success, error and cancellation; no notification is scheduled after
  the root result. Detached snapshots and observer-error isolation are retained.
- Show a raw, unformatted/unhighlighted preview while arguments stream; restore
  structural formatting and syntax highlighting when arguments are complete or
  execution starts. Older hosts without `argsComplete` retain completed-source
  behavior.
- Limit oversized collapsed source previews to **8,192 UTF-8 bytes**, cut safely
  at Unicode boundaries, and show a visible notice. Expansion exposes the full
  unhighlighted original. Display formatting and limits never rewrite executed
  or stored source, change diagnostic offsets, or alter model-visible output.

### Lazy backend loading

- Load CodeMode and Effect on the first preflight-approved execution instead of
  extension registration. Rejected programs do not load the backend.
- Concurrent executions share only the module-load promise, never a runtime,
  context, signal, callable-tool wrapper or call log. A caller can stop waiting
  on cancellation without cancelling another waiter; late import failures stay
  observed and cancelled callers cannot dispatch host tools after loading.
- This shifts one-time backend startup cost to first use. It does not eliminate
  that cost or claim a steady-state execution improvement by itself.

### Intentional visible changes and upgrade notes

- Very short host calls may finish between visual frames, so an intermediate
  `running` state need not appear. Final records retain every attempted call
  within the existing budget, including duplicate names, handled failures,
  cancellation and cleanup-aware durations.
- Streaming source is temporarily shown without highlighting/structural layout.
  Oversized source uses a limited raw preview until expanded. The original
  source and authoritative result text remain available and unchanged.
- After updating a source checkout, run `npm ci` to install the new exact pins,
  then reload/restart Pi. Do not use a stale 2.2.0/Effect 4.0.1 tree to validate
  2.2.6 support. Published-version installation commands must only be advanced
  after the corresponding npm package/tag actually exists.

### Verification and measured scope

- The combined PR #6 + performance implementation passed **115 tests**, with
  no failures or skips, on Node **22.23.1** / macOS using Pi/TUI **1.3.0** and
  **1.5.0**. The clean-copy matrix also passed Pi/TUI **0.99.0 / 1.3.0 / 1.4.0**
  with actual CodeMode **2.2.6** / Effect **4.1.0** and no skipped SDK coverage.
- Release-time `npm audit --omit=peer` reported **0** known vulnerabilities in
  the runtime dependency tree. The full locked Pi **1.3.0** test-peer tree
  reported **2 moderate / 1 high** entries via Pi, `minimatch` and `undici`.
  Those peer packages are not bundled in the extension tarball; keep the host
  Pi installation updated independently. This is not a security certification.
- Regression coverage includes deterministic formatting/highlight work counts,
  stable child reuse, cache invalidation/eviction, Unicode and raw-source
  preservation, timer coalescing/final flush, no late updates, concurrent-root
  isolation, observer failures, lazy import cancellation/failure, actual Pi
  file/jiti loading, and existing permission/output/timeout/cleanup contracts.
- A warm synthetic comparison on Node **26.13.0**, with actual Pi **1.5.0** tool
  components, 300 catalog tools and 64 immediate in-memory hosts, measured
  **105.6ms -> 3.8ms median** and **108.6ms -> 4.4ms p95** for PR #6 alone versus
  PR #6 plus these local changes. Notifications fell from **129 to 2**. Both
  sides used 2.2.6/Effect 4.1.0; samples included component setup, execution and
  final rendering, with partial component updates applied but terminal-line
  painting deferred to the end (36 samples/variant, six warmups, width120).
- These measurements are **not whole-app speedup ratios**, model/provider or
  physical-terminal E2E timings, confidence intervals, or proof that seconds of
  perceived delay are eliminated. The upstream search-index optimization is
  **not included**. See [TESTING.md](TESTING.md) for detailed evidence.

### Known limits and validation scope

- The interpreter is not an OS or memory-isolation sandbox. Host cancellation
  remains cooperative; a non-settling host may delay delivery beyond the
  nominal 30-second interruption deadline. Completed effects cannot be undone.
- MCP readiness coordination, broad JavaScript support and live model behavior
  are unchanged; choose native codemode upfront where documented.
- Hosted Node **22.19.0 / 24.x** × Pi/TUI **0.99.0 / 1.3.0 / 1.4.0**
  [CI passed](https://github.com/hyein-cbio/pi-opencode-mode/actions/runs/42400320558)
  on the merged runtime revision. A configured-model/physical-TUI walkthrough
  was not performed; scripted sessions and component tests are not a substitute
  for a live-provider E2E guarantee.

## 0.1.5 — 2026-10-28

### Changed

- Use `@opencode/codemode` 2.2.0. The published interpreter sources are unchanged
  from 2.1.4; Acorn stays 8.15.0 and Effect stays 4.0.1. This dependency
  update alone does not change the tool bridge, limits, preflight, or result
  contract; `for...in` remains rejected.

### Improvements

- Admit direct `String.raw` tagged templates through preflight for backslash-heavy
  shell commands and heredocs. Other tags stay rejected; substitutions retain
  the existing compatibility checks, and source is never rewritten. Document
  interpolation/backtick caveats in model guidance and the shell examples.
- Include bounded upstream recovery suggestions in model-visible error/warning
  text, before logs and return data, without automatic retry or replay.
- Show an error-attempt count such as `1 failed` only when failures exist,
  including failures hidden by the last-eight-call preview. Do not add total or
  success counts, count cancellations as failures, or change script success.
- Nudge models to use JS template literals for multiline shell commands and
  heredocs, with explicit guidance on embedded backticks, interpolation, and
  backslash escaping. Source validation and execution behavior are unchanged.

## 0.1.4 — 2026-10-26

### Changed

- Admit `switch`/`case` and `new Date`, `new RegExp`, `new Map`,
  `new Set`, `new URL`, `new EvalError`, and `new URIError` through preflight.
  CodeMode 2.1.4 already runs them. Other constructors and unsupported syntax
  stay rejected before execution.
- Keep `for...in` rejected before any host effects: CodeMode 2.1.4 skips inherited
  properties and still visits keys deleted during iteration.
- Name `codemode_o` and native `codemode` explicitly as the model-only direct-call
  targets; `bash` and `edit` remain ordinary host calls inside a program.
- Keep short programs that call native `bash` and `edit` on `codemode_o`.
  Those host calls already ran through Pi's tool bridge; the tool guidance no
  longer treats a shell command or file edit as a reason to switch to native
  `codemode`.
- Use `@opencode/codemode` 2.1.4. Upstream promise scheduling now holds the
  main job until leftover promise work is interrupted; the extension's tool
  bridge, limits, and result contract are unchanged. Acorn stays 8.15.0 and
  Effect stays 4.0.1.

## 0.1.3 — 2026-10-25

### Improvements

- Simplify the source-preview notice to `Preview; expand for original`.

### Fixes

- Allow OpenCode-supported regular-expression literals through preflight instead
  of incorrectly reporting `NativeCodemodeRequired`; preserve syntax errors for
  invalid patterns/flags and existing BigInt/Pi-only restrictions.
- Preserve Pi's native pending/success/error panel backgrounds when call rows
  are shortened or wrapped, including duration text and trailing padding.

## 0.1.2 — 2026-10-25

### Improvements

- Show live, per-attempt host-call rows with bounded argument/error previews,
  status and duration. Preserve duplicate names, settle cancellation after host
  cleanup, and retain detached records for restored sessions.
- Format source previews at AST boundaries without changing execution input;
  preserve literals/comments/templates and fall back to raw source on parse or
  structure-check failure. Expansion also exposes the original execution source.

### Fixes

- Distinguish invalid script syntax (`SourceSyntaxError`) and unexpected
  preflight parser exceptions (`PreflightParserError`) from native-required
  compatibility limitations; do not recommend native replay for these failures.
- Preserve bounded Acorn messages and valid UTF-16 offsets/line-column locations,
  including the string start and newline detection position. Explain JS/JSON
  newline escaping without rewriting source or executing any host tool.
- Add raw LF/CR/CRLF, escaped heredoc/Korean multi-call, parser failure injection,
  diagnostic budget, and isolated real-session regression coverage.

## 0.1.1 — 2026-10-24

### Improvements

- Prefer `codemode_o` for short, compatible programs through concise model
  context guidance; choose native `codemode` upfront for Pi-specific features,
  images, MCP readiness, long-running work, or uncertain compatibility.
- Separate LLM tool selection from compatibility-only preflight validation.
  Preserve the historical routing helper and metadata for compatibility.
- Report compatibility outcomes in `details.preflight`; keep native-availability
  caveats explicit and never automatically delegate or replay execution failures.
- Add regression coverage for active/inactive/unloaded prompt guidance and
  duplicate-free reactivation; update tool-selection and testing documentation.

### Known limits

- Guidance influences model choice; it is not enforced routing or a performance
  guarantee. Custom prompts and higher-priority instructions may affect it.
- MCP startup/reconnect readiness coordination remains out of scope; prefer
  native `codemode` for MCP workflows.

## 0.1.0 — 2026-10-23

Initial public release.

### Features

- Add `codemode_o`, backed by OpenCode CodeMode 2.1.0, alongside Pi's native
  `codemode`; neither tool replaces or recursively invokes the other.
- Discover already-callable Pi tools with OpenCode's synchronous `search` API.
- Preserve Pi tool validation, permission/result hooks, and nested-call audits.
- Reject native-only programs before execution, without automatic fallback or
  replay after side effects.
- Bound final text output to 65,536 UTF-8 bytes with visible diagnostics and
  truncation indicators; await cooperative host cancellation and cleanup.
- Show highlighted source, collapsible output, and execution duration in the TUI.

### Compatibility and verification

- Require Node.js >= 22.19.0 and Pi >= 0.99.0, < 2.0.0.
- Add CI for Node 22.19.0 / 24.x and Pi 0.99.0 / 1.3.0 / 1.4.0, including isolated
  scripted real-SDK sessions. See [TESTING.md](TESTING.md).
- Include a sourced historical `pi-codemode-bench` comparison in the README,
  with measured versions, timing boundaries, and contrary CPU-heavy results.

### Known limits

- The interpreter is not an OS or memory-isolation sandbox, and supports only a
  JavaScript subset. Use trusted host tools.
- The 30-second deadline requests interruption; a host tool that never settles
  can delay delivery indefinitely. Cancellation does not roll back side effects.
- Historical benchmark results are not a current-release performance guarantee;
  no live-provider E2E guarantee is included.
