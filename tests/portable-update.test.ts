import { expect, test } from "bun:test";
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  RELEASE_MANIFEST,
  releaseArchive,
  releaseManifest,
  releaseTarget,
} from "../packages/core/src/release-install.js";
import packageJson from "../package.json" with { type: "json" };

test("portable releases map to exact platform and architecture assets", () => {
  expect(releaseArchive("2.9.0", releaseTarget("darwin", "arm64")!)).toBe("ya-skills-v2.9.0-macos-arm64.tar.gz");
  expect(releaseArchive("2.9.0", releaseTarget("win32", "x64")!)).toBe("ya-skills-v2.9.0-windows-x64.tar.gz");
  expect(releaseTarget("win32", "arm64")).toBeUndefined();
  expect(releaseTarget("linux", "x64")).toBeUndefined();
});

const target = releaseTarget(process.platform, process.arch);
const runReleaseTests = process.env.YK_UPDATE_RELEASE_TESTS === "1";
const published = process.env.YK_UPDATE_PUBLISHED === "1";
const oldVersion = "0.0.0";

async function run(binary: string, args: string[], cwd: string) {
  const { NO_COLOR, FORCE_COLOR, YA_SKILLS_CATALOG_DIR, ...env } = process.env;
  const child = Bun.spawn([binary, ...args], { cwd, env, stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
  ]);
  return { stdout: stdout.trim(), stderr, code };
}

test.skipIf(!runReleaseTests)("standalone update verifies the archive before activating the new executable and catalog", async () => {
  if (!target) throw new Error("Run this test on a supported native release platform");
  const root = await mkdtemp(join(tmpdir(), "yk-portable-"));
  const install = join(root, "install");
  const cwd = join(root, "work");
  const asset = releaseArchive(packageJson.version, target);
  let verifiedDigest = "";
  let corrupt = !published;
  const requests: string[] = [];
  const archive = Bun.file(resolve(asset));
  const server = published ? undefined : Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const path = new URL(request.url).pathname;
      requests.push(path);
      const releases = "/Yaphet2015/ya-skills/releases";
      if (path === `${releases}/latest`) return Response.redirect(new URL(`${releases}/tag/v${packageJson.version}`, request.url));
      const download = `${releases}/download/v${packageJson.version}/${asset}`;
      if (path === `${download}.sha256`) return new Response(`${corrupt ? "0".repeat(64) : verifiedDigest}  ${asset}\n`);
      if (path === download) return new Response(archive);
      return new Response(null, { status: 404 });
    },
  });
  try {
    await mkdir(install);
    await mkdir(cwd);
    if (server) verifiedDigest = (await readFile(`${asset}.sha256`, "utf8")).split(/\s+/)[0]!;
    const launcher = join(install, target.binary);
    const build = await run(process.execPath, [
      "build", "--compile", `--target=${target.bunTarget}`, "--compile-autoload-package-json",
      "--define", "YA_SKILLS_COMPILED=true", "--external", "@trycua/cua-driver",
      "--define", `YA_SKILLS_BUILD_VERSION=${JSON.stringify(oldVersion)}`,
      ...(server ? ["--define", `YA_SKILLS_TEST_RELEASE_ORIGIN=${JSON.stringify(server.url.origin)}`] : []),
      "--outfile", launcher, "packages/cli/src/cli.ts",
    ], process.cwd());
    if (build.code !== 0) throw new Error(build.stdout + build.stderr);
    if (target.nativeRuntime) {
      const sign = await run("/usr/bin/codesign", ["--force", "--sign", "-", launcher], cwd);
      if (sign.code !== 0) throw new Error(sign.stderr);
    }
    await writeFile(join(install, RELEASE_MANIFEST), releaseManifest(oldVersion, target));
    const initial = await run(launcher, ["--version"], cwd);
    expect([initial.code, initial.stdout]).toEqual([0, oldVersion]);

    if (server) {
      const rejected = await run(launcher, ["update"], cwd);
      expect(rejected.code).toBe(1);
      expect(rejected.stderr).toContain("SHA-256");
      expect(await readdir(join(install, ".yk-versions"))).toEqual([]);
      expect((await run(launcher, ["--version"], cwd)).stdout).toBe(oldVersion);
      corrupt = false;
    }

    const updated = await run(launcher, ["update"], cwd);
    if (updated.code !== 0) throw new Error(updated.stdout + updated.stderr);
    expect(updated.stdout).toContain(packageJson.version);
    expect((await run(launcher, ["--version"], cwd)).stdout).toBe(packageJson.version);
    expect((await run(launcher, ["list"], cwd)).stdout).toContain("computer-use");
    const installed = await run(launcher, ["install", "computer-use"], cwd);
    expect(installed.code).toBe(0);
    expect(await readFile(join(cwd, ".agents", "skills", "computer-use", "skill.json"), "utf8")).toContain("computer-use");
    expect(await readdir(join(install, ".yk-versions"))).toEqual([packageJson.version]);
    if (server) expect(requests.filter((path) => path.endsWith(asset))).toHaveLength(2);
    if (published) {
      const current = await run(launcher, ["update"], cwd);
      expect(current.code).toBe(0);
      expect(current.stdout).toContain("up to date");
    }
  } finally {
    server?.stop(true);
    await rm(root, { recursive: true, force: true });
  }
}, 300_000);
