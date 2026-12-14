import { Command, CommanderError } from "commander";
import { basename, join, sep } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

import { SESSION_INJECTION_SECTION_PREFIX } from "@/commands/session/pickup";
import { buildSessionFrontMatterContent } from "@/domains/session/create";
import {
  SessionInvalidContentError,
  SessionInvalidGoalError,
  SessionInvalidJsonHeaderError,
  SessionInvalidNextStepError,
  SessionLegacyFrontmatterInputError,
  SessionWorkBranchNotOnOriginError,
} from "@/domains/session/errors";
import {
  HANDOFF_BASE_DIRTY_HEADER,
  HANDOFF_BASE_FACT_LABEL,
  HANDOFF_BASE_MARK,
  HANDOFF_BASE_PREREQUISITE_LABEL,
  HANDOFF_BASE_REMEDY,
  HANDOFF_BASE_UNRESOLVED,
  SESSION_HANDOFF_BASE_ERROR_NAME,
} from "@/domains/session/handoff-base-checklist";
import { FIELD_SELECTION_SEPARATOR, parseSessionMetadata, SESSION_RECORD_FIELD } from "@/domains/session/list";
import { RECONCILE_REFERENCE_KIND, RECONCILE_VERDICT, type ReconcileFinding } from "@/domains/session/reconcile";
import { SESSION_SHOW_LABEL } from "@/domains/session/show";
import {
  formatSessionOutputMarker,
  SESSION_FILE_ENCODING,
  SESSION_OUTPUT_MARKER,
  SESSION_PRIORITY,
  SESSION_STATUSES,
  type SessionStatus,
} from "@/domains/session/types";
import type { CliInvocation } from "@/interfaces/cli/product-context";
import { SPX_COMMANDER_PARSE_SOURCE } from "@/interfaces/cli/product-context";
import { createCliProgram } from "@/interfaces/cli/program";
import {
  createSessionDomain,
  sessionDomain as sessionDomainDescriptor,
  type SessionDomainDependencies,
} from "@/interfaces/cli/session";
import {
  sessionCliDefinition,
  sessionOptionToken,
  sessionSubcommandOptions,
} from "@/interfaces/cli/session/definition";
import {
  GIT_COMMON_DIR_ARGS,
  GIT_CORE_BARE_ARGS,
  GIT_CORE_BARE_TRUE,
  GIT_CURRENT_BRANCH_ARGS,
  GIT_HEAD_SHA_ARGS,
  GIT_REMOTE_GET_URL_ORIGIN_ARGS,
  GIT_SHOW_TOPLEVEL_ARGS,
  GIT_STATUS_PORCELAIN_ARGS,
  GIT_WORKTREE_LIST_PORCELAIN_ARGS,
  GIT_WORKTREE_PORCELAIN_ROOT_PREFIX,
  type GitDependencies,
  NOT_GIT_REPO_WARNING,
} from "@/lib/git/root";
import { sessionsScopeDir } from "@/lib/state-store";
import { arbitrarySourceFilePath, sampleLiteralTestValue } from "@testing/generators/literal/literal";
import {
  arbitraryBarePoolLayoutCase,
  arbitraryBarePoolWithoutMainCheckoutLayoutCase,
  arbitraryBarePoolWithoutOriginLayoutCase,
  sampleMainCheckoutTestValue,
} from "@testing/generators/main-checkout/main-checkout";
import {
  FORBIDDEN_HANDOFF_BASE_ORIGIN_PLACEHOLDER,
  FORBIDDEN_HANDOFF_BASE_STASH_REMEDY,
} from "@testing/generators/session/handoff-base";
import { arbitraryDistinctReconcileEntryPaths } from "@testing/generators/session/reconcile";
import {
  arbitraryHandoffHeader,
  sampleDistinctSessionIds,
  sampleSessionContent,
  sampleSessionId,
} from "@testing/generators/session/session";
import { sampleStateStoreTestValue, STATE_STORE_TEST_GENERATOR } from "@testing/generators/state-store/state-store";
import { gitArgsEqual } from "@testing/harnesses/git-test-vocabulary";
import {
  ABSENT_SESSION_ID,
  buildHandoffStdin,
  buildSessionMarkdownBody,
  createInMemorySessionHarness,
  createSessionGitDeps,
  DEFAULT_GIT_DEPS_BRANCH,
  HANDOFF_ID_TAG_PATTERN,
  HEAD_SHA,
  type InMemorySessionHarness,
  ORIGIN_DEFAULT_SHA,
  SESSION_GIT_DEPS_PATHS,
  WORKTREE_KIND,
} from "@testing/harnesses/session/harness";
import { createSessionStore } from "@testing/harnesses/session/harness";
import { extractSessionFile } from "@testing/harnesses/session/session-store";
import { ANSI_ESCAPE } from "@testing/harnesses/styled-output/ansi";

const [TODO, DOING, ARCHIVE] = SESSION_STATUSES;
const sessionDomain = sessionCliDefinition.domain.commandName;
const sessionSubcommand = sessionCliDefinition.subcommands;
const sessionOption = sessionCliDefinition.options;
const linkedWorktreeBranch = "feature/linked-local";
const linkedWorktreeRelativePath = ".worktrees/linked";
const nonBareCoreBare = String(false);
const dirtyPorcelainLine = " M uncommitted.txt";
const bareRepoDirName = "repo.git";

class ProgramExit extends Error {
  constructor(readonly exitCode: number) {
    super();
  }
}

interface SessionProgramResult {
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number;
}

const notGitDeps: GitDependencies = {
  execa: async () => ({ exitCode: 1, stdout: "", stderr: "" }),
};

