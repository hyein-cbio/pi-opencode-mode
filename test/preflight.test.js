import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { CodeMode, Tool } from "@opencode/codemode";
import { Effect } from "effect";
import { baseline, CODEMODE_VERSIONS } from "../codemode-versions.js";
import { checkOpenCodeCompatibility } from "../route.js";
import { createOpenCodeModeExtension } from "../index.js";
import { command, escapedSource, rawNewlineSource } from "./fixtures/preflight-source.js";
import { currentSerializationProfile, installedCodeModeVersion } from "./fixtures/tool-input-serialization.js";

function registeredTool(options) {
  let tool;
  createOpenCodeModeExtension(options)({ registerTool(value) { tool = value; } });
  return tool;
}
const forbiddenContext = {
  get tools() { assert.fail("must reject before constructing runtime"); },
  executeTool() { assert.fail("no host calls or native delegation"); },
};

test("Promise.all destructuring can return local Pi names without hiding global reads", async () => {
  const tool = registeredTool();
  const code =
    'const [exts, settings, models, ultraHits] = await Promise.all([1, 2, 3, 4]); ' +
    'const {text, nested: [image]} = {text: "ok", nested: [5]}; ' +
    'return {exts, settings, models, ultraHits, text, image};';
  const result = await tool.execute("locals", { code }, undefined, undefined, { tools: [] });
  assert.equal(result.details.ok, true, result.content[0].text);
  assert.deepEqual(JSON.parse(result.content[0].text), {
    exts: 1, settings: 2, models: 3, ultraHits: 4, text: "ok", image: 5,
  });
  const blocked = await tool.execute("free", {
    code: 'await tools.write({}); const [models] = models.getAvailableOfType("image");',
  }, undefined, undefined, forbiddenContext);
  assert.deepEqual(blocked.details.preflight.reasons, ["native-name:models"]);
});

// Only run the literal fixtures below in Node. Each side gets fresh data and a
// separate trace. Exact trace equality also detects repeated or skipped calls.
function destructuringHost(input) {
  const calls = [];
  const tools = {};
  for (const [name, value] of Object.entries({ read: input, key: "picked", fallback: 7 })) {
    tools[name] = async () => {
      calls.push(name);
      await Promise.resolve();
      return structuredClone(value);
    };
  }
  return {
    calls, tools,
    context: {
      tools: Object.keys(tools).map(name => ({ name, parameters: { type: "object" } })),
      async executeTool(name) {
        return { result: { content: [], structuredContent: await tools[name]() } };
      },
    },
  };
}

const computedPattern = `
  const {[await tools.key({})]: api = await tools.fallback({}), ...store} = await tools.read({});
  return {api, store};
`;
const AsyncFunction = (async () => {}).constructor;
for (const [label, code, input, expected, order] of [
  ["missing key", computedPattern, { other: 9 }, { api: 7, store: { other: 9 } }, ["read", "key", "fallback"]],
  ["null suppresses fallback", computedPattern, { picked: null, other: 9 },
    { api: null, store: { other: 9 } }, ["read", "key"]],
  ["block shadowing and array rest", `
    const api = "outer";
    let inner = null;
    {
      let [, api = await tools.fallback({}), ...store] = await tools.read({});
      api += 1;
      inner = {api, store};
    }
    return {api, inner};
  `, [99, 0, 2, 3], { api: "outer", inner: { api: 1, store: [2, 3] } }, ["read"]],
]) {
  test(`destructuring matches Node: ${label}`, async () => {
    const oracle = destructuringHost(input);
    const value = await new AsyncFunction("tools", code)(oracle.tools);
    assert.deepEqual(value, expected);
    assert.deepEqual(oracle.calls, order);

    const host = destructuringHost(input);
    const result = await registeredTool().execute("pattern", { code }, undefined, undefined, host.context);
    assert.equal(result.details.preflight.supported, true, result.content[0].text);
    assert.equal(result.details.ok, true, result.content[0].text);
    assert.deepEqual(host.calls, oracle.calls);
    assert.deepEqual(JSON.parse(result.content[0].text), value);
  });
}

for (const [label, pattern] of [
  ["computed key in TDZ", "{[api]: api}"],
  ["default in TDZ", "{picked: api = api}"],
]) {
  test(`destructuring rejects ${label} before any effects`, async () => {
    const code = `const api = "outer"; { const ${pattern} = await tools.read({}); return api; }`;
    const oracle = destructuringHost({});
    await assert.rejects(new AsyncFunction("tools", code)(oracle.tools), ReferenceError);
    assert.deepEqual(oracle.calls, ["read"]);

    const result = await registeredTool().execute("tdz", { code }, undefined, undefined, forbiddenContext);
    assert.equal(result.details.error.kind, "NativeCodemodeRequired");
    assert.deepEqual(result.details.preflight.reasons, ["native-name:api"]);
  });
}

