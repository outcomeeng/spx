import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { PACKAGE_MANIFEST } from "@/commands/release/package-manifest";
import { SPEC_NEXT_MESSAGE } from "@/commands/spec/next";
import { OUTPUT_FORMAT } from "@/commands/spec/status";
import { CONFIG_FILENAMES, DEFAULT_CONFIG_FILENAME } from "@/config";
import { SPEC_DOMAIN_CLI } from "@/interfaces/cli/spec";
import { NODE_STATUS_FILENAME } from "@/lib/node-status";
import {
  KIND_REGISTRY,
  SPEC_CONTEXT_ENTRY_TYPE,
  SPEC_CONTEXT_FRAME,
  SPEC_CONTEXT_MANIFEST_SCHEMA_VERSION,
  SPEC_TREE_CONFIG,
} from "@/lib/spec-tree";
import { ERROR_CODE_NOT_FOUND } from "@/lib/state-store";
import { PYTHON_MARKER, TYPESCRIPT_MARKER } from "@/validation/discovery/language-finder";
import {
  RETIRED_SPEC_CONTEXT_CONTENT_FIXTURE,
  specCliApplyProtectionFixture,
  specCliContextTargetFixture,
  specCliDeclaredStatusRows,
  specCliUnsupportedStatusFormatFixture,
} from "@testing/generators/spec-tree/spec-cli";
import { RETIRED_SPEC_APPLY_FIXTURE, specTreeFixtureNodeDirectoryName } from "@testing/generators/spec-tree/spec-tree";
import {
  installSpecCliProductConfigFixture,
  runIsolatedEscapeWriteProbe,
  runIsolatedNetworkAttemptProbe,
  runSpecCli,
  runSpecCliWithIsolation,
} from "@testing/harnesses/spec/built-cli";
import {
  contextListManifest,
  contextShowEntries,
  documentPaths,
  parseContextEntries,
  parseContextManifest,
} from "@testing/harnesses/spec/context";
import { createSpecCliContractWorkspace, type SpecCliContractWorkspace } from "@testing/harnesses/spec/real-context";

