import { join, posix } from "node:path";

import type { LiteralCommandDeps } from "@/commands/validation/literal";
import {
  configFileForFormat,
  DEFAULT_CONFIG_FILE_FORMAT,
  readProductConfigFile,
  serializeConfigFileSections,
} from "@/config/index";
import {
  GIT_LS_FILES_ARGS,
  GIT_REV_PARSE_ARGS,
  type IgnoreSourceDependencies,
} from "@/lib/file-inclusion/ignore-source";
import type { ScopeDeps } from "@/validation/config/scope";
import { detectTypeScript, type LanguageDetectionDeps, TYPESCRIPT_MARKER } from "@/validation/discovery/index";
import type { AllowlistExistingOptions } from "@/validation/literal/allowlist-existing";
import { validateLiteralReuse, type ValidateLiteralReuseDeps } from "@/validation/literal/index";
import type { KnipDeps } from "@/validation/steps/knip";
import type {
  LiteralPathScopedSourceReuseFixtureInputs,
  LiteralReuseFixtureInputs,
  LiteralSourceReuseFixtureInputs,
} from "@testing/generators/literal/literal";
import { literalEmptyConfig } from "@testing/generators/literal/literal";
import { buildStringAssertion, buildStringDeclaration } from "@testing/generators/literal/snippets";
import { createInMemoryFileTree, type InMemoryFileTree } from "@testing/harnesses/test-environment/in-memory-file-tree";

const EMPTY_TSCONFIG_CONTENT = "{}\n";
const IN_MEMORY_PRODUCT_DIR_PREFIX = "/in-memory-literal-fixture-";
let inMemoryFixtureCounter = 0;

export type LiteralFixtureConfig = Record<string, unknown>;

export interface LiteralFixtureEnv {
  readonly productDir: string;
  readonly files: InMemoryFileTree;
  readonly storedFiles: ReadonlyMap<string, string>;
  readonly storedDirs: ReadonlySet<string>;
  readonly languageDetectionDeps: LanguageDetectionDeps;
  readonly scopeDeps: ScopeDeps;
  readonly validateLiteralReuseDeps: ValidateLiteralReuseDeps;
  readonly literalCommandDeps: LiteralCommandDeps;
  readonly allowlistOptions: AllowlistExistingOptions;
  readonly knipDeps: KnipDeps;
  exists(relativePath?: string): boolean;
  readFile(relativePath: string): Promise<string>;
  removeFile(relativePath: string): Promise<void>;
  writeTsConfigMarker(): Promise<void>;
  writeSourceFile(relativePath: string, value: string): Promise<void>;
  writeTestFile(relativePath: string, value: string): Promise<void>;
  writeGitignore(directory: string, content: string): Promise<void>;
  writeReuseFixture(inputs: LiteralReuseFixtureInputs): Promise<void>;
  writeSourceReuseFixture(inputs: LiteralSourceReuseFixtureInputs): Promise<void>;
  writeSourceReuseFixtures(inputs: readonly LiteralSourceReuseFixtureInputs[]): Promise<void>;
  writePathScopedSourceReuseFixture(inputs: LiteralPathScopedSourceReuseFixtureInputs): Promise<void>;
  writeRaw(relativePath: string, content: string): Promise<void>;
}

interface GitignoreRule {
  readonly baseDir: string;
  readonly pattern: string;
  readonly directoryOnly: boolean;
}

function parseGitignoreRules(directory: string, content: string): readonly GitignoreRule[] {
  const normalizedBase = directory === "." || directory === "" ? "" : directory.replace(/^\/+|\/+$/gu, "");
  const rules: GitignoreRule[] = [];
  for (const rawLine of content.split(/\r?\n/u)) {
    const trimmed = rawLine.trim();
    if (trimmed.length === 0 || trimmed.startsWith("#")) continue;
    const directoryOnly = trimmed.endsWith("/");
    const pattern = trimmed.replace(/^\/+|\/+$/gu, "");
    if (pattern.length === 0) continue;
    rules.push({ baseDir: normalizedBase, pattern, directoryOnly });
  }
  return rules;
}