test("string-length-1000 executes with local text, but an out-of-scope reference blocks all effects", async () => {
  const code = 'let text = ""; for (let i=0;i<1000;i++) text += "a"; return text.length';
  const tool = registeredTool();
  const result = await tool.execute("length", { code }, undefined, undefined, { tools: [] });
  assert.equal(result.details.ok, true, result.content[0].text);
  assert.equal(result.content[0].text, "1000");
  const blocked = await tool.execute("scope", {
    code: 'await tools.write({}); { let text = ""; } text("done");',
  }, undefined, undefined, forbiddenContext);
  assert.deepEqual(blocked.details.preflight.reasons, ["native-name:text"]);
});

test("class methods stay outside the bridge allowlist even when the runtime supports them", async () => {
  const code = 'class Counter { value() { return 42; } } return new Counter().value();';
  if (installedCodeModeVersion() !== baseline) {
    const direct = await Effect.runPromise(CodeMode.make({ tools: {} }).execute(code));
    assert.equal(direct.value, 42);
  }
  for (const source of [code, 'class Counter { value() { return 42; } }']) {
    const result = await registeredTool().execute("class", { code: source }, undefined, undefined, forbiddenContext);
    assert.equal(result.details.error.kind, "NativeCodemodeRequired");
    assert.match(result.details.preflight.reasons[0], /^(uncertain-constructor|unsupported-syntax:ClassDeclaration)$/u);
  }
});

test("regex log extraction executes the formerly rejected program with stub host tools", async () => {
  const code = String.raw`const log = await tools.read({path:"test-log.txt"});
return {summary: log.match(/ℹ (tests|pass|fail|skipped) [0-9]+/g), exits: log.match(/"exit_code":\d+/g), diff: await tools.bash({command:"git diff --check && git status --short",timeout:15})};`;
  const params = { code };
  const calls = [];
  const diff = { output: " M renderer.js\n", truncated: false, exit_code: 0 };
  const result = await registeredTool().execute("regex-log", params, undefined, undefined, {
    tools: ["read", "bash"].map((name) => ({ name, parameters: { type: "object" } })),
    async executeTool(name, args) {
      calls.push({ name, args });
      return { result: name === "read"
        ? { content: [{ type: "text", text: 'ℹ tests 78\nℹ pass 78\nℹ fail 0\nℹ skipped 0\n{"exit_code":0}' }] }
        : { content: [], structuredContent: diff } };
    },
  });
  assert.equal(result.isError, undefined);
  assert.equal(result.details.ok, true);
  assert.equal(result.details.preflight.supported, true);
  assert.equal(params.code, code, "no rewriting or native replay");
  assert.deepEqual(JSON.parse(result.content[0].text), {
    summary: ["ℹ tests 78", "ℹ pass 78", "ℹ fail 0", "ℹ skipped 0"],
    exits: ['"exit_code":0'], diff,
  });
  assert.deepEqual(calls, [
    { name: "read", args: { path: "test-log.txt" } },
    { name: "bash", args: { command: "git diff --check && git status --short", timeout: 15 } },
  ]);
  assert.deepEqual(result.details.calls.map((call) => call.status), ["ok", "ok"]);
});

test("switch and admitted constructors execute in the installed OpenCode runtime", async () => {
  const code = `let n = 0;
switch (1) { case 1: n += 1; case 2: n += 10; break; default: n += 100; }
return {
  n,
  date: new Date(0).toISOString(),
  matched: new RegExp("a", "i").test("A"),
  value: new Map([["k", 7]]).get("k"),
  size: new Set([1, 1, 2]).size,
  host: new URL("https://example.com/a").hostname,
  evalName: new EvalError("e").name,
  uriMessage: new URIError("u").message,
};`;
  const result = await registeredTool().execute("supported-syntax", { code }, undefined, undefined, { tools: [] });
  assert.equal(result.details.preflight.supported, true);
  assert.equal(result.details.ok, true, result.content?.[0]?.text);
  assert.deepEqual(JSON.parse(result.content[0].text), {
    n: 11,
    date: "1970-01-01T00:00:00.000Z",
    matched: true,
    value: 7,
    size: 2,
    host: "example.com",
    evalName: "EvalError",
    uriMessage: "u",
  });
});

test("switch lexical bindings stay visible to search", async () => {
  const code = `switch (1) {
    case 1:
      const found = search({ query: "", limit: 1 });
      return found.items.map((item) => item.path);
    default:
      return [];
  }`;
  const result = await registeredTool().execute("switch-search", { code }, undefined, undefined, {
    tools: [{ name: "read", description: "Read", parameters: { type: "object" } }],
  });
  assert.equal(result.details.preflight.supported, true);
  assert.equal(result.details.ok, true, result.content?.[0]?.text);
  assert.deepEqual(JSON.parse(result.content[0].text), ["tools.read"]);
});

test("new AbortController and DOMException constructors stay rejected before host effects", async () => {
  for (const code of [
    'return new AbortController().signal.aborted;',
    'return new DOMException("x", "AbortError").name;',
  ]) {
    const result = await registeredTool().execute("abort-ctor", {
      code: 'await tools.write({}); ' + code,
    }, undefined, undefined, forbiddenContext);
    assert.deepEqual(result.details.preflight.reasons, ["uncertain-constructor"], code);
    assert.equal(result.details.error.kind, "NativeCodemodeRequired");
    assert.deepEqual(result.details.calls, []);
  }
});