describe("spx spec process contract", () => {
  let workspace: SpecCliContractWorkspace | undefined;

  function requireWorkspace(): SpecCliContractWorkspace {
    if (workspace === undefined) {
      throw new Error("Spec CLI contract workspace was not initialized");
    }
    return workspace;
  }

  beforeAll(async () => {
    workspace = await createSpecCliContractWorkspace();
  });

  afterAll(async () => {
    await workspace?.dispose();
  });

  it("routes status through the packaged executable", async () => {
    const { minimal: env } = requireWorkspace();
    const result = await runSpecCli(env.productDir, SPEC_DOMAIN_CLI.COMMAND, SPEC_DOMAIN_CLI.STATUS_COMMAND);
    expect(result.exitCode).toBe(0);
    // The spec's observable is each node's id and derived state reaching
    // the caller, not the private row shape the renderer composes.
    const expectedRows = specCliDeclaredStatusRows(env.fixture);
    expect(result.stdout.split("\n")).toHaveLength(expectedRows.length);
    for (const row of expectedRows) {
      expect(result.stdout).toContain(row.nodeId);
      expect(result.stdout).toContain(row.state);
    }
  });

  it("accepts the status --update flag through the packaged executable", async () => {
    const { statusUpdate: env } = requireWorkspace();
    const result = await runSpecCli(
      env.productDir,
      SPEC_DOMAIN_CLI.COMMAND,
      SPEC_DOMAIN_CLI.STATUS_COMMAND,
      SPEC_DOMAIN_CLI.UPDATE_OPTION,
    );
    expect(result.exitCode, result.stderr).toBe(0);
    // The spec's observable is each node's id and derived state reaching
    // the caller, not the private row shape the renderer composes.
    const expectedRows = specCliDeclaredStatusRows(env.fixture);
    expect(result.stdout.split("\n")).toHaveLength(expectedRows.length);
    for (const row of expectedRows) {
      expect(result.stdout).toContain(row.nodeId);
      expect(result.stdout).toContain(row.state);
    }
  });

  it("routes next through the packaged executable", async () => {
    const { minimal: env } = requireWorkspace();
    const result = await runSpecCli(env.productDir, SPEC_DOMAIN_CLI.COMMAND, SPEC_DOMAIN_CLI.NEXT_COMMAND);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain(SPEC_NEXT_MESSAGE.HEADING);
    // The selected node is the root itself: its directory is named, and its
    // child's directory — whose path also carries the root's — is not.
    expect(result.stdout).toContain(specTreeFixtureNodeDirectoryName(KIND_REGISTRY, env.fixture.root));
    expect(result.stdout).not.toContain(specTreeFixtureNodeDirectoryName(KIND_REGISTRY, env.fixture.child));
  });

  it("routes context list through the packaged executable as the structural manifest command", async () => {
    const { methodology: env } = requireWorkspace();
    const target = specTreeFixtureNodeDirectoryName(KIND_REGISTRY, env.fixture.root);
    const execution = await runSpecCliWithIsolation(
      env.productDir,
      SPEC_DOMAIN_CLI.COMMAND,
      SPEC_DOMAIN_CLI.CONTEXT_COMMAND,
      SPEC_DOMAIN_CLI.CONTEXT_LIST_COMMAND,
      target,
      SPEC_DOMAIN_CLI.JSON_OPTION,
    );
    expect(execution.result.exitCode, execution.result.stderr).toBe(0);
    const manifest = parseContextManifest(execution.result.stdout);
    expect(manifest.schemaVersion).toBe(SPEC_CONTEXT_MANIFEST_SCHEMA_VERSION);
    // The manifest names the resolved product directory, so the in-process
    // oracle runs from the same resolved path the executable resolved.
    expect(manifest).toEqual(await contextListManifest({ targets: [target], cwd: execution.productDirectory }));
  });

  it("renders targetless discovery through the packaged executable in JSON and text", async () => {
    const { methodology: env } = requireWorkspace();
    const snapshot = await env.readFilesystemSnapshot();
    const json = await runSpecCli(
      env.productDir,
      SPEC_DOMAIN_CLI.COMMAND,
      SPEC_DOMAIN_CLI.CONTEXT_COMMAND,
      SPEC_DOMAIN_CLI.CONTEXT_SHOW_COMMAND,
      SPEC_DOMAIN_CLI.JSON_OPTION,
    );
    expect(json.exitCode, json.stderr).toBe(0);
    const entries = parseContextEntries(json.stdout);
    expect(entries[0]?.path).toBe(snapshot.product?.ref?.path);
    expect(entries).toEqual(await contextShowEntries({ targets: [], cwd: env.productDir }));
    const text = await runSpecCli(
      env.productDir,
      SPEC_DOMAIN_CLI.COMMAND,
      SPEC_DOMAIN_CLI.CONTEXT_COMMAND,
      SPEC_DOMAIN_CLI.CONTEXT_SHOW_COMMAND,
    );
    expect(text.exitCode, text.stderr).toBe(0);
    expect(text.stdout.startsWith(`<${SPEC_CONTEXT_FRAME.DOCUMENT}`)).toBe(true);
    for (const entry of entries) {
      expect(text.stdout).toContain(entry.path);
      if (entry.type === SPEC_CONTEXT_ENTRY_TYPE.DOCUMENT) expect(text.stdout).toContain(entry.content);
    }
  });

  it("renders targeted context for a suffix operand with a trailing separator in JSON and text", async () => {
    const { methodology: env } = requireWorkspace();
    const snapshot = await env.readFilesystemSnapshot();
    const target = snapshot.allNodes.find((node) => node.parentId !== undefined) ?? snapshot.allNodes[0];
    const fixture = specCliContextTargetFixture(snapshot, target);
    const json = await runSpecCli(
      env.productDir,
      SPEC_DOMAIN_CLI.COMMAND,
      SPEC_DOMAIN_CLI.CONTEXT_COMMAND,
      SPEC_DOMAIN_CLI.CONTEXT_SHOW_COMMAND,
      fixture.invocationTarget,
      SPEC_DOMAIN_CLI.JSON_OPTION,
    );
    expect(json.exitCode, json.stderr).toBe(0);
    const entries = parseContextEntries(json.stdout);
    expect(documentPaths(entries)).toContain(target.ref?.path);
    expect(entries).toEqual(await contextShowEntries({ targets: [fixture.expectedTarget], cwd: env.productDir }));
    const text = await runSpecCli(
      env.productDir,
      SPEC_DOMAIN_CLI.COMMAND,
      SPEC_DOMAIN_CLI.CONTEXT_COMMAND,
      SPEC_DOMAIN_CLI.CONTEXT_SHOW_COMMAND,
      fixture.invocationTarget,
    );
    expect(text.exitCode, text.stderr).toBe(0);
    for (const entry of entries) {
      expect(text.stdout).toContain(entry.path);
      if (entry.type === SPEC_CONTEXT_ENTRY_TYPE.DOCUMENT) expect(text.stdout).toContain(entry.content);
    }
  });

  it("rejects the retired --content option on show before any output", async () => {
    const { methodology: env } = requireWorkspace();
    const target = specTreeFixtureNodeDirectoryName(KIND_REGISTRY, env.fixture.root);
    const result = await runSpecCli(
      env.productDir,
      SPEC_DOMAIN_CLI.COMMAND,
      SPEC_DOMAIN_CLI.CONTEXT_COMMAND,
      SPEC_DOMAIN_CLI.CONTEXT_SHOW_COMMAND,
      target,
      RETIRED_SPEC_CONTEXT_CONTENT_FIXTURE.option,
    );
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain(RETIRED_SPEC_CONTEXT_CONTENT_FIXTURE.option);
    expect(result.stdout).toHaveLength(0);
  });

  it("rejects an unsupported status output format", async () => {
    const { minimal: env } = requireWorkspace();
    const fixture = specCliUnsupportedStatusFormatFixture(env.fixture);
    const result = await runSpecCli(
      env.productDir,
      SPEC_DOMAIN_CLI.COMMAND,
      SPEC_DOMAIN_CLI.STATUS_COMMAND,
      SPEC_DOMAIN_CLI.FORMAT_OPTION_FLAG,
      fixture.format,
    );
    expect(result.exitCode).toBe(1);
    // The diagnostic names the rejected token and every accepted format;
    // its sentence shape belongs to the descriptor, not to this evidence.
    for (const named of fixture.namedValues) expect(result.stderr).toContain(named);
  });

  it("rejects config-writing apply routing without modifying product configuration", async () => {
    const { applyProtection: env } = requireWorkspace();
    const fixture = specCliApplyProtectionFixture(env.fixture);
    await env.writeRaw(RETIRED_SPEC_APPLY_FIXTURE.excludeFile, fixture.excludeContent);
    await env.writeRaw(RETIRED_SPEC_APPLY_FIXTURE.pythonConfigFile, fixture.pythonConfigContent);
    const before = await Promise.all(fixture.protectedPaths.map((path) => env.readFile(path)));
    const result = await runSpecCli(env.productDir, SPEC_DOMAIN_CLI.COMMAND, RETIRED_SPEC_APPLY_FIXTURE.command);
    expect(result.exitCode).toBe(1);
    expect(result.stdout).toHaveLength(0);
    expect(result.stderr).toContain(RETIRED_SPEC_APPLY_FIXTURE.command);
    await expect(Promise.all(fixture.protectedPaths.map((path) => env.readFile(path)))).resolves.toEqual(before);
  });

  it("leaves every product configuration file untouched while status --update writes node status and apply routing is attempted", async () => {
    const { configProtection: env } = requireWorkspace();
    await installSpecCliProductConfigFixture(env.productDir, [PACKAGE_MANIFEST, PYTHON_MARKER, TYPESCRIPT_MARKER]);
    await env.writeRaw(
      RETIRED_SPEC_APPLY_FIXTURE.excludeFile,
      specCliApplyProtectionFixture(env.fixture).excludeContent,
    );
    const rootStatusPath = join(
      SPEC_TREE_CONFIG.ROOT_DIRECTORY,
      specTreeFixtureNodeDirectoryName(KIND_REGISTRY, env.fixture.root),
      NODE_STATUS_FILENAME,
    );
    const presentConfigFiles = [DEFAULT_CONFIG_FILENAME, PACKAGE_MANIFEST, PYTHON_MARKER, TYPESCRIPT_MARKER];
    const absentConfigFiles = Object.values(CONFIG_FILENAMES).filter((name) => name !== DEFAULT_CONFIG_FILENAME);
    const before = await Promise.all(presentConfigFiles.map((path) => env.readFile(path)));
    await expect(env.readFile(rootStatusPath)).rejects.toMatchObject({ code: ERROR_CODE_NOT_FOUND });

    // Conforming write: the spec domain's status writer runs and records node
    // status, proving a write path executed under this observation.
    const update = await runSpecCli(
      env.productDir,
      SPEC_DOMAIN_CLI.COMMAND,
      SPEC_DOMAIN_CLI.STATUS_COMMAND,
      SPEC_DOMAIN_CLI.UPDATE_OPTION,
    );
    expect(update.exitCode, update.stderr).toBe(0);
    await expect(env.readFile(rootStatusPath)).resolves.toBeDefined();

    // Violating request: the retired config-writing apply routing over an
    // EXCLUDE file and a pytest configuration it once rewrote.
    const apply = await runSpecCli(env.productDir, SPEC_DOMAIN_CLI.COMMAND, RETIRED_SPEC_APPLY_FIXTURE.command);
    expect(apply.exitCode).not.toBe(0);

    await expect(Promise.all(presentConfigFiles.map((path) => env.readFile(path)))).resolves.toEqual(before);
    for (const absent of absentConfigFiles) {
      await expect(env.readFile(absent)).rejects.toMatchObject({ code: ERROR_CODE_NOT_FOUND });
    }
  });

  it("invokes the packaged executable hermetically while the guard blocks outbound network and outside-directory writes", async () => {
    const { minimal: env } = requireWorkspace();
    const execution = await runSpecCliWithIsolation(
      env.productDir,
      SPEC_DOMAIN_CLI.COMMAND,
      SPEC_DOMAIN_CLI.STATUS_COMMAND,
      SPEC_DOMAIN_CLI.FORMAT_OPTION_FLAG,
      OUTPUT_FORMAT.JSON,
    );
    expect(execution.result.exitCode, execution.result.stderr).toBe(0);
    expect(execution.networkAttempts).toEqual([]);
    expect(() => JSON.parse(execution.result.stdout)).not.toThrow();

    // Violating probes under the identical guard prove the guard records an
    // outbound network attempt and denies a write outside the product directory.
    const networkProbe = await runIsolatedNetworkAttemptProbe(env.productDir);
    expect(networkProbe.result.exitCode).not.toBe(0);
    expect(networkProbe.networkAttempts.length).toBeGreaterThan(0);

    const writeProbe = await runIsolatedEscapeWriteProbe(env.productDir);
    expect(writeProbe.result.exitCode).not.toBe(0);
    expect(writeProbe.escapeFileExists).toBe(false);
  });
});
