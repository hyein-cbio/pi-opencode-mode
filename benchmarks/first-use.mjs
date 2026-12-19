// Local diagnostic, not a Pi session or a comparison against native codemode.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Two CPU-only workloads modeled on pi-codemode-bench (seed 1).
const workloads = {
  squares: {
    code: "let sum = 0; for (let n = 1; n <= 10; n++) { if (n % 2 === 0) sum += n * n; } return sum;",
    expected: 220,
  },
  sort: {
    code: `const rows = [];
      for (let id = 0; id < 2000; id++) rows.push({ id, key: (id * 48271 + 1) % 997 });
      rows.sort((a, b) => a.key - b.key || a.id - b.id);
      return rows.slice(0, 24).map(r => r.id);`,
    expected: Array.from({ length: 2000 }, (_, id) => id)
      .sort((a, b) => (a * 48271 + 1) % 997 - (b * 48271 + 1) % 997).slice(0, 24),
  },
};

async function measure(order) {
  const { createOpenCodeModeExtension } = await import("../index.js");
  let tool;
  createOpenCodeModeExtension()({ registerTool(value) { tool = value; } });
  const ctx = { tools: [] };
  const times = {};
  for (const name of order) {
    const { code, expected } = workloads[name];
    const start = performance.now();
    const result = await tool.execute(name, { code }, undefined, undefined, ctx);
    times[name] = performance.now() - start;
    assert.notEqual(result.isError, true, result.content[0].text);
    assert.deepEqual(JSON.parse(result.content[0].text), expected);
  }
  return times;
}

if (process.argv[2] === "--child") {
  console.log(JSON.stringify(await measure(process.argv.slice(3))));
} else {
  const runs = [];
  for (let i = 0; i < 60; i++) {
    const order = i % 2 ? ["sort", "squares"] : ["squares", "sort"];
    const output = execFileSync(process.execPath, [process.argv[1], "--child", ...order], {
      encoding: "utf8", timeout: 30_000,
    });
    runs.push({ order, ms: JSON.parse(output) });
  }
  const medianMs = {};
  for (const name of Object.keys(workloads)) {
    medianMs[name] = [0, 1].map(position => {
      const times = runs.filter(run => run.order[position] === name)
        .map(run => run.ms[name]).sort((a, b) => a - b);
      const mid = times.length / 2;
      return (times[mid - 1] + times[mid]) / 2;
    });
  }
  console.log(JSON.stringify({ node: process.version, medianMs, runs }, null, 2));
}
