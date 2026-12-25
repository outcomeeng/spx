import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { SPEC_NEXT_MESSAGE } from "@/commands/spec/next";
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
import { MINIMAL_SPEC_TREE_CONFIG } from "@testing/generators/config/config";
import {
  RETIRED_SPEC_CONTEXT_CONTENT_FIXTURE,
  specCliApplyProtectionFixture,
  specCliContextTargetFixture,
  specCliDeclaredStatusRows,
  specCliProtectedConfigFiles,
  specCliUnsupportedStatusFormatFixture,
} from "@testing/generators/spec-tree/spec-cli";
import { RETIRED_SPEC_APPLY_FIXTURE, specTreeFixtureNodeDirectoryName } from "@testing/generators/spec-tree/spec-tree";
import {
  contextListManifest,
  contextShowEntries,
  documentPaths,
  methodologyDeclaredConfig,
  parseContextEntries,
  parseContextManifest,
  runSpecDescriptor,
} from "@testing/harnesses/spec/context";
import { withInMemoryContextEnv } from "@testing/harnesses/spec/in-memory-context";

describe("spx spec CLI contract in memory", () => {
  it("accepts the status --update flag through the spec CLI descriptor", async () => {
    await withInMemoryContextEnv(MINIMAL_SPEC_TREE_CONFIG, async (env) => {
      await env.materialize();
      const result = await runSpecDescriptor(
        { productDir: env.productDir, statusCollaborators: env.statusCollaborators },
        SPEC_DOMAIN_CLI.COMMAND,
        SPEC_DOMAIN_CLI.STATUS_COMMAND,
        SPEC_DOMAIN_CLI.UPDATE_OPTION,
      );
      expect(result.exitCode, result.stderr).toBeUndefined();
      // The spec's observable is each node's id and derived state reaching
      // the caller, not the private row shape the renderer composes.
      const expectedRows = specCliDeclaredStatusRows(env.fixture);
      expect(result.stdout.trimEnd().split("\n")).toHaveLength(expectedRows.length);
      for (const row of expectedRows) {
        expect(result.stdout).toContain(row.nodeId);
        expect(result.stdout).toContain(row.state);
      }
    });
  });

  it("routes next through the spec CLI descriptor", async () => {
    await withInMemoryContextEnv(MINIMAL_SPEC_TREE_CONFIG, async (env) => {
      await env.materialize();
      const result = await runSpecDescriptor(
        { productDir: env.productDir, statusCollaborators: env.statusCollaborators },
        SPEC_DOMAIN_CLI.COMMAND,
        SPEC_DOMAIN_CLI.NEXT_COMMAND,
      );
      expect(result.exitCode, result.stderr).toBeUndefined();
      expect(result.stdout).toContain(SPEC_NEXT_MESSAGE.HEADING);
      // The selected node is the root itself: its directory is named, and its
      // child's directory — whose path also carries the root's — is not.
      expect(result.stdout).toContain(specTreeFixtureNodeDirectoryName(KIND_REGISTRY, env.fixture.root));
      expect(result.stdout).not.toContain(specTreeFixtureNodeDirectoryName(KIND_REGISTRY, env.fixture.child));
    });
  });

  it("routes context list through the spec CLI descriptor as the structural manifest command", async () => {
    await withInMemoryContextEnv(methodologyDeclaredConfig(), async (env) => {
      await env.materialize();
      const target = specTreeFixtureNodeDirectoryName(KIND_REGISTRY, env.fixture.root);
      const result = await runSpecDescriptor(
        { productDir: env.productDir, collaborators: env.collaborators },
        SPEC_DOMAIN_CLI.COMMAND,
        SPEC_DOMAIN_CLI.CONTEXT_COMMAND,
        SPEC_DOMAIN_CLI.CONTEXT_LIST_COMMAND,
        target,
        SPEC_DOMAIN_CLI.JSON_OPTION,
      );
      expect(result.exitCode, result.stderr).toBeUndefined();
      const manifest = parseContextManifest(result.stdout);
      expect(manifest.schemaVersion).toBe(SPEC_CONTEXT_MANIFEST_SCHEMA_VERSION);
      expect(manifest).toEqual(
        await contextListManifest({ ...env.collaborators, targets: [target], cwd: env.productDir }),
      );
    });
  });

  it("renders targetless discovery through the spec CLI descriptor in JSON and text", async () => {
    await withInMemoryContextEnv(methodologyDeclaredConfig(), async (env) => {
      await env.materialize();
      const snapshot = await env.readFilesystemSnapshot();
      const context = { productDir: env.productDir, collaborators: env.collaborators };
      const json = await runSpecDescriptor(
        context,
        SPEC_DOMAIN_CLI.COMMAND,
        SPEC_DOMAIN_CLI.CONTEXT_COMMAND,
        SPEC_DOMAIN_CLI.CONTEXT_SHOW_COMMAND,
        SPEC_DOMAIN_CLI.JSON_OPTION,
      );
      expect(json.exitCode, json.stderr).toBeUndefined();
      const entries = parseContextEntries(json.stdout);
      expect(entries[0]?.path).toBe(snapshot.product?.ref?.path);
      expect(entries).toEqual(await contextShowEntries({ ...env.collaborators, targets: [], cwd: env.productDir }));
      const text = await runSpecDescriptor(
        context,
        SPEC_DOMAIN_CLI.COMMAND,
        SPEC_DOMAIN_CLI.CONTEXT_COMMAND,
        SPEC_DOMAIN_CLI.CONTEXT_SHOW_COMMAND,
      );
      expect(text.exitCode, text.stderr).toBeUndefined();
      expect(text.stdout.startsWith(`<${SPEC_CONTEXT_FRAME.DOCUMENT}`)).toBe(true);
      for (const entry of entries) {
        expect(text.stdout).toContain(entry.path);
        if (entry.type === SPEC_CONTEXT_ENTRY_TYPE.DOCUMENT) expect(text.stdout).toContain(entry.content);
      }
    });
  });

  it("renders targeted context for a suffix operand with a trailing separator in JSON and text", async () => {
    await withInMemoryContextEnv(methodologyDeclaredConfig(), async (env) => {
      await env.materialize();
      const snapshot = await env.readFilesystemSnapshot();
      const target = snapshot.allNodes.find((node) => node.parentId !== undefined) ?? snapshot.allNodes[0];
      const fixture = specCliContextTargetFixture(snapshot, target);
      const context = { productDir: env.productDir, collaborators: env.collaborators };
      const json = await runSpecDescriptor(
        context,
        SPEC_DOMAIN_CLI.COMMAND,
        SPEC_DOMAIN_CLI.CONTEXT_COMMAND,
        SPEC_DOMAIN_CLI.CONTEXT_SHOW_COMMAND,
        fixture.invocationTarget,
        SPEC_DOMAIN_CLI.JSON_OPTION,
      );
      expect(json.exitCode, json.stderr).toBeUndefined();
      const entries = parseContextEntries(json.stdout);
      expect(documentPaths(entries)).toContain(target.ref?.path);
      expect(entries).toEqual(
        await contextShowEntries({ ...env.collaborators, targets: [fixture.expectedTarget], cwd: env.productDir }),
      );
      const text = await runSpecDescriptor(
        context,
        SPEC_DOMAIN_CLI.COMMAND,
        SPEC_DOMAIN_CLI.CONTEXT_COMMAND,
        SPEC_DOMAIN_CLI.CONTEXT_SHOW_COMMAND,
        fixture.invocationTarget,
      );
      expect(text.exitCode, text.stderr).toBeUndefined();
      for (const entry of entries) {
        expect(text.stdout).toContain(entry.path);
        if (entry.type === SPEC_CONTEXT_ENTRY_TYPE.DOCUMENT) expect(text.stdout).toContain(entry.content);
      }
    });
  });

  it("rejects the retired --content option on show before any output", async () => {
    await withInMemoryContextEnv(methodologyDeclaredConfig(), async (env) => {
      await env.materialize();
      const target = specTreeFixtureNodeDirectoryName(KIND_REGISTRY, env.fixture.root);
      const result = await runSpecDescriptor(
        { productDir: env.productDir, collaborators: env.collaborators },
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
  });

  it("rejects an unsupported status output format", async () => {
    await withInMemoryContextEnv(MINIMAL_SPEC_TREE_CONFIG, async (env) => {
      await env.materialize();
      const fixture = specCliUnsupportedStatusFormatFixture(env.fixture);
      const result = await runSpecDescriptor(
        { productDir: env.productDir, statusCollaborators: env.statusCollaborators },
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
  });

  it("rejects config-writing apply routing without modifying product configuration", async () => {
    await withInMemoryContextEnv(MINIMAL_SPEC_TREE_CONFIG, async (env) => {
      await env.materialize();
      const fixture = specCliApplyProtectionFixture(env.fixture);
      await env.writeRaw(RETIRED_SPEC_APPLY_FIXTURE.excludeFile, fixture.excludeContent);
      await env.writeRaw(RETIRED_SPEC_APPLY_FIXTURE.pythonConfigFile, fixture.pythonConfigContent);
      const before = await Promise.all(fixture.protectedPaths.map((path) => env.readFile(path)));
      const result = await runSpecDescriptor(
        { productDir: env.productDir, statusCollaborators: env.statusCollaborators },
        SPEC_DOMAIN_CLI.COMMAND,
        RETIRED_SPEC_APPLY_FIXTURE.command,
      );
      expect(result.exitCode).toBe(1);
      expect(result.stdout).toHaveLength(0);
      expect(result.stderr).toContain(RETIRED_SPEC_APPLY_FIXTURE.command);
      await expect(Promise.all(fixture.protectedPaths.map((path) => env.readFile(path)))).resolves.toEqual(before);
    });
  });

  it("leaves every product configuration file untouched while status --update writes node status and apply routing is attempted", async () => {
    await withInMemoryContextEnv(MINIMAL_SPEC_TREE_CONFIG, async (env) => {
      await env.materialize();
      const protectedFiles = specCliProtectedConfigFiles(env.fixture);
      for (const file of protectedFiles) {
        await env.writeRaw(file.path, file.content);
      }
      await env.writeRaw(
        RETIRED_SPEC_APPLY_FIXTURE.excludeFile,
        specCliApplyProtectionFixture(env.fixture).excludeContent,
      );
      const rootStatusPath = join(
        SPEC_TREE_CONFIG.ROOT_DIRECTORY,
        specTreeFixtureNodeDirectoryName(KIND_REGISTRY, env.fixture.root),
        NODE_STATUS_FILENAME,
      );
      const presentConfigFiles = [DEFAULT_CONFIG_FILENAME, ...protectedFiles.map((file) => file.path)];
      const absentConfigFiles = Object.values(CONFIG_FILENAMES).filter((name) => name !== DEFAULT_CONFIG_FILENAME);
      const before = await Promise.all(presentConfigFiles.map((path) => env.readFile(path)));
      await expect(env.readFile(rootStatusPath)).rejects.toMatchObject({ code: ERROR_CODE_NOT_FOUND });

      const context = { productDir: env.productDir, statusCollaborators: env.statusCollaborators };
      // Conforming write: the spec domain's status writer runs and records node
      // status, proving a write path executed under this observation.
      const update = await runSpecDescriptor(
        context,
        SPEC_DOMAIN_CLI.COMMAND,
        SPEC_DOMAIN_CLI.STATUS_COMMAND,
        SPEC_DOMAIN_CLI.UPDATE_OPTION,
      );
      expect(update.exitCode, update.stderr).toBeUndefined();
      await expect(env.readFile(rootStatusPath)).resolves.toBeDefined();

      // Violating request: the retired config-writing apply routing over an
      // EXCLUDE file and a pytest configuration it once rewrote.
      const apply = await runSpecDescriptor(context, SPEC_DOMAIN_CLI.COMMAND, RETIRED_SPEC_APPLY_FIXTURE.command);
      expect(apply.exitCode).toBe(1);

      await expect(Promise.all(presentConfigFiles.map((path) => env.readFile(path)))).resolves.toEqual(before);
      for (const absent of absentConfigFiles) {
        await expect(env.readFile(absent)).rejects.toMatchObject({ code: ERROR_CODE_NOT_FOUND });
      }
    });
  });
});
