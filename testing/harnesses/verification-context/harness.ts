import { join } from "node:path";

import {
  VERIFICATION_CONTEXT_CLI_ENV,
  type VerificationContextCliDeps,
  verificationContextCreateCommand,
} from "@/commands/verification-context/cli";
import {
  createVerificationContextDocument,
  type VerificationContextDocument,
} from "@/domains/verification-context/context";
import {
  GIT_COMMON_DIR_ARGS,
  GIT_CURRENT_BRANCH_ARGS,
  GIT_DIR_BASENAME,
  GIT_HEAD_SHA_ARGS,
  GIT_SHOW_TOPLEVEL_ARGS,
  type GitDependencies,
} from "@/lib/git/root";
import { GIT_SUCCESS_EXIT_CODE } from "@/lib/git/tracked-paths";
import { slugBranchIdentity, STATE_STORE_TEXT_ENCODING, type StateStoreFileSystem } from "@/lib/state-store";
import { sampleStateStoreTestValue, STATE_STORE_TEST_GENERATOR } from "@testing/generators/state-store/state-store";
import {
  createDivergentVerificationContextContent,
  createRuntimeContaminatedVerificationContextFileScenario,
  createVerificationContextChangesetScenario,
  createVerificationContextFileScenario,
  createWindowsVerificationContextFileScenario,
  unsafeVerificationContextFileSubjectPaths,
  type VerificationContextCliScenario,
  type VerificationContextFileScenario,
} from "@testing/generators/verification-context";
import { createInMemoryStateStoreFileSystem } from "@testing/harnesses/state/in-memory-file-system";
import { createRecordingGitRunner } from "@testing/harnesses/test-environment/recording-git-runner";

interface PersistedVerificationContextOutput {
  readonly digest: string;
  readonly contextPath: string;
  readonly created: boolean;
}

interface PersistedScenarioResult<TScenario extends VerificationContextCliScenario> {
  readonly scenario: TScenario;
  readonly command: Awaited<ReturnType<typeof verificationContextCreateCommand>>;
  readonly result: PersistedVerificationContextOutput;
  readonly document: VerificationContextDocument;
  readonly persistedBytes: string;
  readonly canonicalJson: string;
}

class RecordingStateStoreFileSystem implements StateStoreFileSystem {
  mutationCount = 0;

  constructor(private readonly delegate: StateStoreFileSystem) {}

  async mkdir(path: string, options?: { readonly recursive?: boolean }): Promise<void> {
    this.mutationCount += 1;
    await this.delegate.mkdir(path, options);
  }

  async writeFile(path: string, data: string, options?: { readonly flag?: string }): Promise<void> {
    this.mutationCount += 1;
    await this.delegate.writeFile(path, data, options);
  }

  async appendFile(path: string, data: string): Promise<void> {
    this.mutationCount += 1;
    await this.delegate.appendFile(path, data);
  }

  readFile(path: string, encoding: "utf8"): Promise<string> {
    return this.delegate.readFile(path, encoding);
  }

  async link(existingPath: string, newPath: string): Promise<void> {
    this.mutationCount += 1;
    await this.delegate.link(existingPath, newPath);
  }

  async rename(from: string, to: string): Promise<void> {
    this.mutationCount += 1;
    await this.delegate.rename(from, to);
  }

  async rm(path: string, options?: { readonly force?: boolean; readonly recursive?: boolean }): Promise<void> {
    this.mutationCount += 1;
    await this.delegate.rm(path, options);
  }

  lstat(path: string): ReturnType<StateStoreFileSystem["lstat"]> {
    return this.delegate.lstat(path);
  }

  readdir(path: string, options: { readonly withFileTypes: true }): ReturnType<StateStoreFileSystem["readdir"]> {
    return this.delegate.readdir(path, options);
  }
}

function parsePersistedOutput(output: string): PersistedVerificationContextOutput {
  return JSON.parse(output) as PersistedVerificationContextOutput;
}

function parseDocument(content: string): VerificationContextDocument {
  return JSON.parse(content) as VerificationContextDocument;
}

function canonicalJsonFor(document: VerificationContextDocument): string {
  const canonical = createVerificationContextDocument(document.context);
  if (!canonical.ok) throw new Error(canonical.error);
  return canonical.value.canonicalJson;
}

