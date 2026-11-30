import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createOpenCodeModeExtension } from "../index.js";
import { commonInputCases, customToJSONCases, currentSerializationProfile } from "./fixtures/tool-input-serialization.js";
import { CODEMODE_VERSIONS, baseline, verifiedLatest } from "../codemode-versions.js";

const serializationProfile = currentSerializationProfile();

function registeredTool() {
  const tools = [];
  createOpenCodeModeExtension()({
    registerTool(tool) { tools.push(tool); },
  });
  assert.equal(tools.length, 1);
  return tools[0];
}

function ctxWith(tools) {
  return {
    tools,
    async executeTool(name, args) {
      const tool = tools.find((entry) => entry.name === name);
      if (!tool) return { isError: true, result: { content: [{ type: "text", text: `unknown ${name}` }] } };
      return tool.run(args);
    },
  };
}

test("package is one OpenCode-backed pi extension", () => {
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  const lock = JSON.parse(readFileSync(new URL("../package-lock.json", import.meta.url), "utf8"));
  const changelog = readFileSync(new URL("../CHANGELOG.md", import.meta.url), "utf8");
  assert.equal(lock.name, pkg.name);
  assert.equal(lock.version, pkg.version);
  assert.equal(lock.packages[""].version, pkg.version);
  assert.deepEqual(lock.packages[""].dependencies, pkg.dependencies);
  const lockedPi = lock.packages["node_modules/@earendil-works/pi-coding-agent"].version;
  const piMatch = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/u.exec(lockedPi);
  assert.ok(piMatch, `default test host must be an exact stable version: ${lockedPi}`);
  const [piMajor, piMinor] = piMatch.slice(1).map(Number);
  assert.ok(piMajor === 1 || (piMajor === 0 && piMinor >= 99), `default test host must stay inside >=0.99.0 <2.0.0: ${lockedPi}`);
  assert.notEqual(lockedPi, "0.99.0", "default test host stays current independently of the minimum compatibility endpoint");
  for (const name of ["pi-coding-agent", "pi-tui"]) {
    assert.equal(lock.packages[`node_modules/@earendil-works/${name}`].version, lockedPi, "default test host uses matching Pi/TUI versions");
    assert.equal(pkg.peerDependencies[`@earendil-works/${name}`], ">=0.99.0 <2.0.0", "default lockfile refresh must not narrow public compatibility");
  }
  assert.ok(changelog.includes(`## ${pkg.version} —`), "document the package version");
  assert.deepEqual(pkg.pi.extensions, ["./index.js"]);
  assert.deepEqual(Object.keys(pkg.dependencies).sort(), ["@opencode/codemode", "acorn", "effect"]);
  assert.equal(CODEMODE_VERSIONS.length, 2);
  assert.equal(baseline, "2.3.0");
  assert.match(verifiedLatest, /^\d+\.\d+\.\d+$/u);
  assert.notEqual(verifiedLatest, baseline);
  assert.equal(pkg.bin["pi-opencode-mode-install"], "./install.js");
  assert.equal(lock.packages["node_modules/@opencode/codemode"].version, baseline, "the development baseline still covers the oldest supported runtime");
  assert.equal(pkg.dependencies.effect, "4.1.0");
  assert.equal(pkg.dependencies.acorn, "8.15.0");
});

test("registration supplies conditional preference without routing or prompt hooks", () => {
  // This stub deliberately provides no lifecycle or activation APIs.
  const tool = registeredTool();
  const source = readFileSync(new URL("../index.js", import.meta.url), "utf8");
  assert.doesNotMatch(source, /\bselectCodemodeRoute\b/, "execution must not use the legacy selector");
  const guidelines = tool.promptGuidelines.join("\n");
  assert.ok(guidelines.length <= 900, "keep model guidance concise");
  assert.match(guidelines, /Choose from task context/);
  assert.match(guidelines, /Prefer codemode_o for short, self-contained programs within its syntax\/limits, including tools\.bash and tools\.edit/);
  assert.match(guidelines, /Call codemode_o or native codemode directly \(model-only\)/);
  assert.match(guidelines, /Use native codemode upfront/);
  assert.match(guidelines, /Pi globals\/@options\/models, images, MCP \(readiness\), or work past these limits/);
  assert.match(guidelines, /A bash or edit call alone stays here/);
  assert.match(guidelines, /Preflight validates, never routes/);
  assert.match(guidelines, /NativeCodemodeRequired means no source ran/);
  assert.match(guidelines, /use native if active, otherwise report it is needed/);
  assert.match(guidelines, /Never automatically replay execution failures; effects are not rolled back/);
  assert.ok(guidelines.includes("For multiline shell/heredoc commands, use JS template literals (backticks), not raw newlines in quoted strings"));
  assert.match(guidelines, /Double backslashes in ordinary templates, not String.raw/);
  assert.match(guidelines, /shell quotes do not protect JS strings/);
  assert.ok(guidelines.includes("Both evaluate ${...}; escape backtick delimiters"));
  assert.ok(guidelines.includes("String.raw retains backslashes used to escape backticks/${...}"));
  assert.equal(tool.exposure, "model-only");
  assert.equal(tool.defaultActive, true);
  assert.ok(tool.promptSnippet && !tool.promptSnippet.includes("\n"));
  for (const description of [tool.description, tool.prepareLoadout({ callable: [] }).descriptions.codemode_o]) {
    assert.match(description, /Prefer codemode_o for short, self-contained programs/);
    assert.match(description, /await tools\.bash\(\{ \.\.\. \}\) and await tools\.edit\(\{ \.\.\. \}\)/);
    assert.match(description, /including bash and edit/);
    assert.match(description, /native codemode directly only if active/);
    assert.match(description, /Never automatically replay after an execution failure/);
  }
});

