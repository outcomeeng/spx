import { documentationSyncCommand } from "@/commands/release/documentation-sync";
import { readReleaseProductContext, type ReleaseEndpointReader } from "@/commands/release/product-context";
import { releaseNotesCommand } from "@/commands/release/release-notes";
import type { ReleaseNotesFilesystem } from "@/commands/release/release-notes-filesystem";
import type { ReleaseProductContext } from "@/domains/release/product-context";
import type { ReleaseData } from "@/domains/release/release-data";
import { GIT_RELEASE_FLAG, GIT_RELEASE_SUBCOMMAND } from "@/lib/git/release";
import type { GitDependencies } from "@/lib/git/root";
import { compareAsciiStrings } from "@/lib/state-store";
import type { RelatedTestRequest } from "@/test/languages/types";
import { typescriptTestingLanguage } from "@/test/languages/typescript";
import {
  RELEASE_ENDPOINT_OWNERSHIP_CASE,
  type ReleaseEndpointSource,
  type ReleaseEndpointSourceScenario,
} from "@testing/generators/release/product-context";
import {
  createRecordingGitRunner,
  type ScriptedGitCommand,
} from "@testing/harnesses/test-environment/recording-git-runner";

const IN_MEMORY_PRODUCT_DIRECTORY = "/release-product";
const GIT_EXIT_CODE = { SUCCESS: 0, FAILURE: 128 } as const;
const GIT_BLOB = "blob";
const TREE_PATH_SEPARATOR = "\0";

/** The release command whose pre-agent failure the unresolved-path case observes. */
export const RELEASE_ENDPOINT_COMMAND = {
  DOCUMENTATION_SYNC: "documentation-sync",
  RELEASE_NOTES: "release-notes",
} as const;

export type ReleaseEndpointCommand = (typeof RELEASE_ENDPOINT_COMMAND)[keyof typeof RELEASE_ENDPOINT_COMMAND];

export interface ReleaseEndpointSourceObservation {
  readonly context: ReleaseProductContext;
  readonly error: unknown;
  readonly producerInvocations: number;
  readonly auditorInvocations: number;
}

export async function observeReleaseEndpointSources(
  scenario: ReleaseEndpointSourceScenario,
  command: ReleaseEndpointCommand = RELEASE_ENDPOINT_COMMAND.DOCUMENTATION_SYNC,
): Promise<ReleaseEndpointSourceObservation> {
  const endpointReader = createInMemoryReleaseEndpointReader(scenario.endpoints);
  const readProductContext = async (productDir: string, releaseData: ReleaseEndpointSourceScenario["releaseData"]) =>
    await readReleaseProductContext(productDir, releaseData, { endpointReader });
  let context: ReleaseProductContext = [];
  let error: unknown;
  let producerInvocations = 0;
  let auditorInvocations = 0;
  const countProducer = async () => {
    producerInvocations += 1;
  };
  const countAuditor = async () => {
    auditorInvocations += 1;
  };
  try {
    if (scenario.kind !== RELEASE_ENDPOINT_OWNERSHIP_CASE.UNRESOLVED) {
      context = await readProductContext(IN_MEMORY_PRODUCT_DIRECTORY, scenario.releaseData);
    } else if (command === RELEASE_ENDPOINT_COMMAND.RELEASE_NOTES) {
      await releaseNotesCommand({
        productDir: IN_MEMORY_PRODUCT_DIRECTORY,
        config: {},
        releaseData: scenario.releaseData,
        readProductContext,
        agentRunner: { run: countProducer },
        faithfulnessAuditor: countAuditor,
        filesystem: unreachableReleaseNotesFilesystem(),
      });
    } else {
      await documentationSyncCommand({
        productDir: IN_MEMORY_PRODUCT_DIRECTORY,
        agentRunner: { run: countProducer },
        faithfulnessAuditor: countAuditor,
      }, {
        readProductContext,
        resolveReleaseData: async () => scenario.releaseData,
        resolveDocumentationConfig: async () => ({}),
        stageDocumentation: async () => ({
          workingDirectory: IN_MEMORY_PRODUCT_DIRECTORY,
          documents: [],
          cleanup: async () => undefined,
        }),
        readDocument: async () => {
          throw new Error("Unresolved endpoint property must not read staged documentation");
        },
        promoteDocumentation: async () => undefined,
      });
    }
  } catch (caught) {
    error = caught;
  }
  return { context, error, producerInvocations, auditorInvocations };
}

/** The context the production assembly reads, through git, across a release range whose endpoints are committed in memory. */
export async function readReleaseRangeContext(
  scenario: { readonly endpoints: readonly ReleaseEndpointSource[]; readonly releaseData: ReleaseData },
): Promise<ReleaseProductContext> {
  return await readReleaseProductContext(IN_MEMORY_PRODUCT_DIRECTORY, scenario.releaseData, {
    git: scriptReleaseEndpoints(scenario.endpoints),
  });
}

