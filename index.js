import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { createRequire, findPackageJSON } from "node:module";
import { Type } from "typebox";
import { PREFLIGHT_LIMITS, checkOpenCodeCompatibility } from "./route.js";
import { openCodeRenderers } from "./renderer.js";
import { createCallLog } from "./call-log.js";
import { baseline, CODEMODE_PACKAGE, CODEMODE_VERSIONS } from "./codemode-versions.js";

const TOOL_NAME = "codemode_o";
// Pi's built-in `codemode` stays registered. Guest programs cannot call either code tool.
const HIDDEN_FROM_GUEST = new Set(["codemode", TOOL_NAME]);
const LIMITS = { timeoutMs: 30_000, maxToolCalls: 64, maxOutputBytes: 65_536 };
const MAX_LISTED_TOOLS = 64;
const BASE = [
  "Confined OpenCode CodeMode v2, not Pi's QuickJS codemode. Prefer codemode_o for short, self-contained programs known to fit its supported syntax and limits.",
  "Write a JavaScript-like program. Use return, or a final expression. undefined becomes null.",
  `Only short supported programs (at most ${PREFLIGHT_LIMITS.maxSourceBytes} UTF-8 source bytes and ${PREFLIGHT_LIMITS.maxLines} lines) run here. Native bash and edit stay here: await tools.bash({ ... }) and await tools.edit({ ... }). Choose active native Pi codemode upfront for longer/uncertain syntax, work past this time or call budget, @options, text/image/exit, store/load, discovery globals such as api(), models, image workflows, or MCP tools (readiness is not coordinated here). Native-required programs are rejected BEFORE execution; invoke native codemode directly only if active, otherwise report that it is needed. Never automatically replay after an execution failure.`,
  "Call pi tools that are already callable as await tools.<name>({ ... }).",
  'Inspect unfamiliar tool arguments with synchronous search({ query: "tools.read", limit: 1 }). It returns items with path, description, and signature, plus remaining and next for pagination. This OpenCode global only lists already-callable tools, does not activate tools, and counts toward the tool-call limit.',
  "No import, process, require, eval, Function, or timers. Shell, filesystem, and network access go through already-callable tools, including bash and edit.",
  `Each run is fresh. Limits: ${LIMITS.timeoutMs}ms before interruption (host cleanup is awaited), ${LIMITS.maxToolCalls} tool calls, ${LIMITS.maxOutputBytes} final UTF-8 text bytes including logs and diagnostics.`,
  "Warnings and truncation are visible; truncated data is a preview, not complete JSON. Host cancellation requires cooperative tools.",
  "SourceSyntaxError means fix the JS source before running it; PreflightParserError means the preflight parser failed. Neither recommends replaying the same source in native codemode.",
].join(" ");

function isValidToolName(name) {
  return typeof name === "string" && name.length > 0 && !HIDDEN_FROM_GUEST.has(name) &&
    !name.split(".").includes("");
}

function message(error) {
  try {
    if (error instanceof Error && typeof error.message === "string") return error.message;
    return String(error);
  } catch {
    return "[unprintable error]";
  }
}

function textOf(result) {
  const parts = [];
  for (const block of result?.content ?? []) {
    if (block?.type === "text" && typeof block.text === "string") parts.push(block.text);
  }
  return parts.join("\n");
}

async function callPiTool(ctx, tool, input, signal, markError) {
  signal?.throwIfAborted();
  if (typeof ctx?.executeTool !== "function") {
    throw new Error("This pi context cannot call tools from codemode");
  }
  const name = tool.name;
  const outcome = await ctx.executeTool(name, input ?? {}, { signal });
  if (tool.outputSchema && outcome?.result?.structuredContent !== undefined) {
    if (outcome?.isError) markError?.(textOf(outcome.result) || `Tool failed: ${name}`);
    return outcome.result.structuredContent;
  }
  if (outcome?.isError) throw new Error(textOf(outcome.result) || `Tool failed: ${name}`);
  if (outcome?.result?.structuredContent !== undefined) return outcome.result.structuredContent;
  const blocks = outcome?.result?.content ?? [];
  if (blocks.some((block) => block?.type && block.type !== "text")) {
    throw new Error(`Non-text result from ${name} is not supported`);
  }
  return textOf(outcome?.result);
}

class UnsupportedCodeModeVersion extends Error {
  constructor(reason) {
    super(`Source was not executed. ${reason} Install a verified ${CODEMODE_PACKAGE} version (${CODEMODE_VERSIONS.join(", ")}). No automatic delegation or replay was attempted.`);
  }
}