test("native bash and edit calls run as ordinary host tools", async () => {
  const calls = [];
  const result = await registeredTool().execute("bash-edit", {
    code: 'const listed = await tools.bash({ command: "git status --short" }); await tools.edit({ path: "README.md", edits: [{ oldText: "a", newText: "b" }] }); return listed;',
  }, undefined, undefined, {
    tools: ["bash", "edit"].map((name) => ({ name, parameters: { type: "object" } })),
    async executeTool(name, args) {
      calls.push({ name, args });
      return { result: { content: [{ type: "text", text: name === "bash" ? " M README.md\n" : "edited" }] } };
    },
  });
  assert.equal(result.isError, undefined);
  assert.equal(result.details.ok, true);
  assert.equal(result.details.preflight.supported, true);
  assert.equal(JSON.parse(result.content[0].text), " M README.md\n");
  assert.deepEqual(calls, [
    { name: "bash", args: { command: "git status --short" } },
    { name: "edit", args: { path: "README.md", edits: [{ oldText: "a", newText: "b" }] } },
  ]);
});

test("runs a fresh confined program and calls one pi tool", async () => {
  const tool = registeredTool();
  assert.equal(tool.name, "codemode_o");
  assert.equal(tool.exposure, "model-only");

  const plain = await tool.execute("c1", { code: "return 40 + 2" }, undefined, undefined, ctxWith([]));
  assert.equal(plain.isError, undefined);
  assert.equal(plain.content[0].text, "42");

  const calls = [];
  const host = ctxWith([{
    name: "codemode",
    description: "native pi codemode",
    async run() { throw new Error("routed to native codemode"); },
  }, {
    name: "codemode_o",
    description: "must not be exposed",
    async run() { throw new Error("recursive"); },
  }, {
    name: "orders",
    description: "lookup",
    parameters: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
    async run(args) {
      calls.push(args);
      return { isError: false, result: { content: [{ type: "text", text: "" }], structuredContent: { id: args.id, total: 17 } } };
    },
  }]);
  const order = await tool.execute("c2", {
    code: "const order = await tools.orders({ id: \"order_42\" }); return order.total;",
  }, undefined, undefined, host);
  assert.equal(order.content[0].text, "17");
  assert.deepEqual(calls, [{ id: "order_42" }]);
  assert.deepEqual(order.details.toolCalls, [{ name: "orders" }]);

  const leaked = await tool.execute("c3", { code: "return leaked" }, undefined, undefined, ctxWith([]));
  assert.equal(leaked.isError, true);
  assert.match(leaked.content[0].text, /Unknown identifier 'leaked'/);

  const imported = await tool.execute("c4", { code: "import fs from \"node:fs\"" }, undefined, undefined, ctxWith([]));
  assert.equal(imported.isError, true);
  assert.match(imported.content[0].text, /^SourceSyntaxError:/);
  assert.equal(imported.details.route.route, "codemode");

  const nested = await tool.execute("c5", {
    code: "return tools.codemode({ code: \"return 1\" })",
  }, undefined, undefined, host);
  assert.equal(nested.isError, true);
  assert.match(nested.content[0].text, /UnknownTool/);
});

test("the Pi bridge forwards the installed runtime’s top-level and nested input conversion", async () => {
  const calls = [];
  const ctx = {
    tools: [{ name: "read", parameters: { type: "object" } }],
    async executeTool(name, args) {
      calls.push({ name, args });
      return { result: { content: [{ type: "text", text: "mocked" }] } };
    },
  };
  const tool = registeredTool();
  const cases = [
    ...customToJSONCases.map(({ name, code, rawOnly, ...expectations }) => ({
      name, code, rawOnly, ...expectations[serializationProfile],
    })),
    ...commonInputCases,
  ];
  for (const { name, code, args, error, rawOnly, value = "mocked" } of cases) {
    const result = await tool.execute(name, { code }, undefined, undefined, ctx);
    assert.equal(result.details.preflight.supported, !rawOnly, name);
    if (rawOnly) {
      assert.equal(result.details.error.kind, "NativeCodemodeRequired", name);
      assert.ok(result.details.preflight.reasons.includes("unsupported-syntax:ThisExpression"), name);
      assert.deepEqual(calls.splice(0), [], name);
    } else if (error) {
      assert.equal(result.isError, true, name);
      assert.equal(result.details.error.kind, error.kind, name);
      assert.match(result.details.error.message, error.message, name);
      assert.deepEqual(calls.splice(0), [], name);
      assert.deepEqual(result.details.calls, [], name);
      assert.deepEqual(result.details.toolCalls, [], name);
    } else {
      assert.equal(result.details.ok, true, result.content[0].text);
      assert.equal(JSON.parse(result.content[0].text), value, name);
      assert.deepEqual(calls.splice(0), [{ name: "read", args }], name);
      assert.deepEqual(result.details.toolCalls, [{ name: "read" }], name);
      assert.equal(result.details.calls.length, 1, name);
    }
  }
});