test("AbortSignal timeout stays endpoint-specific and interruptible", { timeout: 5_000 }, async () => {
  const installed = installedCodeModeVersion();
  if (installed === baseline) {
    assert.equal(await installedCodeModeValue('return typeof AbortSignal;'), "undefined");
    return;
  }
  assert.equal(await installedCodeModeValue('return typeof AbortSignal;'), "function");
  const runtime = CodeMode.make({ limits: { timeoutMs: 250, maxToolCalls: 2, maxOutputBytes: 1_024 } });
  const result = await Effect.runPromise(runtime.execute(
    'const s = AbortSignal.timeout(5000); while (!s.aborted) {} return true;',
  ));
  assert.equal(result.ok, false);
  assert.equal(result.error?.kind, "TimeoutExceeded");
});

test("String.raw templates preserve shell data and evaluate substitutions without source rewriting", async () => {
  const cases = [
    ['return String.raw`\\bfoo\\s+bar\\b`;', String.raw`\bfoo\s+bar\b`],
    ['return String.raw`python3 - <<\'PY\'\nprint("\\n")\nPY`;', "python3 - <<'PY'\nprint(\"\\n\")\nPY"],
    ['const path="/tmp/demo"; return String.raw`grep "\\bword\\b" ${path}`;', 'grep "\\bword\\b" /tmp/demo'],
    ['return String.raw`한😀 \\u{INVALID}`;', '한😀 \\u{INVALID}'],
    ['return String.raw`\\${literal} \\`quoted\\``;', '\\${literal} \\`quoted\\`'],
    ['return String.raw`models text @options: ${1 + 2}`;', 'models text @options: 3'],
  ];
  for (const [code, expected] of cases) {
    const params = { code };
    const result = await registeredTool().execute("raw", params, undefined, undefined, { tools: [] });
    assert.equal(result.details.preflight.supported, true, code);
    assert.equal(result.details.ok, true, result.content[0].text);
    assert.equal(JSON.parse(result.content[0].text), expected, code);
    assert.equal(params.code, code);
  }
  const calls = [];
  const code = 'return await tools.bash({command:String.raw`echo "\\bword\\b" ${await tools.value({})}`});';
  const result = await registeredTool().execute("raw-host", { code }, undefined, undefined, {
    tools: ["bash", "value"].map((name) => ({ name, parameters: { type: "object" } })),
    async executeTool(name, args) {
      calls.push({ name, args });
      return { result: { content: [{ type: "text", text: name === "value" ? "demo" : "stub only" }] } };
    },
  });
  assert.equal(result.details.ok, true, result.content[0].text);
  assert.deepEqual(calls, [{ name: "value", args: {} }, { name: "bash", args: { command: 'echo "\\bword\\b" demo' } }]);
});

test("raw template admission stays narrow and substitutions retain preflight guards", async () => {
  for (const [source, reason] of [
    ['return custom`value`;', 'unsupported-syntax:TaggedTemplateExpression'],
    ['const raw=String.raw; return raw`value`;', 'unsupported-syntax:TaggedTemplateExpression'],
    ['return String["raw"]`value`;', 'unsupported-syntax:TaggedTemplateExpression'],
    ['return other.raw`value`;', 'unsupported-syntax:TaggedTemplateExpression'],
    ['return String.raw`${load("x")}`;', 'native-name:load'],
    ['return String.raw`${1n}`;', 'unsupported-literal'],
    ['return String.raw`${class X {}}`;', 'unsupported-syntax:ClassExpression'],
  ]) {
    const result = await registeredTool().execute("raw-reject", { code: 'await tools.write({}); ' + source }, undefined, undefined, forbiddenContext);
    assert.deepEqual(result.details.preflight.reasons, [reason], source);
    assert.equal(result.details.error.kind, "NativeCodemodeRequired");
    assert.deepEqual(result.details.calls, []);
  }
});

async function installedCodeModeValue(code) {
  const runtime = CodeMode.make({ limits: { timeoutMs: 5_000, maxToolCalls: 4, maxOutputBytes: 4_096 } });
  const result = await Effect.runPromise(runtime.execute(code));
  assert.equal(result.ok, true, JSON.stringify(result.error ?? result));
  return result.value;
}

function hostKeys(enumerate) {
  const keys = [];
  enumerate(keys);
  return keys;
}