function matchesGitignoreRule(relPath: string, rule: GitignoreRule): boolean {
  const scoped = rule.baseDir.length === 0
    ? relPath
    : relPath.startsWith(`${rule.baseDir}/`)
    ? relPath.slice(rule.baseDir.length + 1)
    : undefined;
  if (scoped === undefined) return false;
  if (rule.directoryOnly) {
    return scoped === rule.pattern
      || scoped.startsWith(`${rule.pattern}/`)
      || scoped.includes(`/${rule.pattern}/`);
  }
  if (rule.pattern.includes("/")) {
    return scoped === rule.pattern || scoped.startsWith(`${rule.pattern}/`);
  }
  return scoped === rule.pattern || scoped.endsWith(`/${rule.pattern}`) || scoped.startsWith(`${rule.pattern}/`);
}

function createInMemoryScopeDeps(
  files: InMemoryFileTree,
  storedFiles: ReadonlyMap<string, string>,
  storedDirs: ReadonlySet<string>,
  isActive: () => boolean,
): ScopeDeps {
  const existsSync = (path: Parameters<ScopeDeps["existsSync"]>[0]): boolean => {
    if (!isActive()) return false;
    const normalized = posix.normalize(String(path));
    return storedFiles.has(normalized) || storedDirs.has(normalized);
  };
  const readFileSync =
    ((path: Parameters<ScopeDeps["readFileSync"]>[0]) =>
      files.readTextSync(posix.normalize(String(path)))) as unknown as ScopeDeps["readFileSync"];
  const readdirSync = ((path: Parameters<ScopeDeps["readdirSync"]>[0]) => {
    const normalized = posix.normalize(String(path));
    if (!isActive() || !storedDirs.has(normalized)) {
      throw Object.assign(new Error(`ENOENT: scandir '${normalized}'`), { code: "ENOENT" });
    }
    const entries: Array<{ name: string; isDirectory: () => boolean; isFile: () => boolean }> = [];
    for (const dir of storedDirs) {
      if (dir !== normalized && posix.dirname(dir) === normalized) {
        entries.push({ name: posix.basename(dir), isDirectory: () => true, isFile: () => false });
      }
    }
    for (const file of storedFiles.keys()) {
      if (posix.dirname(file) === normalized) {
        entries.push({ name: posix.basename(file), isDirectory: () => false, isFile: () => true });
      }
    }
    return entries;
  }) as unknown as ScopeDeps["readdirSync"];
  return { existsSync, readFileSync, readdirSync };
}

function collectGitVisiblePaths(
  prefix: string,
  storedFiles: ReadonlyMap<string, string>,
  gitignoreRules: readonly GitignoreRule[],
  applyExcludes: boolean,
): readonly string[] {
  const visible: string[] = [];
  for (const absPath of storedFiles.keys()) {
    if (!absPath.startsWith(prefix)) continue;
    const relPath = absPath.slice(prefix.length);
    if (relPath === ".git" || relPath.startsWith(".git/")) continue;
    if (applyExcludes && gitignoreRules.some((rule) => matchesGitignoreRule(relPath, rule))) continue;
    visible.push(relPath);
  }
  return visible;
}

function createDynamicIgnoreSource(
  productDir: string,
  storedFiles: ReadonlyMap<string, string>,
  gitignoreRules: readonly GitignoreRule[],
  pathExists: (path: string) => boolean,
): IgnoreSourceDependencies {
  const prefix = `${productDir}/`;
  return {
    pathExists,
    git: {
      execaSync: (_command, args) => {
        if (args.includes(GIT_REV_PARSE_ARGS.REV_PARSE)) {
          return { exitCode: 0, stdout: `${productDir}/.git\n`, stderr: "" };
        }
        if (args.includes(GIT_LS_FILES_ARGS.LS_FILES)) {
          const visible = collectGitVisiblePaths(
            prefix,
            storedFiles,
            gitignoreRules,
            args.includes(GIT_LS_FILES_ARGS.EXCLUDE_STANDARD),
          );
          return { exitCode: 0, stdout: visible.length === 0 ? "" : `${visible.join("\0")}\0`, stderr: "" };
        }
        return { exitCode: 1, stdout: "", stderr: "" };
      },
    },
  };
}

