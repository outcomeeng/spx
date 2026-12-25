/**
 * Level-2 harness that runs the temp-directory primitive and the spec-tree test environment once,
 * and records what a test of them reads.
 *
 * @module harnesses/test-environment/environment-observations
 */

import { existsSync } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";

import { configFileForFormat, DEFAULT_CONFIG_FILE_FORMAT, parseConfigFileSections } from "@/config/index";
import type { Config, Result } from "@/config/types";
import { FILE_TREE_TEXT_ENCODING } from "@/lib/file-system/file-tree";
import { KIND_REGISTRY, type SpecTreeSnapshot } from "@/lib/spec-tree";
import { MINIMAL_SPEC_TREE_CONFIG } from "@testing/generators/config/config";
import { CONFIG_TEST_GENERATOR, sampleConfigTestValue } from "@testing/generators/config/descriptors";
import { sampleGeneratedValue } from "@testing/generators/sample";
import {
  type GeneratedWriteCase,
  type SpecTreeFixture,
  TEST_ENVIRONMENT_GENERATOR,
} from "@testing/generators/test-environment/test-environment";
import { withTestEnv } from "@testing/harnesses/spec-tree/spec-tree";
import { readMaterializedSpecTree } from "@testing/harnesses/spec-tree/spec-tree-env";
import { withOutsideDirectory } from "@testing/harnesses/test-environment/outside-directory";
import { removeTempDir, withTempDir } from "@testing/harnesses/with-temp-dir";

const SUSPENSIONS = 3;

/** One temp directory, as its callback and the test after it see it. */
export interface DirectoryObservation {
  readonly path: string;
  readonly underTempRoot: boolean;
  readonly existedDuringCallback: boolean;
  readonly existsAfterwards: boolean;
}

/** A callback that rejected, and what the caller received. */
export interface RejectionObservation {
  readonly thrown: unknown;
  readonly received: unknown;
  readonly directory: DirectoryObservation;
}

/** One file a helper wrote, as the environment and the file system read it back. */
export interface WriteObservation {
  readonly expected: string;
  readonly throughEnvironment: string;
  readonly throughFileSystem: string;
}

/** One of two environments that ran in parallel. */
export interface ParallelObservation {
  readonly path: string;
  readonly fileName: string;
  /** The names in the directory once both environments had written. */
  readonly names: readonly string[];
}

export interface EnvironmentObservations {
  /** The temp-directory primitive. */
  readonly primitive: {
    readonly payload: string;
    readonly result: string;
    readonly returned: DirectoryObservation;
    readonly rejected: RejectionObservation;
  };
  /** The spec-tree environment, whose callback returned. */
  readonly environment: {
    readonly directory: DirectoryObservation;
    readonly config: Result<Config>;
    readonly writes: readonly WriteObservation[];
    readonly tree: SpecTreeFixture;
    readonly snapshot: SpecTreeSnapshot;
  };
  readonly rejections: readonly RejectionObservation[];
  /** Nested environments, each seen once the inner callback has returned. */
  readonly nested: { readonly innerExists: boolean; readonly outerExists: boolean; readonly distinct: boolean };
  /** The directories of a callback that returns at once, one that throws at once and one that suspends. */
  readonly removed: readonly DirectoryObservation[];
  readonly parallel: readonly ParallelObservation[];
  /** A directory outside the temp root the primitive was asked to remove. */
  readonly outside: { readonly refused: boolean; readonly intact: boolean };
}

interface SeenDirectory {
  readonly path: string;
  readonly existedDuringCallback: boolean;
}

async function see(path: string): Promise<SeenDirectory> {
  return { path, existedDuringCallback: (await stat(path)).isDirectory() };
}

function observe(seen: SeenDirectory | undefined): DirectoryObservation {
  if (seen === undefined) throw new Error("the environment ran no callback");
  return {
    ...seen,
    underTempRoot: seen.path.startsWith(`${resolve(tmpdir())}${sep}`),
    existsAfterwards: existsSync(seen.path),
  };
}

async function observePrimitive(): Promise<EnvironmentObservations["primitive"]> {
  const prefix = sampleConfigTestValue(CONFIG_TEST_GENERATOR.tempPrefix());
  const payload = sampleConfigTestValue(CONFIG_TEST_GENERATOR.key());
  const seen: SeenDirectory[] = [];
  const result = await withTempDir(prefix, async (path) => {
    seen.push(await see(path));
    return payload;
  });
  const returned = observe(seen.at(0));
  const thrown = sampleGeneratedValue(TEST_ENVIRONMENT_GENERATOR.callbackError());
  const received: unknown = await withTempDir(prefix, async (path) => {
    seen.push(await see(path));
    throw thrown;
  }).catch((error: unknown) => error);
  return { payload, result, returned, rejected: { thrown, received, directory: observe(seen.at(1)) } };
}