function createUnresolvedOriginLinkedGitDeps(options: { readonly clean: boolean }): GitDependencies {
  const linkedWorktreeDir = join(SESSION_GIT_DEPS_PATHS.MAIN_CHECKOUT_TOPLEVEL, linkedWorktreeRelativePath);
  return {
    execa: async (_command, args) => {
      const ok = (stdout: string): { exitCode: number; stdout: string; stderr: string } => ({
        exitCode: 0,
        stdout,
        stderr: "",
      });
      if (gitArgsEqual(args, GIT_SHOW_TOPLEVEL_ARGS)) return ok(linkedWorktreeDir);
      if (gitArgsEqual(args, GIT_COMMON_DIR_ARGS)) return ok(SESSION_GIT_DEPS_PATHS.SHARED_COMMON_DIR);
      if (gitArgsEqual(args, GIT_CURRENT_BRANCH_ARGS)) return ok(linkedWorktreeBranch);
      if (gitArgsEqual(args, GIT_HEAD_SHA_ARGS)) return ok(HEAD_SHA);
      if (gitArgsEqual(args, GIT_STATUS_PORCELAIN_ARGS)) return ok(options.clean ? "" : dirtyPorcelainLine);
      if (gitArgsEqual(args, GIT_CORE_BARE_ARGS)) return ok(nonBareCoreBare);
      return { exitCode: 1, stdout: "", stderr: "" };
    },
  };
}

function createBarePoolHandoffGitDeps(options: {
  readonly poolContainer: string;
  readonly currentWorktree: string;
  readonly worktreeRoots: readonly string[];
  readonly originUrl?: string;
}): GitDependencies {
  const commonDir = join(options.poolContainer, bareRepoDirName);
  return {
    execa: async (_command, args) => {
      const ok = (stdout: string): { exitCode: number; stdout: string; stderr: string } => ({
        exitCode: 0,
        stdout,
        stderr: "",
      });
      if (gitArgsEqual(args, GIT_SHOW_TOPLEVEL_ARGS)) return ok(options.currentWorktree);
      if (gitArgsEqual(args, GIT_COMMON_DIR_ARGS)) return ok(commonDir);
      if (gitArgsEqual(args, GIT_CURRENT_BRANCH_ARGS)) return ok(linkedWorktreeBranch);
      if (gitArgsEqual(args, GIT_HEAD_SHA_ARGS)) return ok(HEAD_SHA);
      if (gitArgsEqual(args, GIT_STATUS_PORCELAIN_ARGS)) return ok("");
      if (gitArgsEqual(args, GIT_CORE_BARE_ARGS)) return ok(GIT_CORE_BARE_TRUE);
      if (gitArgsEqual(args, GIT_WORKTREE_LIST_PORCELAIN_ARGS)) {
        return ok(options.worktreeRoots.map((root) => `${GIT_WORKTREE_PORCELAIN_ROOT_PREFIX}${root}`).join("\n\n"));
      }
      if (gitArgsEqual(args, GIT_REMOTE_GET_URL_ORIGIN_ARGS) && options.originUrl !== undefined) {
        return ok(options.originUrl);
      }
      return { exitCode: 1, stdout: "", stderr: "" };
    },
  };
}

function applyExitOverride(command: Command): void {
  command.exitOverride();
  for (const subcommand of command.commands) {
    applyExitOverride(subcommand);
  }
}

async function runSessionProgram(
  harness: InMemorySessionHarness,
  args: readonly string[],
  options: {
    readonly cwd?: string;
    readonly stdin?: string;
    readonly gitDeps?: GitDependencies;
    readonly env?: Readonly<Record<string, string | undefined>>;
    readonly isStdoutTty?: boolean;
  } = {},
): Promise<SessionProgramResult> {
  const stdout: string[] = [];
  const stderr: string[] = [];
  let exitCode = 0;
  const cwd = options.cwd ?? harness.productDir;
  const deps: SessionDomainDependencies = {
    fs: harness.fs,
    gitDeps: options.gitDeps ?? createSessionGitDeps({ worktreeKind: WORKTREE_KIND.MAIN_CHECKOUT }),
    env: options.env ?? {},
    isStdoutTty: options.isStdoutTty ?? false,
    readStdin: async () => options.stdin,
  };

  const program = createCliProgram({
    domains: [createSessionDomain(deps)],
    processCwd: () => cwd,
    writeStdout: (chunk) => stdout.push(chunk),
    writeStderr: (chunk) => stderr.push(chunk),
    setExitCode: (code) => {
      exitCode = code;
    },
    exit: (code) => {
      exitCode = code;
      throw new ProgramExit(code);
    },
  });
  applyExitOverride(program);

  try {
    await program.parseAsync(args, { from: SPX_COMMANDER_PARSE_SOURCE });
  } catch (error) {
    if (error instanceof ProgramExit) {
      // Captured in exitCode above.
    } else if (error instanceof CommanderError) {
      exitCode = error.exitCode;
    } else {
      throw error;
    }
  }

  return { stdout: stdout.join(""), stderr: stderr.join(""), exitCode };
}

function descriptorInvocation(): CliInvocation {
  return {
    methodologyTreeRoot: undefined,
    io: {
      writeStdout: () => {},
      writeStderr: () => {},
      writePassThrough: () => {},
      writePassThroughError: () => {},
      setExitCode: () => {},
      exit: (exitCode): never => {
        throw new Error(`unexpected descriptor exit ${exitCode}`);
      },
    },
    resolveEffectiveInvocationDir: () => "/descriptor-cwd",
    resolveProductContext: () => ({
      effectiveInvocationDir: "/descriptor-cwd",
      productDir: "/descriptor-product",
    }),
  };
}

function factLine(stderr: string, label: string): string {
  const prefix = `${label}: `;
  const line = stderr.split("\n").find((candidate) => candidate.trimStart().startsWith(prefix));
  expect(line, `expected a fact line for "${label}"`).toBeDefined();
  return line ?? "";
}

function prerequisiteLine(stderr: string, label: string): string {
  const line = stderr.split("\n").find((candidate) => candidate.includes(label));
  expect(line, `expected a prerequisite line for "${label}"`).toBeDefined();
  return line ?? "";
}

function registeredSessionCommand(program: Command): Command {
  const command = program.commands.find((candidate) => candidate.name() === sessionDomain);
  expect(command).toBeDefined();
  return command as Command;
}

