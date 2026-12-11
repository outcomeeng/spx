import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";

import { configFileForFormat, DEFAULT_CONFIG_FILE_FORMAT, serializeConfigFileSections } from "@/config/index";
import { TYPESCRIPT_MARKER } from "@/validation/discovery/index";
import type {
  LiteralPathScopedSourceReuseFixtureInputs,
  LiteralReuseFixtureInputs,
  LiteralSourceReuseFixtureInputs,
} from "@testing/generators/literal/literal";
import { buildStringAssertion, buildStringDeclaration } from "@testing/generators/literal/snippets";
import { withGitWorktreeEnv } from "@testing/harnesses/git-worktree/git-worktree";

const EMPTY_TSCONFIG_CONTENT = "{}\n";

export interface RealLiteralFixtureEnv {
  readonly productDir: string;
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

export async function withRealLiteralFixtureEnv<T>(
  config: Record<string, unknown>,
  callback: (env: RealLiteralFixtureEnv) => Promise<T>,
): Promise<T> {
  const NOT_SET = Symbol("withRealLiteralFixtureEnv.callback-not-completed");
  let captured: T | typeof NOT_SET = NOT_SET;
  await withGitWorktreeEnv(async (gitEnv) => {
    const configFile = configFileForFormat(gitEnv.productDir, DEFAULT_CONFIG_FILE_FORMAT);
    const serialized = serializeConfigFileSections(configFile.format, config);
    if (!serialized.ok) {
      throw new Error(serialized.error);
    }
    await gitEnv.writeUntracked(configFile.filename, serialized.value);
    const env = createRealLiteralFixtureEnv(gitEnv);
    captured = await callback(env);
  });
  if (captured === NOT_SET) {
    throw new Error("withRealLiteralFixtureEnv: callback did not complete");
  }
  return captured;
}

type RealLiteralFixtureGitEnv = {
  readonly productDir: string;
  writeGitignore(directory: string, content: string): Promise<void>;
  writeUntracked(relativePath: string, content: string): Promise<void>;
};

function createRealLiteralFixtureEnv(gitEnv: RealLiteralFixtureGitEnv): RealLiteralFixtureEnv {
  const writeSourceReuseFixture = async (inputs: LiteralSourceReuseFixtureInputs): Promise<void> => {
    await gitEnv.writeUntracked(TYPESCRIPT_MARKER, EMPTY_TSCONFIG_CONTENT);
    await gitEnv.writeUntracked(inputs.sourceFile, buildStringDeclaration(inputs.literal));
    await gitEnv.writeUntracked(inputs.testFile, buildStringAssertion(inputs.literal));
  };
  const writeSourceReuseFixtures = async (inputs: readonly LiteralSourceReuseFixtureInputs[]): Promise<void> => {
    for (const fixture of inputs) {
      await writeSourceReuseFixture(fixture);
    }
  };
  return {
    productDir: gitEnv.productDir,
    readFile: (relativePath) => readFile(join(gitEnv.productDir, relativePath), "utf8"),
    removeFile: (relativePath) => rm(join(gitEnv.productDir, relativePath), { force: true }),
    writeTsConfigMarker: () => gitEnv.writeUntracked(TYPESCRIPT_MARKER, EMPTY_TSCONFIG_CONTENT),
    writeSourceFile: (relativePath, value) => gitEnv.writeUntracked(relativePath, buildStringDeclaration(value)),
    writeTestFile: (relativePath, value) => gitEnv.writeUntracked(relativePath, buildStringAssertion(value)),
    writeGitignore: (directory, content) => gitEnv.writeGitignore(directory, content),
    writeReuseFixture: async (inputs) => {
      await writeSourceReuseFixture({
        literal: inputs.reuseLiteral,
        sourceFile: inputs.reuseSourceFile,
        testFile: inputs.reuseTestFile,
      });
      await gitEnv.writeUntracked(inputs.dupeFirstTestFile, buildStringAssertion(inputs.dupeLiteral));
      await gitEnv.writeUntracked(inputs.dupeSecondTestFile, buildStringAssertion(inputs.dupeLiteral));
    },
    writeSourceReuseFixture,
    writeSourceReuseFixtures,
    writePathScopedSourceReuseFixture: (inputs) => writeSourceReuseFixtures([inputs.included, inputs.excluded]),
    writeRaw: (relativePath, content) => gitEnv.writeUntracked(relativePath, content),
  };
}
