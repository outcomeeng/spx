import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { METHODOLOGY_CONFIG_FIELDS, METHODOLOGY_SECTION } from "@/config/methodology";
import { SPEC_CONTEXT_COMMAND_PATH, SPEC_DOMAIN_CLI } from "@/interfaces/cli/spec";
import { SPEC_CONTEXT_TARGET_DIAGNOSTIC_PREFIX } from "@/interfaces/cli/spec-context-contract";
import { HARNESS_ENVIRONMENT_SECTION } from "@/lib/harness-environment-section";
import { formatMethodologyVersionName } from "@/lib/methodology";
import {
  SPEC_CONTEXT_MISSING_PRODUCT_SPEC_ERROR,
  SPEC_CONTEXT_TARGET_FAILURE_KIND,
  SPEC_TREE_CONFIG,
} from "@/lib/spec-tree";
import {
  CONFIG_TEST_GENERATOR,
  generatedHarnessMethodologyConfig,
  generatedInvalidMethodologyConfigs,
  generatedMethodologyIdentity,
  generatedMethodologySection,
  sampleConfigTestValue,
} from "@testing/generators/config/descriptors";
import {
  arbitraryFixtureAuthoredLine,
  arbitraryMethodologyVersion,
  arbitraryUnreadableMethodologyVersion,
} from "@testing/generators/methodology/tree";
import { sampleGeneratedValue } from "@testing/generators/sample";
import {
  arbitrarySpecContextInvalidUtf8Bytes,
  specContextAbsentDecisionPath,
  specContextUnknownTarget,
} from "@testing/generators/spec-tree/context-target";
import { fixtureNodePath } from "@testing/harnesses/spec-tree/fixture-nodes";
import {
  contextShowEntries,
  METHODOLOGY_FIXTURE_IDENTITY,
  methodologyDeclaredConfig,
  methodologyTreeConfig,
  runSpecDescriptor,
  writeMethodologyTree,
} from "@testing/harnesses/spec/context";
import {
  withInMemoryContextEnv,
  withInMemoryProductlessContextTreeEnv,
  withInMemoryRichContextEnv,
} from "@testing/harnesses/spec/in-memory-context";