function registeredSubcommand(sessionCommand: Command, commandName: string): Command {
  const command = sessionCommand.commands.find((candidate) => candidate.name() === commandName);
  expect(command).toBeDefined();
  return command as Command;
}

describe("session CLI descriptor registry", () => {
  it("registers every session subcommand and option from the source-owned definition", () => {
    const program = new Command();

    sessionDomainDescriptor.register(program, descriptorInvocation());

    const sessionCommand = registeredSessionCommand(program);
    expect(sessionCommand.description()).toBe(sessionCliDefinition.domain.description);
    for (const { subcommand: definition, options } of sessionSubcommandOptions) {
      const command = registeredSubcommand(sessionCommand, definition.commandName);

      expect(command.description()).toBe(definition.description);
      if (definition.operand !== undefined) {
        expect(command.usage()).toContain(definition.operand);
      }
      expect(command.options.map((option) => option.flags)).toEqual(options.map(sessionOptionToken));
    }
  });
});

describe("session CLI compliance", () => {
  let harness: InMemorySessionHarness;

  beforeEach(async () => {
    harness = await createInMemorySessionHarness();
  });

  it("ALWAYS: variadic commands process IDs after a failed ID", async () => {
    const validId = sampleSessionId();
    await harness.writeSession(TODO, validId);
    const result = await runSessionProgram(harness, [
      sessionDomain,
      sessionSubcommand.delete.commandName,
      ABSENT_SESSION_ID,
      validId,
      sessionOption.sessionsDir.flag,
      harness.sessionsDir,
    ]);
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain(ABSENT_SESSION_ID);
    expect(result.stderr).toContain(validId);
    expect(await harness.isInStatus(TODO, validId)).toBe(false);
  });

  it("ALWAYS: partial failure exits non-zero while preserving successful work", async () => {
    const validId = sampleSessionId();
    await harness.writeSession(TODO, validId);
    const result = await runSessionProgram(harness, [
      sessionDomain,
      sessionSubcommand.archive.commandName,
      validId,
      ABSENT_SESSION_ID,
      sessionOption.sessionsDir.flag,
      harness.sessionsDir,
    ]);
    expect(result.exitCode).toBe(1);
    expect(await harness.isInStatus(ARCHIVE, validId)).toBe(true);
  });

  it("NEVER: pickup drops IDs beyond the first", async () => {
    const ids = [...sampleDistinctSessionIds(2)];
    for (const id of ids) {
      await harness.writeSession(TODO, id);
    }
    const result = await runSessionProgram(harness, [
      sessionDomain,
      sessionSubcommand.pickup.commandName,
      ...ids,
      sessionOption.sessionsDir.flag,
      harness.sessionsDir,
    ]);
    expect(result.exitCode).toBe(0);
    for (const id of ids) {
      expect(await harness.isInStatus(DOING, id)).toBe(true);
      expect(result.stdout).toContain(formatSessionOutputMarker(SESSION_OUTPUT_MARKER.PICKUP_ID, id));
    }
  });

  it("ALWAYS: pickup partial failure exits non-zero while preserving successful work", async () => {
    const validId = sampleSessionId();
    await harness.writeSession(TODO, validId);
    const result = await runSessionProgram(harness, [
      sessionDomain,
      sessionSubcommand.pickup.commandName,
      validId,
      ABSENT_SESSION_ID,
      sessionOption.sessionsDir.flag,
      harness.sessionsDir,
    ]);
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain(ABSENT_SESSION_ID);
    expect(result.stderr).toContain(validId);
    expect(await harness.isInStatus(DOING, validId)).toBe(true);
  });

  it("ALWAYS: pickup --no-inject suppresses CLI auto-injection", async () => {
    const sessionId = sampleSessionId();
    const filePath = sampleLiteralTestValue(arbitrarySourceFilePath());
    const fileContent = sampleSessionContent();
    await harness.writeProductFile(filePath, fileContent);
    await harness.writeSession(TODO, sessionId, { files: [filePath] });

    const result = await runSessionProgram(harness, [
      sessionDomain,
      sessionSubcommand.pickup.commandName,
      sessionOption.noInject.flag,
      sessionId,
      sessionOption.sessionsDir.flag,
      harness.sessionsDir,
    ]);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain(formatSessionOutputMarker(SESSION_OUTPUT_MARKER.PICKUP_ID, sessionId));
    expect(result.stdout).not.toContain(SESSION_INJECTION_SECTION_PREFIX);
    expect(result.stdout).not.toContain(fileContent);
  });

  it("ALWAYS: handoff preserves body bytes after the JSON-prefix separator", async () => {
    const body = "  # Body with edge whitespace  \n";
    const result = await runSessionProgram(
      harness,
      [sessionDomain, sessionSubcommand.handoff.commandName, sessionOption.sessionsDir.flag, harness.sessionsDir],
      { stdin: `{"goal":"Preserve body","next_step":"Inspect session file"}\n${body}` },
    );
    expect(result.exitCode).toBe(0);
    const sessionFile = extractSessionFile(result.stdout);
    const onDisk = await harness.fs.readFile(sessionFile, SESSION_FILE_ENCODING);
    expect(onDisk.endsWith(body)).toBe(true);
  });

  it("ALWAYS: frontmatter validation diagnostics include error names", async () => {
    const emptyContent = await runSessionProgram(
      harness,
      [sessionDomain, sessionSubcommand.handoff.commandName, sessionOption.sessionsDir.flag, harness.sessionsDir],
      { stdin: "   \n" },
    );
    const omitsGoal = await runSessionProgram(
      harness,
      [sessionDomain, sessionSubcommand.handoff.commandName, sessionOption.sessionsDir.flag, harness.sessionsDir],
      {
        stdin: `${
          JSON.stringify({
            priority: SESSION_PRIORITY.HIGH,
            next_step: sampleLiteralTestValue(arbitraryHandoffHeader()).next_step,
            specs: [],
            files: [],
          })
        }\n${buildSessionMarkdownBody("missing goal")}`,
      },
    );
    const omitsNextStep = await runSessionProgram(
      harness,
      [sessionDomain, sessionSubcommand.handoff.commandName, sessionOption.sessionsDir.flag, harness.sessionsDir],
      {
        stdin: `${
          JSON.stringify({
            priority: SESSION_PRIORITY.HIGH,
            goal: sampleLiteralTestValue(arbitraryHandoffHeader()).goal,
            specs: [],
            files: [],
          })
        }\n${buildSessionMarkdownBody("missing next step")}`,
      },
    );
    const legacyYaml = await runSessionProgram(
      harness,
      [sessionDomain, sessionSubcommand.handoff.commandName, sessionOption.sessionsDir.flag, harness.sessionsDir],
      {
        stdin: buildSessionFrontMatterContent(
          [
            `${SESSION_RECORD_FIELD.PRIORITY}: ${SESSION_PRIORITY.HIGH}`,
            `${SESSION_RECORD_FIELD.GOAL}: ${JSON.stringify("Legacy shape")}`,
            `${SESSION_RECORD_FIELD.NEXT_STEP}: ${JSON.stringify("Should reject")}`,
          ],
          buildSessionMarkdownBody("legacy shape"),
        ),
      },
    );
    const malformedJson = await runSessionProgram(
      harness,
      [sessionDomain, sessionSubcommand.handoff.commandName, sessionOption.sessionsDir.flag, harness.sessionsDir],
      { stdin: JSON.stringify({ priority: SESSION_PRIORITY.HIGH, goal: "oops" }).slice(0, -1) },
    );

    expect(emptyContent.exitCode).toBe(1);
    expect(emptyContent.stderr).toContain(SessionInvalidContentError.name);
    expect(omitsGoal.exitCode).toBe(1);
    expect(omitsGoal.stderr).toContain(SessionInvalidGoalError.name);
    expect(omitsNextStep.exitCode).toBe(1);
    expect(omitsNextStep.stderr).toContain(SessionInvalidNextStepError.name);
    expect(legacyYaml.exitCode).toBe(1);
    expect(legacyYaml.stderr).toContain(SessionLegacyFrontmatterInputError.name);
    expect(malformedJson.exitCode).toBe(1);
    expect(malformedJson.stderr).toContain(SessionInvalidJsonHeaderError.name);
    expect(await harness.fs.readdir(harness.statusDir(TODO))).toEqual([]);
  });

  it("ALWAYS: archive moves a session of any frontmatter shape through the CLI", async () => {
    const sessionId = sampleSessionId();
    await harness.writeRawSession(TODO, sessionId, sampleSessionContent());
    const result = await runSessionProgram(harness, [
      sessionDomain,
      sessionSubcommand.archive.commandName,
      sessionId,
      sessionOption.sessionsDir.flag,
      harness.sessionsDir,
    ]);
    expect(result.exitCode).toBe(0);
    expect(await harness.isInStatus(ARCHIVE, sessionId)).toBe(true);
  });
});