// Load modules once, not a runtime: every execution still owns its tools,
// permissions context, signals and call log. Registration/preflight stay cheap.
async function loadBackend() {
  // Read the manifest owning the ESM entry we will import, not our dependency
  // declaration, lockfile, or the CJS resolution of the package name.
  const entry = import.meta.resolve(CODEMODE_PACKAGE);
  let manifest;
  try {
    const path = findPackageJSON(entry);
    if (path) manifest = JSON.parse(await readFile(path, "utf8"));
  } catch {
    // An absent, unreadable, or invalid manifest leaves the version unknown.
  }
  if (manifest?.name !== CODEMODE_PACKAGE || typeof manifest.version !== "string" || !manifest.version) {
    throw new UnsupportedCodeModeVersion(`Could not identify the installed ${CODEMODE_PACKAGE} version from its resolved entry.`);
  }
  // Use the installed release as-is, including its tool input conversion.
  // Only the two supported endpoints may execute, not intermediate releases,
  // future releases, prereleases, or build variants.
  if (!CODEMODE_VERSIONS.includes(manifest.version)) {
    throw new UnsupportedCodeModeVersion(`${CODEMODE_PACKAGE} ${JSON.stringify(manifest.version)} is outside the verified runtime endpoints.`);
  }
  const [{ CodeMode, Tool, toolError }, { Effect }] = await Promise.all([
    import(entry), import("effect"),
  ]);
  // 2.3.0 already parses JavaScript. 2.6.7 treats strings as TypeScript,
  // so compile with the same interpreter installation that will run the Script.
  let jsCompiler;
  if (manifest.version !== baseline) {
    const path = createRequire(entry).resolve("psychoscript/effect");
    const { Runtime } = await import(pathToFileURL(path).href);
    jsCompiler = Runtime.make({ typescript: false });
  }
  return { CodeMode, Tool, toolError, Effect, jsCompiler };
}

function waitForBackend(getBackend, signal) {
  signal?.throwIfAborted();
  const pending = getBackend();
  if (!signal) return pending;
  // Aborting one waiter must not cancel/poison the shared module import. Attach
  // both handlers even after abort so a late import rejection stays observed.
  return new Promise((resolve, reject) => {
    const abort = () => {
      signal.removeEventListener("abort", abort);
      reject(signal.reason);
    };
    signal.addEventListener("abort", abort, { once: true });
    pending.then((value) => {
      signal.removeEventListener("abort", abort);
      resolve(value);
    }, (error) => {
      signal.removeEventListener("abort", abort);
      reject(error);
    });
    if (signal.aborted) abort();
  });
}

function codeModeTools(ctx, signal, calls, { Tool, toolError, Effect }) {
  const tools = Object.create(null);
  for (const tool of ctx?.tools ?? []) {
    const name = tool?.name;
    if (!isValidToolName(name)) continue;
    tools[name] = Tool.make({
      description: typeof tool.description === "string" && tool.description ? tool.description : name,
      input: tool.parameters && typeof tool.parameters === "object" ? tool.parameters : { type: "object" },
      output: { description: "JSON value" },
      execute: (input) => {
        let pending;
        return Effect.ensuring(Effect.tryPromise({
          try: (interruption) => {
            const combined = signal ? AbortSignal.any([signal, interruption]) : interruption;
            pending = calls.run(name, input, combined, (markError) => callPiTool(ctx, tool, input, combined, markError));
            return pending;
          },
          catch: (error) => toolError(message(error)),
        }), Effect.promise(async () => {
          // tryPromise interrupts immediately. Drain host cleanup too, so Pi's
          // permission/result hooks and nested-call audit finish before the root.
          await pending?.catch(() => {});
        }));
      },
    });
  }
  return tools;
}

// Bound before encoding arbitrary diagnostics; never allocate a buffer for an
// unbounded host error. Cut only at UTF-8 boundaries (including astral text).
function prefix(text, maxBytes) {
  const source = typeof text === "string" ? text : message(text);
  if (maxBytes <= 0) return "";
  const bytes = Buffer.from(source.slice(0, maxBytes + 1), "utf8");
  let end = Math.min(bytes.length, maxBytes);
  if (end < bytes.length) {
    while (end > 0 && (bytes[end] & 0xc0) === 0x80) end--;
  }
  return bytes.subarray(0, end).toString("utf8");
}

