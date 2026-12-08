import { execFile, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { lstat, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";

const exec = promisify(execFile);
const REPO = "Yaphet2015/ya-skills";
const RELEASE_HOST = "https://github.com";
const MAX_ARCHIVE_BYTES = 256 * 1024 * 1024;
const MANIFEST = "yk-release.json";
const VERSIONS = ".yk-versions";
const VERSION_RE = /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/;

const TARGETS = {
  "darwin-arm64": { id: "macos-arm64", binary: "yk", bunTarget: "bun-macos-arm64", nativeRuntime: true },
  "win32-x64": { id: "windows-x64", binary: "yk.exe", bunTarget: "bun-windows-x64", nativeRuntime: false },
} as const;
export type ReleaseTarget = typeof TARGETS[keyof typeof TARGETS];

interface ReleaseManifest {
  platform: ReleaseTarget["id"];
  version: string;
}

interface PortableInstall {
  root: string;
  version: string;
  target: ReleaseTarget;
  launcher: boolean;
}

export function releaseTarget(platform: string, arch: string): ReleaseTarget | undefined {
  const key = `${platform}-${arch}`;
  return Object.hasOwn(TARGETS, key) ? TARGETS[key as keyof typeof TARGETS] : undefined;
}

export function releaseArchive(version: string, target: ReleaseTarget): string {
  return `ya-skills-v${version}-${target.id}.tar.gz`;
}

export function releaseManifest(version: string, target: ReleaseTarget): string {
  return JSON.stringify({ platform: target.id, version } satisfies ReleaseManifest) + "\n";
}

function compareVersions(a: string, b: string): number {
  const left = a.split(".").map(Number);
  const right = b.split(".").map(Number);
  return left[0]! - right[0]! || left[1]! - right[1]! || left[2]! - right[2]!;
}

function missing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException)?.code === "ENOENT";
}

async function manifestAt(root: string, target: ReleaseTarget): Promise<ReleaseManifest | undefined> {
  let manifest: ReleaseManifest;
  try {
    manifest = JSON.parse(await readFile(join(root, MANIFEST), "utf8"));
  } catch (error) {
    if (missing(error)) return undefined;
    throw error;
  }
  if (manifest?.platform !== target.id || typeof manifest.version !== "string" || !VERSION_RE.test(manifest.version)) {
    throw new Error("Invalid yk release manifest");
  }
  return manifest;
}

export async function findPortableInstall(executable: string, version: string, target: ReleaseTarget): Promise<PortableInstall | undefined> {
  const directory = dirname(await realpath(executable));
  const manifest = await manifestAt(directory, target);
  if (!manifest) return undefined;
  if (manifest.version !== version) throw new Error("yk executable and release manifest versions differ");

  const parent = dirname(directory);
  if (basename(parent) === VERSIONS && basename(directory) === version) {
    const root = dirname(parent);
    if (await manifestAt(root, target)) return { root, version, target, launcher: false };
  }
  return { root: directory, version, target, launcher: true };
}

export async function activeReleaseExecutable(install: PortableInstall): Promise<string | undefined> {
  if (!install.launcher) return undefined;
  const directory = join(install.root, VERSIONS);
  const entries = await readdir(directory, { withFileTypes: true }).catch((error) => {
    if (missing(error)) return [];
    throw error;
  });
  const versions = entries.filter((entry) => entry.isDirectory() && VERSION_RE.test(entry.name) &&
    compareVersions(entry.name, install.version) > 0).map((entry) => entry.name).sort((a, b) => compareVersions(b, a));
  for (const version of versions) {
    const selected = join(directory, version);
    if ((await manifestAt(selected, install.target))?.version === version) return join(selected, install.target.binary);
  }
}

export function runActiveRelease(executable: string, args: string[]): number {
  const child = spawnSync(executable, args, { stdio: "inherit" });
  if (child.error) throw child.error;
  return child.status ?? (child.signal === "SIGINT" ? 130 : 1);
}

