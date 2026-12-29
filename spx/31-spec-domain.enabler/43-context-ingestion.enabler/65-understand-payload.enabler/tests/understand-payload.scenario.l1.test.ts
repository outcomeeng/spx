import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { METHODOLOGY_CONFIG_FIELDS } from "@/config/methodology";
import { SPEC_CONTEXT_COMMAND_PATH, SPEC_DOMAIN_CLI } from "@/interfaces/cli/spec";
import type { FileTree } from "@/lib/file-system/file-tree";
import {
  formatFoundationManifestUnreadableError,
  formatMethodologyVersionName,
  FOUNDATION_MANIFEST_FIELDS,
  FOUNDATION_MANIFEST_RELATIVE_PATH,
  FOUNDATION_MANIFEST_SCHEMA_VERSION,
  FOUNDATION_PLUGIN_NAME,
  METHODOLOGY_CODING_AGENT,
  METHODOLOGY_CODING_AGENTS,
  METHODOLOGY_TREE_ROOT,
} from "@/lib/methodology";
import { SPEC_CONTEXT_ENTRY_TYPE, SPEC_CONTEXT_FRAME, SPEC_CONTEXT_MISSING_PRODUCT_SPEC_ERROR } from "@/lib/spec-tree";
import { generatedMigratingMethodology } from "@testing/generators/config/descriptors";
import { arbitraryPathSegment } from "@testing/generators/git-name/git-name";
import { methodologyFoundationDocumentPath } from "@testing/generators/methodology/plugin";
import {
  arbitraryFixtureAuthoredLine,
  arbitraryMethodologyLineVersion,
  arbitraryMethodologyVersion,
} from "@testing/generators/methodology/tree";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { specContextPackagedAgentCases } from "@testing/generators/spec-tree/context-target";
import { SPEC_CONTEXT_ESCAPE_TARGET_FILENAME } from "@testing/generators/spec-tree/rich-context";
import {
  contextShowEntries,
  contextShowFailure,
  contextShowText,
  entryPaths,
  METHODOLOGY_FIXTURE_IDENTITY,
  methodologyFixtureTreeRoot,
  methodologyTreeConfig,
  type MethodologyTreeFixture,
  parseContextEntries,
  runSpecDescriptor,
  writeMethodologyTree,
} from "@testing/harnesses/spec/context";
import { withInMemoryContextEnv, withInMemoryEmptyContextTreeEnv } from "@testing/harnesses/spec/in-memory-context";