async function persistedScenarioResult<TScenario extends VerificationContextCliScenario>(
  scenario: TScenario,
  command: Awaited<ReturnType<typeof verificationContextCreateCommand>>,
  fs: StateStoreFileSystem,
): Promise<PersistedScenarioResult<TScenario>> {
  const result = parsePersistedOutput(command.output);
  const persistedBytes = await fs.readFile(result.contextPath, STATE_STORE_TEXT_ENCODING);
  const document = parseDocument(persistedBytes);
  return {
    scenario,
    command,
    result,
    document,
    persistedBytes,
    canonicalJson: canonicalJsonFor(document),
  };
}

/** The dependencies `spx verification-context create` runs with, its file system always named. */
export type VerificationContextRepositoryDeps = VerificationContextCliDeps & {
  readonly cwd: string;
  readonly fs: StateStoreFileSystem;
};

/** What git reports about the checkout a context is created from. */
interface ContextCheckout {
  readonly storageProductDir: string;
  readonly worktreeRoot: string;
  readonly branchIdentity: string;
  readonly headSha: string;
}

/** The main checkout of a repository at a drawn product directory. */
function sampleMainCheckout(): ContextCheckout {
  const productDir = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
  return {
    storageProductDir: productDir,
    worktreeRoot: productDir,
    branchIdentity: sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.branchIdentity()),
    headSha: sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.headSha()),
  };
}

/** The git runner that answers each command a context creation runs with what `checkout` reports. */
function scriptedCheckoutGit(checkout: ContextCheckout): GitDependencies {
  const answers = [
    { args: GIT_SHOW_TOPLEVEL_ARGS, stdout: checkout.worktreeRoot },
    { args: GIT_COMMON_DIR_ARGS, stdout: join(checkout.storageProductDir, GIT_DIR_BASENAME) },
    { args: GIT_CURRENT_BRANCH_ARGS, stdout: checkout.branchIdentity },
    { args: GIT_HEAD_SHA_ARGS, stdout: checkout.headSha },
  ];
  return createRecordingGitRunner({
    commands: answers.map((answer) => ({ ...answer, exitCode: GIT_SUCCESS_EXIT_CODE, stderr: "" })),
  });
}

/** The command's dependencies for `scenario` at `checkout`, held in memory. */
function inMemoryRepositoryDeps(
  scenario: VerificationContextCliScenario,
  processEnv: NodeJS.ProcessEnv = {},
  checkout: ContextCheckout = sampleMainCheckout(),
): VerificationContextRepositoryDeps {
  return {
    cwd: checkout.worktreeRoot,
    git: scriptedCheckoutGit(checkout),
    fs: createInMemoryStateStoreFileSystem(),
    now: () => scenario.createdAt,
    processEnv,
  };
}

async function runPersistedScenario<TScenario extends VerificationContextCliScenario>(
  scenario: TScenario,
  processEnv: NodeJS.ProcessEnv = {},
  checkout: ContextCheckout = sampleMainCheckout(),
): Promise<PersistedScenarioResult<TScenario>> {
  const deps = inMemoryRepositoryDeps(scenario, processEnv, checkout);
  return persistedScenarioResult(scenario, await verificationContextCreateCommand(scenario.request, deps), deps.fs);
}

export function runFileVerificationContextScenario(): Promise<
  PersistedScenarioResult<VerificationContextFileScenario>
> {
  return runPersistedScenario(createVerificationContextFileScenario());
}

export function runChangesetVerificationContextScenario(): ReturnType<typeof runPersistedScenario> {
  return runPersistedScenario(createVerificationContextChangesetScenario());
}

export function runWindowsVerificationContextFileScenario(): Promise<
  PersistedScenarioResult<VerificationContextFileScenario>
> {
  return runPersistedScenario(createWindowsVerificationContextFileScenario());
}

export function runRuntimeContaminatedVerificationContextFileScenario(): Promise<
  PersistedScenarioResult<VerificationContextFileScenario>
> {
  return runPersistedScenario(createRuntimeContaminatedVerificationContextFileScenario());
}