describe("session CLI handoff git_ref recording", () => {
  let harness: InMemorySessionHarness;

  beforeEach(async () => {
    harness = await createInMemorySessionHarness();
  });

  it("explicit git_ref present on origin: records the work-branch ref and exits 0", async () => {
    const workBranch = "feat/cli-explicit-ref";
    const gitDeps = createSessionGitDeps({
      worktreeKind: WORKTREE_KIND.MAIN_CHECKOUT,
      originWorkBranches: [workBranch],
    });
    const result = await runSessionProgram(
      harness,
      [sessionDomain, sessionSubcommand.handoff.commandName, sessionOption.sessionsDir.flag, harness.sessionsDir],
      {
        gitDeps,
        stdin:
          `{"goal":"Anchor at work branch","next_step":"Resume on the feature branch","git_ref":"${workBranch}"}\n# Session`,
      },
    );
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toMatch(HANDOFF_ID_TAG_PATTERN);
    const metadata = parseSessionMetadata(
      await harness.fs.readFile(extractSessionFile(result.stdout), SESSION_FILE_ENCODING),
    );
    expect(metadata.git_ref).toBe(workBranch);
  });

  it("explicit git_ref absent from origin: refuses naming SessionWorkBranchNotOnOriginError and writes no file", async () => {
    const workBranch = "feat/cli-missing-on-origin";
    const result = await runSessionProgram(
      harness,
      [sessionDomain, sessionSubcommand.handoff.commandName, sessionOption.sessionsDir.flag, harness.sessionsDir],
      {
        stdin:
          `{"goal":"Anchor at work branch","next_step":"Resume on the feature branch","git_ref":"${workBranch}"}\n# Session`,
      },
    );
    expect(result.exitCode).not.toBe(0);
    expect(result.stderr).toContain(SessionWorkBranchNotOnOriginError.name);
    expect(await harness.fs.readdir(harness.statusDir(TODO))).toEqual([]);
  });
});

const unresolvedBarePoolCases: ReadonlyArray<{
  readonly label: string;
  readonly arbitrary: typeof arbitraryBarePoolWithoutOriginLayoutCase;
}> = [
  { label: "no origin remote", arbitrary: arbitraryBarePoolWithoutOriginLayoutCase },
  { label: "an origin name no worktree bears", arbitrary: arbitraryBarePoolWithoutMainCheckoutLayoutCase },
];

