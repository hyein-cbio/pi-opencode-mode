import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { findPackageJSON } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { checkCheckoutAudit } from "./checkout-audit.js";
import { fileURLToPath, pathToFileURL } from "node:url";
import { CODEMODE_PACKAGE as codemode, baseline, verifiedLatest } from "../codemode-versions.js";

const root = fileURLToPath(new URL("../", import.meta.url));
const extensionName = "pi-opencode-mode";
const piName = "@earendil-works/pi-coding-agent";
const tuiName = "@earendil-works/pi-tui";
const mcpName = "@earendil-works/pi-mcp";
const installFlags = ["--ignore-scripts", "--no-audit", "--no-fund"];
const npmCli = process.env.npm_execpath;

const json = async (file) => JSON.parse(await readFile(file, "utf8"));

function run(args, cwd, env, allowedCodes = [0]) {
  const result = spawnSync(process.execPath, args, {
    cwd, env, encoding: "utf8", timeout: 90_000, maxBuffer: 4 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  assert.ok(allowedCodes.includes(result.status),
    `${args.slice(0, 3).join(" ")} exited with ${result.status}\n${result.stdout}\n${result.stderr}`);
  return result.stdout;
}

async function versionFrom(parent, name) {
  const manifest = findPackageJSON(name, pathToFileURL(join(parent, "package.json")));
  assert.ok(manifest, `${name} must resolve from ${parent}`);
  return (await json(manifest)).version;
}

async function checkHost(host, expectedMinimatch, expectedCrossSpawn) {
  assert.equal(await versionFrom(host, "minimatch"), expectedMinimatch);
  assert.equal(await versionFrom(host, "cross-spawn"), expectedCrossSpawn);
  const mcp = dirname(findPackageJSON(mcpName, pathToFileURL(join(host, "package.json"))));
  assert.equal(await versionFrom(mcp, "cross-spawn"), expectedCrossSpawn);
}

async function checkExtension(host, extension, state, expectedCodeMode) {
  assert.equal(await versionFrom(extension, codemode), expectedCodeMode);
  const { DefaultResourceLoader, SettingsManager, resolveModelScopeWithDiagnostics } =
    await import(pathToFileURL(join(host, "dist/index.js")));
  const models = [{ provider: "fixture", id: "preview-one" }, { provider: "fixture", id: "stable-one" }];
  const scope = await resolveModelScopeWithDiagnostics(["fixture/preview-*"], { getAvailable: async () => models });
  assert.deepEqual(scope.scopedModels.map(({ model }) => model.id), ["preview-one"]);
  assert.deepEqual(scope.diagnostics, []);
  const loader = new DefaultResourceLoader({
    cwd: state, agentDir: state, settingsManager: SettingsManager.inMemory({}),
    noExtensions: true, noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true,
    additionalExtensionPaths: [join(extension, "index.js")],
  });
  await loader.reload();
  const loaded = loader.getExtensions();
  assert.deepEqual(loaded.errors, []);
  const tool = loaded.extensions.flatMap((entry) => [...entry.tools.values()])
    .find((entry) => entry.definition.name === "codemode_o")?.definition;
  assert.ok(tool, "Pi must register codemode_o from the installed files");
  const result = await tool.execute("install-smoke", { code: "return 42;" }, undefined, undefined, { tools: [] });
  assert.equal(result.details.ok, true, result.content[0].text);
  assert.equal(result.content[0].text, "42");
}

async function checkPrivateTree(prefix) {
  const { packages } = await json(join(prefix, "package-lock.json"));
  for (const name of [piName, tuiName, mcpName, "minimatch"]) {
    assert.ok(!Object.keys(packages).some((path) => path.endsWith(`node_modules/${name}`)),
      `${name} must stay outside the extension's managed tree`);
  }
  const extension = join(prefix, "node_modules", extensionName);
  assert.equal((await json(join(extension, "package.json"))).name, extensionName);
  return extension;
}

test("isolated installation and Pi host dependency security", { timeout: 300_000 }, async (t) => {
  assert.ok(npmCli?.endsWith("npm-cli.js"), "run with npm run test:install-security");
  const dir = await mkdtemp(join(tmpdir(), "pi-opencode-install-security-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const checkout = join(dir, "checkout");
  const hostProject = join(dir, "host");
  const work = join(dir, "work");
  const piAgent = join(dir, "pi-agent");
  const installerAgent = join(dir, "installer-agent");
  await Promise.all([checkout, hostProject, work, piAgent, installerAgent].map((path) => mkdir(path)));
  const env = {
    ...process.env, PI_CODING_AGENT_DIR: piAgent, npm_config_ignore_scripts: "true",
    npm_config_engine_strict: "true", npm_config_legacy_peer_deps: "false",
  };
  delete env.NODE_PATH;
  delete env.NODE_OPTIONS;
  const savedAgentDir = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = work;
  t.after(() => {
    if (savedAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = savedAgentDir;
  });
  const npm = (args, cwd, childEnv = env, codes) => run([npmCli, ...args], cwd, childEnv, codes);
  const audit = (cwd, codes, flags = []) => {
    const report = JSON.parse(npm(["audit", "--audit-level=moderate", "--json", ...flags], cwd, env, codes));
    assert.ok(report.metadata?.vulnerabilities, JSON.stringify(report));
    return report;
  };

  const manifest = await json(join(root, "package.json"));
  const lock = await json(join(root, "package-lock.json"));
  const hostVersion = lock.packages[`node_modules/${piName}`].version;
  await Promise.all([...manifest.files, "package.json", "package-lock.json"].map((file) =>
    cp(join(root, file), join(checkout, file))));

  await t.test(`source checkout resolves Pi ${hostVersion} dependencies and checks the full audit`, async () => {
    npm(["ci", ...installFlags], checkout);
    assert.equal(await versionFrom(checkout, piName), hostVersion);
    assert.equal(await versionFrom(checkout, tuiName), hostVersion);
    assert.equal(manifest.overrides, undefined);
    const sdk = join(checkout, "node_modules", piName);
    const sdkManifest = await json(join(sdk, "package.json"));
    assert.equal(sdkManifest.dependencies.minimatch, "11.0.13");
    assert.equal(await versionFrom(sdk, "semver"), sdkManifest.dependencies.semver);
    assert.equal(sdkManifest.dependencies["cross-spawn"], "7.1.2");
    await checkHost(sdk, "11.0.13", "7.1.2");
    checkCheckoutAudit(audit(checkout, [0, 1]), lock, t);
    await checkExtension(sdk, checkout, work, verifiedLatest);
  });

  const report = JSON.parse(npm(["pack", "--ignore-scripts", "--json", "--pack-destination", dir], checkout));
  const packed = Array.isArray(report) ? report[0] : report[extensionName]; // npm 12 keys by package name.
  assert.ok(!packed.files.some(({ path }) => path === "npm-shrinkwrap.json" || path.startsWith("node_modules/")));
  const tarball = pathToFileURL(join(dir, packed.filename)).href;
  await writeFile(join(hostProject, "package.json"), JSON.stringify({ name: "isolated-pi-host", private: true }));
  npm(["install", ...installFlags, "--save-exact", `${piName}@${hostVersion}`, `${tuiName}@${hostVersion}`], hostProject);
  const host = join(hostProject, "node_modules", piName);
  const hostManifest = await json(join(host, "package.json"));
  const piCli = join(host, hostManifest.bin.pi);
  const checkExternalHost = () => checkHost(host, hostManifest.dependencies.minimatch, hostManifest.dependencies["cross-spawn"]);
  await checkExternalHost();
  assert.equal(await versionFrom(host, "semver"), hostManifest.dependencies.semver);
  const hostAudit = audit(hostProject, [0, 1]);
  t.diagnostic(`Separate Pi ${hostVersion}: minimatch ${hostManifest.dependencies.minimatch}, cross-spawn ${hostManifest.dependencies["cross-spawn"]}; host audit ${JSON.stringify(hostAudit.metadata.vulnerabilities)}`);

  await t.test("packed npm extension uses Pi's managed npm tree and the separate host", async () => {
    run([piCli, "install", `npm:${extensionName}@${tarball}`], work, env);
    const prefix = join(piAgent, "npm");
    const extension = await checkPrivateTree(prefix);
    audit(prefix, [0], ["--legacy-peer-deps"]);
    await checkExternalHost();
    await checkExtension(host, extension, work, verifiedLatest);
  });

  await t.test("packed installer keeps the selected CodeMode and host dependencies in separate trees", async () => {
    const installerEnv = { ...env, PI_CODING_AGENT_DIR: installerAgent };
    const legacy = join(dir, "legacy");
    await mkdir(legacy);
    await writeFile(join(legacy, "package.json"), JSON.stringify({ private: true }));
    npm(["install", ...installFlags, "--save-exact", "@opencode/codemode@" + baseline], legacy);
    const target = npm(["exec", "--yes", "--ignore-scripts", "--legacy-peer-deps", `--package=${tarball}`,
      "--", `${extensionName}-install`, "--from", legacy], work, installerEnv);
    const prefix = join(installerAgent, `${extensionName}-runtime`);
    const extension = await checkPrivateTree(prefix);
    assert.equal(target.trim().split(/\r?\n/u).at(-1), extension);
    assert.equal((await json(join(prefix, "package.json"))).dependencies[codemode], baseline);
    run([piCli, "install", extension], work, installerEnv);
    audit(prefix, [0], ["--legacy-peer-deps"]);
    await checkExternalHost();
    await checkExtension(host, extension, work, baseline);
  });
});
