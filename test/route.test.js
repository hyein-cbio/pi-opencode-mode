import assert from "node:assert/strict";
import test from "node:test";
import { PREFLIGHT_LIMITS, ROUTE_LIMITS, ROUTE_TOOLS, checkOpenCodeCompatibility, selectCodemodeRoute } from "../route.js";
import { createOpenCodeModeExtension } from "../index.js";

const select = (code, requested = "auto") => {
  const result = selectCodemodeRoute({ code, requested });
  if (requested === "auto" || requested === "codemode_o") {
    const preflight = checkOpenCodeCompatibility(code);
    assert.equal(preflight.supported, result.route === "codemode_o");
    assert.deepEqual(preflight.reasons, result.reasons);
    assert.equal(preflight.executesSource, false);
    assert.equal("route" in preflight, false, "compatibility checking does not choose a tool");
  }
  return result;
};

test("compatibility preflight has no tool choice; historical advisory remains compatible", () => {
  assert.equal(PREFLIGHT_LIMITS, ROUTE_LIMITS);
  const accepted = checkOpenCodeCompatibility("return 42;");
  assert.deepEqual(accepted, { supported: true, reasons: ["short-opencode-subset"], executesSource: false });
  assert.ok(Object.isFrozen(accepted));
  assert.ok(Object.isFrozen(accepted.reasons));
  const rejected = checkOpenCodeCompatibility("text(42);");
  assert.deepEqual(rejected, { supported: false, reasons: ["native-name:text"], executesSource: false });
  assert.ok(Object.isFrozen(rejected));
  assert.ok(Object.isFrozen(rejected.reasons));
  // These preferences depend on task context, not static dispatch. No source runs.
  assert.equal(checkOpenCodeCompatibility("return await tools.mcp__safe__read({});").supported, true);
  assert.equal(checkOpenCodeCompatibility("let n = 0; for (let i = 0; i < 1000000; i++) n += i; return n;").supported, true);
  assert.deepEqual(ROUTE_TOOLS, ["codemode", "codemode_o"]);
  const result = select('const data = await tools.read({ path: "README.md" }); return data.length;');
  assert.deepEqual(result, {
    decision: "selected", route: "codemode_o", reasons: ["short-opencode-subset"], executesSource: false,
  });
  assert.ok(Object.isFrozen(result));
  assert.ok(Object.isFrozen(result.reasons));
  assert.equal(select('throw new Error("bad");').route, "codemode_o");
  assert.equal(select('return await Promise.all([tools.a({}), tools.b({})]);').route, "codemode_o");
});

test("explicit native requests stay native and invalid requests fail closed", () => {
  assert.equal(select("return 42", "codemode").route, "codemode");
  assert.equal(select("return 42", "codemode_o").route, "codemode_o");
  assert.equal(select("return 42", "unknown").route, "codemode");
  for (const input of [undefined, {}, { code: null }, { code: 42 }, { code: "" }, { code: " // comment" }]) {
    assert.equal(selectCodemodeRoute(input).route, "codemode");
  }
});

test("Pi-specific references and options select native before any work", () => {
  for (const code of [
    'store("key", 1);', 'return load("key");', 'text(42);', 'image("data:...");', 'exit();',
    'return ALL_TOOLS;', 'return await searchTools("read");', 'return await describeTool("read");',
    'return await describeNamespace("docs");', 'return models.getAvailableOfType("image");',
    'const f = text; f(1);', 'return ({text});', 'return obj[text];',
    '// @options: {"timeout_ms": 60000}\nreturn 1;',
    '// @options: not JSON\nreturn 1;',
    'const \\u0074ext = 1; return \\u0074ext;',
  ]) assert.equal(select(code).route, "codemode", code);
});

test("initialized lexical bindings shadow Pi names within their block", () => {
  for (const code of [
    'const text = "ok"; return {text};',
    'let text = ""; { text += "a"; } return text.length;',
    'function f() { const text = "abc"; return text.length; } return f();',
    'let text = "a"; { let text = "b"; text += "c"; } return text;',
    'let text = ""; { const {text} = obj; }',
    'const text = await tools.read({}), models = text.length; return {models};',
    'const {nested: [, {value: api = 1}], ...store} = obj; return [api, store];',
    'const [image, ...models] = xs; return {image, models};',
    'const models = []; const {[models.length]: text} = obj; return text;',
  ]) assert.equal(select(code).route, "codemode_o", code);
  for (const code of [
    'return text; let text = "";',
    'let text = ""; { text += "a"; let text = "b"; }',
    '{ let text = ""; } return text;',
    '{ const text = ""; } { return {text}; }',
    'function f() { let text = ""; } return text;',
    'let text = ""; return () => text;',
    'let text = ""; return text("x");',
    'let text = text;', 'let text;', 'var text = "";', 'const text = () => 1; text();',
    'let text = ""; try {} catch (text) {}',
    'let text = ""; { const {text = text} = obj; }',
    'let text = ""; for (let text of xs) {}',
    'const f = (text) => text;', 'for (let text = ""; false;) {} return text;',
    'const \\u0074ext = ""; return text;',
  ]) assert.deepEqual(checkOpenCodeCompatibility(code).reasons, ["native-name:text"], code);
});