function createInMemoryKnipDeps(
  files: InMemoryFileTree,
  storedFiles: Map<string, string>,
  storedDirs: Set<string>,
  existsSync: ScopeDeps["existsSync"],
  recordDirAndParents: (dirPath: string) => void,
  recordParents: (filePath: string) => void,
): KnipDeps {
  let tempDirSeq = 0;
  return {
    existsSync,
    mkdir: (async (dirPath: string) => {
      const normalized = posix.normalize(String(dirPath));
      files.writeDirectory(normalized);
      recordDirAndParents(normalized);
      return normalized;
    }) as KnipDeps["mkdir"],
    mkdtemp: (async (prefix: string) => {
      const dir = posix.normalize(`${prefix}${++tempDirSeq}`);
      files.writeDirectory(dir);
      recordDirAndParents(dir);
      return dir;
    }) as KnipDeps["mkdtemp"],
    writeFile: (async (filePath: string, data: string | Uint8Array) => {
      const normalized = posix.normalize(String(filePath));
      const text = typeof data === "string" ? data : Buffer.from(data).toString("utf8");
      await files.writeText(normalized, text);
      storedFiles.set(normalized, text);
      recordParents(normalized);
    }) as KnipDeps["writeFile"],
    rm: (async (targetPath: string) => {
      const normalized = posix.normalize(String(targetPath));
      for (const file of [...storedFiles.keys()]) {
        if (file === normalized || file.startsWith(`${normalized}/`)) {
          storedFiles.delete(file);
          try {
            await files.removeFile(file);
          } catch {
            // File may already be absent.
          }
        }
      }
      for (const dir of [...storedDirs]) {
        if (dir === normalized || dir.startsWith(`${normalized}/`)) {
          storedDirs.delete(dir);
        }
      }
    }) as KnipDeps["rm"],
  };
}