function diagnostics(result) {
  const budget = 8192;
  let used = 0;
  let truncated = false;
  function bound(diagnostic) {
    const rawKind = typeof diagnostic?.kind === "string" ? diagnostic.kind : "ExecutionFailure";
    const rawMessage = typeof diagnostic?.message === "string" ? diagnostic.message : message(diagnostic?.message);
    const kind = prefix(rawKind, 64);
    const text = prefix(rawMessage, 1024);
    const suggestions = Array.isArray(diagnostic?.suggestions)
      ? diagnostic.suggestions.slice(0, 3).map((entry) => prefix(typeof entry === "string" ? entry : message(entry), 128))
      : undefined;
    truncated ||= kind !== rawKind || text !== rawMessage ||
      (Array.isArray(diagnostic?.suggestions) && (diagnostic.suggestions.length > 3 ||
        suggestions.some((entry, index) => entry !== diagnostic.suggestions[index])));
    return { kind, message: text, ...(diagnostic?.location ? { location: diagnostic.location } : {}), ...(suggestions ? { suggestions } : {}) };
  }
  const error = result.ok ? undefined : bound(result.error);
  used += error ? Buffer.byteLength(JSON.stringify(error)) : 0;
  const warnings = [];
  const original = result.warnings ?? [];
  for (const warning of original) {
    const kept = bound(warning);
    const size = Buffer.byteLength(JSON.stringify(kept)) + 1;
    if (used + size > budget - 256) break;
    used += size;
    warnings.push(kept);
  }
  truncated ||= warnings.length < original.length;
  if (truncated) warnings.push({ kind: "Truncated", message: "Diagnostic text or additional warnings truncated by the diagnostic limit." });
  return { error, warnings, truncated };
}

function renderResult(result) {
  const diagnostic = diagnostics(result);
  // Diagnostics precede data: full-size values/logs cannot hide warnings or errors.
  const notice = (entry, label = "") => `${label}${entry.kind}: ${entry.message}\n` +
    (entry.suggestions ?? []).map((suggestion) => `Suggestion: ${suggestion}\n`).join("");
  const notices = [
    ...(diagnostic.error ? [notice(diagnostic.error)] : []),
    ...diagnostic.warnings.map((warning) => notice(warning, "Warning ")),
  ].join("");
  // Upstream has already bounded value/log data. JSON escaping can expand that
  // bounded input (at most 6x); apply the final guard AFTER this encoding.
  const body = [...(result.logs ?? []), ...(result.ok ? [JSON.stringify(result.value) ?? "null"] : [])].join("\n");
  const truncated = result.truncated === true || diagnostic.truncated ||
    Buffer.byteLength(notices) + Buffer.byteLength(body) > LIMITS.maxOutputBytes;
  const header = notices + (truncated ? "[Output truncated; data below is a preview, not a complete JSON value.]\n" : "");
  const text = header + prefix(body, LIMITS.maxOutputBytes - Buffer.byteLength(header));
  return {
    content: [{ type: "text", text }],
    details: {
      ok: result.ok, toolCalls: result.toolCalls,
      ...(diagnostic.error ? { error: diagnostic.error } : {}),
      ...(diagnostic.warnings.length ? { warnings: diagnostic.warnings } : {}),
      ...(truncated ? { truncated: true } : {}),
    },
    ...(result.ok ? {} : { isError: true }),
  };
}

function preflightError(preflight) {
  const diagnostic = preflight.diagnostic;
  if (!diagnostic) {
    return {
      kind: "NativeCodemodeRequired",
      message: `Source was not executed (${preflight.reasons.join(", ")}). Use Pi's built-in codemode with this source if active; otherwise report that native codemode is needed. No automatic delegation or replay was attempted.`,
    };
  }
  const position = (label, location, offset) => location ?
    ` ${label}: line ${location.line}, column ${location.column} (0-based), UTF-16 offset ${offset}.` : "";
  const guidance = diagnostic.kind === "SourceSyntaxError" ?
    "Invalid JavaScript in script mode; fix the source before running it." :
    "The preflight parser failed internally; report this error before retrying.";
  return {
    kind: diagnostic.kind,
    message: `Source was not executed. ${guidance}` +
      position("Location", diagnostic.location, diagnostic.pos) +
      position("Detected at", diagnostic.detectedLocation, diagnostic.raisedAt) +
      (diagnostic.hint ? ` ${diagnostic.hint}` : "") +
      ` Acorn: ${diagnostic.message} No source rewriting, delegation or replay was attempted.`,
    ...(diagnostic.location ? { location: diagnostic.location } : {}),
  };
}