describe("session CLI handoff-base wiring", () => {
  let harness: InMemorySessionHarness;

  beforeEach(async () => {
    harness = await createInMemorySessionHarness();
  });

  function runHandoffWith(gitDeps: GitDependencies, cwd?: string): Promise<SessionProgramResult> {
    return runSessionProgram(
      harness,
      [sessionDomain, sessionSubcommand.handoff.commandName, sessionOption.sessionsDir.flag, harness.sessionsDir],
      {
        cwd,
        gitDeps,
        stdin: buildHandoffStdin(sampleLiteralTestValue(arbitraryHandoffHeader()), buildSessionMarkdownBody("Wiring")),
      },
    );
  }

  it("refused: a non-main checkout writes the rendered checklist to stderr and exits non-zero", async () => {
    const linkedWorktreeDir = join(SESSION_GIT_DEPS_PATHS.MAIN_CHECKOUT_TOPLEVEL, linkedWorktreeRelativePath);
    const result = await runHandoffWith(createUnresolvedOriginLinkedGitDeps({ clean: true }), linkedWorktreeDir);

    expect(result.exitCode).not.toBe(0);
    expect(result.stderr).toContain(SESSION_HANDOFF_BASE_ERROR_NAME);
    expect(result.stderr).toContain(HANDOFF_BASE_PREREQUISITE_LABEL.CLEAN_WORKING_TREE);
    expect(factLine(result.stderr, HANDOFF_BASE_FACT_LABEL.HEAD)).toContain(HEAD_SHA);
    expect(factLine(result.stderr, HANDOFF_BASE_FACT_LABEL.CURRENT_WORKTREE)).toContain(linkedWorktreeRelativePath);
    expect(factLine(result.stderr, HANDOFF_BASE_FACT_LABEL.MAIN_CHECKOUT)).toContain(
      basename(SESSION_GIT_DEPS_PATHS.MAIN_CHECKOUT_TOPLEVEL),
    );
    expect(factLine(result.stderr, HANDOFF_BASE_FACT_LABEL.DEFAULT_BRANCH).trim()).toBe(
      `${HANDOFF_BASE_FACT_LABEL.DEFAULT_BRANCH}: ${HANDOFF_BASE_UNRESOLVED}`,
    );
    expect(factLine(result.stderr, HANDOFF_BASE_FACT_LABEL.DEFAULT_TIP).trim()).toBe(
      `${HANDOFF_BASE_FACT_LABEL.DEFAULT_TIP}: ${HANDOFF_BASE_UNRESOLVED}`,
    );
    expect(result.stderr).not.toContain(FORBIDDEN_HANDOFF_BASE_STASH_REMEDY);
    expect(result.stderr).not.toContain(FORBIDDEN_HANDOFF_BASE_ORIGIN_PLACEHOLDER);
    expect(await harness.fs.readdir(harness.statusDir(TODO))).toEqual([]);
  });

  it("refused: a dirty non-main checkout marks the clean-working-tree prerequisite unmet", async () => {
    const linkedWorktreeDir = join(SESSION_GIT_DEPS_PATHS.MAIN_CHECKOUT_TOPLEVEL, linkedWorktreeRelativePath);
    const result = await runHandoffWith(createUnresolvedOriginLinkedGitDeps({ clean: false }), linkedWorktreeDir);

    expect(result.exitCode).not.toBe(0);
    expect(result.stderr.split("\n")[0]).toBe(HANDOFF_BASE_DIRTY_HEADER);
    expect(result.stderr).toContain(SESSION_HANDOFF_BASE_ERROR_NAME);
    const dirtyLine = prerequisiteLine(result.stderr, HANDOFF_BASE_PREREQUISITE_LABEL.CLEAN_WORKING_TREE);
    expect(dirtyLine).toContain(HANDOFF_BASE_MARK.UNMET);
    expect(dirtyLine).toContain(HANDOFF_BASE_REMEDY.COMMIT_BEFORE_HANDOFF);
    expect(dirtyLine).not.toContain(HANDOFF_BASE_REMEDY.MAIN_CHECKOUT_ONLY);
    expect(dirtyLine).not.toContain(HANDOFF_BASE_REMEDY.DETACH_TO_TIP_OR_MAIN_CHECKOUT);
    expect(await harness.fs.readdir(harness.statusDir(TODO))).toEqual([]);
  });

  it("bare pool with a repository-named worktree: the checklist names the resolved main-checkout path", async () => {
    const layout = sampleMainCheckoutTestValue(arbitraryBarePoolLayoutCase());
    const poolContainer = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
    const [nonMainName] = layout.otherNames;
    const worktreeRoots = layout.spec.worktrees.map((wt) => join(poolContainer, wt.name));
    const currentWorktree = join(poolContainer, nonMainName);
    const result = await runHandoffWith(
      createBarePoolHandoffGitDeps({
        poolContainer,
        currentWorktree,
        worktreeRoots,
        originUrl: layout.spec.origin,
      }),
      currentWorktree,
    );

    expect(result.exitCode).not.toBe(0);
    expect(result.stderr).toContain(SESSION_HANDOFF_BASE_ERROR_NAME);
    const mainLine = factLine(result.stderr, HANDOFF_BASE_FACT_LABEL.MAIN_CHECKOUT);
    expect(mainLine).toContain(`${sep}${layout.mainCheckoutName}`);
    expect(mainLine).not.toContain(HANDOFF_BASE_UNRESOLVED);
    expect(await harness.fs.readdir(harness.statusDir(TODO))).toEqual([]);
  });

  it.each(unresolvedBarePoolCases)(
    "bare pool with $label: the checklist renders the main-checkout path unresolved",
    async ({ arbitrary }) => {
      const layout = sampleMainCheckoutTestValue(arbitrary());
      const poolContainer = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
      const worktreeRoots = layout.spec.worktrees.map((wt) => join(poolContainer, wt.name));
      const currentWorktree = join(poolContainer, layout.nonMainCheckoutName);
      const result = await runHandoffWith(
        createBarePoolHandoffGitDeps({
          poolContainer,
          currentWorktree,
          worktreeRoots,
          originUrl: layout.spec.origin,
        }),
        currentWorktree,
      );

      expect(result.exitCode).not.toBe(0);
      expect(result.stderr).toContain(SESSION_HANDOFF_BASE_ERROR_NAME);
      expect(factLine(result.stderr, HANDOFF_BASE_FACT_LABEL.MAIN_CHECKOUT).trim()).toBe(
        `${HANDOFF_BASE_FACT_LABEL.MAIN_CHECKOUT}: ${HANDOFF_BASE_UNRESOLVED}`,
      );
      expect(await harness.fs.readdir(harness.statusDir(TODO))).toEqual([]);
    },
  );

  it("permitted: a clean non-main worktree detached at the origin tip writes the session and no checklist", async () => {
    const gitDeps = createSessionGitDeps({
      worktreeKind: WORKTREE_KIND.NON_MAIN,
      branch: null,
      clean: true,
      detachedAtDefaultTip: true,
    });
    const result = await runHandoffWith(gitDeps, SESSION_GIT_DEPS_PATHS.NON_MAIN_TOPLEVEL);

    expect(result.exitCode, result.stderr).toBe(0);
    expect(result.stdout).toMatch(HANDOFF_ID_TAG_PATTERN);
    expect(extractSessionFile(result.stdout)).not.toHaveLength(0);
    expect(result.stderr.trim()).toHaveLength(0);
    expect(await harness.fs.readdir(harness.statusDir(TODO))).toHaveLength(1);
  });

  it("refused with a resolved origin: the checklist names the real default branch and origin tip", async () => {
    const gitDeps = createSessionGitDeps({
      worktreeKind: WORKTREE_KIND.NON_MAIN,
      branch: linkedWorktreeBranch,
      clean: true,
    });
    const result = await runHandoffWith(gitDeps, SESSION_GIT_DEPS_PATHS.NON_MAIN_TOPLEVEL);

    expect(result.exitCode).not.toBe(0);
    expect(result.stderr).toContain(SESSION_HANDOFF_BASE_ERROR_NAME);
    expect(factLine(result.stderr, HANDOFF_BASE_FACT_LABEL.DEFAULT_BRANCH).trim()).toBe(
      `${HANDOFF_BASE_FACT_LABEL.DEFAULT_BRANCH}: ${DEFAULT_GIT_DEPS_BRANCH}`,
    );
    expect(factLine(result.stderr, HANDOFF_BASE_FACT_LABEL.DEFAULT_TIP)).toContain(ORIGIN_DEFAULT_SHA);
    expect(factLine(result.stderr, HANDOFF_BASE_FACT_LABEL.HEAD)).toContain(HEAD_SHA);
    expect(await harness.fs.readdir(harness.statusDir(TODO))).toEqual([]);
  });
});