test("for-in is rejected before earlier host calls or runtime construction", async () => {
  const sources = [
    'const keys = []; for (const key in { a: 1 }) keys.push(key); return keys;',
    'const obj = Object.create({ p: 1 }); obj.a = 2; const keys = []; for (const key in obj) keys.push(key); return keys;',
    'const obj = { a: 1, b: 2, c: 3 }, keys = []; for (const key in obj) { keys.push(key); delete obj.b; } return keys;',
    'const proto = { p: 1, q: 2 }; const obj = Object.create(proto); const keys = []; for (const key in obj) { keys.push(key); delete proto.q; } return keys;',
  ];
  for (const source of sources) {
    const params = { code: 'await tools.write({}); ' + source };
    const original = params.code;
    const result = await registeredTool().execute("for-in", params, undefined, undefined, forbiddenContext);
    assert.equal(result.isError, true);
    assert.equal(result.details.error.kind, "NativeCodemodeRequired");
    assert.deepEqual(result.details.preflight.reasons, ["unsupported-syntax:ForInStatement"]);
    assert.deepEqual(result.details.toolCalls, []);
    assert.deepEqual(result.details.calls, []);
    assert.equal(params.code, original, "no rewriting, host effects, or native delegation");
  }

  // The rejection stays because the installed interpreter snapshots keys. Inherited
  // enumeration currently matches the host; deletion during iteration does not.
  const observed = {
    own: await installedCodeModeValue(sources[0]),
    inherited: await installedCodeModeValue(sources[1]),
    deleted: await installedCodeModeValue(sources[2]),
    deletedPrototype: await installedCodeModeValue(sources[3]),
  };
  const host = {
    own: hostKeys((keys) => { for (const key in { a: 1 }) keys.push(key); }),
    inherited: hostKeys((keys) => {
      const obj = Object.create({ p: 1 });
      obj.a = 2;
      for (const key in obj) keys.push(key);
    }),
    deleted: hostKeys((keys) => {
      const obj = { a: 1, b: 2, c: 3 };
      for (const key in obj) { keys.push(key); delete obj.b; }
    }),
    deletedPrototype: hostKeys((keys) => {
      const proto = { p: 1, q: 2 };
      const obj = Object.create(proto);
      for (const key in obj) { keys.push(key); delete proto.q; }
    }),
  };
  assert.deepEqual(observed.own, ["a"]);
  assert.deepEqual(observed.inherited, ["a", "p"]);
  assert.deepEqual(observed.inherited, host.inherited);
  assert.deepEqual(observed.own, host.own);
  assert.deepEqual(observed.deleted, ["a", "b", "c"]);
  assert.deepEqual(host.deleted, ["a", "c"]);
  assert.deepEqual(observed.deletedPrototype, ["p", "q"]);
  assert.deepEqual(host.deletedPrototype, ["p"]);
});

test("require and dynamic import stay rejected before host effects", async () => {
  const sources = [
    'return require("url");',
    'return require("crypto");',
    'return typeof require;',
    'const require = () => 1; return require("url");',
    'await tools.write({}); return require("url");',
    'await tools.write({}); return import("url");',
    'return import("node:crypto");',
  ];
  for (const source of sources) {
    const params = { code: source };
    const result = await registeredTool().execute("modules", params, undefined, undefined, forbiddenContext);
    assert.equal(result.isError, true, source);
    assert.equal(result.details.preflight.supported, false, source);
    assert.equal(result.details.error.kind, "NativeCodemodeRequired", source);
    assert.match(result.details.preflight.reasons[0], /^(native-name:require|unsupported-syntax:ImportExpression)$/u, source);
    assert.deepEqual(result.details.toolCalls, [], source);
    assert.deepEqual(result.details.calls, [], source);
    assert.equal(params.code, source);
  }
  // Property names are data. The identifier require is what 2.3.0 still binds.
  const property = await registeredTool().execute("require-property", {
    code: "return ({ require: 1 }).require;",
  }, undefined, undefined, { tools: [] });
  assert.equal(property.details.ok, true, property.content?.[0]?.text);
  assert.equal(JSON.parse(property.content[0].text), 1);

  assert.equal(await installedCodeModeValue('return typeof require;'), "function");
  assert.deepEqual(await installedCodeModeValue('const m = require("url"); return Object.keys(m);'), ["URL", "URLSearchParams"]);
  assert.deepEqual(await installedCodeModeValue('const m = require("util"); return Object.keys(m);'), ["TextEncoder", "TextDecoder"]);
  assert.equal(await installedCodeModeValue('return typeof require("crypto");'), "object");
  assert.equal(await installedCodeModeValue('return typeof import("url");'), "object");
});

function nest(depth) {
  let value = "leaf";
  for (let i = 0; i < depth; i++) value = { v: value };
  return value;
}

function nestingDepth(value) {
  let depth = 0;
  while (value && typeof value === "object" && Object.hasOwn(value, "v")) {
    depth += 1;
    value = value.v;
  }
  assert.equal(value, "leaf");
  return depth;
}

