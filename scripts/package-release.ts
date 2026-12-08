#!/usr/bin/env bun
// Single packaging entrypoint for release assets. Assembles:
//   dist/release/ya-skills/yk or yk.exe                (compiled binary)
//   dist/release/ya-skills/skills/                     (skill catalog)
//   dist/release/ya-skills/runtime/computer-use/...    (macOS native sidecar)
// The platform release archive and SHA-256 file are produced in cwd.
// Both release workflows call this script; never hand-assemble the layout.

import { createRequire } from "node:module";
import { cpSync, createReadStream, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { RELEASE_MANIFEST, releaseArchive, releaseManifest, releaseTarget } from "../packages/core/src/release-install.js";
import packageJson from "../package.json" with { type: "json" };

const PINNED: Record<string, string> = {
  "@trycua/cua-driver": "0.62.1",
  "@trycua/cua-driver-darwin-arm64": "0.62.1",
  "@ubjs/core": "0.31.0-3",
  "@ubjs/node": "0.31.0-3"
};

function arg(name: string): string {
  const i = process.argv.indexOf(name);
  if (i === -1 || !process.argv[i + 1]) {
    console.error(`missing ${name} <value>`);
    process.exit(2);
  }
  return process.argv[i + 1]!;
}

const version = arg("--version");
if (version !== packageJson.version) {
  // A stale checkout must never ship assets whose name/binary disagree.
  console.error(`--version ${version} != package.json ${packageJson.version} — rebase and retry`);
  process.exit(1);
}

const target = releaseTarget(process.platform, process.arch);
if (!target) throw new Error(`No release package for ${process.platform}/${process.arch}`);

const root = resolve(import.meta.dir, "..");
const binary = join(root, "dist", target.binary);
const outRoot = join(root, "dist", "release", "ya-skills");
const runtimeDir = join(outRoot, "runtime", "computer-use", "node_modules");

function sh(label: string, cmd: string, args: string[]): void {
  const r = spawnSync(cmd, args, { cwd: root, stdio: "inherit" });
  if (r.status !== 0) {
    console.error(`${label} failed with exit ${r.status}`);
    process.exit(1);
  }
}

// 0. Regenerate the installed computer-use API declarations from source.
sh("generate computer-use api types", process.execPath, ["scripts/generate-computer-use-api.ts"]);

// 1. Compile yk with the pinned flags (kept in sync with package.json).
sh(
  "build yk",
  process.execPath,
  ["build", "--compile", `--target=${target.bunTarget}`, "--compile-autoload-package-json",
    "--define", "YA_SKILLS_COMPILED=true", "--external", "@trycua/cua-driver",
    "--outfile", binary, "packages/cli/src/cli.ts"]
);

// 2. Assemble the release directory.
// Sign the finished executable so the signature covers the compiled payload.
if (target.nativeRuntime) {
  sh("sign yk", "codesign", ["--force", "--sign", "-", binary]);
  sh("verify yk signature", "codesign", ["--verify", "--strict", binary]);
}

rmSync(outRoot, { recursive: true, force: true });
mkdirSync(outRoot, { recursive: true });
cpSync(binary, join(outRoot, target.binary));
cpSync(join(root, "skills"), join(outRoot, "skills"), { recursive: true });
writeFileSync(join(outRoot, RELEASE_MANIFEST), releaseManifest(version, target));

// 3. Copy the four locked runtime packages from the installed tree.
// @ubjs/* are transitive deps of @trycua/cua-driver, so resolve them from
// the cua-driver package (bun keeps them in node_modules/.bun).
if (target.nativeRuntime) {
  mkdirSync(runtimeDir, { recursive: true });
  const pkgRequire = createRequire(join(root, "packages", "computer-runtime", "package.json"));
  const cuaPath = pkgRequire.resolve("@trycua/cua-driver/package.json");
  const cuaRequire = createRequire(cuaPath);
  const resolvePkg = (name: string): string =>
    name.startsWith("@ubjs/") ? cuaRequire.resolve(`${name}/package.json`) : pkgRequire.resolve(`${name}/package.json`);
  for (const name of Object.keys(PINNED)) {
    const pkgJsonPath = resolvePkg(name);
    const installed = JSON.parse(readFileSync(pkgJsonPath, "utf8")) as {
      name: string;
      version: string;
    };
    if (installed.version !== PINNED[name]) {
      console.error(`pinned ${name}@${PINNED[name]} but installed ${installed.version} — update the PINNED map`);
      process.exit(1);
    }
    const srcDir = dirname(pkgJsonPath);
    const destDir = join(runtimeDir, ...name.split("/"));
    cpSync(srcDir, destDir, { recursive: true, verbatimSymlinks: false, dereference: true });
  }

  // 4. Assert the layout the compiled loader needs; fail loudly on any gap.
  const REQUIRED = [
    "@trycua/cua-driver/dist/index.js",
    "@trycua/cua-driver-darwin-arm64/libcua_driver_sdk.dylib",
    "@trycua/cua-driver-darwin-arm64/cua_driver_node_runtime.node",
    "@ubjs/core/package.json",
    "@ubjs/node/typescript/dist/resolve-lib.js"
  ];
  for (const rel of REQUIRED) {
    const p = join(runtimeDir, rel);
    if (!existsSync(p) || !statSync(p).isFile()) {
      console.error(`missing required runtime file: ${rel}`);
      process.exit(1);
    }
  }
}

const REQUIRED_SKILLS = [
  join(outRoot, "skills", "computer-use", "SKILL.md"),
  join(outRoot, "skills", "computer-use", "skill.json"),
  join(outRoot, "skills", "computer-use", "references", "api.d.ts"),
  join(outRoot, "skills", "computer-use", "examples", "search.js")
];
for (const mustExist of [join(outRoot, target.binary), ...REQUIRED_SKILLS]) {
  if (!existsSync(mustExist)) {
    console.error(`missing release file: ${mustExist}`);
    process.exit(1);
  }
}

// 5. Tarball + checksum (outputs land in cwd, matching the workflows).
const asset = releaseArchive(version, target);
const tar = target.nativeRuntime ? "/usr/bin/tar" : join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe");
sh("tar", tar, ["-czf", asset, "-C", outRoot, target.binary, RELEASE_MANIFEST, "skills", ...(target.nativeRuntime ? ["runtime"] : [])]);
const sha = createHash("sha256");
for await (const chunk of createReadStream(asset)) sha.update(chunk);
writeFileSync(`${asset}.sha256`, `${sha.digest("hex")}  ${asset}\n`);
console.log(`packaged ${asset} from ${outRoot}`);
