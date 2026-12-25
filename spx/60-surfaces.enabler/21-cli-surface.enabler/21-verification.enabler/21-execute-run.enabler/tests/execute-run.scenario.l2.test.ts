import { cp, mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { execa } from "execa";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { JOURNAL_CLI_ENV } from "@/commands/journal/cli";
import { IMPORT_SHARDS_ERROR, SHARD_BUNDLE_FILES } from "@/commands/verification-exec";
import { VERIFY_CLI_EXIT_CODE } from "@/commands/verify/cli";
import { JOURNAL_BACKEND } from "@/domains/journal/backend-selection";
import { JOURNAL_RUN_STATE_STATUS } from "@/domains/journal/run-state";
import { VERIFY_VERIFICATION_TYPE } from "@/domains/verify/verify";
import { PATH_OPERAND_CLI_SURFACE } from "@/interfaces/cli/lib/path-operands";
import { EXECUTE_RUN_CLI_SURFACE, VERIFICATION_RUN_CLI_SURFACE } from "@/interfaces/cli/verify";
import { SPEC_TREE_CONFIG } from "@/lib/spec-tree";
import { JOURNAL_RUN_TERMINAL_STATUS } from "@/test/languages/types";
import { TYPESCRIPT_MARKER } from "@/validation/discovery/language-finder";
import { CLI_PATH, NODE_EXECUTABLE } from "@testing/harnesses/constants";
import {
  buildGitTestEnvironment,
  GIT_TEST_COMMAND,
  GIT_TEST_CONFIG,
  GIT_TEST_FLAGS,
  GIT_TEST_SUBCOMMANDS,
} from "@testing/harnesses/git-test-constants";
import { linkProductRunnerToolchain } from "@testing/harnesses/testing/journal-reporter";
import { invokeFromFirstTestDir, observeExecuteRunHandler } from "@testing/harnesses/verify/execute-run";
import {
  createExecuteRunBoundaryFixture,
  type ExecuteRunBoundaryFixture,
} from "@testing/harnesses/verify/execute-run-boundary";
import { VITEST_TEST_TIMEOUT } from "@testing/vitest-policy";

describe("execute run real boundary", () => {
  let fixture: ExecuteRunBoundaryFixture;

  beforeAll(async () => {
    fixture = await createExecuteRunBoundaryFixture();
  }, VITEST_TEST_TIMEOUT);

  afterAll(async () => {
    await fixture?.dispose();
  });

  it(
    "agrees-with-built-cli: in-memory handler and built CLI both report passed and exit zero from a subdirectory",
    async () => {
      const inMemory = await observeExecuteRunHandler({
        selectInvocationDir: invokeFromFirstTestDir,
        invocation: { invoked: true, terminalStatus: JOURNAL_RUN_TERMINAL_STATUS.PASSED },
      });
      const built = await fixture.observeBuiltPassingRun();

      expect(inMemory.invocationDir).not.toBe(inMemory.product.productDir);
      expect(inMemory.exitCode).toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(inMemory.report?.terminalStatus).toBe(JOURNAL_RUN_STATE_STATUS.PASSED);

      expect(built.invocationDir).not.toBe(built.productDir);
      expect(built.exitCode, built.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(built.report?.terminalStatus).toBe(JOURNAL_RUN_STATE_STATUS.PASSED);
    },
  );

  it(
    "roots the production command path at the worktree root from a nested directory and shares the store from a linked worktree",
    async () => {
      const production = await fixture.observeThroughProduction(invokeFromFirstTestDir);
      expect(production.invocationDir).not.toBe(production.product.productDir);
      expect(production.report?.unresolvedRunner?.productDir).toBe(production.product.productDir);
      expect(production.report?.locator.scopeIdentity).toBe(SPEC_TREE_CONFIG.ROOT_DIRECTORY);
      expect(production.report?.terminalStatus).toBe(JOURNAL_RUN_STATE_STATUS.INTERRUPTED);
      expect(production.exitCode).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
      expect(production.recordedRuns).toContainEqual({ runToken: production.report?.runToken, sealed: true });

      const linked = await fixture.observeThroughLinkedWorktree();
      expect(linked.linkedDir).not.toBe(linked.mainDir);
      expect(linked.invocationDir.startsWith(linked.linkedDir)).toBe(true);
      expect(linked.report?.unresolvedRunner?.productDir).toBe(linked.linkedDir);
      expect(linked.mainRecordedRuns).toContainEqual({ runToken: linked.report?.runToken, sealed: true });
      expect(linked.linkedRecordedRuns).toEqual([]);
    },
  );

  it(
    "exports sharded runs with --export-dir and validates/restores them through the built import-shards CLI",
    async () => {
      const baseTemp = await mkdtemp(join(tmpdir(), "spx-cli-shards-l2-"));
      const srcRepo = join(baseTemp, "src");
      const dstRepo = join(baseTemp, "dst");
      const exportDir = join(baseTemp, "bundles");
      const gitEnv = buildGitTestEnvironment();
      const shardFlag = EXECUTE_RUN_CLI_SURFACE.shardOptionFlags.split(" ")[0];
      const exportDirFlag = EXECUTE_RUN_CLI_SURFACE.exportDirOptionFlags.split(" ")[0];
      const expectShardsFlag = EXECUTE_RUN_CLI_SURFACE.expectShardsOptionFlags.split(" ")[0];
      const bundle1Dir = join(exportDir, "cli-l2-bundle-1");
      const bundle2Dir = join(exportDir, "cli-l2-bundle-2");
      try {
        await mkdir(join(srcRepo, "spx/10-sample.enabler/tests"), { recursive: true });
        await writeFile(join(srcRepo, TYPESCRIPT_MARKER), JSON.stringify({ compilerOptions: { strict: true } }));
        await writeFile(
          join(srcRepo, "spx/10-sample.enabler/tests/one.l1.test.ts"),
          "import { describe, expect, it } from 'vitest'; describe('one', () => { it('ok', () => expect(1).toBe(1)); });\n",
        );
        await writeFile(
          join(srcRepo, "spx/10-sample.enabler/tests/two.l1.test.ts"),
          "import { describe, expect, it } from 'vitest'; describe('two', () => { it('ok', () => expect(2).toBe(2)); });\n",
        );
        await execa(GIT_TEST_COMMAND, [GIT_TEST_SUBCOMMANDS.INIT], {
          cwd: srcRepo,
        });
        await execa(GIT_TEST_COMMAND, [GIT_TEST_SUBCOMMANDS.ADD, TYPESCRIPT_MARKER, "spx"], {
          cwd: srcRepo,
        });
        await execa(
          GIT_TEST_COMMAND,
          [
            GIT_TEST_FLAGS.CONFIG_OVERRIDE,
            `${GIT_TEST_CONFIG.USER_NAME_KEY}=${GIT_TEST_CONFIG.USER_NAME}`,
            GIT_TEST_FLAGS.CONFIG_OVERRIDE,
            `${GIT_TEST_CONFIG.EMAIL_KEY}=${GIT_TEST_CONFIG.EMAIL}`,
            GIT_TEST_SUBCOMMANDS.COMMIT,
            GIT_TEST_FLAGS.COMMIT_MESSAGE,
            "cli-l2-init",
          ],
          {
            cwd: srcRepo,
            env: gitEnv,
          },
        );
        await cp(srcRepo, dstRepo, { recursive: true });
        await linkProductRunnerToolchain(srcRepo);

        const cliEnv = {
          ...process.env,
          [JOURNAL_CLI_ENV.BACKEND]: JOURNAL_BACKEND.LOCAL,
          GITHUB_ACTIONS: "",
          GITHUB_EVENT_NAME: "",
          GITHUB_REF: "",
          GITHUB_REPOSITORY: "",
          GITHUB_EVENT_PATH: "",
        };

        const [shard1Run, shard2Run] = await Promise.all([
          execa(
            NODE_EXECUTABLE,
            [
              CLI_PATH,
              VERIFICATION_RUN_CLI_SURFACE.rootCommandName,
              VERIFY_VERIFICATION_TYPE.TEST,
              EXECUTE_RUN_CLI_SURFACE.runVerbName,
              shardFlag,
              "1/2",
              exportDirFlag,
              bundle1Dir,
            ],
            { cwd: srcRepo, env: cliEnv, reject: false },
          ),
          execa(
            NODE_EXECUTABLE,
            [
              CLI_PATH,
              VERIFICATION_RUN_CLI_SURFACE.rootCommandName,
              VERIFY_VERIFICATION_TYPE.TEST,
              EXECUTE_RUN_CLI_SURFACE.runVerbName,
              shardFlag,
              "2/2",
              exportDirFlag,
              bundle2Dir,
            ],
            { cwd: srcRepo, env: cliEnv, reject: false },
          ),
        ]);
        expect(shard1Run.exitCode, shard1Run.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
        expect(shard2Run.exitCode, shard2Run.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
        const shard1Entries = await readdir(bundle1Dir);
        expect(shard1Entries).toContain(SHARD_BUNDLE_FILES.MANIFEST);
        expect(shard1Entries).toContain(SHARD_BUNDLE_FILES.SEALED_MARKER);
        expect(shard1Entries).toContain(SHARD_BUNDLE_FILES.CREATED_MARKER);
        expect(shard1Entries.some((name) => name.startsWith("."))).toBe(false);

        const importOk = await execa(
          NODE_EXECUTABLE,
          [
            CLI_PATH,
            VERIFICATION_RUN_CLI_SURFACE.rootCommandName,
            VERIFY_VERIFICATION_TYPE.TEST,
            EXECUTE_RUN_CLI_SURFACE.importShardsVerbName,
            exportDir,
            expectShardsFlag,
            "2",
          ],
          { cwd: dstRepo, env: cliEnv, reject: false },
        );
        expect(importOk.exitCode, importOk.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
        const parsedReport = JSON.parse(importOk.stdout) as { restoredCount: number; totalShards: number };
        expect(parsedReport.restoredCount).toBe(2);
        expect(parsedReport.totalShards).toBe(2);

        const importBad = await execa(
          NODE_EXECUTABLE,
          [
            CLI_PATH,
            VERIFICATION_RUN_CLI_SURFACE.rootCommandName,
            VERIFY_VERIFICATION_TYPE.TEST,
            EXECUTE_RUN_CLI_SURFACE.importShardsVerbName,
            exportDir,
            expectShardsFlag,
            "3",
          ],
          { cwd: dstRepo, env: cliEnv, reject: false },
        );
        expect(importBad.exitCode).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
        expect(importBad.stderr.length).toBeGreaterThan(0);

        // A descendant node's test stands in the checkout and in no bundle: the operand alone leaves it out.
        const importedNode = "spx/10-sample.enabler";
        const descendantTests = join(dstRepo, importedNode, "20-descendant.enabler/tests");
        await mkdir(descendantTests, { recursive: true });
        await writeFile(join(descendantTests, "three.l1.test.ts"), "");
        const importOf = (...selection: readonly string[]) =>
          execa(
            NODE_EXECUTABLE,
            [
              CLI_PATH,
              VERIFICATION_RUN_CLI_SURFACE.rootCommandName,
              VERIFY_VERIFICATION_TYPE.TEST,
              EXECUTE_RUN_CLI_SURFACE.importShardsVerbName,
              exportDir,
              ...selection,
              expectShardsFlag,
              "2",
            ],
            { cwd: dstRepo, env: cliEnv, reject: false },
          );

        const importOfNode = await importOf(importedNode);
        expect(importOfNode.exitCode, importOfNode.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
        expect(JSON.parse(importOfNode.stdout)).toMatchObject({ expectedModuleCount: 2 });

        const importOfSubtree = await importOf(importedNode, PATH_OPERAND_CLI_SURFACE.recursiveLongFlag);
        expect(importOfSubtree.exitCode).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
        expect(importOfSubtree.stderr).toContain(IMPORT_SHARDS_ERROR.SCOPE_MISMATCH);
      } finally {
        await rm(baseTemp, { recursive: true, force: true });
      }
    },
    VITEST_TEST_TIMEOUT * 2,
  );
});