describe("session CLI non-git warning", () => {
  const WARNING_CASES: readonly {
    readonly subcommand: string;
    readonly seed: SessionStatus | null;
  }[] = [
    { subcommand: sessionSubcommand.list.commandName, seed: null },
    { subcommand: sessionSubcommand.todo.commandName, seed: null },
    { subcommand: sessionSubcommand.prune.commandName, seed: null },
    { subcommand: sessionSubcommand.show.commandName, seed: TODO },
    { subcommand: sessionSubcommand.delete.commandName, seed: TODO },
    { subcommand: sessionSubcommand.pickup.commandName, seed: TODO },
    { subcommand: sessionSubcommand.reconcile.commandName, seed: TODO },
    { subcommand: sessionSubcommand.release.commandName, seed: DOING },
    { subcommand: sessionSubcommand.archive.commandName, seed: TODO },
  ];

  async function createNonGitStore(): Promise<{
    readonly harness: InMemorySessionHarness;
    readonly fallbackStore: Awaited<ReturnType<typeof createSessionStore>>;
  }> {
    const harness = await createInMemorySessionHarness();
    const fallbackSessionsDir = sessionsScopeDir(harness.productDir);
    const fallbackStore = await createSessionStore(fallbackSessionsDir, harness.fs);
    return { harness, fallbackStore };
  }

  for (const { subcommand, seed } of WARNING_CASES) {
    it(`ALWAYS: spx session ${subcommand} surfaces the non-git diagnostic on stderr`, async () => {
      const { harness, fallbackStore } = await createNonGitStore();
      const id = sampleSessionId();
      if (seed !== null) {
        await fallbackStore.writeSession(seed, id);
      }
      const args = seed === null ? [sessionDomain, subcommand] : [sessionDomain, subcommand, id];
      const result = await runSessionProgram(harness, args, { gitDeps: notGitDeps });
      expect(result.stderr).toContain(NOT_GIT_REPO_WARNING);
    });
  }

  it("ALWAYS: handoff refuses a non-git base silently — no diagnostic, non-zero exit, no session written", async () => {
    const { harness, fallbackStore } = await createNonGitStore();
    const stdin = buildHandoffStdin(
      sampleLiteralTestValue(arbitraryHandoffHeader()),
      buildSessionMarkdownBody("Non-git handoff"),
    );
    const result = await runSessionProgram(harness, [sessionDomain, sessionSubcommand.handoff.commandName], {
      gitDeps: notGitDeps,
      stdin,
    });
    expect(result.exitCode).not.toBe(0);
    expect(result.stderr).not.toContain(NOT_GIT_REPO_WARNING);
    expect(result.stderr).not.toContain(SESSION_HANDOFF_BASE_ERROR_NAME);
    expect(result.stderr.trim()).toHaveLength(0);
    expect(await harness.fs.readdir(fallbackStore.statusDir(TODO))).toEqual([]);
  });

  it("NEVER: the non-git diagnostic claims sessions will be created", async () => {
    const { harness } = await createNonGitStore();
    const result = await runSessionProgram(harness, [sessionDomain, sessionSubcommand.list.commandName], {
      gitDeps: notGitDeps,
    });
    expect(result.stderr.trim()).not.toHaveLength(0);
    expect(result.stderr).not.toMatch(/creat/i);
  });
});