test("outputSchema tools resolve to structuredContent on isError while recording call failure", async () => {
  const tool = registeredTool();
  const structured = { output: "err\n", truncated: false, exit_code: 1, wall_time_seconds: 0.1 };
  const bashResult = await tool.execute("bash-nonzero", {
    code: 'return await tools.bash({ command: "exit 1" });',
  }, undefined, undefined, {
    tools: [{ name: "bash", parameters: { type: "object" }, outputSchema: { type: "object" } }],
    async executeTool() {
      return {
        isError: true,
        result: { content: [{ type: "text", text: "err\n\nCommand exited with code 1" }], structuredContent: structured },
      };
    },
  });
  assert.equal(bashResult.isError, undefined);
  assert.equal(bashResult.details.ok, true);
  assert.deepEqual(JSON.parse(bashResult.content[0].text), structured);
  assert.equal(bashResult.details.calls[0].status, "error");
  assert.match(bashResult.details.calls[0].error, /Command exited with code 1/);

  const denied = await tool.execute("bash-denied", {
    code: 'return await tools.bash({ command: "exit 1" });',
  }, undefined, undefined, {
    tools: [{ name: "bash", parameters: { type: "object" }, outputSchema: { type: "object" } }],
    async executeTool() {
      return { isError: true, result: { content: [{ type: "text", text: "permission denied" }] } };
    },
  });
  assert.equal(denied.isError, true);
  assert.match(denied.content[0].text, /permission denied/);
  assert.equal(denied.details.calls[0].status, "error");

  const plainError = await tool.execute("plain-error", {
    code: 'return await tools.plain({});',
  }, undefined, undefined, {
    tools: [{ name: "plain", parameters: { type: "object" } }],
    async executeTool() {
      return {
        isError: true,
        result: { content: [{ type: "text", text: "plain failure" }], structuredContent: { ignored: true } },
      };
    },
  });
  assert.equal(plainError.isError, true);
  assert.match(plainError.content[0].text, /plain failure/);
});

test("invalid dot-segment and __proto__ tool names do not break runtime construction", async () => {
  const tool = registeredTool();
  const result = await tool.execute("weird-names", {
    code: 'return [await tools.read({ path: "a" }), 42];',
  }, undefined, undefined, {
    tools: [
      { name: ".leading", parameters: { type: "object" } },
      { name: "trailing.", parameters: { type: "object" } },
      { name: "double..dot", parameters: { type: "object" } },
      { name: ".", parameters: { type: "object" } },
      { name: "__proto__", parameters: { type: "object" } },
      { name: "read", parameters: { type: "object" } },
    ],
    async executeTool(name) {
      return { result: { content: [{ type: "text", text: `called:${name}` }] } };
    },
  });
  assert.equal(result.isError, undefined, result.content[0].text);
  assert.equal(result.details.ok, true);
  assert.deepEqual(JSON.parse(result.content[0].text), ["called:read", 42]);
});

test("prepareLoadout lists callable tools, omits deferred/invalid names, and bounds long catalogs", () => {
  const tool = registeredTool();
  const changes = tool.prepareLoadout({
    callable: [
      { name: "read" }, { name: "codemode" }, { name: "codemode_o" }, { name: "grep" },
      { name: ".leading" }, { name: "trailing." }, { name: "a..b" }, { name: "mcp__late__search" },
    ],
    getExposure: (name) => (name === "mcp__late__search" ? "deferred" : "direct"),
  });
  assert.match(changes.descriptions.codemode_o, /Callable tools: read, grep$/);
  assert.doesNotMatch(changes.descriptions.codemode_o, /mcp__late__search|\.leading|trailing\.|a\.\.b/);

  const legacy = tool.prepareLoadout({
    callable: [{ name: "read" }, { name: "codemode" }, { name: "codemode_o" }, { name: "grep" }],
  });
  assert.match(legacy.descriptions.codemode_o, /Callable tools: read, grep$/);

  const many = tool.prepareLoadout({
    callable: Array.from({ length: 70 }, (_, index) => ({ name: `tool_${index}` })),
  });
  assert.match(many.descriptions.codemode_o, /Callable tools: tool_0, .*, tool_63 \(\+6 more; use search\(\{ query: "" \}\)\)$/);
  assert.doesNotMatch(many.descriptions.codemode_o, /\btool_64\b/);
});
