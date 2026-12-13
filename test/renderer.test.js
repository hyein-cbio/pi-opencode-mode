import assert from "node:assert/strict";
import test from "node:test";
import { stripVTControlCharacters } from "node:util";
import { setTimeout as delay } from "node:timers/promises";
import { createCodemodeExtension, initTheme } from "@earendil-works/pi-coding-agent";
import { Box, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { createOpenCodeModeExtension } from "../index.js";
import { createOpenCodeRenderers, formatDuration } from "../renderer.js";

// Built-in palette only, no watcher or personal settings/resources.
initTheme("dark", false);
const colors = [];
const theme = { fg(color, value) { colors.push(color); return value; }, bold(value) { return value; } };
function tool() {
  let definition;
  createOpenCodeModeExtension()({ registerTool(value) { definition = value; } });
  return definition;
}
function context(overrides = {}) {
  return { state: {}, executionStarted: false, expanded: false, isError: false, ...overrides };
}
function result(text, details = {}) {
  return { content: [{ type: "text", text }], details };
}
function lines(component, width = 80) {
  const rendered = component.render(width);
  for (const line of rendered) assert.ok(visibleWidth(line) <= width, `overflow at ${width}: ${visibleWidth(line)}`);
  return rendered.map((line) => stripVTControlCharacters(line).trimEnd());
}
function render(value, options = {}, ctx = context(), width = 80) {
  return lines(tool().renderResult(value, { expanded: false, isPartial: false, ...options }, theme, ctx), width).join("\n");
}

test("formatted source preview separates calls and expansion retains execution source", () => {
  const definition = tool();
  const code = 'const r = await Promise.allSettled([tools.read({path:"A"}),tools.read({path:"B"}),tools.bash({command:"not executed"})]); for(let i=0;i<r.length;i++){console.log(r[i]);}';
  const args = { code };
  const snapshot = structuredClone(args);
  const ctx = context();
  const collapsed = lines(definition.renderCall(args, theme, ctx), 160).join("\n");
  assert.match(collapsed, /^codemode_o \(OpenCode\)\nPreview; expand for original\n/);
  assert.match(collapsed, /\n  tools.read\(\{path:"A"\}\),\n  tools.read\(\{path:"B"\}\),\n  tools.bash/);
  assert.doesNotMatch(collapsed, /Original source \(/);
  const cached = ctx.state.sourcePreview;
  const expanded = lines(definition.renderCall(args, theme, { ...ctx, expanded: true }), 240).join("\n");
  assert.match(expanded, /Original source \(execution and error locations\)/);
  assert.ok(expanded.endsWith(code));
  assert.match(expanded, /^codemode_o \(OpenCode\)\nPreview; expand for original\n/);
  assert.equal(ctx.state.sourcePreview, cached, "layout is cached separately from theme styling");
  assert.deepEqual(args, snapshot, "formatting never changes execution or stored arguments");
  definition.renderCall({ code: "return 42;" }, theme, ctx);
  assert.equal(ctx.state.sourcePreview.code, "return 42;");
});

test("concise preview notice stays above the source when collapsed and expanded", () => {
  const definition = tool();
  const code = "return [" + Array.from({ length: 12 }, (_, i) => `tools.read({path:"file_${i}"})`).join(",") + "];";
  const ctx = context();
  const component = definition.renderCall({ code }, theme, ctx);
  const text = lines(component, 120).join("\n");
  assert.match(text, /^codemode_o \(OpenCode\)\nPreview; expand for original\nreturn \[\n  tools.read/);
  assert.match(text, /more lines,.*to expand\)$/);
  for (const width of [12, 24, 80]) lines(component, width);
  const expanded = lines(definition.renderCall({ code }, theme, { ...ctx, expanded: true, lastComponent: component }), 120).join("\n");
  assert.doesNotMatch(expanded, /more lines|to expand|Formatted preview|display only/);
  assert.match(expanded, /^codemode_o \(OpenCode\)\nPreview; expand for original\nreturn \[/);
  assert.ok(expanded.indexOf("Original source") > expanded.indexOf('tools.read({path:"file_11"})'));
});

test("invalid and incomplete source render unformatted without escaping repair", () => {
  const definition = tool();
  for (const code of ['return "\n";', 'await tools.read({']) {
    const args = { code };
    const ctx = context();
    const text = lines(definition.renderCall(args, theme, ctx)).join("\n");
    assert.doesNotMatch(text, /Preview; expand for original/);
    assert.equal(ctx.state.sourcePreview.formatted, code);
    assert.equal(args.code, code);
  }
});

test("call summaries render duplicate names as distinct status rows without changing output", () => {
  const value = result("42", { calls: [
    { name: "read", args: '{"path":"A"}', status: "ok", durationMs: 12 },
    { name: "read", args: '{"path":"B"}', status: "error", durationMs: 3, error: "denied\nreason" },
    { name: "bash", args: '{"command":"not executed"}', status: "cancelled", durationMs: 4 },
  ], durationMs: 20 });
  const snapshot = structuredClone(value);
  const collapsed = render(value);
  assert.match(collapsed, /✓ read \{"path":"A"\} 12ms\n✗ read \{"path":"B"\} 3ms\n⊘ bash/);
  assert.doesNotMatch(collapsed, /denied/);
  const expanded = render(value, { expanded: true });
  assert.match(expanded, /denied\n    reason/);
  assert.ok(expanded.endsWith("Took 0.0s"));
  assert.match(expanded, /\n42\n/);
  assert.deepEqual(value, snapshot);
});

test("call rows keep Pi's state-colored shell background through truncation and wrapping", () => {
  const definition = tool();
  assert.notEqual(definition.renderShell, "self", "Pi owns the shell, as with native codemode");
  const ansiTheme = {
    fg(color, value) {
      return color === "dim" ? `\x1b[90;2m${value}\x1b[22;39m` : `\x1b[37m${value}\x1b[39m`;
    },
  };
  const value = result("", { calls: Array.from({ length: 10 }, () => ({
    name: "read", args: JSON.stringify({ path: "─ЖΩ界е\u0483👩‍💻한long_path/".repeat(30) }),
    status: "ok", durationMs: 70,
  })) });
  const snapshot = structuredClone(value);
  let component;
  // Model Pi's outer Box with distinct pending/success/error backgrounds. No
  // terminal defaults, real terminal, private renderer imports or color sampling.
  for (const [isPartial, isError, bg] of [[true, false, 43], [false, false, 42], [false, true, 41]]) {
    for (const expanded of [false, true]) {
      component = definition.renderResult(value, { expanded, isPartial }, ansiTheme,
        context({ isError, lastComponent: component }));
      component.invalidate();
      for (const width of [5, 12, 24, 80]) {
        const shell = new Box(1, 0, (text) => `\x1b[${bg}m${text}\x1b[49m`);
        shell.addChild(component);
        const rendered = shell.render(width);
        for (const line of rendered) {
          assert.ok(visibleWidth(line) <= width);
          let background;
          for (const token of line.matchAll(/\x1b\[([\d;]*)m|([^\x1b]+)/gu)) {
            if (token[1] !== undefined) {
              for (const code of token[1].split(";").map(Number)) {
                if (code === 0 || code === 49) background = undefined;
                else if (code >= 40 && code <= 47) background = code;
              }
            } else {
              assert.equal(background, bg, `panel background lost at ${JSON.stringify(token[2])}`);
            }
          }
        }
        if (!expanded && width === 80) {
          const row = rendered.find((line) => stripVTControlCharacters(line).includes("70ms"));
          assert.ok(row, "truncated args leave room for the duration");
          assert.match(stripVTControlCharacters(row), /… 70ms/);
        }
      }
    }
  }
  assert.deepEqual(value, snapshot, "background fixes never change stored results");
});

test("Pi TUI measures mixed-width text and truncates whole graphemes", () => {
  const mixed = "─ЖΩ界е\u0483👩‍💻";
  assert.equal(visibleWidth(`\x1b[42m${mixed}\x1b[49m`), 8);
  assert.equal(stripVTControlCharacters(truncateToWidth(mixed, 6, "…")), "─ЖΩ界…");
  assert.equal(stripVTControlCharacters(truncateToWidth(mixed, 7, "…")), "─ЖΩ界е\u0483…");
});

test("collapsed calls show the last eight in bounded rows, expanded shows all retained previews", () => {
  const value = result("", { calls: Array.from({ length: 12 }, (_, i) => ({
    name: `host_${i}`, args: JSON.stringify({ path: "한😀".repeat(200) }), status: "ok", durationMs: 2,
  })) });
  const collapsed = render(value);
  assert.match(collapsed, /4 earlier calls/);
  assert.doesNotMatch(collapsed, /✓ host_0 /);
  assert.match(collapsed, /✓ host_4 /);
  assert.match(collapsed, /✓ host_11 /);
  assert.equal(collapsed.split("\n").length, 10);
  const expanded = render(value, { expanded: true });
  assert.match(expanded, /✓ host_0 /);
  assert.doesNotMatch(expanded, /earlier calls/);
  assert.ok(expanded.length > collapsed.length);
  for (const width of [5, 12, 24, 80]) {
    assert.ok(render(value, {}, context(), width).split("\n").length <= 10);
    render(value, { expanded: true }, context(), width);
  }
});

test("failure count stays visible for hidden failures without totals or success counts", async () => {
  const value = await tool().execute("hidden-failure", {
    code: 'await Promise.allSettled(Array.from({length:10},(_,i)=>tools.host({i}))); return "done";',
  }, undefined, undefined, {
    tools: [{ name: "host", parameters: { type: "object" } }],
    async executeTool(_name, args) {
      return { isError: args.i === 0, result: { content: [{ type: "text", text: args.i === 0 ? "denied" : "ok" }] } };
    },
  });
  assert.equal(value.details.ok, true, "handled host errors do not fail the script");
  assert.equal(value.content[0].text, '"done"');
  const snapshot = structuredClone(value);
  for (const expanded of [false, true]) {
    for (const isPartial of [false, true]) {
      const text = render(value, { expanded, isPartial });
      assert.match(text, /\n1 failed\n/);
      assert.doesNotMatch(text, /10 calls|succeeded|0 failed/);
      if (!expanded) {
        assert.match(text, /2 earlier calls/);
        assert.doesNotMatch(text, /denied|\{"i":0\}/);
      }
      for (const width of [5, 12, 24, 80]) render(value, { expanded, isPartial }, context(), width);
    }
  }
  assert.deepEqual(value, snapshot, "summary changes presentation only");
  assert.match(render(result("", { calls: [{ status: "error" }, { status: "error" }] })), /2 failed/);
  for (const calls of [[], [{ status: "ok" }], [{ status: "running" }], [{ status: "cancelled" }], [{ name: "legacy" }]]) {
    assert.doesNotMatch(render(result("", { calls })), /failed|succeeded|\d+ calls/);
  }
});

test("partial rows show running calls and elapsed time, legacy rows never infer success", () => {
  const value = result("stale output", { calls: [{ name: "read", args: '{"path":"A"}', status: "running" }] });
  const ctx = context({ state: { startedAt: Date.now() } });
  const text = render(value, { isPartial: true }, ctx);
  assert.match(text, /… read/);
  assert.match(text, /Elapsed/);
  assert.doesNotMatch(text, /stale output|Took/);
  assert.equal(render(result("legacy", { toolCalls: [{ name: "read" }] })), "\nlegacy");
  assert.match(render(result("", { calls: [{ name: "old", args: "{}" }] })), /\? old/);
  assert.match(render(result("", { calls: [null, { name: "old", status: "constructor" }] })), /\? old/);
});

test("formatted and call-list components repaint for resize, expansion and theme changes", () => {
  const definition = tool();
  const args = { code: 'const r=[tools.read({path:"한😀"}),tools.read({path:"B"})]; return r;' };
  const ctx = context();
  const source = definition.renderCall(args, theme, ctx);
  for (const width of [12, 24, 80]) lines(source, width);
  const newTheme = { ...theme, fg(_color, value) { return `[${value}]`; } };
  const next = definition.renderCall(args, newTheme, { ...ctx, expanded: true, lastComponent: source });
  assert.equal(next, source);
  next.invalidate();
  assert.match(lines(next, 80).join("\n"), /\[Original source/);
  const value = result("", { calls: [{ name: "read", args: "{}", status: "ok", durationMs: 1 }] });
  const rows = definition.renderResult(value, { expanded: false, isPartial: false }, theme, context());
  const updated = definition.renderResult(value, { expanded: true, isPartial: false }, newTheme, context({ lastComponent: rows }));
  updated.invalidate();
  assert.match(lines(updated).join("\n"), /\[✓\]/);
});

test("native-style duration is concise for short and long runs", () => {
  for (const [ms, expected] of [[0, "0.0s"], [42, "0.0s"], [1234, "1.2s"], [59000, "59.0s"], [60000, "1m 0s"], [3661000, "1h 1m 1s"]]) {
    assert.equal(formatDuration(ms), expected);
  }
});

test("call renderer shows source rather than escaped JSON arguments", () => {
  const definition = tool();
  const code = 'const value = 42;\nreturn value;';
  const text = lines(definition.renderCall({ code }, theme, context()), 80).join("\n");
  assert.equal(text, 'codemode_o (OpenCode)\nconst value = 42;\nreturn value;');
  assert.match(lines(definition.renderCall({}, theme, context())).join("\n"), /\[invalid arg\]/);
});

test("collapsed source and output cap visual lines, including long Unicode JSON", () => {
  const definition = tool();
  const code = '// ' + "한😀".repeat(200);
  const collapsedCode = lines(definition.renderCall({ code }, theme, context()), 24);
  assert.equal(collapsedCode.length, 12); // title + 10 visual lines + expand hint
  const value = result('"' + "한😀".repeat(200) + '"', { durationMs: 1234 });
  const snapshot = structuredClone(value);
  for (const width of [12, 24, 80]) {
    const collapsed = render(value, {}, context(), width);
    assert.match(collapsed, /\.\.\. \(/);
    assert.match(collapsed, /Took 1\.2s/);
    const expanded = render(value, { expanded: true }, context(), width);
    assert.ok(expanded.split("\n").length > collapsed.split("\n").length);
    assert.doesNotMatch(expanded, /more lines/);
  }
  assert.deepEqual(value, snapshot, "rendering never alters model-visible output");
});

test("ordinary and expanded output matches native codemode without optional timing", () => {
  let native;
  // Capture public factory registration only; never execute native QuickJS or touch settings.
  createCodemodeExtension()({ registerTool(value) { native = value; }, on() {} });
  // Older native renderers have neither a timer nor visual-line collapse.
  // Compare the shared output contract; separate tests verify our footer and
  // collapsed Unicode previews rather than imposing newer native UI on old Pi.
  for (const [expanded, text] of [[false, "42"], [true, "42"], [true, '"한😀"'.repeat(100)]]) {
    const options = { expanded, isPartial: false };
    const ctx = context({ expanded });
    const expected = lines(native.renderResult(result(text), options, theme, ctx), 40);
    const actual = lines(tool().renderResult(result(text), options, theme, ctx), 40);
    assert.deepEqual(actual, expected);
  }
});

test("result previews preserve indentation and trailing blank lines", () => {
  const value = result("  indented log\n\n");
  const snapshot = structuredClone(value);
  for (const expanded of [false, true]) {
    assert.equal(render(value, { expanded }), "\n  indented log\n\n");
  }
  assert.deepEqual(value, snapshot);
  assert.deepEqual(lines(tool().renderResult(result(""), { expanded: true, isPartial: false }, theme, context())), []);
});

test("source previews neutralize terminal and bidi controls before highlighting", () => {
  const unsafe = `left\x1b[2J\x1b]52;c;Y2xpcA==\x07\x9bright\r\b\t\u202eend\x1b[`;
  const controls = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]|\p{Bidi_Control}/u;
  const highlighted = [];
  const definition = createOpenCodeRenderers({
    formatSource: (code) => `formatted ${code}`,
    highlightSource(code) { highlighted.push(code); return [code]; },
  });
  const inspect = (component) => {
    const displayed = component.render(20_000).join("\n");
    assert.doesNotMatch(displayed, controls);
    assert.match(displayed, /\\x1b\[2J/);
    assert.match(displayed, /\\x1b\]52;c;Y2xpcA==\\x07/);
    assert.match(displayed, /\\x9b/);
    assert.match(displayed, /\\x0d\\x08\\x09/);
    assert.match(displayed, /\\u\{202e\}/);
    assert.match(displayed, /end\\x1b\[/);
  };

  const completeContext = context({ expanded: true });
  inspect(definition.renderCall({ code: unsafe }, theme, completeContext));
  assert.ok(highlighted.length >= 2, "formatted and original source both pass through the highlighter");
  for (const code of highlighted) assert.doesNotMatch(code, controls);
  assert.equal(completeContext.state.sourcePreview.code, unsafe, "cached execution source remains unchanged");

  inspect(definition.renderCall({ code: unsafe }, theme, context({ argsComplete: false })));
  inspect(definition.renderCall({ code: unsafe + "x".repeat(9000) }, theme, context({ expanded: true })));
});

test("result and call renderers retain only trusted terminal styling", () => {
  const unsafe = `left\x1b[31mred\x1b[0m\x1b]8;;https://example.invalid\x07link\x1b]8;;\x07\x9b2J\r\b\t\u202eright`;
  const ansiTheme = {
    fg(_color, value) { return `\x1b[32m${value}\x1b[39m`; },
    bold(value) { return `\x1b[1m${value}\x1b[22m`; },
  };
  const value = result(`first\n${unsafe}\nlast`, { calls: [{
    name: unsafe, args: unsafe, status: "error", error: `first\n${unsafe}\nlast`,
  }] });
  const snapshot = structuredClone(value);
  for (const expanded of [false, true]) {
    const rendered = tool().renderResult(value, { expanded, isPartial: false }, ansiTheme, context()).render(20_000);
    const raw = rendered.join("\n");
    assert.match(raw, /\x1b\[32m/, "theme SGR remains active");
    assert.doesNotMatch(raw, /\x1b\[31m|\x1b\]|\x9b/);
    // Text pads each visual line to the render width. Ignore only that ASCII
    // space padding, not indentation, line breaks or untrusted control bytes.
    const displayed = rendered.map((line) => stripVTControlCharacters(line).replace(/ +$/u, "")).join("\n");
    assert.match(displayed, /first\nleft\\x1b\[31mred\\x1b\[0m/);
    assert.match(displayed, /\\x1b\]8;;https:\/\/example\.invalid\\x07link/);
    assert.match(displayed, /\\x9b2J\\x0d\\x08\\x09\\u\{202e\}right/);
  }
  assert.deepEqual(value, snapshot, "terminal neutralization changes presentation only");
});

test("warnings and incomplete-output notice stay visible when data is collapsed", () => {
  colors.length = 0;
  const value = result("data\n".repeat(100), { durationMs: 500, truncated: true, warnings: [{ kind: "Truncated", message: "clipped" }] });
  const text = render(value);
  assert.match(text, /1 warning/);
  assert.match(text, /Output truncated; incomplete preview/);
  assert.match(text, /Took 0\.5s/);
  assert.ok(colors.includes("warning"));
  assert.doesNotMatch(text, /Full output:/, "no nonexistent output file is advertised");
});

test("errors, legacy results, partial results and restored timings render safely", () => {
  colors.length = 0;
  assert.match(render(result("ExecutionFailure: denied", { ok: false, durationMs: 100 })), /denied/);
  assert.ok(colors.includes("error"));
  assert.equal(render(result("legacy")), "\nlegacy");
  assert.equal(render(result("no timing", { durationMs: NaN })), "\nno timing");
  assert.equal(render(result("", { durationMs: 0 })), "\nTook 0.0s");
  assert.match(render(result("ok", { durationMs: 1000 }), {}, context({ durationMs: 2300 })), /Took 2\.3s/);
  const ctx = context({ executionStarted: true });
  tool().renderCall({ code: "return 1" }, theme, ctx);
  const startedAt = ctx.state.startedAt;
  tool().renderCall({ code: "return 1" }, theme, ctx);
  assert.equal(ctx.state.startedAt, startedAt, "repaints do not reset start time");
  const partial = render(result("stale output", { durationMs: 1000 }), { isPartial: true }, ctx);
  assert.match(partial, /Elapsed/);
  assert.doesNotMatch(partial, /Took|stale output/);
  assert.match(render(result("done", { durationMs: 1000 }), {}, context()), /Took 1\.0s/, "restored rows need no live clock");
});

test("component reuse, resize and invalidation do not retain stale output or theme", () => {
  const definition = tool();
  const old = definition.renderResult(result("old"), { expanded: false, isPartial: false }, theme, context());
  const otherTheme = { ...theme, fg(_color, value) { return `[${value}]`; } };
  const next = definition.renderResult(result("new"), { expanded: true, isPartial: false }, otherTheme, context({ lastComponent: old }));
  assert.equal(next, old);
  next.invalidate();
  const text = lines(next, 20).join("\n");
  assert.match(text, /\[new\]/);
  assert.doesNotMatch(text, /old/);
});

test("all execution exit paths record finite duration without changing content", async () => {
  const definition = tool();
  const aborted = new AbortController();
  aborted.abort();
  for (const [code, signal] of [["return 42"], ['throw new Error("bad")'], ['text("native")'], ["return 42", aborted.signal]]) {
    const value = await definition.execute("timing", { code }, signal, undefined, { tools: [] });
    assert.ok(Number.isFinite(value.details.durationMs));
    assert.ok(value.details.durationMs >= 0);
    assert.match(render(value), /Took /);
    if (!signal && code === "return 42") assert.equal(value.content[0].text, "42");
  }
  const value = await definition.execute("wait", { code: 'return await tools.wait({});' }, undefined, undefined, {
    tools: [{ name: "wait" }],
    async executeTool() { await delay(25); return { result: { content: [{ type: "text", text: "done" }] } }; },
  });
  assert.ok(value.details.durationMs >= 20);
  assert.equal(value.content[0].text, '"done"');
});

test("result renderer tolerates malformed content arrays and non-string text blocks", () => {
  assert.equal(render({ content: [null, undefined, { type: "text", text: 42 }, { type: "text", text: "ok" }], details: {} }), "\nok");
  assert.equal(render({ content: null, details: {} }), "");
  assert.equal(render({ content: "not-an-array", details: {} }), "");
});