/** A release range held in memory. */
export interface ReleaseRangeSource {
  readonly endpoints: readonly ReleaseEndpointSource[];
  readonly releaseData: ReleaseData;
}

/** The context of an in-memory release range, or the error its read raised. */
export async function observeReleaseOwnershipContext(
  range: ReleaseRangeSource,
): Promise<{ readonly context?: ReleaseProductContext; readonly error?: unknown }> {
  const endpointReader = createInMemoryReleaseEndpointReader(range.endpoints);
  try {
    return {
      context: await readReleaseProductContext(IN_MEMORY_PRODUCT_DIRECTORY, range.releaseData, { endpointReader }),
    };
  } catch (error) {
    return { error };
  }
}

const RECORDED_LANGUAGE_COUNT = 2;

/** The related-test requests a release range's context sends to each of two registered languages, in order. */
export async function observeReleaseRelatedTestRequests(
  range: ReleaseRangeSource,
): Promise<readonly (readonly RelatedTestRequest[])[]> {
  const requests = Array.from({ length: RECORDED_LANGUAGE_COUNT }, (): RelatedTestRequest[] => []);
  await readReleaseProductContext(IN_MEMORY_PRODUCT_DIRECTORY, range.releaseData, {
    endpointReader: createInMemoryReleaseEndpointReader(range.endpoints),
    registry: {
      languages: requests.map((recorded, index) => ({
        ...typescriptTestingLanguage,
        name: `${typescriptTestingLanguage.name}-${index}`,
        relatedTestPaths: async (request, deps) => {
          recorded.push(request);
          const resolution = await typescriptTestingLanguage.relatedTestPaths?.(request, deps);
          return resolution ?? { relatedTests: [], resolvedSourcePaths: [] };
        },
      })),
    },
  });
  return requests;
}

/** Git that answers the committed paths of each endpoint and the content committed at each path. */
function scriptReleaseEndpoints(endpoints: readonly ReleaseEndpointSource[]): GitDependencies {
  const committed = endpoints.flatMap(({ ref, files }): readonly ScriptedGitCommand[] => [
    {
      args: [
        GIT_RELEASE_SUBCOMMAND.LS_TREE,
        GIT_RELEASE_FLAG.RECURSIVE,
        GIT_RELEASE_FLAG.NAME_ONLY,
        GIT_RELEASE_FLAG.NULL_TERMINATED,
        ref,
      ],
      exitCode: GIT_EXIT_CODE.SUCCESS,
      stdout: files.map(({ path }) => path).sort(compareAsciiStrings).join(TREE_PATH_SEPARATOR),
      stderr: "",
    },
    ...files.map(({ path, content }) => ({
      args: [GIT_RELEASE_SUBCOMMAND.CAT_FILE, GIT_BLOB, `${ref}:./${path}`],
      exitCode: GIT_EXIT_CODE.SUCCESS,
      stdout: content,
      stderr: "",
    })),
  ]);
  return {
    execa: (command, args, options) => {
      const uncommitted = args.at(0) === GIT_RELEASE_SUBCOMMAND.CAT_FILE
        ? [{ args, exitCode: GIT_EXIT_CODE.FAILURE, stdout: "", stderr: "" }]
        : [];
      return createRecordingGitRunner({ commands: [...uncommitted, ...committed] }).execa(command, args, options);
    },
  };
}

/** A filesystem boundary the unresolved-path case must fail before reaching. */
function unreachableReleaseNotesFilesystem(): ReleaseNotesFilesystem {
  const unreachable = (): never => {
    throw new Error("Unresolved endpoint property must not reach the release-notes filesystem");
  };
  return {
    readArtifact: unreachable,
    createArtifactStage: unreachable,
    promoteArtifact: unreachable,
    canonicalizePath: unreachable,
    isSymbolicLink: unreachable,
    isFile: unreachable,
  };
}

function createInMemoryReleaseEndpointReader(
  endpointSources: readonly ReleaseEndpointSource[],
): ReleaseEndpointReader {
  const sourcesByRef = new Map(endpointSources.map((source) => [source.ref, source]));
  return {
    listPaths: async (_productDir, ref) => endpointSource(sourcesByRef, ref).files.map(({ path }) => path),
    readText: async (_productDir, ref, path) =>
      endpointSource(sourcesByRef, ref).files.find((file) => file.path === path)?.content ?? null,
  };
}

function endpointSource(
  sourcesByRef: ReadonlyMap<string, ReleaseEndpointSource>,
  ref: string,
): ReleaseEndpointSource {
  const source = sourcesByRef.get(ref);
  if (source === undefined) throw new Error(`Release endpoint source is absent for ${ref}`);
  return source;
}