async function latestVersion(base: URL): Promise<string> {
  // GitHub's web redirect identifies the latest stable tag without anonymous REST API quotas.
  const response = await fetch(new URL("latest", base), { redirect: "manual", signal: AbortSignal.timeout(20_000) });
  const location = response.headers.get("location");
  if (response.status !== 302 || !location) {
    throw new Error(`GitHub Releases lookup failed (HTTP ${response.status})`);
  }
  const tag = new URL(location, base);
  const prefix = `${base.pathname}tag/v`;
  const version = tag.pathname.slice(prefix.length);
  if (tag.origin !== base.origin || !tag.pathname.startsWith(prefix) || !VERSION_RE.test(version)) {
    throw new Error("GitHub did not redirect to a stable yk release");
  }
  return version;
}

async function archiveDigest(url: URL, name: string): Promise<string> {
  const response = await fetch(`${url.href}.sha256`, { signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error(`Release checksum for ${name} is unavailable (HTTP ${response.status})`);
  const match = /^([a-f0-9]{64})[ \t]+\*?([^\r\n]+)$/i.exec((await response.text()).trim());
  if (!match || match[2] !== name) throw new Error("Invalid SHA-256 checksum file for this release package");
  return match[1]!.toLowerCase();
}

async function verifiedArchive(url: URL, digest: string, file: string): Promise<void> {
  const signal = AbortSignal.timeout(180_000);
  const response = await fetch(url, { signal });
  if (!response.ok || !response.body) throw new Error(`Release download failed (HTTP ${response.status})`);
  const hash = createHash("sha256");
  let length = 0;
  async function* checked(stream: AsyncIterable<Uint8Array>) {
    for await (const chunk of stream) {
      length += chunk.byteLength;
      if (length > MAX_ARCHIVE_BYTES) throw new Error("Release download exceeded the maximum package size");
      hash.update(chunk);
      yield chunk;
    }
  }
  await pipeline(checked(response.body), createWriteStream(file, { flags: "wx" }), { signal });
  if (hash.digest("hex") !== digest) {
    throw new Error("Release SHA-256 verification failed");
  }
}

export async function updatePortableRelease(install: PortableInstall, testOrigin?: string): Promise<string | undefined> {
  const base = new URL(`/${REPO}/releases/`, testOrigin ?? RELEASE_HOST);
  const version = await latestVersion(base);
  if (compareVersions(version, install.version) <= 0) return undefined;
  const name = releaseArchive(version, install.target);
  const url = new URL(`download/v${version}/${name}`, base);
  const digest = await archiveDigest(url, name);
  const versions = join(install.root, VERSIONS);
  await mkdir(versions, { recursive: true });
  // Stage on the same filesystem as the version directory so activation is atomic.
  const stage = await mkdtemp(join(versions, ".download-"));
  try {
    const archive = join(stage, name);
    await verifiedArchive(url, digest, archive);
    const extracted = join(stage, "package");
    await mkdir(extracted);
    const tar = install.target.id === "windows-x64"
      ? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe")
      : "/usr/bin/tar";
    await exec(tar, ["-xzf", archive, "-C", extracted], { timeout: 60_000, windowsHide: true });

    const binary = join(extracted, install.target.binary);
    if ((await manifestAt(extracted, install.target))?.version !== version ||
        !(await lstat(binary)).isFile() || !(await lstat(join(extracted, "skills"))).isDirectory() ||
        (install.target.nativeRuntime && !(await lstat(join(extracted, "runtime"))).isDirectory())) {
      throw new Error("Downloaded release is missing its executable, catalog, or runtime");
    }
    if (install.target.nativeRuntime) {
      await exec("/usr/bin/codesign", ["--verify", "--strict", binary], { timeout: 10_000 });
    }
    const { stdout } = await exec(binary, ["--version"], { timeout: 15_000, windowsHide: true });
    if (stdout.trim() !== version) throw new Error("Downloaded executable does not match its release version");
    const destination = join(versions, version);
    try {
      await rename(extracted, destination);
    } catch (error) {
      // Another updater may already have published this same verified release.
      if ((await manifestAt(destination, install.target))?.version !== version) throw error;
    }
    return version;
  } finally {
    await rm(stage, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }
}

export { MANIFEST as RELEASE_MANIFEST };