describe("session CLI — JSON list field selection", () => {
  let harness: InMemorySessionHarness;

  beforeEach(async () => {
    harness = await createInMemorySessionHarness();
  });

  it("ALWAYS: `session list --fields` and `session todo --fields` emit exactly the named fields, exit 0", async () => {
    const id = sampleSessionId();
    await harness.writeSession(TODO, id);
    const selection = [
      SESSION_RECORD_FIELD.ID,
      SESSION_RECORD_FIELD.PRIORITY,
      SESSION_RECORD_FIELD.GOAL,
      SESSION_RECORD_FIELD.NEXT_STEP,
      SESSION_RECORD_FIELD.GIT_REF,
    ];
    const fieldsArg = selection.join(FIELD_SELECTION_SEPARATOR);
    for (const subcommand of [sessionSubcommand.list.commandName, sessionSubcommand.todo.commandName]) {
      const result = await runSessionProgram(harness, [
        sessionDomain,
        subcommand,
        sessionOption.fields.flag,
        fieldsArg,
        sessionOption.sessionsDir.flag,
        harness.sessionsDir,
      ]);
      expect(result.exitCode).toBe(0);
      const parsed = JSON.parse(result.stdout) as Record<string, Array<Record<string, unknown>>>;
      expect(Object.keys(parsed[TODO][0])).toEqual(selection);
    }
  });

  it("NEVER: an unknown `--fields` token yields JSON — stderr names the token and the valid set, non-zero exit", async () => {
    const id = sampleSessionId();
    await harness.writeSession(TODO, id);
    const unknownToken = sampleSessionId();
    const result = await runSessionProgram(harness, [
      sessionDomain,
      sessionSubcommand.list.commandName,
      sessionOption.fields.flag,
      unknownToken,
      sessionOption.sessionsDir.flag,
      harness.sessionsDir,
    ]);
    expect(result.exitCode).not.toBe(0);
    expect(result.stdout.trim()).toHaveLength(0);
    expect(result.stderr).toContain(unknownToken);
    for (const field of Object.values(SESSION_RECORD_FIELD)) {
      expect(result.stderr).toContain(field);
    }
  });

  it("NEVER: an empty `--fields` value yields JSON — stderr lists the valid set, non-zero exit", async () => {
    const id = sampleSessionId();
    await harness.writeSession(TODO, id);
    const result = await runSessionProgram(harness, [
      sessionDomain,
      sessionSubcommand.list.commandName,
      sessionOption.fields.flag,
      "",
      sessionOption.sessionsDir.flag,
      harness.sessionsDir,
    ]);
    expect(result.exitCode).not.toBe(0);
    expect(result.stdout.trim()).toHaveLength(0);
    for (const field of Object.values(SESSION_RECORD_FIELD)) {
      expect(result.stderr).toContain(field);
    }
  });

  it("NEVER: a separators-only `--fields` value yields JSON — stderr names the token and the valid set, non-zero exit", async () => {
    const id = sampleSessionId();
    await harness.writeSession(TODO, id);
    const result = await runSessionProgram(harness, [
      sessionDomain,
      sessionSubcommand.list.commandName,
      sessionOption.fields.flag,
      FIELD_SELECTION_SEPARATOR,
      sessionOption.sessionsDir.flag,
      harness.sessionsDir,
    ]);
    expect(result.exitCode).not.toBe(0);
    expect(result.stdout.trim()).toHaveLength(0);
    expect(result.stderr).toContain(FIELD_SELECTION_SEPARATOR);
    for (const field of Object.values(SESSION_RECORD_FIELD)) {
      expect(result.stderr).toContain(field);
    }
  });
});

describe("session CLI — JSON show output", () => {
  let harness: InMemorySessionHarness;

  beforeEach(async () => {
    harness = await createInMemorySessionHarness();
  });

  const recordFieldNames = Object.values(SESSION_RECORD_FIELD) as readonly string[];
  const expectOnlyRecordKeys = (record: Record<string, unknown>): void => {
    expect(Object.keys(record).every((key) => recordFieldNames.includes(key))).toBe(true);
  };

  it("ALWAYS: `session show <id> --json` writes a bare flat record, exit 0", async () => {
    const id = sampleSessionId();
    await harness.writeSession(TODO, id);
    const result = await runSessionProgram(harness, [
      sessionDomain,
      sessionSubcommand.show.commandName,
      id,
      sessionOption.json.flag,
      sessionOption.sessionsDir.flag,
      harness.sessionsDir,
    ]);
    expect(result.exitCode).toBe(0);
    const parsed = JSON.parse(result.stdout) as Record<string, unknown>;
    expect(Array.isArray(parsed)).toBe(false);
    expect(parsed[SESSION_RECORD_FIELD.ID]).toBe(id);
    expect(parsed[SESSION_RECORD_FIELD.STATUS]).toBe(TODO);
    expectOnlyRecordKeys(parsed);
  });

  it("ALWAYS: `session show <id...> --json` writes a JSON array of records in supplied order, exit 0", async () => {
    const ids = [...sampleDistinctSessionIds(3)];
    for (const id of ids) {
      await harness.writeSession(TODO, id);
    }
    const result = await runSessionProgram(harness, [
      sessionDomain,
      sessionSubcommand.show.commandName,
      ...ids,
      sessionOption.json.flag,
      sessionOption.sessionsDir.flag,
      harness.sessionsDir,
    ]);
    expect(result.exitCode).toBe(0);
    const parsed = JSON.parse(result.stdout) as Array<Record<string, unknown>>;
    expect(parsed.map((record) => record[SESSION_RECORD_FIELD.ID])).toEqual(ids);
    for (const record of parsed) {
      expectOnlyRecordKeys(record);
    }
  });

  it("ALWAYS: `session show` without --json leaves the text header and body output unchanged", async () => {
    const id = sampleSessionId();
    await harness.writeSession(TODO, id);
    const result = await runSessionProgram(harness, [
      sessionDomain,
      sessionSubcommand.show.commandName,
      id,
      sessionOption.sessionsDir.flag,
      harness.sessionsDir,
    ]);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain(`${SESSION_SHOW_LABEL.STATUS}: ${TODO}`);
    expect(() => JSON.parse(result.stdout)).toThrow();
  });

  it("ALWAYS: `session show <absent> --json` writes the not-found diagnostic to stderr, no stdout JSON, non-zero exit", async () => {
    const result = await runSessionProgram(harness, [
      sessionDomain,
      sessionSubcommand.show.commandName,
      ABSENT_SESSION_ID,
      sessionOption.json.flag,
      sessionOption.sessionsDir.flag,
      harness.sessionsDir,
    ]);
    expect(result.exitCode).not.toBe(0);
    expect(result.stderr).toContain(ABSENT_SESSION_ID);
    expect(result.stdout.trim()).toHaveLength(0);
  });

  it("ALWAYS: `session show <valid> <absent> --json` processes both, names the absent id on stderr, non-zero exit", async () => {
    const validId = sampleSessionId();
    await harness.writeSession(TODO, validId);
    const result = await runSessionProgram(harness, [
      sessionDomain,
      sessionSubcommand.show.commandName,
      validId,
      ABSENT_SESSION_ID,
      sessionOption.json.flag,
      sessionOption.sessionsDir.flag,
      harness.sessionsDir,
    ]);
    expect(result.exitCode).not.toBe(0);
    expect(result.stderr).toContain(ABSENT_SESSION_ID);
    expect(result.stdout.trim()).toHaveLength(0);
  });
});