/** What creating one verification context twice in the same repository observed, without any verdict. */
export interface RepeatedVerificationContext {
  readonly first: PersistedVerificationContextOutput;
  readonly second: PersistedVerificationContextOutput;
  readonly firstCommand: Awaited<ReturnType<typeof verificationContextCreateCommand>>;
  readonly secondCommand: Awaited<ReturnType<typeof verificationContextCreateCommand>>;
  /** The document the second creation leaves persisted. */
  readonly document: VerificationContextDocument;
}

/** Create the verification context of `scenario` twice in the repository `deps` names. */
export async function createVerificationContextTwice(
  scenario: VerificationContextCliScenario,
  deps: VerificationContextRepositoryDeps,
): Promise<RepeatedVerificationContext> {
  const firstCommand = await verificationContextCreateCommand(scenario.request, deps);
  const secondCommand = await verificationContextCreateCommand(scenario.request, deps);
  const second = parsePersistedOutput(secondCommand.output);
  return {
    first: parsePersistedOutput(firstCommand.output),
    second,
    firstCommand,
    secondCommand,
    document: parseDocument(await deps.fs.readFile(second.contextPath, STATE_STORE_TEXT_ENCODING)),
  };
}

/** Create the verification context of `scenario` twice in an in-memory repository. */
export function createInMemoryVerificationContextTwice(
  scenario: VerificationContextCliScenario,
): Promise<RepeatedVerificationContext> {
  return createVerificationContextTwice(scenario, inMemoryRepositoryDeps(scenario));
}

export function runIdenticalVerificationContextPersistenceScenario(): Promise<RepeatedVerificationContext> {
  return createInMemoryVerificationContextTwice(createVerificationContextFileScenario());
}

export async function runMismatchedVerificationContextPersistenceScenario(): Promise<{
  readonly command: Awaited<ReturnType<typeof verificationContextCreateCommand>>;
}> {
  const scenario = createVerificationContextFileScenario();
  const deps = inMemoryRepositoryDeps(scenario);
  const first = await verificationContextCreateCommand(scenario.request, deps);
  await deps.fs.writeFile(
    parsePersistedOutput(first.output).contextPath,
    createDivergentVerificationContextContent(),
  );
  return { command: await verificationContextCreateCommand(scenario.request, deps) };
}

export async function runLinkedWorktreeVerificationContextScenario(): Promise<
  PersistedScenarioResult<VerificationContextFileScenario> & ContextCheckout
> {
  const mainCheckout = sampleMainCheckout();
  const checkout: ContextCheckout = {
    ...mainCheckout,
    worktreeRoot: sampleStateStoreTestValue(
      STATE_STORE_TEST_GENERATOR.linkedWorktreeRoot(mainCheckout.storageProductDir),
    ),
  };
  return { ...await runPersistedScenario(createVerificationContextFileScenario(), {}, checkout), ...checkout };
}

export async function runBranchOverrideVerificationContextScenario(): Promise<
  PersistedScenarioResult<VerificationContextFileScenario> & { readonly branchIdentity: string }
> {
  const scenario = createVerificationContextFileScenario();
  const checkout = sampleMainCheckout();
  const branchIdentity = sampleStateStoreTestValue(
    STATE_STORE_TEST_GENERATOR.branchIdentity().filter((candidate) =>
      slugBranchIdentity(candidate) !== slugBranchIdentity(checkout.branchIdentity)
    ),
  );
  return {
    ...await runPersistedScenario(scenario, { [VERIFICATION_CONTEXT_CLI_ENV.BRANCH]: branchIdentity }, checkout),
    branchIdentity,
  };
}

export async function runUnsafeVerificationContextFileScenarios(): Promise<{
  readonly commands: readonly Awaited<ReturnType<typeof verificationContextCreateCommand>>[];
  readonly persistenceMutationCount: number;
}> {
  const scenario = createVerificationContextFileScenario();
  const deps = inMemoryRepositoryDeps(scenario);
  const fs = new RecordingStateStoreFileSystem(deps.fs);
  const commands = [];
  for (const path of unsafeVerificationContextFileSubjectPaths(deps.cwd, scenario.request.path)) {
    commands.push(await verificationContextCreateCommand({ ...scenario.request, path }, { ...deps, fs }));
  }
  return { commands, persistenceMutationCount: fs.mutationCount };
}