test("only Pi names can be shadowed; patterns never hide free references", () => {
  for (const name of ["text", "image", "exit", "store", "load", "api", "ALL_TOOLS", "searchTools",
    "describeTool", "describeNamespace", "models"]) {
    assert.equal(select(`const [${name}] = xs; return {${name}};`).route, "codemode_o");
    assert.equal(select(`return {${name}};`).route, "codemode");
  }
  for (const name of ["globalThis", "eval", "Function", "require", "BigInt", "Proxy", "Reflect"]) {
    assert.equal(select(`const {${name}} = obj; return ${name};`).route, "codemode");
  }
  for (const code of [
    'const {models: alias} = obj; return models;',
    'const {[models]: api} = obj;', 'const {api = models} = obj;',
    'const [models] = models;', 'const [models = models] = xs;',
    'const models = []; { return models; const [models] = xs; }',
    'const models = []; { const [models] = models; }',
    '{ const [models] = xs; } return {models};',
    'const models = []; return () => models;',
    'const models = []; try {} catch ({models}) {}',
    '({models} = obj);', 'const models = []; models?.();',
  ]) assert.deepEqual(checkOpenCodeCompatibility(code).reasons, ["native-name:models"], code);
});

test("Pi's api discovery global is rejected like other native names", () => {
  for (const code of [
    'return await api("bash");', 'const discover = api; return discover("bash");',
    'return ({api});', 'return obj[api];', 'const api = () => 1; return api();',
    String.raw`return await \u0061pi("bash");`,
  ]) {
    assert.equal(select(code).route, "codemode", code);
    assert.deepEqual(checkOpenCodeCompatibility(code).reasons, ["native-name:api"], code);
  }
});

test("comments, strings and ordinary property names do not trigger native routing", () => {
  for (const code of [
    '// text(42); store("x", 1);\nreturn 1;',
    'return "models text image store load class /regex/";',
    'return `text store ${1 + 1}`;',
    'return {text: 1, models: 2, store: 3};',
    'return result.text;', 'return result["text"];', 'return tools.text({});',
    '// api("bash");\nreturn "api";', 'return ({api: 1}).api;', 'return result["api"];', 'return tools.api({});',
  ]) assert.equal(select(code).route, "codemode_o", code);
  assert.equal(select('return `value ${load("x")}`;').route, "codemode");
});

test("regular expression literals stay in OpenCode without reading pattern text as Pi globals", () => {
  for (const code of [
    'return /x/.test("x");',
    String.raw`return "ℹ tests 78".match(/ℹ (tests|pass|fail|skipped) [0-9]+/g);`,
    String.raw`return '{"exit_code":0}'.match(/"exit_code":\d+/g);`,
    'return /text|image|models|store|class|@options:/.test("text");',
    String.raw`return /a\/b/iu.test("A/b");`,
  ]) {
    assert.equal(select(code).route, "codemode_o", code);
    assert.equal(checkOpenCodeCompatibility(code).executesSource, false);
  }
  assert.deepEqual(checkOpenCodeCompatibility("return 1n;").reasons, ["unsupported-literal"]);
});

test("switch and CodeMode constructors stay in OpenCode", () => {
  for (const code of [
    'switch (1) { case 1: return "one"; default: return "other"; }',
    'return new Date(0).toISOString();',
    'return new RegExp("a", "i").test("A");',
    'return new Map([["k", 1]]).get("k");',
    'return new Set([1, 1]).size;',
    'return new URL("https://example.com/a").hostname;',
    'return new EvalError("e").name;',
    'return new URIError("u").message;',
  ]) {
    assert.equal(select(code).route, "codemode_o", code);
    assert.equal(checkOpenCodeCompatibility(code).supported, true, code);
  }
  for (const code of [
    'return new Promise(() => {});',
    'return new URLSearchParams();',
    'return new WeakMap();',
    'return new AggregateError([]);',
    'return new AbortController().signal.aborted;',
    'return new DOMException("x", "AbortError").name;',
  ]) assert.equal(checkOpenCodeCompatibility(code).reasons[0], "uncertain-constructor", code);
});