const listColorFields = `${SESSION_RECORD_FIELD.ID}${FIELD_SELECTION_SEPARATOR}${SESSION_RECORD_FIELD.PRIORITY}`;

interface ListColorCase {
  readonly title: string;
  readonly args: readonly string[];
  readonly env?: Record<string, string>;
  readonly expectColor: boolean;
}

const listColorCases: readonly ListColorCase[] = [
  {
    title: "piped session list emits no ANSI escape (pipe-safe)",
    args: [sessionDomain, sessionSubcommand.list.commandName],
    expectColor: false,
  },
  {
    title: "piped session todo emits no ANSI escape (pipe-safe)",
    args: [sessionDomain, sessionSubcommand.todo.commandName],
    expectColor: false,
  },
  {
    title: "--color emits ANSI escapes even when NO_COLOR is present (flag overrides env)",
    args: [sessionDomain, sessionSubcommand.list.commandName, sessionOption.color.flag],
    env: { NO_COLOR: "1" },
    expectColor: true,
  },
  {
    title: "--no-color emits no ANSI escape",
    args: [sessionDomain, sessionSubcommand.list.commandName, sessionOption.noColor.flag],
    expectColor: false,
  },
  {
    title: "the --json path emits no ANSI escape even with --color",
    args: [sessionDomain, sessionSubcommand.list.commandName, sessionOption.json.flag, sessionOption.color.flag],
    expectColor: false,
  },
  {
    title: "the --fields path emits no ANSI escape even with --color",
    args: [
      sessionDomain,
      sessionSubcommand.list.commandName,
      sessionOption.fields.flag,
      listColorFields,
      sessionOption.color.flag,
    ],
    expectColor: false,
  },
];

describe("session CLI list color compliance", () => {
  let harness: InMemorySessionHarness;

  beforeEach(async () => {
    harness = await createInMemorySessionHarness();
    await harness.writeSession(TODO, sampleSessionId(), {
      priority: SESSION_PRIORITY.HIGH,
      goal: "uplift the list output",
      next_step: "ship the formatter",
    });
  });

  it.each(listColorCases)("ALWAYS: $title", async ({ args, env, expectColor }) => {
    const { stdout, exitCode } = await runSessionProgram(
      harness,
      [...args, sessionOption.sessionsDir.flag, harness.sessionsDir],
      { env },
    );
    expect(exitCode).toBe(0);
    if (expectColor) {
      expect(stdout).toContain(ANSI_ESCAPE);
    } else {
      expect(stdout).not.toContain(ANSI_ESCAPE);
    }
  });
});

describe("session CLI reconcile", () => {
  it("ALWAYS: reconcile writes one JSON verdict per recorded reference and exits 0", async () => {
    const harness = await createInMemorySessionHarness();
    const [readablePath, absentPath] = sampleLiteralTestValue(arbitraryDistinctReconcileEntryPaths(2));
    const id = sampleSessionId();
    await harness.writeProductFile(readablePath, "# readable entry\n");
    await harness.writeSession(TODO, id, {
      git_ref: "",
      specs: [readablePath],
      files: [absentPath],
    });

    const result = await runSessionProgram(harness, [
      sessionDomain,
      sessionSubcommand.reconcile.commandName,
      id,
      sessionOption.sessionsDir.flag,
      harness.sessionsDir,
    ]);

    expect(result.exitCode).toBe(0);
    const findings = JSON.parse(result.stdout) as ReconcileFinding[];
    expect(findings).toHaveLength(2);
    expect(findings[0].kind).toBe(RECONCILE_REFERENCE_KIND.SPEC);
    expect(findings[0].reference).toBe(readablePath);
    expect(findings[0].verdict).toBe(RECONCILE_VERDICT.CONFIRMED);
    expect(findings[1].kind).toBe(RECONCILE_REFERENCE_KIND.FILE);
    expect(findings[1].reference).toBe(absentPath);
    expect(findings[1].verdict).toBe(RECONCILE_VERDICT.DISCREPANCY);
  });

  it("NEVER: reconcile accepts more than one session ID operand", async () => {
    const harness = await createInMemorySessionHarness();
    const ids = [...sampleDistinctSessionIds(2)];
    for (const id of ids) {
      await harness.writeSession(TODO, id, { git_ref: "", specs: [], files: [] });
    }

    const result = await runSessionProgram(harness, [
      sessionDomain,
      sessionSubcommand.reconcile.commandName,
      ...ids,
      sessionOption.sessionsDir.flag,
      harness.sessionsDir,
    ]);

    expect(result.exitCode).not.toBe(0);
    expect(result.stdout.trim()).toHaveLength(0);
    expect(result.stderr.trim()).not.toHaveLength(0);
  });
});