describe("spec context understand payload", () => {
  it("emits the core body first as one Full document under the bundle address, and nothing of the manifest or catalog", async () => {
    await withInMemoryContextEnv(methodologyTreeConfig(), async (env) => {
      await env.materialize();
      const fixture = await writeMethodologyTree(env);
      const snapshot = await env.readFilesystemSnapshot();
      const target = snapshot.allNodes[0];
      const options = {
        ...env.collaborators,
        targets: [target.id],
        cwd: env.productDir,
        methodology: true,
        methodologyTreeRoot: fixture.treeRoot,
      };
      const entries = await contextShowEntries(options);
      // The frame path is the bundle address — the package-root-relative
      // methodology root, the line, the coding agent, and the plugin — followed
      // by the manifest's core value; it never names a product path.
      const bundleAddress = [METHODOLOGY_TREE_ROOT, fixture.line, fixture.codingAgent, FOUNDATION_PLUGIN_NAME];
      expect(entries[0]).toEqual({
        type: SPEC_CONTEXT_ENTRY_TYPE.DOCUMENT,
        path: [...bundleAddress, fixture.corePath].join("/"),
        metadata: {},
        content: fixture.coreText,
      });
      for (const catalogPath of fixture.catalogPaths) {
        expect(entryPaths(entries).some((path) => path.endsWith(catalogPath))).toBe(false);
      }
      expect(entryPaths(entries).some((path) => path.endsWith(FOUNDATION_MANIFEST_RELATIVE_PATH))).toBe(false);
      expect((await contextShowText(options)).startsWith(`<${SPEC_CONTEXT_FRAME.DOCUMENT}`)).toBe(true);
    });
  });

  it("fails with empty stdout when show --methodology runs over a product root holding no product spec", async () => {
    await withInMemoryEmptyContextTreeEnv(methodologyTreeConfig(), async (env) => {
      const fixture = await writeMethodologyTree(env);
      const context = {
        productDir: env.productDir,
        collaborators: env.collaborators,
        methodologyTreeRoot: fixture.treeRoot,
      };
      const options = [SPEC_DOMAIN_CLI.METHODOLOGY_OPTION, SPEC_DOMAIN_CLI.CODING_AGENT_OPTION, fixture.codingAgent];
      for (const extra of [[], [SPEC_DOMAIN_CLI.JSON_OPTION]]) {
        const run = await runSpecDescriptor(context, ...SPEC_CONTEXT_COMMAND_PATH.SHOW, ...options, ...extra);
        expect(run.stdout).toHaveLength(0);
        expect(run.exitCode).toBe(1);
        expect(run.stderr).toContain(SPEC_CONTEXT_MISSING_PRODUCT_SPEC_ERROR);
      }
    });
  });

  it("emits no methodology entry and reads no shipped tree when the payload is not requested", async () => {
    // The injected tree root points at a directory that was never
    // materialized, so any read of the shipped tree would fail the command;
    // success proves the tree is not read.
    await withInMemoryContextEnv(methodologyTreeConfig(), async (env) => {
      await env.materialize();
      const snapshot = await env.readFilesystemSnapshot();
      const target = snapshot.allNodes[0];
      const entries = await contextShowEntries({
        ...env.collaborators,
        targets: [target.id],
        cwd: env.productDir,
        methodologyTreeRoot: methodologyFixtureTreeRoot(env),
      });
      expect(entries[0]?.path).toBe(snapshot.product?.ref?.path);
    });
  });

  it("fails naming the declared and the shipped methodology versions as MAJOR.MINOR when spx ships no tree for the declared version", async () => {
    // The declared line differs from the fixture's by construction, so the
    // tree the fixture ships never serves the declared line.
    const declared = sampleGeneratedValue(
      arbitraryMethodologyVersion(arbitraryFixtureAuthoredLine()).filter((candidate) =>
        candidate.line !== METHODOLOGY_FIXTURE_IDENTITY.line
      ),
    );
    await withInMemoryContextEnv(
      methodologyTreeConfig({ [METHODOLOGY_CONFIG_FIELDS.VERSION]: declared.text }),
      async (env) => {
        await env.materialize();
        const fixture = await writeMethodologyTree(env);
        expect(fixture.line).not.toBe(declared.line);
        const snapshot = await env.readFilesystemSnapshot();
        const target = snapshot.allNodes[0];
        const failure = await contextShowFailure({
          ...env.collaborators,
          targets: [target.id],
          cwd: env.productDir,
          methodology: true,
          methodologyTreeRoot: fixture.treeRoot,
        });
        // The generator derives the line from its own components, so the
        // diagnostic names the generator's line through the source-owned name,
        // and the declared patch component, checked against the generator's
        // own text, never reaches the person reading the diagnostic.
        expect(failure).toContain(formatMethodologyVersionName(declared.line));
        expect(failure).toContain(formatMethodologyVersionName(fixture.line));
        expect(failure).not.toContain(declared.text);
      },
    );
  });

  it("serves the declared version's tree while methodology.migratingFrom is declared", async () => {
    const migrating = generatedMigratingMethodology(arbitraryFixtureAuthoredLine());
    await withInMemoryContextEnv(methodologyTreeConfig(migrating.section), async (env) => {
      await env.materialize();
      const fixture = await writeMethodologyTree(env, { version: migrating.target });
      const snapshot = await env.readFilesystemSnapshot();
      const target = snapshot.allNodes[0];
      const entries = await contextShowEntries({
        ...env.collaborators,
        targets: [target.id],
        cwd: env.productDir,
        methodology: true,
        methodologyTreeRoot: fixture.treeRoot,
      });
      expect(entries[0]).toMatchObject({ path: methodologyFoundationDocumentPath(fixture), content: fixture.coreText });
    });
  });

  it("serves the declared line's tree when methodology.version is declared in the MAJOR.MINOR form", async () => {
    const declared = sampleGeneratedValue(arbitraryMethodologyLineVersion(arbitraryFixtureAuthoredLine()));
    await withInMemoryContextEnv(
      methodologyTreeConfig({ [METHODOLOGY_CONFIG_FIELDS.VERSION]: declared.text }),
      async (env) => {
        await env.materialize();
        const fixture = await writeMethodologyTree(env, { version: declared });
        // The generator constructs the line beside the text, so the directory
        // the fixture tree lands in is checked against an oracle the production
        // parser never touches before the read is trusted.
        expect(fixture.line).toBe(declared.line);
        const snapshot = await env.readFilesystemSnapshot();
        const target = snapshot.allNodes[0];
        const entries = await contextShowEntries({
          ...env.collaborators,
          targets: [target.id],
          cwd: env.productDir,
          methodology: true,
          methodologyTreeRoot: fixture.treeRoot,
        });
        expect(entries[0]).toMatchObject({
          path: methodologyFoundationDocumentPath(fixture),
          content: fixture.coreText,
        });
      },
    );
  });

  it("fails naming the resolved manifest path when the manifest is absent or carries an unrecognized schema version", async () => {
    const unrecognizedSchema = (corePath: string): string =>
      JSON.stringify({
        [FOUNDATION_MANIFEST_FIELDS.SCHEMA_VERSION]: FOUNDATION_MANIFEST_SCHEMA_VERSION + 1,
        [FOUNDATION_MANIFEST_FIELDS.CORE]: corePath,
      });
    for (
      const corrupt of [
        (files: FileTree, fixture: MethodologyTreeFixture) => files.removeFile(fixture.manifestPath),
        (files: FileTree, fixture: MethodologyTreeFixture) =>
          files.writeText(fixture.manifestPath, unrecognizedSchema(fixture.corePath)),
      ]
    ) {
      await withInMemoryContextEnv(methodologyTreeConfig(), async (env) => {
        await env.materialize();
        const snapshot = await env.readFilesystemSnapshot();
        const target = snapshot.allNodes[0];
        const fixture = await writeMethodologyTree(env);
        await corrupt(env.files, fixture);
        expect(
          await contextShowFailure({
            ...env.collaborators,
            targets: [target.id],
            cwd: env.productDir,
            methodology: true,
            methodologyTreeRoot: fixture.treeRoot,
          }),
        ).toContain(FOUNDATION_MANIFEST_RELATIVE_PATH);
      });
    }
  });

  it("fails naming the offending resource when the core escapes the tree by path or by symbolic link", async () => {
    await withInMemoryContextEnv(methodologyTreeConfig(), async (env) => {
      await env.materialize();
      const snapshot = await env.readFilesystemSnapshot();
      const target = snapshot.allNodes[0];
      const fixture = await writeMethodologyTree(env);
      // The escape target exists and is readable, so only the containment
      // rule stands between the traversal path and its bytes.
      const escapePath = join(fixture.treeRoot, SPEC_CONTEXT_ESCAPE_TARGET_FILENAME);
      await env.files.writeText(escapePath, "# Outside the tree\n");
      const traversal = `../../../${SPEC_CONTEXT_ESCAPE_TARGET_FILENAME}`;
      await env.files.writeText(
        fixture.manifestPath,
        JSON.stringify({
          [FOUNDATION_MANIFEST_FIELDS.SCHEMA_VERSION]: FOUNDATION_MANIFEST_SCHEMA_VERSION,
          [FOUNDATION_MANIFEST_FIELDS.CORE]: traversal,
          [FOUNDATION_MANIFEST_FIELDS.REFERENCES]: [],
          [FOUNDATION_MANIFEST_FIELDS.TEMPLATES]: [],
          [FOUNDATION_MANIFEST_FIELDS.EXAMPLES]: [],
        }),
      );
      const options = {
        ...env.collaborators,
        targets: [target.id],
        cwd: env.productDir,
        methodology: true,
        methodologyTreeRoot: fixture.treeRoot,
      };
      expect(await contextShowFailure(options)).toContain(traversal);

      const restored = await writeMethodologyTree(env);
      const corePath = join(restored.treeDir, restored.corePath);
      await env.files.removeFile(corePath);
      env.symlink(escapePath, corePath);
      expect(await contextShowFailure(options)).toContain(restored.corePath);
    });
  });

  it("fails with the unreadable-manifest diagnostic when the manifest escapes the tree by symbolic link", async () => {
    await withInMemoryContextEnv(methodologyTreeConfig(), async (env) => {
      await env.materialize();
      const snapshot = await env.readFilesystemSnapshot();
      const target = snapshot.allNodes[0];
      const fixture = await writeMethodologyTree(env);
      const siblingSuffix = sampleGeneratedValue(arbitraryPathSegment());
      const escapePath = join(`${fixture.treeDir}-${siblingSuffix}`, SPEC_CONTEXT_ESCAPE_TARGET_FILENAME);
      await env.files.writeText(escapePath, await env.files.readText(fixture.manifestPath));
      await env.files.removeFile(fixture.manifestPath);
      env.symlink(escapePath, fixture.manifestPath);
      const options = {
        ...env.collaborators,
        targets: [target.id],
        cwd: env.productDir,
        methodology: true,
        methodologyTreeRoot: fixture.treeRoot,
      };
      expect(await contextShowFailure(options)).toBe(formatFoundationManifestUnreadableError(fixture.manifestPath));
    });
  });

  it("reads the manifest as before when its symbolic link resolves inside the tree", async () => {
    await withInMemoryContextEnv(methodologyTreeConfig(), async (env) => {
      await env.materialize();
      const snapshot = await env.readFilesystemSnapshot();
      const target = snapshot.allNodes[0];
      const fixture = await writeMethodologyTree(env);
      const manifestTopSegment = FOUNDATION_MANIFEST_RELATIVE_PATH.split("/")[0];
      const insideTarget = join(
        fixture.treeDir,
        sampleGeneratedValue(arbitraryPathSegment().filter((segment) => segment !== manifestTopSegment)),
      );
      await env.files.writeText(insideTarget, await env.files.readText(fixture.manifestPath));
      await env.files.removeFile(fixture.manifestPath);
      env.symlink(insideTarget, fixture.manifestPath);
      const options = {
        ...env.collaborators,
        targets: [target.id],
        cwd: env.productDir,
        methodology: true,
        methodologyTreeRoot: fixture.treeRoot,
      };
      const entries = await contextShowEntries(options);
      expect(entries[0]).toEqual({
        type: SPEC_CONTEXT_ENTRY_TYPE.DOCUMENT,
        path: methodologyFoundationDocumentPath(fixture),
        metadata: {},
        content: fixture.coreText,
      });
    });
  });

  it("cli-agent-markers: delivers the Claude, the Claude, the Codex and the Claude bundle's core body, in that order", async () => {
    await withInMemoryContextEnv(methodologyTreeConfig(), async (env) => {
      await env.materialize();
      const fixture = await writeMethodologyTree(env, { codingAgents: [...METHODOLOGY_CODING_AGENTS] });
      const snapshot = await env.readFilesystemSnapshot();
      const target = snapshot.allNodes[0];
      const { CLAUDE, CODEX } = METHODOLOGY_CODING_AGENT;
      expect(fixture.coreTexts[CLAUDE]).not.toBe(fixture.coreTexts[CODEX]);

      const delivered: Array<string | undefined> = [];
      for (
        const { markers, codingAgent } of specContextPackagedAgentCases(sampleGeneratedValue(arbitraryPathSegment()))
      ) {
        const run = await runSpecDescriptor(
          {
            productDir: env.productDir,
            collaborators: env.collaborators,
            methodologyTreeRoot: fixture.treeRoot,
            env: markers,
          },
          ...SPEC_CONTEXT_COMMAND_PATH.SHOW,
          target.id,
          SPEC_DOMAIN_CLI.JSON_OPTION,
          SPEC_DOMAIN_CLI.METHODOLOGY_OPTION,
          ...(codingAgent === undefined ? [] : [SPEC_DOMAIN_CLI.CODING_AGENT_OPTION, codingAgent]),
        );
        expect(run.exitCode, run.stderr).toBeUndefined();
        const first = parseContextEntries(run.stdout)[0];
        delivered.push(first?.type === SPEC_CONTEXT_ENTRY_TYPE.DOCUMENT ? first.content : undefined);
      }
      expect(delivered).toEqual([CLAUDE, CLAUDE, CODEX, CLAUDE].map((agent) => fixture.coreTexts[agent]));
    });
  });
});