async function observeWrite(productDir: string, written: GeneratedWriteCase, read: string): Promise<WriteObservation> {
  return {
    expected: written.contents,
    throughEnvironment: read,
    throughFileSystem: await readFile(join(productDir, written.fixturePath), FILE_TREE_TEXT_ENCODING),
  };
}

async function observeEnvironment(): Promise<EnvironmentObservations["environment"]> {
  const cases = sampleGeneratedValue(TEST_ENVIRONMENT_GENERATOR.helperCases(KIND_REGISTRY));
  const tree = sampleGeneratedValue(TEST_ENVIRONMENT_GENERATOR.specTreeOfEveryKind(KIND_REGISTRY));
  const seen: SeenDirectory[] = [];
  const observed = await withTestEnv(MINIMAL_SPEC_TREE_CONFIG, async (env) => {
    const { productDir } = env;
    seen.push(await see(productDir));
    const configFile = configFileForFormat(productDir, DEFAULT_CONFIG_FILE_FORMAT);
    const raw = await readFile(configFile.path, FILE_TREE_TEXT_ENCODING);
    const snapshot = await readMaterializedSpecTree(env, tree.entries);
    await env.writeNode(cases.node.fixturePath, cases.node.contents);
    await env.writeDecision(cases.decision.fixturePath, cases.decision.contents);
    await env.writeRaw(cases.raw.fixturePath, cases.raw.contents);
    const writes: WriteObservation[] = [];
    for (const written of [cases.node, cases.decision, cases.raw]) {
      writes.push(await observeWrite(productDir, written, await env.readFile(written.fixturePath)));
    }
    return {
      config: parseConfigFileSections(configFileForFormat(productDir, DEFAULT_CONFIG_FILE_FORMAT, raw)),
      writes,
      tree,
      snapshot,
    };
  });
  return { ...observed, directory: observe(seen.at(0)) };
}

async function observeRejection(thrown: unknown): Promise<RejectionObservation> {
  const seen: SeenDirectory[] = [];
  const received: unknown = await withTestEnv(MINIMAL_SPEC_TREE_CONFIG, async (env) => {
    seen.push(await see(env.productDir));
    throw thrown;
  }).catch((error: unknown) => error);
  return { thrown, received, directory: observe(seen.at(0)) };
}

function observeNested(): Promise<EnvironmentObservations["nested"]> {
  return withTestEnv(MINIMAL_SPEC_TREE_CONFIG, async (outer) => {
    const innerDir = await withTestEnv(MINIMAL_SPEC_TREE_CONFIG, async (inner) => inner.productDir);
    return {
      innerExists: existsSync(innerDir),
      outerExists: existsSync(outer.productDir),
      distinct: innerDir !== outer.productDir,
    };
  });
}

async function observeRemoved(): Promise<readonly DirectoryObservation[]> {
  const atOnce: SeenDirectory[] = [];
  await withTestEnv(MINIMAL_SPEC_TREE_CONFIG, async (env) => {
    atOnce.push(await see(env.productDir));
  });
  const rejected = await observeRejection(sampleGeneratedValue(TEST_ENVIRONMENT_GENERATOR.callbackError()));
  const suspended: SeenDirectory[] = [];
  await withTestEnv(MINIMAL_SPEC_TREE_CONFIG, async (env) => {
    suspended.push(await see(env.productDir));
    for (let count = 0; count < SUSPENSIONS; count += 1) await new Promise((resume) => setImmediate(resume));
  });
  return [observe(atOnce.at(0)), rejected.directory, observe(suspended.at(0))];
}

async function observeParallel(): Promise<readonly ParallelObservation[]> {
  const names = sampleGeneratedValue(TEST_ENVIRONMENT_GENERATOR.parallelFileNames());
  let written = 0;
  let announceBoth: () => void = () => undefined;
  const bothWritten = new Promise<void>((resolve) => {
    announceBoth = resolve;
  });
  return Promise.all(
    names.map((fileName) =>
      withTestEnv(MINIMAL_SPEC_TREE_CONFIG, async (env) => {
        await env.writeRaw(fileName, fileName);
        written += 1;
        if (written === names.length) announceBoth();
        await bothWritten;
        return { path: env.productDir, fileName, names: await readdir(env.productDir) };
      })
    ),
  );
}

function observeOutside(): Promise<EnvironmentObservations["outside"]> {
  return withOutsideDirectory(async (directory) => {
    const refused = await removeTempDir(directory.path).then(() => false, () => true);
    return { refused, intact: directory.isIntact() };
  });
}

/** Runs every environment case once. */
export async function observeTestEnvironments(): Promise<EnvironmentObservations> {
  return {
    primitive: await observePrimitive(),
    environment: await observeEnvironment(),
    rejections: [
      await observeRejection(sampleGeneratedValue(TEST_ENVIRONMENT_GENERATOR.callbackError())),
      await observeRejection(sampleGeneratedValue(TEST_ENVIRONMENT_GENERATOR.nonErrorRejection())),
    ],
    nested: await observeNested(),
    removed: await observeRemoved(),
    parallel: await observeParallel(),
    outside: await observeOutside(),
  };
}