test("host result nesting follows the installed runtime depth cap and is not forwarded as Pi arguments", async () => {
  const codemodeEntry = import.meta.resolve("@opencode/codemode");
  const installed = JSON.parse(readFileSync(new URL("../package.json", codemodeEntry), "utf8")).version;
  assert.ok(CODEMODE_VERSIONS.includes(installed), installed);
  const run = async (depth) => {
    const calls = [];
    const code = `return await tools.nest({ depth: ${depth} });`;
    const result = await registeredTool().execute("depth", { code }, undefined, undefined, {
      tools: [{ name: "nest", parameters: { type: "object", properties: { depth: { type: "number" } } } }],
      async executeTool(name, args) {
        calls.push({ name, args: structuredClone(args) });
        return { result: { structuredContent: nest(args.depth) } };
      },
    });
    assert.equal(result.details.preflight.supported, true, result.content?.[0]?.text);
    assert.equal(code, `return await tools.nest({ depth: ${depth} });`);
    assert.deepEqual(calls, [{ name: "nest", args: { depth } }], "CodeMode tool context stays out of the Pi call");
    return result;
  };

  // Both endpoints accept the historical 32-level host value. 2.4.4 rejected 33.
  const atCap = await run(32);
  assert.equal(atCap.details.ok, true, atCap.content?.[0]?.text);
  assert.equal(nestingDepth(JSON.parse(atCap.content[0].text)), 32);

  if (installed === baseline) {
    const over = await run(33);
    assert.equal(over.isError, true);
    assert.equal(over.details.ok, false);
    assert.equal(over.details.error.kind, "ExecutionFailure");
    assert.match(over.content[0].text, /maximum depth of 32/);
    assert.equal(over.details.calls.length, 1, "the host ran; the cap applies to the returned value");
    return;
  }

  // The verified endpoint sets psychoscript's maximum (256) inside CodeMode.make.
  const raised = await run(40);
  assert.equal(raised.details.ok, true, raised.content?.[0]?.text);
  assert.equal(nestingDepth(JSON.parse(raised.content[0].text)), 40);
  const ceiling = await run(257);
  assert.equal(ceiling.isError, true);
  assert.equal(ceiling.details.ok, false);
  assert.equal(ceiling.details.error.kind, "ExecutionFailure");
  assert.match(ceiling.content[0].text, /maximum value depth of 256/);
  assert.equal(ceiling.details.calls.length, 1);
});

test("host calls receive an idempotency key without changing input or call accounting", async () => {
  const require = createRequire(import.meta.url);
  const codemodeEntry = import.meta.resolve("@opencode/codemode");
  const effectFromExtension = require.resolve("effect");
  const effectFromCodeMode = createRequire(fileURLToPath(codemodeEntry)).resolve("effect");
  assert.equal(effectFromCodeMode, effectFromExtension);
  const installed = JSON.parse(readFileSync(new URL("../package.json", codemodeEntry), "utf8"));
  const pins = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).dependencies;
  const selected = process.env.PI_OPENCODE_CODEMODE_VERSION;
  if (selected !== undefined) assert.equal(installed.version, selected);
  assert.ok(currentSerializationProfile(installed.version));
  // All supported runtimes share the extension’s exact Effect and Acorn pins.
  assert.equal(installed.dependencies.effect, pins.effect);
  assert.equal(installed.dependencies.acorn, pins.acorn);

  const seen = [];
  const host = Tool.make({
    description: "host",
    input: { type: "object" },
    output: { description: "JSON value" },
    execute: (input, context) => {
      seen.push({ input, key: context?.key });
      return Effect.succeed({ n: input.n });
    },
  });
  assert.equal(host._tag, "CodeModeTool");
  assert.equal(host.mode, undefined);
  assert.equal("_tag" in host.execute, false, "a plain execute function is not idempotent or durable");
  const runtime = CodeMode.make({
    tools: { host },
    limits: { timeoutMs: 5_000, maxToolCalls: 4, maxOutputBytes: 4_096 },
  });
  // Test the API used by the bridge, not the full runtime shape: the verified
  // latest endpoint also exposes experimental sessions that this extension does not use.
  const bridge = readFileSync(new URL("../index.js", import.meta.url), "utf8");
  assert.match(bridge, /runtime\.execute\(/);
  assert.doesNotMatch(bridge, /\.(?:program|resume|suspend)\s*\(|runtime\.experimental/);
  assert.doesNotMatch(bridge, /Tool\.(?:idempotent|durable)/);
  assert.doesNotMatch(bridge, /\bengine\s*:/);
  const result = await Effect.runPromise(runtime.execute(
    "const a = await tools.host({ n: 1 }); const b = await tools.host({ n: 2 }); return [a, b];",
  ));
  assert.equal(result.ok, true, JSON.stringify(result.error));
  assert.deepEqual(result.value, [{ n: 1 }, { n: 2 }]);
  assert.deepEqual(result.toolCalls, [{ name: "host" }, { name: "host" }]);
  assert.deepEqual(seen.map((call) => call.input), [{ n: 1 }, { n: 2 }]);
  assert.equal(seen.length, 2);
  const runIds = seen.map((call) => {
    assert.match(call.key, /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}:\d+$/iu);
    return call.key.slice(0, call.key.lastIndexOf(":"));
  });
  assert.equal(runIds[0], runIds[1], "one run shares a run id");
  assert.deepEqual(seen.map((call) => call.key.slice(call.key.lastIndexOf(":") + 1)), ["0", "1"]);

  const limited = await Effect.runPromise(CodeMode.make({
    tools: {
      host: Tool.make({
        description: "host",
        input: { type: "object" },
        output: { description: "JSON value" },
        execute: (input) => Effect.succeed(input.n),
      }),
    },
    limits: { timeoutMs: 5_000, maxToolCalls: 1, maxOutputBytes: 4_096 },
  }).execute("await tools.host({ n: 1 }); return await tools.host({ n: 2 });"));
  assert.equal(limited.ok, false);
  assert.equal(limited.error.kind, "ToolCallLimitExceeded");
  assert.match(limited.error.message, /tool-call limit of 1/);
  assert.deepEqual(limited.toolCalls, [{ name: "host" }]);

  const hostCalls = [];
  const extension = await registeredTool().execute("key", {
    code: 'return await tools.host({ id: "order_42" });',
  }, undefined, undefined, {
    tools: [{
      name: "host",
      parameters: { type: "object" },
      async run(args) {
        hostCalls.push(args);
        return { isError: false, result: { content: [{ type: "text", text: "" }], structuredContent: args } };
      },
    }],
    async executeTool(name, args) {
      const tool = this.tools.find((entry) => entry.name === name);
      return tool.run(args);
    },
  });
  assert.equal(extension.details.ok, true, extension.content?.[0]?.text);
  assert.deepEqual(hostCalls, [{ id: "order_42" }]);
  assert.deepEqual(extension.details.toolCalls, [{ name: "host" }]);
  assert.equal(extension.details.calls.length, 1);
  assert.deepEqual(Object.keys(extension.details.calls[0]).sort(), ["args", "durationMs", "name", "status"]);
  assert.equal(extension.details.calls[0].name, "host");
  assert.equal(extension.details.calls[0].status, "ok");
  assert.equal(extension.details.calls[0].args, '{"id":"order_42"}');
});

