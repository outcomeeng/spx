import { cp, mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { execa } from "execa";
import { describe, expect, it } from "vitest";

import { createNodeStatusResolvers } from "@/commands/spec/node-status-resolvers";
import { statusCommand } from "@/commands/spec/status";
import { executeRunCommand, importShardsCommand } from "@/commands/verification-exec";
import { VERIFY_CLI_EXIT_CODE } from "@/commands/verify/cli";
import { CONFIG_FILENAMES } from "@/config/index";
import { journalRunFilePath } from "@/domains/journal/run-scope";
import { VERIFY_VERIFICATION_TYPE } from "@/domains/verify/verify";
import { appendableJournalCreationMarkerPath, appendableJournalSealMarkerPath } from "@/lib/appendable-journal-store";
import { NODE_STATUS_CLAIM_FIELD, NODE_STATUS_CLAIM_SECTION, NODE_STATUS_EVIDENCE_OUTCOME } from "@/lib/node-status";
import { resolveVerificationBranchSlug, STATE_STORE_TEXT_ENCODING } from "@/lib/state-store";
import {
  JOURNAL_RUN_TERMINAL_STATUS,
  type JournalRunRequest,
  type JournalStreamRunDependencies,
} from "@/test/languages/types";
import { testingRegistry } from "@/test/registry";
import { TYPESCRIPT_MARKER } from "@/validation/discovery/language-finder";
import {
  buildGitTestEnvironment,
  GIT_TEST_COMMAND,
  GIT_TEST_CONFIG,
  GIT_TEST_FLAGS,
  GIT_TEST_SUBCOMMANDS,
} from "@testing/harnesses/git-test-constants";
import { currentMethodologyConfig } from "@testing/harnesses/node-status/node-status";
import { observeProductionRegistryDrive } from "@testing/harnesses/verification-exec/production-registry";

/** Run `spx spec status --update`, or its `--check`, in the checkout, resolving results from its own run store. */
function projectStatusClaims(productDir: string, processEnv: NodeJS.ProcessEnv, check = false) {
  const resolvers = createNodeStatusResolvers({ productDir, registry: testingRegistry, processEnv });
  return statusCommand({
    cwd: productDir,
    update: true,
    check,
    resolveOutcomeFor: () => resolvers.resolveOutcome,
    resolveReadPathsFor: () => resolvers.resolveReadPaths,
  });
}

describe("spx-driven verification executor compliance with the production registry", () => {
  // The production registry, not an injected one, is what the `test` type resolves: over a product
  // that declares TypeScript and installs no runner, the registry's own TypeScript language is the
  // one that reports the product directory it searched.
  it("drives the registry's own languages for the test type and names the directory that supplies no runner", async () => {
    const production = await observeProductionRegistryDrive();

    expect(production.invocation).toEqual({
      invoked: false,
      unresolvedRunner: { productDir: production.productDir },
    });
  });

  it("folds imported shard bundles at a different checkout root into byte-identical status claims vs an unsharded run", async () => {
    const baseTemp = await mkdtemp(join(tmpdir(), "spx-shard-parity-"));
    const srcRepo = join(baseTemp, "src-repo");
    const dstRepo = join(baseTemp, "dst-repo");
    const exportRoot = join(baseTemp, "exported-shards");
    const test1 = "spx/10-alpha.enabler/tests/alpha.scenario.l1.test.ts";
    const test2 = "spx/10-alpha.enabler/tests/beta.scenario.l1.test.ts";
    const specPath = "spx/10-alpha.enabler/alpha.md";
    const subject = "src/parity-subject.ts";
    const claimPath = "spx/10-alpha.enabler/spx.status.json";
    const gitEnv = buildGitTestEnvironment();

    try {
      await mkdir(join(srcRepo, "spx/10-alpha.enabler/tests"), { recursive: true });
      await writeFile(join(srcRepo, TYPESCRIPT_MARKER), JSON.stringify({ compilerOptions: { strict: true } }));
      await writeFile(join(srcRepo, CONFIG_FILENAMES.json), JSON.stringify(currentMethodologyConfig()));
      await writeFile(
        join(srcRepo, specPath),
        [
          "---",
          "malleability: verification",
          "---",
          "",
          "# Alpha",
          "",
          "### Compliance: shards",
          "",
          "- ALWAYS: alpha holds ([test](tests/alpha.scenario.l1.test.ts))",
          "- ALWAYS: beta holds ([test](tests/beta.scenario.l1.test.ts))",
          "",
        ].join("\n"),
      );
      await mkdir(join(srcRepo, "src"));
      await writeFile(join(srcRepo, subject), "// alpha\n");
      await writeFile(join(srcRepo, test1), "// alpha test\n");
      await writeFile(join(srcRepo, test2), "// beta test\n");
      await execa(GIT_TEST_COMMAND, [GIT_TEST_SUBCOMMANDS.INIT], {
        cwd: srcRepo,
      });
      await execa(GIT_TEST_COMMAND, [GIT_TEST_SUBCOMMANDS.ADD, "."], { cwd: srcRepo });
      await execa(
        GIT_TEST_COMMAND,
        [
          GIT_TEST_FLAGS.CONFIG_OVERRIDE,
          `${GIT_TEST_CONFIG.USER_NAME_KEY}=${GIT_TEST_CONFIG.USER_NAME}`,
          GIT_TEST_FLAGS.CONFIG_OVERRIDE,
          `${GIT_TEST_CONFIG.EMAIL_KEY}=${GIT_TEST_CONFIG.EMAIL}`,
          GIT_TEST_SUBCOMMANDS.COMMIT,
          GIT_TEST_FLAGS.COMMIT_MESSAGE,
          "parity-init",
        ],
        {
          cwd: srcRepo,
          env: gitEnv,
        },
      );

      await cp(srcRepo, dstRepo, { recursive: true });
      const realSrcRepo = await realpath(srcRepo);

      const stubRunner = () => ({
        async runTestsStreaming(
          request: JournalRunRequest,
          deps: JournalStreamRunDependencies,
        ) {
          for (const testPath of request.testPaths) {
            await deps.sink.appendScope({ moduleId: `${realSrcRepo}/${testPath}`, readPaths: [testPath, subject] });
          }
          return { invoked: true as const, terminalStatus: JOURNAL_RUN_TERMINAL_STATUS.PASSED };
        },
      });
      const localBinding = { localSink: { emit: async () => undefined }, githubRepository: "" };
      const localEnv = {
        ...process.env,
        GITHUB_EVENT_NAME: "",
        GITHUB_REF: "",
        GITHUB_REPOSITORY: "",
      };

      const unsharded = await executeRunCommand(
        { verificationType: VERIFY_VERIFICATION_TYPE.TEST, operands: [], recursive: false },
        { cwd: srcRepo, resolveRunner: stubRunner, recorder: { journalBinding: localBinding, processEnv: localEnv } },
      );
      expect(unsharded.exitCode).toBe(VERIFY_CLI_EXIT_CODE.OK);

      await projectStatusClaims(realSrcRepo, localEnv);
      const unshardedClaim = await readFile(join(srcRepo, claimPath), STATE_STORE_TEXT_ENCODING);
      const passed = { [NODE_STATUS_CLAIM_FIELD.VERDICT]: NODE_STATUS_EVIDENCE_OUTCOME.PASSED };
      expect(JSON.parse(unshardedClaim)).toMatchObject({
        [NODE_STATUS_CLAIM_FIELD.VERIFICATION]: {
          [NODE_STATUS_CLAIM_SECTION.TEST]: {
            "tests/alpha.scenario.l1.test.ts": {
              ...passed,
              [NODE_STATUS_CLAIM_FIELD.READ]: [specPath, test1, subject],
            },
            "tests/beta.scenario.l1.test.ts": { ...passed, [NODE_STATUS_CLAIM_FIELD.READ]: [specPath, test2, subject] },
          },
        },
      });

      const shard1 = await executeRunCommand(
        {
          verificationType: VERIFY_VERIFICATION_TYPE.TEST,
          operands: [],
          recursive: false,
          shard: "1/2",
          exportDir: join(exportRoot, "parity-bundle-1"),
        },
        { cwd: srcRepo, resolveRunner: stubRunner, recorder: { journalBinding: localBinding, processEnv: localEnv } },
      );
      const shard2 = await executeRunCommand(
        {
          verificationType: VERIFY_VERIFICATION_TYPE.TEST,
          operands: [],
          recursive: false,
          shard: "2/2",
          exportDir: join(exportRoot, "parity-bundle-2"),
        },
        { cwd: srcRepo, resolveRunner: stubRunner, recorder: { journalBinding: localBinding, processEnv: localEnv } },
      );
      expect(shard1.exitCode).toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(shard2.exitCode).toBe(VERIFY_CLI_EXIT_CODE.OK);

      const imported = await importShardsCommand(
        { dir: exportRoot, expectShards: 2, operands: [], recursive: false },
        { cwd: dstRepo, processEnv: localEnv },
      );
      expect(imported.exitCode).toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(imported.report?.restoredCount).toBe(2);

      const dstBranchSlug = await resolveVerificationBranchSlug({ cwd: dstRepo, isGitRepo: true });
      for (const report of [shard1.report, shard2.report]) {
        const runPath = journalRunFilePath({
          productDir: dstRepo,
          branchSlug: dstBranchSlug,
          type: VERIFY_VERIFICATION_TYPE.TEST,
          runToken: report!.runToken,
        });
        expect(runPath.ok).toBe(true);
        if (!runPath.ok) return;
        await expect(stat(appendableJournalSealMarkerPath(runPath.value))).resolves.toBeDefined();
        await expect(stat(appendableJournalCreationMarkerPath(runPath.value))).resolves.toBeDefined();
      }

      const realDstRepo = await realpath(dstRepo);
      await projectStatusClaims(realDstRepo, localEnv);
      expect(await readFile(join(dstRepo, claimPath), STATE_STORE_TEXT_ENCODING)).toBe(unshardedClaim);
      await expect(projectStatusClaims(realDstRepo, localEnv, true)).resolves.toHaveLength(0);
    } finally {
      await rm(baseTemp, { recursive: true, force: true });
    }
  });
});