describe("spec context ingestion writes nothing to standard output after a failure", () => {
  it("writes no list or show output when one requested target fails to resolve, and the complete output when every target resolves", async () => {
    await withInMemoryRichContextEnv(async (env, paths) => {
      const unknown = specContextUnknownTarget(env.fixture);
      for (const command of [SPEC_CONTEXT_COMMAND_PATH.LIST, SPEC_CONTEXT_COMMAND_PATH.SHOW]) {
        const failed = await runSpecDescriptor(
          { productDir: env.productDir, collaborators: env.collaborators },
          ...command,
          paths.targetId,
          unknown,
        );
        expect(failed.stdout, command.join(" ")).toHaveLength(0);
        expect(failed.exitCode, command.join(" ")).toBe(1);
        expect(failed.stderr).toContain(
          SPEC_CONTEXT_TARGET_DIAGNOSTIC_PREFIX[SPEC_CONTEXT_TARGET_FAILURE_KIND.UNRESOLVED],
        );
        expect(failed.stderr).toContain(unknown);
        // The same command over the resolvable target alone writes its output,
        // so the empty stream above is the failure's doing.
        const resolved = await runSpecDescriptor(
          { productDir: env.productDir, collaborators: env.collaborators },
          ...command,
          paths.targetId,
        );
        expect(resolved.exitCode, resolved.stderr).toBeUndefined();
        expect(resolved.stdout).toContain(paths.targetSpecPath);
      }
    });
  });

  it("returns a failure and no projection when the product root holds no recognized product spec", async () => {
    await withInMemoryProductlessContextTreeEnv(methodologyDeclaredConfig(), async (env, paths) => {
      await expect(contextShowEntries({ ...env.collaborators, targets: [paths.nodeTargetPath], cwd: env.productDir }))
        .rejects.toThrow(
          SPEC_CONTEXT_MISSING_PRODUCT_SPEC_ERROR,
        );
    });
  });

  it("writes no show output when a selected document's source is not strict UTF-8", async () => {
    await withInMemoryRichContextEnv(async (env, paths) => {
      await env.writeBytes(
        paths.higherIndexSiblingSpecPath,
        Uint8Array.from(sampleGeneratedValue(arbitrarySpecContextInvalidUtf8Bytes())),
      );
      const run = await runSpecDescriptor(
        { productDir: env.productDir, collaborators: env.collaborators },
        ...SPEC_CONTEXT_COMMAND_PATH.SHOW,
        paths.targetId,
      );
      expect(run.stdout).toHaveLength(0);
      expect(run.exitCode).toBe(1);
      expect(run.stderr).toContain(paths.higherIndexSiblingSpecPath);
    });
  });

  it("writes no show output when a selected document cannot be read", async () => {
    await withInMemoryRichContextEnv(async (env, paths) => {
      env.makeUnreadable(paths.rootSpecPath);
      const run = await runSpecDescriptor(
        { productDir: env.productDir, collaborators: env.collaborators },
        ...SPEC_CONTEXT_COMMAND_PATH.SHOW,
        paths.targetId,
      );
      expect(run.stdout).toHaveLength(0);
      expect(run.exitCode).toBe(1);
      expect(run.stderr).toContain(paths.rootSpecPath);
    });
  });

  it("writes no show output when a selected document cites a decision no tracked path satisfies", async () => {
    await withInMemoryRichContextEnv(async (env, paths) => {
      const missing = specContextAbsentDecisionPath(env.fixture, paths.targetId);
      await env.writeRaw(
        paths.targetSpecPath,
        `${paths.sourceText[paths.targetSpecPath]}\nGoverned by [absent](${missing}).\n`,
      );
      const run = await runSpecDescriptor(
        { productDir: env.productDir, collaborators: env.collaborators },
        ...SPEC_CONTEXT_COMMAND_PATH.SHOW,
        paths.targetId,
      );
      expect(run.stdout).toHaveLength(0);
      expect(run.exitCode).toBe(1);
      expect(run.stderr).toContain(missing);
      expect(run.stderr).toContain(paths.targetSpecPath);
    });
  });

  it("writes no list or show output when the methodology declaration is malformed, naming the field", async () => {
    for (const invalid of generatedInvalidMethodologyConfigs()) {
      await withInMemoryContextEnv({ ...methodologyDeclaredConfig(), ...invalid.config }, async (env) => {
        await env.materialize();
        const target = join(SPEC_TREE_CONFIG.ROOT_DIRECTORY, fixtureNodePath(env.fixture.root));
        for (const command of [SPEC_CONTEXT_COMMAND_PATH.LIST, SPEC_CONTEXT_COMMAND_PATH.SHOW]) {
          const run = await runSpecDescriptor(
            { productDir: env.productDir, collaborators: env.collaborators },
            ...command,
            target,
          );
          expect(run.stdout, `${invalid.field} ${command.join(" ")}`).toHaveLength(0);
          expect(run.exitCode, invalid.field).toBe(1);
          expect(run.stderr, invalid.field).toContain(invalid.field);
        }
      });
    }
  });

  it("writes no list or show output when the declared methodology line is one no spec-tree read accepts, naming the declared version", async () => {
    const declared = sampleGeneratedValue(arbitraryUnreadableMethodologyVersion());
    for (const field of [METHODOLOGY_CONFIG_FIELDS.VERSION, METHODOLOGY_CONFIG_FIELDS.MIGRATING_FROM]) {
      await withInMemoryContextEnv(
        methodologyTreeConfig({
          [METHODOLOGY_CONFIG_FIELDS.VERSION]: METHODOLOGY_FIXTURE_IDENTITY.text,
          [field]: declared.text,
        }),
        async (env) => {
          await env.materialize();
          const target = join(SPEC_TREE_CONFIG.ROOT_DIRECTORY, fixtureNodePath(env.fixture.root));
          for (const command of [SPEC_CONTEXT_COMMAND_PATH.LIST, SPEC_CONTEXT_COMMAND_PATH.SHOW]) {
            const run = await runSpecDescriptor(
              { productDir: env.productDir, collaborators: env.collaborators },
              ...command,
              target,
            );
            expect(run.stdout, `${field} ${command.join(" ")}`).toHaveLength(0);
            expect(run.exitCode, field).toBe(1);
            expect(run.stderr, field).toContain(declared.text);
          }
        },
      );
    }
  });

  // The two cases below witness the context commands' wiring to the shared
  // methodology resolver, whose own rules the methodology-config node owns:
  // a refactor of this command's config path can neither drop the
  // legacy-placement rejection nor start failing on unrelated config content.
  it("writes no list or show output when the methodology declaration sits in the retired harness placement", async () => {
    await withInMemoryContextEnv(
      { ...methodologyDeclaredConfig(), ...generatedHarnessMethodologyConfig() },
      async (env) => {
        await env.materialize();
        const target = join(SPEC_TREE_CONFIG.ROOT_DIRECTORY, fixtureNodePath(env.fixture.root));
        for (const command of [SPEC_CONTEXT_COMMAND_PATH.LIST, SPEC_CONTEXT_COMMAND_PATH.SHOW]) {
          const run = await runSpecDescriptor(
            { productDir: env.productDir, collaborators: env.collaborators },
            ...command,
            target,
          );
          expect(run.stdout, command.join(" ")).toHaveLength(0);
          expect(run.exitCode).toBe(1);
          expect(run.stderr).toContain(`${HARNESS_ENVIRONMENT_SECTION}.${METHODOLOGY_SECTION}`);
        }
      },
    );
  });

  it("writes the complete list output when only unrelated harness config is defective", async () => {
    const { section, version } = generatedMethodologyIdentity(arbitraryFixtureAuthoredLine());
    await withInMemoryContextEnv({
      ...methodologyDeclaredConfig(),
      [METHODOLOGY_SECTION]: section,
      [HARNESS_ENVIRONMENT_SECTION]: {
        [sampleConfigTestValue(CONFIG_TEST_GENERATOR.key())]: generatedMethodologySection(),
      },
    }, async (env) => {
      await env.materialize();
      const target = (await env.readFilesystemSnapshot()).allNodes[0].id;
      const run = await runSpecDescriptor(
        { productDir: env.productDir, collaborators: env.collaborators },
        ...SPEC_CONTEXT_COMMAND_PATH.LIST,
        target,
      );
      expect(run.exitCode, run.stderr).toBeUndefined();
      expect(run.stdout).toContain(version.line);
    });
  });

  it("writes no show output when the methodology foundation cannot be served after the product entries resolve", async () => {
    // The shipped fixture tree serves another line than the declared one, so
    // only the methodology document fails while every product entry resolves.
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
        const target = (await env.readFilesystemSnapshot()).allNodes[0].id;
        const context = {
          productDir: env.productDir,
          collaborators: env.collaborators,
          methodologyTreeRoot: fixture.treeRoot,
        };
        const run = await runSpecDescriptor(
          context,
          ...SPEC_CONTEXT_COMMAND_PATH.SHOW,
          target,
          SPEC_DOMAIN_CLI.METHODOLOGY_OPTION,
          SPEC_DOMAIN_CLI.CODING_AGENT_OPTION,
          fixture.codingAgent,
        );
        expect(run.stdout).toHaveLength(0);
        expect(run.exitCode).toBe(1);
        expect(run.stderr).toContain(formatMethodologyVersionName(declared.line));
        const withoutFoundation = await runSpecDescriptor(context, ...SPEC_CONTEXT_COMMAND_PATH.SHOW, target);
        expect(withoutFoundation.exitCode, withoutFoundation.stderr).toBeUndefined();
        expect(withoutFoundation.stdout.length).toBeGreaterThan(0);
      },
    );
  });
});