test("regex literal methods and flags execute in the installed OpenCode runtime", async () => {
  for (const [code, expected] of [
    ['return /x/.test("x");', true],
    [String.raw`return "A/b a/B".match(/a\/b/gi);`, ["A/b", "a/B"]],
    [String.raw`return /^한.$/u.test("한😀");`, true],
    [String.raw`return /^b$/m.test("a\nb");`, true],
    [String.raw`return /a.b/s.test("a\nb");`, true],
    ['const re = /a/y; return [re.test("aa"), re.lastIndex, re.test("aa"), re.lastIndex];', [true, 1, true, 2]],
    ['return /a/d.exec("ba").indices[0];', [1, 2]],
    ['return /[a&&a]/v.test("a");', true],
    ['return /text|models|@options:/.test("models");', true],
  ]) {
    const result = await registeredTool().execute("regex", { code }, undefined, undefined, { tools: [] });
    assert.equal(result.details.ok, true, code);
    assert.deepEqual(JSON.parse(result.content[0].text), expected, code);
  }
});

test("malformed regex literals fail as source syntax errors before any host call", async () => {
  for (const literal of ["/[/", "/x/gg", "/x/z", "/x/uv", "/unterminated"]) {
    const code = `await tools.write({}); return ${literal};`;
    const preflight = checkOpenCodeCompatibility(code);
    assert.deepEqual(preflight.reasons, ["invalid-script-syntax"]);
    assert.equal(preflight.diagnostic.kind, "SourceSyntaxError");
    const result = await registeredTool().execute("bad-regex", { code }, undefined, undefined, forbiddenContext);
    assert.equal(result.isError, true);
    assert.equal(result.details.error.kind, "SourceSyntaxError");
    assert.deepEqual(result.details.calls, []);
    assert.doesNotMatch(result.content[0].text, /NativeCodemodeRequired/);
  }
});

test("raw newlines in quoted strings retain Acorn positions and escape guidance", () => {
  for (const quote of ['"', "'"]) {
    for (const newline of ["\n", "\r", "\r\n"]) {
      const code = `return ${quote}${newline}${quote};`;
      const result = checkOpenCodeCompatibility(code);
      assert.equal(result.supported, false);
      assert.deepEqual(result.reasons, ["invalid-script-syntax"]);
      assert.equal(result.executesSource, false);
      const diagnostic = result.diagnostic;
      assert.equal(diagnostic.kind, "SourceSyntaxError");
      assert.equal(diagnostic.message, "Unterminated string constant (1:7)");
      assert.equal(diagnostic.parser, "acorn");
      assert.equal(diagnostic.sourceType, "script");
      assert.equal(diagnostic.pos, 7);
      assert.equal(diagnostic.raisedAt, 8);
      assert.deepEqual(diagnostic.location, { line: 1, column: 7 });
      assert.deepEqual(diagnostic.detectedLocation, { line: 1, column: 8 });
      assert.ok(diagnostic.hint.includes("\\n"));
      assert.ok(diagnostic.hint.includes("\\\\n"));
      assert.equal("stack" in diagnostic, false);
      assert.ok(Object.isFrozen(diagnostic));
      assert.ok(Object.isFrozen(diagnostic.location));
      assert.ok(Object.isFrozen(diagnostic.detectedLocation));
    }
  }
  for (const code of ['return "\\n";', "return '\\n';", 'return `\n`;', 'return "\\\n";']) {
    assert.equal(checkOpenCodeCompatibility(code).supported, true, code);
  }
});