test("for-in stays rejected while deletion during iteration still diverges", () => {
  for (const code of [
    'const keys = []; for (const key in { a: 1 }) keys.push(key); return keys;',
    'const obj = Object.create({ p: 1 }); obj.a = 2; const keys = []; for (const key in obj) keys.push(key); return keys;',
    'const obj = { a: 1, b: 2, c: 3 }, keys = []; for (const key in obj) { keys.push(key); delete obj.b; } return keys;',
    'const proto = { p: 1, q: 2 }; const obj = Object.create(proto); const keys = []; for (const key in obj) { keys.push(key); delete proto.q; } return keys;',
  ]) {
    assert.equal(select(code).route, "codemode", code);
    assert.deepEqual(checkOpenCodeCompatibility(code).reasons, ["unsupported-syntax:ForInStatement"], code);
  }
});

test("unsupported or uncertain syntax selects native without speculative execution", () => {
  for (const code of [
    'return 1n;', 'class X {} return new X();',
    'return new Proxy({}, {});', 'return globalThis;', 'eval("return 1");',
    'return {get value() { return 1; }};', 'return function* () { yield 1; };',
    'import fs from "node:fs";', 'return import("node:fs");', 'return require("url");',
    'return typeof require;', 'const require = () => 1; return require();', 'return (',
  ]) assert.equal(select(code).route, "codemode", code);
});

test("source size, lines and AST depth have deterministic conservative limits", () => {
  assert.equal(select("return 1;".padEnd(ROUTE_LIMITS.maxSourceBytes)).route, "codemode_o");
  assert.equal(select("return 1;".padEnd(ROUTE_LIMITS.maxSourceBytes + 1)).route, "codemode");
  assert.equal(select('return "😀";'.padEnd(ROUTE_LIMITS.maxSourceBytes)).route, "codemode");
  assert.equal(select("\n".repeat(ROUTE_LIMITS.maxLines - 1) + "return 1;").route, "codemode_o");
  assert.equal(select("\n".repeat(ROUTE_LIMITS.maxLines) + "return 1;").route, "codemode");
  const nested = (depth) => "return " + "[".repeat(depth) + "0" + "]".repeat(depth);
  assert.equal(select(nested(ROUTE_LIMITS.maxDepth - 2)).route, "codemode_o");
  assert.equal(select(nested(ROUTE_LIMITS.maxDepth - 1)).route, "codemode");
  const array = (count) => `return [${Array(count).fill("0").join(",")}];`;
  assert.equal(select(array(ROUTE_LIMITS.maxNodes - 3)).route, "codemode_o");
  assert.equal(select(array(ROUTE_LIMITS.maxNodes - 2)).route, "codemode");
});

test("execution only rejects incompatible source before accessing tools; no delegation or replay", async () => {
  let tool;
  createOpenCodeModeExtension()({ registerTool(value) { tool = value; } });
  let touched = false;
  const ctx = {
    get tools() { touched = true; throw new Error("must not build runtime"); },
    executeTool() { touched = true; throw new Error("must not delegate"); },
  };
  for (const [source, name] of [['text("done");', "text"], ['return await api("bash");', "api"]]) {
    const code = 'await tools.write({}); ' + source;
    const result = await tool.execute("route", { code }, undefined, undefined, ctx);
    assert.equal(touched, false);
    assert.equal(result.isError, true);
    assert.equal(result.details.route.route, "codemode"); // Legacy metadata, not dispatch.
    assert.equal(result.details.preflight.supported, false);
    assert.deepEqual(result.details.preflight.reasons, [`native-name:${name}`]);
    assert.equal("route" in result.details.preflight, false);
    assert.equal(result.details.error.kind, "NativeCodemodeRequired");
    assert.deepEqual(result.details.toolCalls, []);
    assert.deepEqual(result.details.calls, []);
    assert.match(result.content[0].text, /not executed/i);
    assert.match(result.content[0].text, /codemode/);
  }
});

test("OpenCode results expose compatibility outcome; execution failures never replay", async () => {
  let tool;
  createOpenCodeModeExtension()({ registerTool(value) { tool = value; } });
  let calls = 0;
  const ctx = {
    tools: [{ name: "write", parameters: { type: "object" } }],
    async executeTool() { calls++; return { result: { content: [{ type: "text", text: "done" }] } }; },
  };
  const success = await tool.execute("ok", { code: "return 42;" }, undefined, undefined, ctx);
  assert.equal(success.details.route.route, "codemode_o");
  assert.equal(success.details.preflight.supported, true);
  const failure = await tool.execute("fail", { code: 'await tools.write({}); throw new Error("stop");' }, undefined, undefined, ctx);
  assert.equal(failure.isError, true);
  assert.equal(calls, 1);
  assert.equal(failure.details.route.route, "codemode_o");
  assert.equal(failure.details.preflight.supported, true);
});