function createInMemoryLiteralFixtureEnv(): {
  readonly env: LiteralFixtureEnv;
  readonly dispose: () => void;
} {
  const productDir = `${IN_MEMORY_PRODUCT_DIR_PREFIX}${++inMemoryFixtureCounter}`;
  const files = createInMemoryFileTree();
  files.writeDirectory(productDir);
  const storedFiles = new Map<string, string>();
  const storedDirs = new Set<string>([productDir]);
  const gitignoreRules: GitignoreRule[] = [];
  let active = true;

  const recordDirAndParents = (dirPath: string): void => {
    for (
      let current = posix.normalize(dirPath);
      current !== "/" && !storedDirs.has(current);
      current = posix.dirname(current)
    ) {
      storedDirs.add(current);
    }
  };
  const recordParents = (filePath: string): void => recordDirAndParents(posix.dirname(filePath));

  const writeAbs = async (absPath: string, content: string): Promise<void> => {
    const normalized = posix.normalize(absPath);
    await files.writeText(normalized, content);
    storedFiles.set(normalized, content);
    recordParents(normalized);
  };
  const writeRaw = (relativePath: string, content: string): Promise<void> =>
    writeAbs(join(productDir, relativePath), content);

  const removeFile = async (relativePath: string): Promise<void> => {
    const normalized = posix.normalize(join(productDir, relativePath));
    storedFiles.delete(normalized);
    try {
      await files.removeFile(normalized);
    } catch {
      // Match rm({ force: true }) semantics when file is absent.
    }
  };

  const scopeDeps = createInMemoryScopeDeps(files, storedFiles, storedDirs, () => active);
  const languageDetectionDeps: LanguageDetectionDeps = { existsSync: scopeDeps.existsSync };
  const ignoreSource = createDynamicIgnoreSource(productDir, storedFiles, gitignoreRules, scopeDeps.existsSync);
  const validateLiteralReuseDeps: ValidateLiteralReuseDeps = {
    fileTree: files,
    scopeDeps: { fileTree: files, ignoreSource },
  };
  const literalCommandDeps: LiteralCommandDeps = {
    validateLiteralReuse,
    detectTypeScript: (dir) => detectTypeScript(dir, languageDetectionDeps),
    files,
    scopeDeps,
    literalDeps: validateLiteralReuseDeps,
  };
  const allowlistOptions: LiteralFixtureEnv["allowlistOptions"] = {
    productDir,
    reader: { read: (dir) => readProductConfigFile(dir, files) },
    writer: { write: (filePath, content) => writeAbs(filePath, content) },
    literalDeps: validateLiteralReuseDeps,
  };
  const knipDeps = createInMemoryKnipDeps(
    files,
    storedFiles,
    storedDirs,
    scopeDeps.existsSync,
    recordDirAndParents,
    recordParents,
  );

  const writeSourceReuseFixture = async (inputs: LiteralSourceReuseFixtureInputs): Promise<void> => {
    await writeRaw(TYPESCRIPT_MARKER, EMPTY_TSCONFIG_CONTENT);
    await writeRaw(inputs.sourceFile, buildStringDeclaration(inputs.literal));
    await writeRaw(inputs.testFile, buildStringAssertion(inputs.literal));
  };
  const writeSourceReuseFixtures = async (inputs: readonly LiteralSourceReuseFixtureInputs[]): Promise<void> => {
    for (const fixture of inputs) {
      await writeSourceReuseFixture(fixture);
    }
  };

  const env: LiteralFixtureEnv = {
    productDir,
    files,
    storedFiles,
    storedDirs,
    languageDetectionDeps,
    scopeDeps,
    validateLiteralReuseDeps,
    literalCommandDeps,
    allowlistOptions,
    knipDeps,
    exists: (relativePath = "") => {
      if (!active) return false;
      const target = relativePath.length === 0 ? productDir : posix.normalize(join(productDir, relativePath));
      return storedFiles.has(target) || storedDirs.has(target);
    },
    readFile: (relativePath) => files.readText(posix.normalize(join(productDir, relativePath))),
    removeFile,
    writeTsConfigMarker: () => writeRaw(TYPESCRIPT_MARKER, EMPTY_TSCONFIG_CONTENT),
    writeSourceFile: (relativePath, value) => writeRaw(relativePath, buildStringDeclaration(value)),
    writeTestFile: (relativePath, value) => writeRaw(relativePath, buildStringAssertion(value)),
    writeGitignore: async (directory, content) => {
      const target = directory === "." || directory === "" ? ".gitignore" : join(directory, ".gitignore");
      await writeRaw(target, content);
      gitignoreRules.push(...parseGitignoreRules(directory, content));
    },
    writeReuseFixture: async (inputs) => {
      await writeSourceReuseFixture({
        literal: inputs.reuseLiteral,
        sourceFile: inputs.reuseSourceFile,
        testFile: inputs.reuseTestFile,
      });
      await writeRaw(inputs.dupeFirstTestFile, buildStringAssertion(inputs.dupeLiteral));
      await writeRaw(inputs.dupeSecondTestFile, buildStringAssertion(inputs.dupeLiteral));
    },
    writeSourceReuseFixture,
    writeSourceReuseFixtures,
    writePathScopedSourceReuseFixture: (inputs) => writeSourceReuseFixtures([inputs.included, inputs.excluded]),
    writeRaw,
  };

  return {
    env,
    dispose: () => {
      active = false;
      storedFiles.clear();
      storedDirs.clear();
    },
  };
}

export async function withLiteralFixtureEnv<T>(
  config: LiteralFixtureConfig,
  callback: (env: LiteralFixtureEnv) => Promise<T>,
): Promise<T> {
  const { env, dispose } = createInMemoryLiteralFixtureEnv();
  try {
    const configFile = configFileForFormat(env.productDir, DEFAULT_CONFIG_FILE_FORMAT);
    const serialized = serializeConfigFileSections(configFile.format, config);
    if (!serialized.ok) {
      throw new Error(serialized.error);
    }
    await env.writeRaw(configFile.filename, serialized.value);
    return await callback(env);
  } finally {
    dispose();
  }
}

export async function captureReuseFixtureFiles(
  inputs: LiteralReuseFixtureInputs,
): Promise<Record<string, string>> {
  const captured: Record<string, string> = {};
  await withLiteralFixtureEnv(literalEmptyConfig(), async (env) => {
    await env.writeReuseFixture(inputs);
    for (
      const path of [
        inputs.reuseSourceFile,
        inputs.reuseTestFile,
        inputs.dupeFirstTestFile,
        inputs.dupeSecondTestFile,
      ]
    ) {
      captured[path] = await env.readFile(path);
    }
  });
  return captured;
}