test("heredoc fixture differs only in newline escaping, not tool syntax or Korean", () => {
  assert.equal(checkOpenCodeCompatibility(escapedSource).supported, true);
  const failed = checkOpenCodeCompatibility(rawNewlineSource);
  assert.equal(failed.diagnostic.pos, rawNewlineSource.indexOf('"'));
  assert.equal(failed.diagnostic.raisedAt, rawNewlineSource.indexOf("\n"));
  assert.equal(failed.diagnostic.kind, "SourceSyntaxError");
  assert.equal(rawNewlineSource.replaceAll("\n", "\\n"), escapedSource);
  assert.equal(Buffer.byteLength(escapedSource) - Buffer.byteLength(rawNewlineSource), command.split("\n").length - 1);
});

test("syntax diagnostics use UTF-16 offsets and preserve CRLF line positions", () => {
  const code = '// 한😀\r\nreturn "\n";';
  const diagnostic = checkOpenCodeCompatibility(code).diagnostic;
  assert.equal(diagnostic.pos, code.indexOf('"'));
  assert.equal(diagnostic.raisedAt, code.indexOf('"') + 1);
  assert.deepEqual(diagnostic.location, { line: 2, column: 7 });
  assert.deepEqual(diagnostic.detectedLocation, { line: 2, column: 8 });
  assert.ok(Buffer.byteLength(code.slice(0, diagnostic.pos)) > diagnostic.pos);
});