// Optional dependencies are for offline failure tests, never guest arguments.
export function createOpenCodeModeExtension({ parseSource, loadRuntime = loadBackend } = {}) {
  let backend;
  const getBackend = () => backend ??= Promise.resolve().then(loadRuntime);
  return function openCodeModeExtension(pi) {
    pi.registerTool({
      name: TOOL_NAME,
      label: "codemode_o (OpenCode)",
      description: BASE,
      promptSnippet: "Run confined OpenCode CodeMode that calls other pi tools",
      promptGuidelines: [
        "Choose from task context. Prefer codemode_o for short, self-contained programs within its syntax/limits, including tools.bash and tools.edit. Call codemode_o or native codemode directly (model-only).",
        "Use native codemode upfront for Pi globals/@options/models, images, MCP (readiness), or work past these limits. A bash or edit call alone stays here.",
        "Preflight validates, never routes. NativeCodemodeRequired means no source ran: use native if active, otherwise report it is needed. Never automatically replay execution failures; effects are not rolled back.",
        "For multiline shell/heredoc commands, use JS template literals (backticks), not raw newlines in quoted strings. Double backslashes in ordinary templates, not String.raw. Both evaluate ${...}; escape backtick delimiters. String.raw retains backslashes used to escape backticks/${...}; shell quotes do not protect JS strings.",
      ],
      parameters: Type.Object({
        code: Type.String({ description: "OpenCode CodeMode source." }),
      }),
      exposure: "model-only",
      defaultActive: true,
      ...openCodeRenderers,
      prepareLoadout(loadout) {
        const names = [];
        let omitted = 0;
        const getExposure = typeof loadout?.getExposure === "function" ? loadout.getExposure : undefined;
        for (const tool of loadout?.callable ?? []) {
          const name = tool?.name;
          if (!isValidToolName(name) || getExposure?.(name) === "deferred") continue;
          if (names.length < MAX_LISTED_TOOLS) names.push(name);
          else omitted++;
        }
        const listed = names.join(", ") || "(none)";
        const suffix = omitted > 0 ? ` (+${omitted} more; use search({ query: "" }))` : "";
        return { descriptions: { [TOOL_NAME]: `${BASE}\nCallable tools: ${listed}${suffix}` } };
      },
      async execute(_toolCallId, params, signal, onUpdate, ctx) {
        const startedAt = performance.now();
        const calls = createCallLog(onUpdate, LIMITS.maxToolCalls);
        const code = typeof params?.code === "string" ? params.code : "";
        const preflight = checkOpenCodeCompatibility(code, parseSource);
        // Legacy metadata only, not a dispatch decision. No native tool is executed here.
        const route = Object.freeze({
          decision: "selected", route: preflight.supported ? TOOL_NAME : "codemode",
          reasons: preflight.reasons, executesSource: false,
        });
        const finish = (result) => {
          calls.close();
          return {
            ...result,
            details: { ...result.details, calls: calls.snapshot(), preflight, route, durationMs: performance.now() - startedAt },
          };
        };
        if (!preflight.supported) {
          // Built-in codemode is model-only: do not bypass Pi's invocation boundary.
          return finish(renderResult({
            ok: false,
            error: preflightError(preflight),
            toolCalls: [],
          }));
        }
        calls.publish();
        try {
          const modules = await waitForBackend(getBackend, signal);
          signal?.throwIfAborted();
          const { CodeMode, Effect } = modules;
          let program = code;
          if (modules.jsCompiler) {
            const compiled = modules.jsCompiler.compile(code, { typescript: false });
            if (!compiled.ok) return finish(renderResult({ ...compiled, toolCalls: [] }));
            program = compiled.value;
          }
          const runtime = CodeMode.make({ tools: codeModeTools(ctx, signal, calls, modules), limits: LIMITS });
          const result = await Effect.runPromise(runtime.execute(program), signal ? { signal } : undefined);
          return finish(renderResult(result));
        } catch (error) {
          return finish(renderResult({
            ok: false,
            error: {
              kind: !signal?.aborted && error instanceof UnsupportedCodeModeVersion ? "UnsupportedCodeModeVersion" : "ExecutionFailure",
              message: signal?.aborted ? "Script interrupted" : message(error),
            },
            toolCalls: [],
          }));
        } finally {
          // Also dispose presentation timers if result formatting itself throws.
          calls.close();
        }
      },
    });
  };
}

export default createOpenCodeModeExtension();
