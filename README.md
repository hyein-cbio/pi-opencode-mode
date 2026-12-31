# pi-opencode-mode

Run short JavaScript programs against Pi tools with **`codemode_o`**, powered by OpenCode CodeMode. Keep Pi’s native `codemode` right alongside it.

**70 head-to-head cases. Lower median and p95 latency in all 70.** In the [December benchmark](#benchmark-snapshot), `codemode_o` ran a read-and-reduce task **24.76× faster** than native Pi (0.521 vs 12.905 ms) and a 64-call dependency graph **2.17× faster** (11.427 vs 24.805 ms). Those are warm tool medians, not whole assistant turns.

You still get Pi’s argument validation, permission and result hooks, and nested-call audit. Cancellation waits for host cleanup. If a program falls outside the supported subset, preflight rejects it before execution. The extension never switches tools or replays a failed program.

[Install](#install) · [Benchmark results](#benchmark-snapshot) · [Which tool to use](#when-to-choose-which-tool) · [Changelog](CHANGELOG.md) · [npm](https://www.npmjs.com/package/pi-opencode-mode)

## At a glance

Illustrative transcript (not a terminal capture):

```text
You: Call codemode_o with {"code":"return 42;"}.

codemode_o (OpenCode)
return 42;

42
Took 0.0s
```

Native `codemode` is left unchanged and can be active alongside it. This extension adds an
interpreter choice, not an OpenCode server or a replacement Pi CLI.

## Install

To use an existing source checkout, install its locked dependencies and load
that checkout directly:

```sh
npm ci
pi -e "$PWD" --tools read,find,codemode,codemode_o
```

To install with **automatic CodeMode selection**, run the installer before
registering the extension with Pi. From a source checkout:

```sh
extension_path=$(node ./install.js) && pi install "$extension_path"
```

For an npm release that includes the installer, use the same flow without a
checkout:

```sh
extension_path=$(npx --yes --ignore-scripts --legacy-peer-deps --package=pi-opencode-mode -- pi-opencode-mode-install) &&
  pi install "$extension_path"
```

The installer checks which `@opencode/codemode` can be resolved **before**
installing. It looks in the previous installer-managed copy, then the standard
project and user Pi npm installs of this extension, then the current directory. Pass
`--from /path/to/existing/extension` to check a custom, project-local, or Git
checkout first. It saves an exact dependency in the private npm project
`pi-opencode-mode-runtime/` under `PI_CODING_AGENT_DIR` (default `~/.pi/agent`):

| Existing CodeMode | Installed requirement |
| --- | --- |
| `2.3.0` or older | Exactly `2.3.0`, preserving the legacy tool-input serialization |
| No resolvable package, or `2.3.1` or newer | npm `@opencode/codemode@latest`, if this extension has verified that exact version |

If npm `latest` is not yet verified, the installer stops before changing any
installation. It does not silently install an older version.

If migrating from `npm:pi-opencode-mode` or another Pi source, run the installer
first so it can see the old runtime. Then remove the old source with `pi remove`
and register the printed path so Pi does not load two copies. To update an
installer-managed copy, rerun the installer from the desired checkout or npm
release; `pi update` does not update a local path. The latest CodeMode endpoint
requires Node.js 24 or later. To keep an existing **2.3.0** baseline on
Node.js 22 with `engine-strict`, use the source-checkout installer to avoid
resolving the npm bootstrap package's dependencies first.

Plain `pi install npm:pi-opencode-mode` (optionally append `@<version>`) or a
[Git tag](https://github.com/hyein-cbio/pi-opencode-mode/releases) install uses
Pi’s normal dependency resolution and **does not** apply this policy. The
source checkout’s `npm ci` also does not apply it: that always installs the
locked CodeMode **2.7.0** runtime (Node.js 24 or later).

Restart Pi after installation. To explicitly enable both code tools:

```sh
pi --tools read,find,codemode,codemode_o
```

The walkthrough below uses a source checkout so its example files are available
in the working directory. Installing the package does not copy that checkout
into your project.

## Quick start

Requires **Node.js >= 24** for the locked CodeMode **2.7.0** checkout,
plus npm, Git, and **Pi >= 0.99.0, < 2.0.0** with a configured model/provider.
CodeMode **2.3.0** supports Node.js **>= 22.19.0**. Check `node --version` and
`pi --version`; if you are new to Pi, see its
[quickstart](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/quickstart.md).
In Pi, `/login` configures a provider and `/model` chooses a model. The extension
does not need an OpenCode account or server; asking Pi to call it still uses
your configured model.

**Host security:** use an up-to-date, matching Pi/TUI pair within the supported
range; the default development/test lockfile uses **1.12.0**. The older versions
in the compatibility matrix are not security recommendations. Peer dependencies
are not bundled in this extension, but an existing vulnerable Pi installation
can still affect you. Update Pi independently of this extension.

1. **Install from source for the walkthrough.** Use the current `main`
   checkout for the examples and dependency pins in this README.

   ```sh
   git clone --branch main https://github.com/hyein-cbio/pi-opencode-mode.git
   cd pi-opencode-mode
   npm ci
   ```

2. **Load the extension and explicitly enable both code tools.** Run from the checkout so the examples below can find its files:

   ```sh
   pi -e "$PWD" --tools read,find,codemode,codemode_o
   ```

   `--tools` replaces the default declared tool selection; this example keeps `read` and `find` for the walkthrough. The extension is active by default when loaded, but naming it explicitly avoids an existing default tool allowlist leaving it out. Native `codemode` is enabled here for comparison, not overridden. From another folder, use `-e /absolute/path/to/pi-opencode-mode` instead.

3. **Confirm activation and request the first call.** In Pi's chat editor, ask:

   > Confirm that `codemode_o` is in your available tools, then call **that tool**, not native `codemode`, with `{"code":"return 42;"}`. Do not just predict the result.

   The source sent to `codemode_o` is:

   ```js
   return 42;
   ```

4. **Check the actual tool result.** The transcript should contain a **`codemode_o (OpenCode)`** tool row, result **`42`**, and a concise `Took …` footer in the TUI. An assistant merely saying “42” is not proof the extension ran. Pi's editor is a chat interface, not a JavaScript REPL.

If the tool is missing, check startup load errors and the absolute `-e` path, run `npm ci` in the checkout, and restart with the explicit tool list above. An `UnknownTool` for a guest call means that host tool is not callable in that session; inspect the catalog below. `NativeCodemodeRequired` means the source did **not** run—invoke native `codemode` directly if active; otherwise report that it is needed. Never automatically replay a program after an execution failure: host effects may already have occurred.

## Benchmark snapshot

### Head to head with native Pi

[pi-codemode-bench](https://github.com/hyein-cbio/pi-codemode-bench/blob/cddd47385f974d4f7440dc21fcd41bee43e0a99f/README.md#opencode-codemode-210-vs-261) ran the **actual registered Pi tools** on December 17, 2026. On all **70 cases** eligible for timing on both tools, `codemode_o` had a lower warm median **and** a lower p95. Five of the benchmark’s ten preselected examples below finished in under a millisecond at the median.

Times are **median / p95 in milliseconds** (lower is better). The ratio divides native Pi’s median by the extension’s median before rounding.

| Workload | Native Pi `codemode` | `codemode_o` | Median ratio |
|---|---:|---:|---:|
| `even-squares-10` | 13.557 / 14.427 | 0.407 / 0.568 | **33.31×** |
| `read-reduce` | 12.905 / 13.608 | 0.521 / 0.637 | **24.76×** |
| `parallel-context` | 15.386 / 15.887 | 2.955 / 3.077 | **5.21×** |
| `cursor-pagination` | 14.847 / 15.561 | 0.768 / 1.014 | **19.33×** |
| `retry-waves` | 21.551 / 23.954 | 8.585 / 9.923 | **2.51×** |
| `fan-in-dag-64` | 24.805 / 25.568 | 11.427 / 12.091 | **2.17×** |
| `deep-roundtrip-64` | 20.754 / 22.653 | 4.760 / 5.959 | **4.36×** |
| `arithmetic-100000` | 15.191 / 17.480 | 3.157 / 3.592 | **4.81×** |
| `json-records-8k-x1` | 14.571 / 16.468 | 0.773 / 1.016 | **18.84×** |
| `json-strings-48k-x4` | 14.251 / 16.495 | 0.893 / 1.331 | **15.96×** |

**Where native Pi does more:** it validated **76/76** cases, compared with **71/76** for `codemode_o`. Two 128-call programs and a 32 KiB source exceeded our budgets. Classes and per-call deadlines are outside our supported subset. Neither unsupported cases nor expected errors count as timing wins. Across both tools: **3,675 executions, 75 expected errors, zero invalid results**.

### What about the first call?

The extension defers loading CodeMode and Effect until a program passes preflight. This keeps backend loading out of Pi startup, but the first accepted call pays that cost. In a [separate test with 60 fresh Node processes](TESTING.md#first-use-order-check), whichever of two programs ran first took longer in every process. That test timed the extension directly, not Pi startup or native Pi.

The December comparison measured the **first call per case**, not the first call in a new process. It reused engine workers and source text, but created a fresh Pi session for each call. `codemode_o` was faster on **68 of 70** first calls. Here are the two exceptions:

| Case | Native Pi first (ms) | `codemode_o` first (ms) | `codemode_o` led cumulatively from call |
|---|---:|---:|---:|
| `even-squares-10` | 41.633 | 158.362 | 10 |
| `stable-sort-2000` | 15.573 | 22.910 | 2 |

We summed each tool’s times in recorded order: first call, four warmups, then 20 warm samples. `codemode_o` had lower cumulative latency on all 70 cases from call 10 through call 25. This is not a general break-even point for a live session.

Excluding the first call, `codemode_o` took less time for the four warmups combined in all 70 cases. In 69 cases, even its slowest warm sample beat the fastest native sample; the exception was `matrix-32`.

### A million iterations, from 2.13 seconds to 29.6 milliseconds

That’s a **72.07×** change in `codemode_o`’s own warm median between October 23 and December 17, **not** a 72× lead over native Pi. In December, native Pi took **38.243 ms** for the same loop, compared with **29.572 ms** for `codemode_o`.

The extension’s median fell in **all 66** cases matched across runs by name, source, fixtures and expected output. The difference depended on the work: a case with a 100 ms fixture delay went from **103.295 ms to 102.381 ms**. The runs used OpenCode CodeMode **2.1.0** and **2.6.1**, respectively. Pi, Node.js, the extension and host load also changed, so the comparison cannot isolate the effect of any one upgrade.

### What was measured

- **December setup:** Apple M5 Pro, macOS arm64, Node.js **26.15.0**, Pi SDK **1.10.0**, OpenCode CodeMode **2.6.1**, Effect **4.1.0**. The measured extension was [`f95eecc`](https://github.com/hyein-cbio/pi-opencode-mode/commit/f95eecc3b6347b2d6dc12523fd052b32e29e4e14), still labeled **0.2.4**, before the **0.2.5** version bump.
- **Protocol:** one first invocation, four warmups and 20 warm samples per eligible case/tool. The clock includes guest execution and the Pi tool bridge, but excludes session setup and model generation. The host tools used synthetic fixtures.
- **Scope:** one machine, no production workload weighting or confidence intervals. Lower tool latency does not imply stronger isolation or predict end-to-end savings.

[December samples and hashes](https://github.com/hyein-cbio/pi-codemode-bench/blob/cddd47385f974d4f7440dc21fcd41bee43e0a99f/benchmarks/results/pi-comparison.2026-12-17.json) · [October samples and hashes](https://github.com/hyein-cbio/pi-codemode-bench/blob/cddd47385f974d4f7440dc21fcd41bee43e0a99f/benchmarks/results/pi-comparison.release.json) · [Benchmark protocol](https://github.com/hyein-cbio/pi-codemode-bench/blob/cddd47385f974d4f7440dc21fcd41bee43e0a99f/benchmarks/README.md)

## When to choose which tool

Prefer `codemode_o` over native `codemode` for short, self-contained programs known to fit its supported syntax and limits. This includes batching already-callable non-MCP tools and returning compact text or JSON. Native `bash` and `edit` are ordinary calls in that set: `await tools.bash({ ... })` and `await tools.edit({ ... })`. A shell command or file edit is not, by itself, a reason to choose native `codemode`. You can also reuse short OpenCode programs, adapting host-tool names and arguments to Pi's current catalog.

The extension supplies this conditional preference through the registered tool's `promptGuidelines`, which Pi adds to the default system prompt while `codemode_o` is active and declared. No `AGENTS.md` edit or whole-system-prompt replacement is needed. This is model guidance, not a forced router or a performance guarantee; higher-priority instructions and custom system prompts may affect it. It does not activate tools, replace native `codemode`, or change other extensions. In particular, it does not guarantee extra edit/write diff presentation from other extensions.

| Need | Choose |
| --- | --- |
| Short, fresh program with known supported syntax that awaits already-callable non-MCP tools, including native `bash` and `edit`, and returns text/JSON | Prefer `codemode_o` |
| Batch independent non-MCP tool calls or summarize results within those limits | Prefer `codemode_o`; native can also do this |
| Pi's `text()`, `image()`, `exit()`, `store()`/`load()`, `models`, or native discovery helpers | Native `codemode` |
| Longer or long-running programs, broader/uncertain syntax or limits, or Pi's `// @options:` controls | Native `codemode` upfront |
| Image/screenshot display or generation | Native `codemode` (structured GUI data alone is not excluded) |
| MCP discovery/calls, especially during startup or reconnect | Prefer native `codemode`; `codemode_o` does not coordinate MCP readiness |

Choose native upfront for incompatible work; do not always try `codemode_o` first. Invoke native only when active; if unavailable, report that it is needed. `NativeCodemodeRequired` is a pre-execution rejection, not an execution failure. After execution fails, never automatically replay: host effects may already have occurred. Both code tools are model-only and must be called directly, not as `tools.codemode_o` or `tools.codemode` inside a script.

For example, ask Pi to run this source with `codemode_o` to inspect the package and locate its tests in parallel, returning only a small overview:

```js
const [packageSource, testFiles] = await Promise.all([
  tools.read({ path: "package.json" }),
  tools.find({ pattern: "**/*.test.js", path: "test", limit: 20 }),
]);
const pkg = JSON.parse(packageSource);
return { name: pkg.name, testCommand: pkg.scripts.test, testFiles };
```

This uses two independent, read-only host tools and awaits both. The result contains the package name, its test command, and at most 20 test paths, rather than the full package file. Native `codemode` can perform the same task. Here the choice is the interpreter and this extension's explicit limits—not a promised speedup, stronger isolation, or a capability missing from Pi.

## Shell commands and heredocs

The prompt nudge recommends JavaScript template literals (backticks) for
multiline shell commands and heredocs. Ordinary `"..."` and `'...'` JS strings
cannot contain raw newlines, and shell quoting does not protect the outer JS
string. For example:

```js
return await tools.bash({ command: `python3 - <<'PY'
print("both double quotes and 'single quotes' are shell-command data")
PY` });
```

Template literals still interpret backticks, `${...}`, and backslash escapes:
escape embedded backticks and literal `${...}` at the JS layer, and double
backslashes that the shell or embedded language must receive literally. A quoted
shell heredoc delimiter does not disable JavaScript interpolation.

For backslash-heavy commands, `String.raw` tagged templates preserve backslashes
without doubling them at the JS layer:

```js
return await tools.bash({ command: String.raw`python3 - <<'PY'
import re
print(re.search(r"\bword\b", "a word"))
PY` });
```

`String.raw` still evaluates `${...}` substitutions, and backticks still delimit
the template. Escaping a backtick or `${` in its raw text also retains the
backslash in the result; use a substitution when you need those characters
without that extra backslash. Only the direct `String.raw` tag is admitted;
custom tags, aliases, and computed tags such as `String["raw"]` stay rejected.
When sending the source in a JSON `code` string, apply JSON escaping too. No
source is automatically repaired or rewritten.

## Discover tools and their arguments

The callable-tool list in `codemode_o`'s description shows names, not every argument. Before using an unfamiliar tool, inspect its current signature with OpenCode's **synchronous `search(...)` global**. For an exact lookup, ask Pi to run:

```js
return search({ query: "tools.read", limit: 1 });
```

The returned object has `items` (each with `path`, `description`, and `signature`), `remaining`, and `next`. For `read`, the signature includes its required `path` argument and any optional arguments exposed by your Pi version. An exact callable path such as `tools.read` avoids guessing names or schemas; then make the actual call in a subsequent `codemode_o` program:

```js
const contents = await tools.read({ path: "README.md" });
return contents.length;
```

To browse rather than look up a known name:

```js
return search({ query: "", limit: 5 });
```

Pass the returned `next.offset` as `offset` in another `search({ query: "", limit: 5, offset: ... })` call when `next` is not `null`. You can also use descriptive queries or a `namespace` filter matching a catalog path prefix.

`search` does not invoke the listed host tools, requires no `await`, and counts toward the **64-call** budget. It only sees tools **already callable in this session**; it does not install, activate, or bypass permissions for tools. `codemode` and `codemode_o` are excluded from the guest catalog. In `codemode_o`, use `search(...)` rather than Pi's native discovery helpers (`api()` in Pi 1.9.0+, or `searchTools()`/`describeTool()`). Input signatures come from host schemas; output signatures may be generic (`Promise<unknown>`) and do not prove a return value's shape. Consult the tool's description and the bridge contract below as well.

Pi 1.10.0+ native `codemode` can wait for tools in pending namespaces. `codemode_o` does not wait for or list tools that have not registered yet.

## Context-based tool selection and compatibility checks

**The LLM chooses the tool before calling it**, using the task and the extension-provided context guidelines above. There is no code-based dispatcher, automatic delegation, or try-OpenCode-first policy. Performance, MCP readiness, image needs, and other task-level considerations belong to that contextual choice—not an AST classifier.

After the LLM explicitly calls `codemode_o`, `checkOpenCodeCompatibility(code)` only accepts or rejects that source, returning immutable `{ supported, reasons, executesSource: false }` with an optional bounded `diagnostic` on parser failures. It never selects or invokes another tool. Keep this pre-execution guard: a mistaken choice must not run partially before discovering an unsupported construct.

The historical `selectCodemodeRoute` helper and `ROUTE_LIMITS` alias remain for API compatibility only; the extension does not call that helper. Its `requested: "auto"` result is a legacy static advisory, not the tool-selection policy.

- OpenCode candidates are at most **8,192 UTF-8 source bytes**, **100 lines**, **2,000 AST nodes**, and **64 AST levels**. Acorn parses source without executing it; a conservative compatibility allowlist rejects unknown syntax.
- Pi globals (`text`, `image`, `exit`, `store`, `load`, `api`, `ALL_TOOLS`, `searchTools`, `describeTool`, `describeNamespace`, `models`), options comments (`@options:`), classes, BigInt literals, generators, accessors, and uncertain constructors are rejected by the OpenCode preflight. `switch`/`case` and `new Date`, `new RegExp`, `new Map`, `new Set`, `new URL`, `new EvalError`, and `new URIError` are admitted because CodeMode 2.3.0 still runs them. Direct `String.raw` tagged templates are also admitted, with substitutions subject to the same preflight checks as other expressions; arbitrary tags stay rejected. Regular-expression literals (such as `/pattern/g`) are supported; malformed patterns or flags fail as source syntax errors. Other constructors, including `new Promise` and `new URLSearchParams`, stay rejected. `for...in` also stays rejected before execution: CodeMode 2.3.0 still visits inherited enumerable string keys and still visits keys deleted during iteration. `require` stays rejected before execution, including after a would-be host call: CodeMode 2.3.0 still binds it and can load built-in globals such as `url`, `util`, and `crypto`. Dynamic `import()` stays outside the syntax allowlist even though that runtime can run it. CodeMode 2.3.0 removed the legacy interpreter, so `CodeMode.make` is the bytecode runtime and also exposes `program` and `resume`. This extension still calls only `runtime.execute`. It does not suspend or resume runs, and it does not use `Tool.idempotent` or `Tool.durable`. Each host call still receives a `<runId>:<callId>` idempotency key; this bridge still forwards only the decoded input to Pi. Comments, strings, and ordinary property names do not count as global references.
- Pi names can be local data: for example, `const [settings, models] = await Promise.all(tasks); return {models};`. Preflight accepts initialized `let`/`const` declarations directly in a script or block, including array and object patterns. A name is available after its entire declarator, in that block and nested blocks within the same function. Computed keys and default expressions are checked as reads. Direct calls, escaped Pi names, closure captures, and unsupported bindings (such as parameters, loop heads and `var`) still fail preflight. Runtime restrictions such as `require` apply even to locals.
- CodeMode 2.7.0 can run a class-method probe directly, but `codemode_o` intentionally excludes classes and custom constructors from its cross-version syntax allowlist. Use native `codemode` for these programs. CodeMode 2.7.0 also exposes `AbortController`, `AbortSignal`, and `DOMException` inside the interpreter; `new AbortController()` and `new DOMException()` stay rejected, and CodeMode 2.3.0 does not provide those globals. Do not rely on them for portable programs.
- This is a compatibility guard, **not** a tool selector, full JavaScript semantic validator, cost estimator, or security boundary. Tool availability, values, built-in methods, runtime failures, and actual running time cannot be proven statically. Rejection does not guarantee that native Pi supports the program either.
- Native Pi `codemode` is **model-only**, so this extension cannot invoke it through `ctx.executeTool`. When preflight rejects a compatibility limitation, `codemode_o` returns `NativeCodemodeRequired` **before constructing the runtime or calling any host tool**. The caller must invoke the active built-in `codemode` itself, using its raw-source input contract. If it is disabled, report that native `codemode` is needed; this extension does not enable it. No tool name rewriting or permission bypass is used.
- Invalid source in Acorn's script context returns `SourceSyntaxError` (`invalid-script-syntax`), not a native recommendation. Unexpected parser exceptions return `PreflightParserError` (`internal-parser-error`). Both stop before runtime construction, preserve a bounded original parser message without a stack or source excerpt, and never rewrite or replay source. Syntax errors should be fixed before running; internal parser failures should be reported.
- Parser diagnostics in `details.preflight.diagnostic` retain valid `pos` / `raisedAt` UTF-16 offsets and `location` / `detectedLocation` (1-based lines, 0-based columns). The rendered error includes these positions; an unterminated string's start and the newline where it was detected are distinct.
- Raw LF/CR inside ordinary quoted JS strings is invalid: use a JS `\n` escape, or `\\n` when embedding that source in a JSON `code` string. Heredoc text, Korean, and `/` inside a correctly escaped string are data, not unsupported JS syntax. Preflight does not automatically repair escaping.
- Results include the compatibility outcome in `details.preflight`. `details.route` is retained as legacy metadata, not an executed dispatch, a guarantee that native is available, or a recommendation for invalid source. Once OpenCode execution starts, any failure stays an OpenCode failure: **no automatic fallback, retry, or replay**, since host tools may already have produced effects.

The supported Pi range is **>= 0.99.0, < 2.0.0**, with matching Pi/TUI versions. Pi **0.99.0** introduced the callable-tool context required by this extension. CI tests that minimum and the locked **1.12.0** pair on Node **22.19.0** and **24.x** with CodeMode **2.3.0**, then tests npm `latest` CodeMode on Node **24.x** with **0.99.0** and the current npm `latest` Pi/TUI pair within `>=0.99.0 <2.0.0`. Intermediate Pi versions remain within the peer range but are not tested individually. See [Modal-backed CI](TESTING.md#modal-backed-ci).

## CodeMode runtime version and tool input serialization

The extension supports two exact `@opencode/codemode` versions: the **2.3.0**
baseline and **2.7.0**, the latest verified release in the
[`package.json` dependency](package.json). CodeMode package versions
are independent of the OpenCode CLI. The **2.7.0** endpoint uses
`psychoscript@0.22.0`, which requires **Node.js >= 24**.

The npm dependency, installer, and runtime all use the same two exact
versions. The installer refuses an unverified npm `latest` before changing
anything. If an intermediate or otherwise unsupported release was installed
separately, `codemode_o` returns `UnsupportedCodeModeVersion` before running
guest code or invoking Pi tools.

With **2.3.0**, custom tool-input `toJSON()` methods run in the confined VM; if
conversion throws, the affected tool is not called. The latest verified
release drops those methods before the input reaches Pi. An input with only
`toJSON()` therefore becomes `{}`; existing fields pass through unchanged. Pi still validates the resulting arguments on every version. For
portable behavior, build the intended argument object explicitly before calling
`tools.*` instead of relying on implicit `toJSON()`. Use `search({ query: "query" })`
rather than string `search("query")`, and do not rely on guest `Buffer` across
versions. See [the comparison](TESTING.md#codemode-tool-input-serialization).

A host result nested more than **32** levels fails on **2.3.0** (`maximum depth of 32`).
**2.7.0** accepts that nesting through **256** levels and rejects **257**. The
extension does not choose this cap, suspend a run, or pass CodeMode's tool-context
fields (`again`, `suspending`, `idempotent`) through to Pi. The Pi call still
receives only the decoded arguments.

## Execution and output contract

- Each preflight-approved call creates a fresh OpenCode runtime: interruption after **30,000 ms**, at most **64 tool calls**. Compatibility checking runs first; no automatic fallback or replay. Pi's built-in `codemode` stays unchanged, and neither code tool is callable from the guest.
- All host calls use `ctx.executeTool`, preserving Pi's validation, permission/result hooks, and nested-call audit. The host receives both outer user cancellation and Effect interruption (including early return and race-loser cleanup at program completion). Host promises are drained before the root result is delivered, including asynchronous cleanup and hooks.
- Cancellation is cooperative, not rollback. A host tool that ignores its signal can still perform effects; one that never settles can prevent result delivery indefinitely. The 30-second deadline requests interruption, **not a hard wall-clock return guarantee**. Await your work and use only trusted, cancellation-aware tools. This interpreter is not an OS or memory-isolation sandbox and does not implement all JavaScript semantics.
- **65,536 UTF-8 bytes** bounds the extension's final `content` text, after JSON encoding, logs, error messages, warnings, separators, and truncation notices. It does not bound the entire Pi message/envelope, `details`, tool names/audit metadata, upstream allocations, or later output added by other extensions.
- Ordinary complete values retain JSON encoding (`42`, `"text"`, etc.); logs precede the value. Errors and warnings take precedence over data. Warnings remain successful if upstream reports success, but appear in both model-visible text and `details.warnings`. No warning causes a retry.
- Upstream or final-render truncation sets `details.truncated: true` and adds a visible notice. Data following that notice is an **incomplete preview, not complete JSON**. No full output is written to disk. Return smaller data when completeness matters.
- Structured error/warning diagnostics have a separate **8 KiB serialized budget**, shared between error and warnings, with bounded messages (1,024 bytes), kinds (64 bytes), and suggestions (up to three, 128 bytes each). Clipping/omission adds a `Truncated` warning; diagnostics cannot be crowded out by logs or return data. Locations and bounded suggestions remain in details. Retained suggestions also appear as `Suggestion: …` lines in model-visible error/warning text, before logs or return data; they never trigger automatic retries.
- Host structured results take precedence over text; otherwise text blocks are joined with newlines. Non-text-only/multimodal host results without structured data are rejected.

## Output presentation

The TUI shows a syntax-highlighted source preview (10 visual lines), live
nested-call rows, a compact result preview (5 visual lines), and the native-style
muted `Took 0.1s` footer. Use Pi's configured tool-expansion shortcut for details.
Limits count wrapped terminal lines, including long JSON and Unicode. Warnings
and incomplete-output indicators remain visible above collapsed data.

- **Cached source, unchanged execution.** Completed source highlighting and
  output layout are cached per row, with theme/component invalidation and
  width-aware wrapping. While arguments stream, a raw preview avoids repeated
  parsing/highlighting; completed arguments restore the formatted view. Source
  beyond 8,192 UTF-8 bytes uses a bounded raw preview with a visible notice;
  expansion shows the full unhighlighted original. No display limit changes the
  executed/stored source or its error locations.
- **Readable source, unchanged execution.** A display-only layout pass separates
  multi-element arrays (including batched tool calls) and block statements with
  two-space indentation. It preserves literal/comment/template contents and
  checks the parsed structure after formatting. Invalid, incomplete, oversized,
  or too-complex input falls back to the original source without repair. A label
  above the source reads `Preview; expand for original`; expansion shows
  both the formatted view and
  the original source used for execution, storage, and error positions. No
  whole-system prompt change, formatter dependency, or input rewriting is used.
- **One row per host-call attempt.** Repeated names remain separate rows in
  invocation order, with `…` running, `✓` success, `✗` error, and `⊘` cancelled,
  argument previews and elapsed time. Permission/schema failures are attempts,
  not proof a host body ran. Collapsed views show the last eight calls, each in
  one width-bounded row; expansion shows all retained previews and error text.
  Pi's native shell supplies pending/success/error backgrounds; shortened call
  rows preserve that background through the ellipsis, duration and padding.
  When any retained attempt has error status, a `1 failed`-style count stays
  visible even if that attempt is outside the last-eight preview. No total or
  success count is added, and no failure count appears when there are no errors.
  Cancelled attempts are not counted as failures. This does not change the
  script's success/error result.
- **Live and restored records.** `onUpdate` publishes detached snapshots during
  execution, coalesced on a 16ms timer independently of Pi's terminal paint
  scheduler. Host dispatch and record/status changes are immediate; very short
  calls may skip intermediate visual states. Completion flushes pending updates
  immediately and cancels the timer, including failure/cancellation paths.
  Final `details.calls` retains up to 64 records after host cleanup.
  Each record keeps a name (128 UTF-8 bytes), argument preview (1,024 bytes),
  status, duration and optional error preview (512 bytes), never result bodies.
  Arguments are depth/item/string-limited before serialization, so expanded
  previews are still bounded and may be incomplete JSON. No additional full
  argument/output file is written. Legacy rows without call metadata do not
  invent calls or success states. Existing `details.toolCalls` remains unchanged;
  interpreter-only discovery is not fabricated as a timed host call.

Each result records monotonic elapsed milliseconds in `details.durationMs`,
including preflight, first-use backend loading, execution, and awaited host cleanup, on success, failure,
cancellation, and native-route rejection. The renderer prefers Pi's own recorded
row duration when available (which also includes Pi's surrounding hooks), and
uses the persisted extension duration for older SDKs/restored rows. During a
partial render, elapsed time is computed on redraw; no polling timer is created.
Legacy results without timing metadata simply omit the footer.

CodeMode/Effect modules load on the first preflight-approved execution, not at
registration or for rejected source. Concurrent calls share only the module-load
promise, never a runtime, callable catalog, context, signal or call log. Cancelling
one loading caller does not cancel other waiters or permit later host activity
for the cancelled call. This moves one-time startup cost to first use; it is not
a steady-state execution speedup.

These rendering changes are **presentation-only**: model-visible `content` remains the
bounded JSON/log/diagnostic text described above, without an extra execution
header. JSON encoding, error/warning semantics, routing, output budgets,
cancellation, and the OpenCode runtime are unchanged. Renderers use only public
Pi/TUI APIs; no native renderer internals or QuickJS execution are imported.

## Tests

`npm test` runs the offline unit/boundary suite, including literal 30-second timeout and delayed-cleanup probes. It does **not** install SDKs. The real-session suite skips unless you supply an explicit existing SDK package directory:

```sh
PI_OPENCODE_SDK=/path/to/node_modules/@earendil-works/pi-coding-agent npm test
```

Real-session tests use disposable directories, in-memory history/settings, scripted assistant streams, disabled model-network discovery, and safe in-memory stubs only. No personal resources, real model calls, or real mutation tools are used.

The default development/test lockfile selects **Pi/TUI 1.12.0**, while the public
peer compatibility range stays **>= 0.99.0, < 2.0.0**. After `npm ci`, use
`npm audit` to check the entire default tree, including host peers; omitting
peers alone does not establish that an installed Pi host is safe.

`npm run test:pi-versions` is a separate, **network/install-enabled** compatibility
matrix. Each disposable copy first installs and audits the checkout lockfile
(on Node 22, a temporary copy pinned to CodeMode **2.3.0**)
(blocking all moderate or higher findings), then uses the exact Pi/TUI pair for that
cell without saving overrides. By default it derives the upper Pi/TUI endpoint
from `package-lock.json` (**1.12.0**) and tests **0.99.0** and that locked pair
with CodeMode **2.3.0**. Set `PI_OPENCODE_TEST_VERSION` to any exact stable
Pi/TUI version in `>=0.99.0 <2.0.0`, and on Node 24 set
`PI_OPENCODE_CODEMODE_VERSION` to the exact npm `latest` version to verify that
endpoint. The harness does not audit-fix the legacy fixtures. See
[TESTING.md](TESTING.md) for reproduction commands and coverage limits.

## Project information

- [Changelog and release history](CHANGELOG.md)
- [Security policy and private reporting](SECURITY.md)
- [Bug reports and feature requests](https://github.com/hyein-cbio/pi-opencode-mode/issues)

Please include the extension, Pi, and Node versions in bug reports. Do not put
credentials, private tool results, or vulnerability details in public issues.