test("invalid source is never rewritten, executed partially, or sent to native", async () => {
  const tool = registeredTool();
  for (const code of [rawNewlineSource, 'await tools.write({}); return "\n";', "return (", 'import fs from "node:fs";']) {
    const params = { code };
    const result = await tool.execute("syntax", params, undefined, undefined, forbiddenContext);
    assert.equal(params.code, code);
    assert.equal(result.isError, true);
    assert.equal(result.details.error.kind, "SourceSyntaxError");
    assert.deepEqual(result.details.toolCalls, []);
    assert.equal(result.details.preflight.executesSource, false);
    assert.deepEqual(result.details.error.location, result.details.preflight.diagnostic.location);
    assert.match(result.content[0].text, /^SourceSyntaxError: Source was not executed/);
    assert.match(result.content[0].text, /script mode; fix the source/);
    assert.match(result.content[0].text, /Acorn:/);
    assert.doesNotMatch(result.content[0].text, /NativeCodemodeRequired|Use Pi's built-in codemode/);
    if (code.includes('"\n')) {
      assert.match(result.content[0].text, /Detected at: line/);
      assert.match(result.content[0].text, /UTF-16 offset/);
      assert.match(result.content[0].text, /Escape newlines/);
    }
  }
});

test("escaped heredoc and progress combination runs only safe in-memory stubs", async () => {
  const tool = registeredTool();
  const calls = [];
  const params = { code: escapedSource };
  const result = await tool.execute("escaped", params, undefined, undefined, {
    tools: ["bash", "update_progress"].map((name) => ({ name, parameters: { type: "object" } })),
    async executeTool(name, args) {
      calls.push({ name, args });
      return { result: { content: [{ type: "text", text: "stub only" }] } };
    },
  });
  assert.equal(result.details.ok, true);
  assert.equal(params.code, escapedSource);
  assert.deepEqual(calls, [
    { name: "bash", args: { command, timeout: 10 } },
    { name: "update_progress", args: { steps: [{ text: "인계 자료 확인", status: "completed" }] } },
  ]);
  assert.deepEqual(JSON.parse(result.content[0].text), [
    { status: "fulfilled", value: "stub only" }, { status: "fulfilled", value: "stub only" },
  ]);
});

test("parser exceptions are distinct from syntax and compatibility failures, with bounded diagnostics", async () => {
  for (const error of [new Error("😀".repeat(10000)), new RangeError("parser stack exhausted"), new SyntaxError("parser implementation error"), "parser unavailable", null]) {
    const parseSource = () => { throw error; };
    const preflight = checkOpenCodeCompatibility("return 1;", parseSource);
    assert.equal(preflight.diagnostic.kind, "PreflightParserError");
    assert.deepEqual(preflight.reasons, ["internal-parser-error"]);
    assert.ok(Buffer.byteLength(preflight.diagnostic.message) < 600);
    assert.equal("stack" in preflight.diagnostic, false);
    assert.equal("location" in preflight.diagnostic, false);
    const result = await registeredTool({ parseSource }).execute("parser-failure", { code: "return 1;" }, undefined, undefined, forbiddenContext);
    assert.equal(result.details.error.kind, "PreflightParserError");
    assert.deepEqual(result.details.toolCalls, []);
    assert.match(result.content[0].text, /parser failed internally/);
    assert.doesNotMatch(result.content[0].text, /Use Pi's built-in codemode/);
    assert.ok(Buffer.byteLength(result.content[0].text) < 1024);
    assert.ok(Buffer.byteLength(JSON.stringify(result.details.preflight)) < 2048);
    assert.ok(Buffer.byteLength(JSON.stringify(result.details.error)) < 2048);
    if (error instanceof Error) assert.ok(result.content[0].text.includes(error.message.slice(0, 20)));
  }
  const unsupported = checkOpenCodeCompatibility("class X {}");
  assert.deepEqual(unsupported.reasons, ["unsupported-syntax:ClassDeclaration"]);
  assert.equal("diagnostic" in unsupported, false);
  for (const source of ['return "', "return ("]) {
    const diagnostic = checkOpenCodeCompatibility(source).diagnostic;
    assert.equal(diagnostic.kind, "SourceSyntaxError");
    assert.equal("hint" in diagnostic, false, "only a detected raw newline gets escaping advice");
  }
});

test("long syntax errors are clipped and invalid parser offsets are not retained", () => {
  const name = "한".repeat(1000);
  const diagnostic = checkOpenCodeCompatibility(`let ${name}; let ${name};`).diagnostic;
  assert.equal(diagnostic.kind, "SourceSyntaxError");
  assert.match(diagnostic.message, /parser message truncated/);
  assert.ok(Buffer.byteLength(diagnostic.message) < 600);
  const error = Object.assign(new SyntaxError("injected"), { pos: -1, raisedAt: Infinity, loc: { line: "x".repeat(10000) } });
  const failure = checkOpenCodeCompatibility("return 1;", () => { throw error; });
  assert.equal(failure.diagnostic.kind, "PreflightParserError");
  assert.equal("pos" in failure.diagnostic, false);
  assert.equal("raisedAt" in failure.diagnostic, false);
  assert.equal("location" in failure.diagnostic, false);
  assert.equal("detectedLocation" in failure.diagnostic, false);
});

for (const [expression, expected] of [
  ["a < b > (min)", true],
  ["(a < b) > (min)", true],
  ["a < b > (min + 2)", false],
  ["(a < b > (min)) === (b < a > (min))", false],
  ["a < b > (min) ? 7 : 8", 7],
  ["a < b > (min) && b > a", true],
]) {
  test(`JavaScript comparisons preserve grouping: ${expression}`, async () => {
    const code = `const a = 1, b = 2, min = 0; return ${expression};`;
    const result = await registeredTool().execute("js", { code }, undefined, undefined, { tools: [] });
    assert.equal(result.details.preflight.supported, true);
    assert.equal(result.details.ok, true, result.content[0].text);
    assert.equal(result.content[0].text, JSON.stringify(expected));
  });
}

test("JavaScript comparisons reach the host once, without replay after failure", async () => {
  const inputs = [];
  const ctx = {
    tools: [{ name: "host", parameters: { type: "object" } }],
    async executeTool(name, args) {
      inputs.push([name, args.match]);
      return { result: { content: [{ type: "text", text: "ok" }] } };
    },
  };
  const tool = registeredTool();
  const code = "const a = 1, b = 2, min = 0; await tools.host({match: a < b > (min)}); return null.x;";
  const result = await tool.execute("once", { code }, undefined, undefined, ctx);
  assert.equal(result.details.preflight.supported, true);
  assert.equal(result.details.ok, false);
  assert.deepEqual(inputs, [["host", true]]);
});

test("TypeScript annotations and readonly class fields stay outside Pi preflight", async () => {
  for (const [source, kind] of [
    ["const n: number = 1;", "SourceSyntaxError"],
    ["class Config { readonly\nenabled = true }", "NativeCodemodeRequired"],
  ]) {
    const code = "await tools.host({}); " + source;
    const result = await registeredTool().execute("blocked", { code }, undefined, undefined, forbiddenContext);
    assert.equal(result.details.preflight.supported, false);
    assert.equal(result.details.error.kind, kind);
    assert.deepEqual(result.details.toolCalls, []);
  }
});

test("JS compilation failure stops before host discovery or fallback execution", async () => {
  const code = "await tools.host({});";
  const attempts = [];
  const tool = registeredTool({
    loadRuntime: async () => ({
      jsCompiler: {
        compile(source, options) {
          attempts.push([source, options]);
          return { ok: false, error: { kind: "UnsupportedSyntax", message: "fixture rejection" } };
        },
      },
      CodeMode: { make() { assert.fail("must not fall back to string execution"); } },
    }),
  });
  const result = await tool.execute("compile", { code }, undefined, undefined, forbiddenContext);
  assert.deepEqual(attempts, [[code, { typescript: false }]]);
  assert.equal(result.details.preflight.supported, true);
  assert.equal(result.details.error.kind, "UnsupportedSyntax");
  assert.deepEqual(result.details.calls, []);
  assert.deepEqual(result.details.toolCalls, []);
});

test("a comparison with a host function must not invoke it", async () => {
  let calls = 0;
  const ctx = {
    tools: [{ name: "host", parameters: { type: "object" } }],
    async executeTool() {
      calls++;
      return { result: { content: [{ type: "text", text: "ok" }] } };
    },
  };
  const code = "const b = 2; return await (tools.host < b > ({}));";
  const result = await registeredTool().execute("compare", { code }, undefined, undefined, ctx);
  assert.equal(result.details.preflight.supported, true);
  assert.equal(calls, 0);
  assert.deepEqual(result.details.toolCalls, []);
});
