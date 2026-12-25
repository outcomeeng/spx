import { dirname, join, posix } from "node:path";

import { Command } from "commander";

import {
  type AgentAuditor,
  type AgentAuditRequest,
  type AgentRunner,
  type AgentRunRequest,
} from "@/agent/agent-runner";
import {
  AGENT_FILE_TOOL_PATH_INPUT_FIELD,
  AGENT_PRE_TOOL_USE_HOOK_EVENT,
  ClaudeAgentRunner,
  type ClaudeQueryExecutor,
} from "@/agent/claude-agent-runner";
import {
  DEFAULT_DOCUMENTATION_SYNC_COMMAND_DEPENDENCIES,
  documentationSyncCommand,
  type DocumentationSyncCommandDependencies,
  resolveDocumentationConfig,
} from "@/commands/release/documentation-sync";
import {
  createDocumentationAtomicWriter,
  createDocumentationSyncFilesystem,
  type DocumentationAtomicWriter,
  type DocumentationCanonicalPathResolver,
  type DocumentationFileOpener,
  type DocumentationReplacementGuard,
  type DocumentationSyncFilesystem,
  type DocumentationSyncFilesystemDependencies,
  resolveCanonicalDocumentationTarget,
} from "@/commands/release/documentation-sync-filesystem";
import {
  CONFIG_FILE_FORMAT,
  DEFAULT_CONFIG_FILENAME,
  type resolveConfig,
  resolveConfigFromReadResult,
  serializeConfigFileSections,
} from "@/config/index";
import { detectProductConfigFile } from "@/config/product-file";
import { DIAGNOSE_SECTION } from "@/domains/diagnose/config";
import { RELEASE_CONFIG_FIELDS, RELEASE_SECTION } from "@/domains/release/config";
import {
  composeDocumentationSync,
  type ComposeDocumentationSyncOptions,
  createDocumentationFaithfulnessAuditor,
  DOCUMENTATION_SYNC_PROMPT_DATA_BLOCK_CLOSE,
  DOCUMENTATION_SYNC_PROMPT_DATA_BLOCK_OPEN,
  DOCUMENTATION_SYNC_PROMPT_INSTRUCTION,
  type DocumentationFileIdentity,
  type DocumentationPromoter,
  type DocumentationStager,
  type DocumentationSyncPromptInput,
  resolveDocumentationPaths,
  type StagedDocumentation,
  type StagedDocumentationReader,
} from "@/domains/release/documentation-sync";
import { RELEASE_SOURCE_DATA_BLOCK_CLOSE, RELEASE_SOURCE_DATA_BLOCK_OPEN } from "@/domains/release/product-context";
import { encodeReleasePromptData } from "@/domains/release/prompt-data";
import { type ReleaseData, releaseVersionFromTag } from "@/domains/release/release-data";
import { type CliInvocation, SPX_COMMANDER_PARSE_SOURCE } from "@/interfaces/cli/product-context";
import { createReleaseDomain, RELEASE_CLI } from "@/interfaces/cli/release";
import type { AtomicWriteFileSystem } from "@/lib/atomic-file-write";
import { isPathContained } from "@/lib/file-system/pathContainment";
import { RELEASE_TAG_PREFIX } from "@/lib/git/release";
import { ERROR_CODE_NOT_FOUND, hasErrorCode } from "@/lib/state-store";
import {
  DOCUMENTATION_AUDIT_CASE,
  DOCUMENTATION_FAILURE_CASE,
  DOCUMENTATION_IDENTITY_CASE,
  DOCUMENTATION_PATH_FAILURE_KIND,
  DOCUMENTATION_PATH_SEMANTICS,
  DOCUMENTATION_PROMOTION_FAILURE_CASE,
  DOCUMENTATION_ROLLBACK_CASE,
  DOCUMENTATION_VERSION_VALIDATION_CASE,
  type DocumentationAgentFileToolBoundaryScenario,
  type DocumentationAuditCase,
  type DocumentationAuditInput,
  type DocumentationConfigIndependenceScenario,
  type DocumentationFailureInput,
  type DocumentationIdentityInput,
  type DocumentationPathAliasCase,
  type DocumentationPathFailureCase,
  type DocumentationPathMappingCase,
  type DocumentationPromotionFailureCase,
  type DocumentationPromotionFailureInput,
  type DocumentationPromptInput,
  type DocumentationProtectedVersionRewriteScenario,
  type DocumentationRollbackCase,
  type DocumentationRollbackInput,
  type DocumentationSyncScenario,
  type DocumentationVersionPreservationScenarios,
  type DocumentationVersionValidationInput,
} from "@testing/generators/release/documentation";
import type { ReleaseContextScenario } from "@testing/generators/release/product-context";
import {
  type ReleaseContextTransportObservation,
  releaseSourceFromPrompt,
} from "@testing/harnesses/release/agent-runner";
import { releaseFiles } from "@testing/harnesses/release/in-memory-files";

const PRODUCT_DIRECTORY_PREFIX = "spx-documentation-sync-";
const EXTERNAL_DIRECTORY_PREFIX = "spx-documentation-sync-external-";
const DOCUMENTATION_FIFO_STAGE_OUTCOME = {
  REJECTED: "rejected",
  RESOLVED: "resolved",
} as const;
const DOCUMENTATION_READ_RACE_TARGET = {
  PRODUCT: "product",
  STAGED: "staged",
} as const;
class DocumentationWritingAgent implements AgentRunner {
  readonly requests: AgentRunRequest[] = [];

  constructor(private readonly updated: DocumentationSyncScenario["updated"]) {}

  async run(request: AgentRunRequest): Promise<void> {
    this.requests.push(request);
    const input = parseDocumentationSyncPromptInput(request.prompt);
    await writeGeneratedDocumentation(this.updated, input.documents);
  }
}

/** The staged documents a documentation agent reads and writes. */
interface DocumentationTexts {
  readonly readText: (path: string) => Promise<string>;
  readonly writeText: (path: string, text: string) => Promise<void>;
}

class ReleaseDataDrivenDocumentationAgent implements AgentRunner {
  readonly requests: AgentRunRequest[] = [];

  constructor(private readonly texts: DocumentationTexts = releaseFiles) {}

  async run(request: AgentRunRequest): Promise<void> {
    this.requests.push(request);
    const input = parseDocumentationSyncPromptInput(request.prompt);
    await writeReleaseDataDrivenDocumentation(
      this.texts,
      input.releaseData,
      input.documents,
    );
  }
}

class InMemoryDocumentationWritingAgent implements AgentRunner {
  readonly requests: AgentRunRequest[] = [];

  constructor(
    private readonly stagedDocuments: Map<string, string>,
    private readonly updated: DocumentationSyncScenario["updated"],
  ) {}

  async run(request: AgentRunRequest): Promise<void> {
    this.requests.push(request);
    for (const document of parseDocumentationSyncPromptInput(request.prompt).documents) {
      const content = this.updated[document.sourcePath];
      if (content === undefined) {
        throw new Error(`No generated documentation update for ${document.sourcePath}`);
      }
      this.stagedDocuments.set(document.stagedPath, content);
    }
  }
}

class FirstDocumentationWritingAgent implements AgentRunner {
  readonly requests: AgentRunRequest[] = [];

  constructor(private readonly updated: DocumentationSyncScenario["updated"]) {}

  async run(request: AgentRunRequest): Promise<void> {
    this.requests.push(request);
    const input = parseDocumentationSyncPromptInput(request.prompt);
    await writeGeneratedDocumentation(
      this.updated,
      input.documents.slice(0, 1),
    );
  }
}

class PartiallyUpdatingDocumentationAgent implements AgentRunner {
  readonly requests: AgentRunRequest[] = [];

  async run(request: AgentRunRequest): Promise<void> {
    this.requests.push(request);
    const input = parseDocumentationSyncPromptInput(request.prompt);
    await writeFirstReleasedVersionReference(
      input.releaseData,
      input.documents,
    );
  }
}

class PassiveDocumentationAgent implements AgentRunner {
  readonly requests: AgentRunRequest[] = [];

  async run(request: AgentRunRequest): Promise<void> {
    this.requests.push(request);
  }
}

class StagedSymlinkReplacingAgent implements AgentRunner {
  readonly requests: AgentRunRequest[] = [];

  constructor(
    private readonly updated: DocumentationSyncScenario["updated"],
    private readonly sourcePath: string,
    private readonly externalPath: string,
  ) {}

  async run(request: AgentRunRequest): Promise<void> {
    this.requests.push(request);
    const input = parseDocumentationSyncPromptInput(request.prompt);
    await writeGeneratedDocumentation(this.updated, input.documents);
    const stagedDocument = input.documents.find(
      ({ sourcePath }) => sourcePath === this.sourcePath,
    );
    const externalContent = this.updated[this.sourcePath];
    if (stagedDocument === undefined || externalContent === undefined) {
      throw new Error(
        `No generated staged documentation for ${this.sourcePath}`,
      );
    }
    await releaseFiles.makeDirectories(dirname(this.externalPath));
    await releaseFiles.writeText(this.externalPath, externalContent);
    await releaseFiles.remove(stagedDocument.stagedPath);
    await releaseFiles.symlink(this.externalPath, stagedDocument.stagedPath);
  }
}

class FailingDocumentationAgent implements AgentRunner {
  readonly requests: AgentRunRequest[] = [];

  async run(request: AgentRunRequest): Promise<void> {
    this.requests.push(request);
    throw new Error("Documentation generation failed");
  }
}

class RecordingDocumentationPromoter {
  readonly calls: Parameters<DocumentationPromoter>[0][] = [];

  readonly promote: DocumentationPromoter = async (documents) => {
    this.calls.push(documents);
  };
}

class FailingSecondDocumentationAtomicWriter {
  successfulWrites = 0;
  failures = 0;

  readonly write: DocumentationAtomicWriter = async (path, content, guard) => {
    if (this.successfulWrites === 1 && this.failures === 0) {
      this.failures += 1;
      throw new Error("Second documentation promotion failed");
    }
    const promotedIdentity = await writeDocumentationAfterGuard(
      path,
      content,
      guard,
    );
    this.successfulWrites += 1;
    return promotedIdentity;
  };
}

class RecordingDocumentationAtomicWriter {
  writes = 0;

  readonly write: DocumentationAtomicWriter = async (path, content, guard) => {
    const promotedIdentity = await writeDocumentationAfterGuard(
      path,
      content,
      guard,
    );
    this.writes += 1;
    return promotedIdentity;
  };
}

class InterveningDuringPromotionAtomicWriter {
  private hasInjectedEdit = false;

  constructor(
    private readonly interveningPath: string,
    private readonly interveningContent: string,
  ) {}

  readonly write: DocumentationAtomicWriter = async (path, content, guard) => {
    if (!this.hasInjectedEdit) {
      this.hasInjectedEdit = true;
      await releaseFiles.writeText(this.interveningPath, this.interveningContent);
    }
    return await writeDocumentationAfterGuard(path, content, guard);
  };
}

class RetargetingDocumentationFileOpener {
  private hasRetargeted = false;

  constructor(
    private readonly shouldRetarget: (path: string) => boolean,
    private readonly replacementPath: string,
    private readonly replacementContent: string,
  ) {}

  readonly open: DocumentationFileOpener = async (path) => {
    const handle = await releaseFiles.openForReading(path);
    return {
      stat: async () => await handle.stat(),
      readText: async () => {
        if (!this.hasRetargeted && this.shouldRetarget(path)) {
          this.hasRetargeted = true;
          await replaceDocumentationPathIdentity(
            path,
            this.replacementPath,
            this.replacementContent,
          );
        }
        return await handle.readText();
      },
      close: async () => await handle.close(),
    };
  };
}

class RetargetingDocumentationCanonicalPathResolver {
  private hasRetargeted = false;

  constructor(
    private readonly targetPath: string,
    private readonly replacementPath: string,
    private readonly replacementContent: string,
  ) {}

  readonly resolve: DocumentationCanonicalPathResolver = async (path) => {
    if (!this.hasRetargeted && path === this.targetPath) {
      this.hasRetargeted = true;
      await replaceDocumentationPathIdentity(
        path,
        this.replacementPath,
        this.replacementContent,
      );
    }
    return await releaseFiles.realpath(path);
  };
}

class TrackingDocumentationFileOpener {
  openHandleCount = 0;

  readonly open: DocumentationFileOpener = async (path) => {
    const handle = await releaseFiles.openForReading(path);
    this.openHandleCount += 1;
    let isClosed = false;
    return {
      stat: async () => await handle.stat(),
      readText: async () => await handle.readText(),
      close: async () => {
        if (isClosed) return;
        await handle.close();
        isClosed = true;
        this.openHandleCount -= 1;
      },
    };
  };
}

class IdentityReplacingDocumentationAtomicWriter {
  writes = 0;

  constructor(
    private readonly targetPath: string,
    private readonly replacementPath: string,
    private readonly replacementContent: string,
  ) {}

  readonly write: DocumentationAtomicWriter = async (path, content, guard) => {
    if (path === this.targetPath) {
      await replaceDocumentationPathIdentity(
        path,
        this.replacementPath,
        this.replacementContent,
      );
    }
    const promotedIdentity = await writeDocumentationAfterGuard(
      path,
      content,
      guard,
    );
    this.writes += 1;
    return promotedIdentity;
  };
}

class PostPromotionEditFailingAtomicWriter {
  successfulWrites = 0;
  failures = 0;

  constructor(
    private readonly promotedPath: string,
    private readonly interveningContent: string,
  ) {}

  readonly write: DocumentationAtomicWriter = async (path, content, guard) => {
    if (this.successfulWrites === 1 && this.failures === 0) {
      await guard();
      await releaseFiles.writeText(this.promotedPath, this.interveningContent);
      this.failures += 1;
      throw new Error(
        "Documentation promotion failed after an intervening edit",
      );
    }
    const promotedIdentity = await writeDocumentationAfterGuard(
      path,
      content,
      guard,
    );
    this.successfulWrites += 1;
    return promotedIdentity;
  };
}

class PostRenameIdentityReplacingAtomicFileSystem implements AtomicWriteFileSystem {
  successfulRenames = 0;
  failures = 0;

  constructor(
    private readonly replacementPath: string,
    private readonly promotedContent: string,
  ) {}

  readonly writeFile = async (path: string, content: string): Promise<void> => {
    await releaseFiles.writeText(path, content);
  };

  readonly rename = async (from: string, to: string): Promise<void> => {
    if (this.successfulRenames === 1 && this.failures === 0) {
      this.failures += 1;
      throw new Error(
        "Documentation promotion failed after an identity replacement",
      );
    }
    await releaseFiles.rename(from, to);
    await replaceDocumentationPathIdentity(
      to,
      this.replacementPath,
      this.promotedContent,
    );
    this.successfulRenames += 1;
  };

  readonly rm = async (path: string): Promise<void> => {
    await releaseFiles.remove(path);
  };
}

async function writeDocumentationAfterGuard(
  path: string,
  content: string,
  guard: DocumentationReplacementGuard,
): Promise<DocumentationFileIdentity> {
  await guard();
  await releaseFiles.writeText(path, content);
  const stats = await releaseFiles.lstat(path);
  return { device: stats.dev, inode: stats.ino };
}

class InterveningDocumentationEditPromoter {
  constructor(
    private readonly productDir: string,
    private readonly sourcePath: string,
    private readonly content: string,
    private readonly delegate: DocumentationPromoter,
  ) {}

  readonly promote: DocumentationPromoter = async (documents) => {
    await releaseFiles.writeText(join(this.productDir, this.sourcePath), this.content);
    await this.delegate(documents);
  };
}

class InterveningDocumentationIdentityPromoter {
  constructor(
    private readonly targetPath: string,
    private readonly replacementPath: string,
    private readonly content: string,
    private readonly delegate: DocumentationPromoter,
  ) {}

  readonly promote: DocumentationPromoter = async (documents) => {
    await replaceDocumentationPathIdentity(
      this.targetPath,
      this.replacementPath,
      this.content,
    );
    await this.delegate(documents);
  };
}

type ProductDocumentationReader = (path: string) => Promise<string>;

interface PrimaryDocumentation {
  readonly path: string;
  readonly originalContent: string;
  readonly updatedContent: string;
  readonly interveningContent: string;
}

class RecordingDocumentationAuditor implements AgentAuditor {
  readonly requests: AgentAuditRequest[] = [];

  constructor(private readonly respond: AgentAuditor["audit"]) {}

  async audit(request: AgentAuditRequest): Promise<string> {
    this.requests.push(request);
    return await this.respond(request);
  }
}

async function withDocumentationScenario(
  scenario: DocumentationSyncScenario,
  respondToAudit: AgentAuditor["audit"],
  run: (
    options: ComposeDocumentationSyncOptions,
    readProductDocument: ProductDocumentationReader,
    agent: ReleaseDataDrivenDocumentationAgent,
  ) => Promise<void>,
): Promise<void> {
  await releaseFiles.withDirectory(PRODUCT_DIRECTORY_PREFIX, async (productDir) => {
    for (const [path, content] of Object.entries(scenario.original)) {
      if (content === undefined) {
        throw new Error(`No original documentation for ${path}`);
      }
      const absolutePath = join(productDir, path);
      await releaseFiles.makeDirectories(dirname(absolutePath));
      await releaseFiles.writeText(absolutePath, content);
    }
    for (const { path, content } of scenario.ambientState) {
      const absolutePath = join(productDir, path);
      await releaseFiles.makeDirectories(dirname(absolutePath));
      await releaseFiles.writeText(absolutePath, content);
    }
    await materializeDocumentationConfig(productDir, scenario.config);
    const agent = new ReleaseDataDrivenDocumentationAgent();
    const auditor = new RecordingDocumentationAuditor(respondToAudit);
    const filesystem = inMemoryDocumentationFilesystem();
    await run(
      {
        releaseData: scenario.releaseData,
        config: scenario.config,
        productDir,
        agentRunner: agent,
        stageDocumentation: filesystem.stageDocumentation,
        readDocument: filesystem.readDocument,
        promoteDocumentation: filesystem.promoteDocumentation,
        faithfulnessAuditor: createDocumentationFaithfulnessAuditor(
          auditor,
          productDir,
        ),
      },
      (path) => releaseFiles.readText(join(productDir, path)),
      agent,
    );
  });
}

class InMemoryDocumentationEnvironment {
  readonly productDir = join("/", "documentation-product");
  readonly stageDirectory = join("/", "documentation-stage");
  readonly stagedDocuments = new Map<string, string>();
  private readonly productDocuments = new Map<string, string>();
  private readonly identities = new Map<string, DocumentationFileIdentity>();

  constructor(scenario: DocumentationSyncScenario) {
    let inode = 1;
    for (const [path, content] of Object.entries(scenario.original)) {
      if (content === undefined) throw new Error(`No original documentation for ${path}`);
      const targetPath = join(this.productDir, path);
      this.productDocuments.set(targetPath, content);
      this.identities.set(targetPath, { device: 1, inode });
      inode += 1;
    }
  }

  readonly stageDocumentation: DocumentationStager = async (productDir, paths) => {
    if (productDir !== this.productDir) {
      throw new Error(`Unexpected in-memory product directory: ${productDir}`);
    }
    const documents = paths.map((sourcePath) => {
      const targetPath = join(this.productDir, sourcePath);
      const originalContent = this.productDocuments.get(targetPath);
      const originalIdentity = this.identities.get(targetPath);
      if (originalContent === undefined || originalIdentity === undefined) {
        throw new Error(`No in-memory source document for ${sourcePath}`);
      }
      const stagedPath = join(this.stageDirectory, sourcePath);
      this.stagedDocuments.set(stagedPath, originalContent);
      return {
        sourcePath,
        stagedPath,
        targetPath,
        originalIdentity,
        originalContent,
      };
    });
    return {
      workingDirectory: this.stageDirectory,
      documents,
      cleanup: async () => {
        this.stagedDocuments.clear();
      },
    } satisfies StagedDocumentation;
  };

  readonly readDocument: StagedDocumentationReader = async (_workingDirectory, path) => {
    const content = this.stagedDocuments.get(path);
    if (content === undefined) throw new Error(`No in-memory staged document for ${path}`);
    return content;
  };

  readonly promoteDocumentation: DocumentationPromoter = async (documents) => {
    for (const document of documents) {
      this.productDocuments.set(document.path, document.content);
    }
  };

  readonly readProductDocument: ProductDocumentationReader = async (path) => {
    const content = this.productDocuments.get(join(this.productDir, path));
    if (content === undefined) throw new Error(`No in-memory product document for ${path}`);
    return content;
  };
}

async function withInMemoryDocumentationScenario(
  scenario: DocumentationSyncScenario,
  respondToAudit: AgentAuditor["audit"],
  run: (
    options: ComposeDocumentationSyncOptions,
    readProductDocument: ProductDocumentationReader,
    agent: InMemoryDocumentationWritingAgent,
    auditor: RecordingDocumentationAuditor,
    environment: InMemoryDocumentationEnvironment,
  ) => Promise<void>,
): Promise<void> {
  const environment = new InMemoryDocumentationEnvironment(scenario);
  const agent = new InMemoryDocumentationWritingAgent(
    environment.stagedDocuments,
    scenario.updated,
  );
  const auditor = new RecordingDocumentationAuditor(respondToAudit);
  await run(
    {
      releaseData: scenario.releaseData,
      productContext: [],
      config: scenario.config,
      productDir: environment.productDir,
      agentRunner: agent,
      stageDocumentation: environment.stageDocumentation,
      readDocument: environment.readDocument,
      promoteDocumentation: environment.promoteDocumentation,
      faithfulnessAuditor: createDocumentationFaithfulnessAuditor(
        auditor,
        environment.productDir,
      ),
    },
    environment.readProductDocument,
    agent,
    auditor,
    environment,
  );
}

export async function observeDocumentationContextTransport(
  scenario: DocumentationSyncScenario,
  context: ReleaseContextScenario,
  respondToAudit: AgentAuditor["audit"],
): Promise<ReleaseContextTransportObservation> {
  let observation: ReleaseContextTransportObservation | undefined;
  await withInMemoryDocumentationScenario(
    scenario,
    respondToAudit,
    async (options, _readDocument, agent, auditor) => {
      await documentationSyncCommand(
        {
          productDir: options.productDir,
          agentRunner: agent,
          faithfulnessAuditor: createDocumentationFaithfulnessAuditor(
            auditor,
            options.productDir,
          ),
        },
        {
          resolveReleaseData: async () => ({
            ...scenario.releaseData,
            changedPaths: context.releaseData.changedPaths,
          }),
          resolveDocumentationConfig: async () => scenario.config,
          readProductContext: async () => context.documents,
          stageDocumentation: options.stageDocumentation,
          readDocument: options.readDocument,
          promoteDocumentation: options.promoteDocumentation,
        },
      );
      const producerPrompt = agent.requests.at(0)?.prompt ?? "";
      const auditPrompt = auditor.requests.at(0)?.prompt ?? "";
      observation = {
        producerPrompt,
        auditPrompt,
        producerSource: releaseSourceFromPrompt(producerPrompt),
        auditorSource: releaseSourceFromPrompt(auditPrompt),
      };
    },
  );
  if (observation === undefined) {
    throw new Error("Documentation context transport produced no observation");
  }
  return observation;
}

/** The production documentation filesystem over the in-memory release files. */
function inMemoryDocumentationFilesystem(
  overrides: Partial<DocumentationSyncFilesystemDependencies> = {},
): DocumentationSyncFilesystem {
  return createDocumentationSyncFilesystem({ files: releaseFiles, ...overrides });
}

/** Reads the product configuration file the in-memory product holds. */
const readInMemoryConfig: typeof resolveConfig = async (productDir, descriptors) => {
  const detected = await detectProductConfigFile(productDir, async (filename) => {
    try {
      return await releaseFiles.readText(join(productDir, filename));
    } catch (error) {
      if (hasErrorCode(error, ERROR_CODE_NOT_FOUND)) return null;
      throw error;
    }
  });
  return detected.ok ? resolveConfigFromReadResult(detected.value, descriptors) : detected;
};

const failingDocumentationReader: StagedDocumentationReader = async () => {
  throw new Error("Documentation read-back failed");
};

async function materializeDocumentationConfig(
  productDir: string,
  config: DocumentationSyncScenario["config"],
): Promise<void> {
  if (config.paths === undefined) return;
  await releaseFiles.writeText(join(productDir, DEFAULT_CONFIG_FILENAME), serializeDocumentationConfig(config.paths));
}

/** The product configuration file that configures the documentation paths. */
function serializeDocumentationConfig(paths: readonly string[]): string {
  return serializeConfigFileSections(CONFIG_FILE_FORMAT.YAML, {
    [RELEASE_SECTION]: {
      [RELEASE_CONFIG_FIELDS.DOCUMENTATION]: {
        [RELEASE_CONFIG_FIELDS.PATHS]: paths,
      },
    },
  }).value;
}

function parseDocumentationSyncPromptInput(prompt: string): {
  readonly releaseData: DocumentationSyncScenario["releaseData"];
  readonly documents: readonly {
    readonly sourcePath: string;
    readonly stagedPath: string;
  }[];
} {
  const blockStart = prompt.indexOf(DOCUMENTATION_SYNC_PROMPT_DATA_BLOCK_OPEN);
  const blockEnd = prompt.indexOf(DOCUMENTATION_SYNC_PROMPT_DATA_BLOCK_CLOSE);
  if (
    !prompt.startsWith(DOCUMENTATION_SYNC_PROMPT_INSTRUCTION)
    || blockStart < 0
    || blockEnd <= blockStart
    || blockEnd + DOCUMENTATION_SYNC_PROMPT_DATA_BLOCK_CLOSE.length
      !== prompt.length
  ) {
    throw new Error(
      "Documentation sync prompt does not match its source-owned envelope",
    );
  }
  return parseDocumentationPromptDataBlock(prompt) as {
    readonly releaseData: DocumentationSyncScenario["releaseData"];
    readonly documents: readonly {
      readonly sourcePath: string;
      readonly stagedPath: string;
    }[];
  };
}

function documentationSyncPromptInstruction(prompt: string): string {
  const blockStart = prompt.indexOf(DOCUMENTATION_SYNC_PROMPT_DATA_BLOCK_OPEN);
  const sourceStart = prompt.indexOf(RELEASE_SOURCE_DATA_BLOCK_OPEN);
  const sourceEnd = prompt.indexOf(RELEASE_SOURCE_DATA_BLOCK_CLOSE);
  if (
    blockStart < 0
    || sourceStart < 0
    || sourceEnd < sourceStart
    || sourceEnd > blockStart
  ) {
    throw new Error("Documentation sync prompt has invalid data blocks");
  }
  return (
    prompt.slice(0, sourceStart)
    + prompt.slice(sourceEnd + RELEASE_SOURCE_DATA_BLOCK_CLOSE.length, blockStart)
  );
}

async function writeGeneratedDocumentation(
  updated: DocumentationSyncScenario["updated"],
  documents: readonly {
    readonly sourcePath: string;
    readonly stagedPath: string;
  }[],
): Promise<void> {
  for (const path of documents) {
    const content = updated[path.sourcePath];
    if (content === undefined) {
      throw new Error(
        `No generated documentation update for ${path.sourcePath}`,
      );
    }
    await releaseFiles.writeText(path.stagedPath, content);
  }
}

async function writeReleaseDataDrivenDocumentation(
  texts: DocumentationTexts,
  releaseData: ReleaseData,
  documents: readonly { readonly stagedPath: string }[],
): Promise<void> {
  const previousVersion = releaseData.previousTag === null
    ? undefined
    : releaseVersionFromTag(releaseData.previousTag);
  const previousReferencePattern = previousVersion === undefined
    ? undefined
    : new RegExp(
      String.raw`(?<!\S)${RELEASE_TAG_PREFIX}?${
        previousVersion.replace(
          /[.*+?^${}()|[\]\\]/gu,
          String.raw`\$&`,
        )
      }(?!\S)`,
      "gu",
    );
  for (const document of documents) {
    const content = await texts.readText(document.stagedPath);
    let replacementCount = 0;
    const rewritten = previousReferencePattern === undefined
      ? content
      : content.replace(previousReferencePattern, () => {
        replacementCount += 1;
        return releaseData.version;
      });
    const updated = replacementCount === 0
      ? `${content.trimEnd()}\n${releaseData.version}\n`
      : rewritten;
    await texts.writeText(document.stagedPath, updated);
  }
}

async function writeFirstReleasedVersionReference(
  releaseData: ReleaseData,
  documents: readonly {
    readonly sourcePath: string;
    readonly stagedPath: string;
  }[],
): Promise<void> {
  if (releaseData.previousTag === null) {
    throw new Error(
      "Partial release-version replacement requires a previous release tag",
    );
  }
  const previousVersion = releaseVersionFromTag(releaseData.previousTag);
  for (const path of documents) {
    const content = await releaseFiles.readText(path.stagedPath);
    await releaseFiles.writeText(
      path.stagedPath,
      content.replace(previousVersion, releaseData.version),
    );
  }
}

async function replaceDocumentationPathIdentity(
  targetPath: string,
  replacementPath: string,
  replacementContent: string,
): Promise<void> {
  await releaseFiles.makeDirectories(dirname(replacementPath));
  await releaseFiles.writeText(replacementPath, replacementContent);
  await releaseFiles.rename(replacementPath, targetPath);
}

function composeWithDocumentationFilesystem(
  options: ComposeDocumentationSyncOptions,
  filesystem: DocumentationSyncFilesystem,
): Promise<{ readonly paths: readonly string[] }> {
  return composeDocumentationSync({
    ...options,
    stageDocumentation: filesystem.stageDocumentation,
    readDocument: filesystem.readDocument,
    promoteDocumentation: filesystem.promoteDocumentation,
  });
}

function primaryDocumentation(
  scenario: DocumentationSyncScenario,
): PrimaryDocumentation {
  const path = scenario.paths.at(0);
  if (path === undefined) {
    throw new Error("Generated documentation set is empty");
  }
  const originalContent = scenario.original[path];
  const updatedContent = scenario.updated[path];
  const interveningContent = scenario.intervening[path];
  if (
    originalContent === undefined
    || updatedContent === undefined
    || interveningContent === undefined
  ) {
    throw new Error(`Generated primary documentation is incomplete: ${path}`);
  }
  return { path, originalContent, updatedContent, interveningContent };
}

function lastDocumentationPath(scenario: DocumentationSyncScenario): string {
  const path = scenario.paths.at(-1);
  if (path === undefined) {
    throw new Error("Generated documentation set has no last path");
  }
  return path;
}

interface DocumentationObservedContent {
  readonly scenario: DocumentationSyncScenario;
  readonly actual: readonly {
    readonly path: string;
    readonly content: string;
  }[];
}

interface DocumentationContentObservation extends DocumentationObservedContent {
  readonly producerInput: DocumentationSyncPromptInput;
  readonly producerInstruction: string;
  readonly encodedVersion: string;
}

interface VersionlessDocumentationSyncObservation extends DocumentationContentObservation {
  readonly permissionMode: AgentRunRequest["permissionMode"];
  readonly auditRequestCount: number;
}

async function observeDefaultDocumentationSync(
  scenario: DocumentationSyncScenario,
  respondToAudit: AgentAuditor["audit"],
): Promise<DocumentationContentObservation> {
  return await observeDocumentationSync(scenario, respondToAudit);
}

async function observeConfiguredDocumentationSync(
  scenario: DocumentationSyncScenario,
  respondToAudit: AgentAuditor["audit"],
): Promise<DocumentationContentObservation> {
  return await observeDocumentationSync(scenario, respondToAudit);
}

async function observeFirstReleaseDocumentationSync(
  scenario: DocumentationSyncScenario,
  respondToAudit: AgentAuditor["audit"],
): Promise<DocumentationContentObservation> {
  return await observeDocumentationSync(scenario, respondToAudit);
}

async function observeVersionlessSubsequentReleaseDocumentationSync(
  scenario: DocumentationSyncScenario,
  respondToAudit: AgentAuditor["audit"],
): Promise<VersionlessDocumentationSyncObservation> {
  const auditor = new RecordingDocumentationAuditor(respondToAudit);
  const producer = new ReleaseDataDrivenDocumentationAgent();
  let observation: VersionlessDocumentationSyncObservation | undefined;
  await withDocumentationScenario(
    scenario,
    respondToAudit,
    async (options, readProductDocument) => {
      await runDocumentationSyncCli({
        ...options,
        agentRunner: producer,
        faithfulnessAuditor: createDocumentationFaithfulnessAuditor(
          auditor,
          options.productDir,
        ),
      });
      const producerRequest = requiredAgentRequest(
        producer.requests,
        "producer",
      );
      observation = {
        ...(await observeDocumentationContent(scenario, readProductDocument)),
        producerInput: parseDocumentationSyncPromptInput(
          producerRequest.prompt,
        ),
        producerInstruction: documentationSyncPromptInstruction(
          producerRequest.prompt,
        ),
        encodedVersion: JSON.stringify(scenario.releaseData.version),
        permissionMode: producerRequest.permissionMode,
        auditRequestCount: auditor.requests.length,
      };
    },
  );
  if (observation === undefined) {
    throw new Error("Versionless documentation sync produced no observation");
  }
  return observation;
}

async function observeDocumentationSync(
  scenario: DocumentationSyncScenario,
  respondToAudit: AgentAuditor["audit"],
): Promise<DocumentationContentObservation> {
  const producer = new ReleaseDataDrivenDocumentationAgent();
  let observation: DocumentationContentObservation | undefined;
  await withDocumentationScenario(
    scenario,
    respondToAudit,
    async (options, readProductDocument) => {
      await runDocumentationSyncCli({ ...options, agentRunner: producer });
      const producerRequest = requiredAgentRequest(
        producer.requests,
        "producer",
      );
      observation = {
        ...(await observeDocumentationContent(scenario, readProductDocument)),
        producerInput: parseDocumentationSyncPromptInput(
          producerRequest.prompt,
        ),
        producerInstruction: documentationSyncPromptInstruction(
          producerRequest.prompt,
        ),
        encodedVersion: JSON.stringify(scenario.releaseData.version),
      };
    },
  );
  if (observation === undefined) {
    throw new Error("Documentation sync produced no content observation");
  }
  return observation;
}

async function observeDocumentationContent(
  scenario: DocumentationSyncScenario,
  readProductDocument: ProductDocumentationReader,
): Promise<DocumentationObservedContent> {
  return {
    scenario,
    actual: await Promise.all(
      scenario.paths.map(async (path) => ({
        path,
        content: await readProductDocument(path),
      })),
    ),
  };
}

function requiredAgentRequest<T extends AgentRunRequest | AgentAuditRequest>(
  requests: readonly T[],
  boundary: string,
): T {
  const request = requests.at(0);
  if (request === undefined) {
    throw new Error(`Documentation sync ${boundary} emitted no request`);
  }
  return request;
}

interface DocumentationPathMappingObservation {
  readonly mappingCase: DocumentationPathMappingCase;
  readonly actual: readonly string[];
}

interface DocumentationPathSemanticsObservation {
  readonly actual: string | undefined;
  readonly productDir: string;
  readonly sourcePath: string;
}

interface DocumentationPathAliasObservation {
  readonly aliasCase: DocumentationPathAliasCase;
  readonly canonicalTargetPath: string;
  readonly stageWorkingDirectory: string;
  readonly actualDocumentCount: number;
  readonly actualSourcePath: string;
  readonly actualTargetPath: string;
  readonly actualStagedPath: string;
  readonly actualContent: string;
}

interface DocumentationConfigObservation {
  readonly scenario: DocumentationSyncScenario;
  readonly actual: Awaited<ReturnType<typeof resolveDocumentationConfig>>;
}

async function observeDocumentationPathMappings(
  mappingCases: readonly DocumentationPathMappingCase[],
  respondToAudit: AgentAuditor["audit"],
): Promise<readonly DocumentationPathMappingObservation[]> {
  const observations: DocumentationPathMappingObservation[] = [];
  for (const mappingCase of mappingCases) {
    const { scenario } = mappingCase;
    await withDocumentationScenario(
      scenario,
      respondToAudit,
      async (options, _readProductDocument, agent) => {
        await runDocumentationSyncCli(options);
        observations.push({
          mappingCase,
          actual: parseDocumentationSyncPromptInput(
            requiredAgentRequest(agent.requests, "producer").prompt,
          ).documents.map(({ sourcePath }) => sourcePath),
        });
      },
    );
  }
  return observations;
}

function observeDocumentationPathSemantics(
  scenario: DocumentationSyncScenario,
  semantics: readonly (typeof DOCUMENTATION_PATH_SEMANTICS)[number][],
): readonly DocumentationPathSemanticsObservation[] {
  return semantics.map(({ join: joinPath, operations }) => {
    const sourcePath = scenario.paths.at(0);
    if (sourcePath === undefined) {
      throw new Error(
        "Generated nested documentation scenario has no source path",
      );
    }
    const productDir = joinPath(operations.sep, PRODUCT_DIRECTORY_PREFIX);
    return {
      actual: resolveCanonicalDocumentationTarget(
        productDir,
        sourcePath,
        operations,
      ),
      productDir,
      sourcePath,
    };
  });
}

async function observeDocumentationPathAliases(
  aliasCases: readonly DocumentationPathAliasCase[],
): Promise<readonly DocumentationPathAliasObservation[]> {
  const observations: DocumentationPathAliasObservation[] = [];
  for (const aliasCase of aliasCases) {
    await releaseFiles.withDirectory(PRODUCT_DIRECTORY_PREFIX, async (productDir) => {
      const canonicalPath = join(productDir, aliasCase.canonicalPath);
      await releaseFiles.makeDirectories(dirname(canonicalPath));
      await releaseFiles.writeText(canonicalPath, aliasCase.content);
      const filesystem = inMemoryDocumentationFilesystem();
      const stage = await filesystem.stageDocumentation(productDir, [
        aliasCase.configuredPath,
      ]);
      try {
        const document = stage.documents.at(0);
        if (document === undefined) {
          throw new Error("Documentation alias staging produced no document");
        }
        observations.push({
          aliasCase,
          canonicalTargetPath: await releaseFiles.realpath(canonicalPath),
          stageWorkingDirectory: stage.workingDirectory,
          actualDocumentCount: stage.documents.length,
          actualSourcePath: document.sourcePath,
          actualTargetPath: document.targetPath,
          actualStagedPath: document.stagedPath,
          actualContent: await filesystem.readDocument(
            stage.workingDirectory,
            document.stagedPath,
          ),
        });
      } finally {
        await stage.cleanup();
      }
    });
  }
  return observations;
}

async function observeIndependentDocumentationConfigResolution(
  input: DocumentationConfigIndependenceScenario,
): Promise<DocumentationConfigObservation> {
  const { scenario } = input;
  return await releaseFiles.withDirectory(PRODUCT_DIRECTORY_PREFIX, async (productDir) => {
    await releaseFiles.writeText(
      join(productDir, DEFAULT_CONFIG_FILENAME),
      serializeConfigFileSections(CONFIG_FILE_FORMAT.YAML, {
        [RELEASE_SECTION]: {
          [RELEASE_CONFIG_FIELDS.DOCUMENTATION]: {
            [RELEASE_CONFIG_FIELDS.PATHS]: scenario.paths,
          },
        },
        [DIAGNOSE_SECTION]: input.unrelatedSection,
      }).value,
    );
    return {
      scenario,
      actual: await resolveDocumentationConfig(productDir, readInMemoryConfig),
    };
  });
}

interface DocumentationPathSetObservation {
  readonly scenario: DocumentationSyncScenario;
  readonly actual: readonly string[];
}

type DocumentationVersionPreservationObservation = DocumentationContentObservation;

interface DocumentationProtectedVersionRewriteObservation extends DocumentationObservedContent {
  readonly testCase: DocumentationProtectedVersionRewriteScenario;
  readonly error: unknown;
  readonly auditRequestCount: number;
  readonly promotionCallCount: number;
}

interface DocumentationAgentFileToolBoundaryObservation {
  readonly promptPaths: readonly string[];
  readonly workingDirectory: string;
  readonly requestTools: readonly string[];
  readonly requestAllowedTools: readonly string[];
  readonly optionPermissionMode: string | undefined;
  readonly optionAllowedTools: readonly string[];
  readonly tool: string;
  readonly containedHookResult: unknown;
  readonly escapedHookResults: readonly unknown[];
}

function observeConfiguredDocumentationPathSet(
  scenario: DocumentationSyncScenario,
): DocumentationPathSetObservation {
  return { scenario, actual: resolveDocumentationPaths(scenario.config) };
}

async function observeDocumentationVersionPreservation(
  scenarios: DocumentationVersionPreservationScenarios,
  respondToAudit: AgentAuditor["audit"],
): Promise<readonly DocumentationVersionPreservationObservation[]> {
  return await Promise.all(
    [scenarios.withPreviousTag, scenarios.withoutPreviousTag].map(
      async (scenario) => await observeInMemoryDocumentationSync(scenario, respondToAudit),
    ),
  );
}

async function observeInMemoryDocumentationSync(
  scenario: DocumentationSyncScenario,
  respondToAudit: AgentAuditor["audit"],
): Promise<DocumentationContentObservation> {
  let observation: DocumentationContentObservation | undefined;
  await withInMemoryDocumentationScenario(
    scenario,
    respondToAudit,
    async (options, readProductDocument, agent) => {
      await composeDocumentationSync(options);
      const producerRequest = requiredAgentRequest(agent.requests, "producer");
      observation = {
        ...(await observeDocumentationContent(scenario, readProductDocument)),
        producerInput: parseDocumentationSyncPromptInput(producerRequest.prompt),
        producerInstruction: documentationSyncPromptInstruction(producerRequest.prompt),
        encodedVersion: JSON.stringify(scenario.releaseData.version),
      };
    },
  );
  if (observation === undefined) {
    throw new Error("In-memory documentation sync produced no content observation");
  }
  return observation;
}

async function observeProtectedVersionRewrite(
  testCase: DocumentationProtectedVersionRewriteScenario,
  respondToAudit: AgentAuditor["audit"],
): Promise<DocumentationProtectedVersionRewriteObservation> {
  const promoter = new RecordingDocumentationPromoter();
  let observation: DocumentationProtectedVersionRewriteObservation | undefined;
  await withInMemoryDocumentationScenario(
    testCase.scenario,
    respondToAudit,
    async (options, readProductDocument, _agent, _auditor, environment) => {
      const auditor = new RecordingDocumentationAuditor(respondToAudit);
      let error: unknown;
      try {
        await composeDocumentationSync({
          ...options,
          agentRunner: new InMemoryDocumentationWritingAgent(
            environment.stagedDocuments,
            testCase.rewritten,
          ),
          faithfulnessAuditor: createDocumentationFaithfulnessAuditor(
            auditor,
            options.productDir,
          ),
          promoteDocumentation: promoter.promote,
        });
      } catch (caught) {
        error = caught;
      }
      const content = await observeDocumentationContent(
        testCase.scenario,
        readProductDocument,
      );
      observation = {
        scenario: testCase.scenario,
        testCase,
        actual: content.actual,
        error,
        auditRequestCount: auditor.requests.length,
        promotionCallCount: promoter.calls.length,
      };
    },
  );
  if (observation === undefined) {
    throw new Error("Unrelated version rewrite produced no observation");
  }
  return observation;
}

async function observeDocumentationAgentFileToolBoundary(
  scenario: DocumentationAgentFileToolBoundaryScenario,
  respondToAudit: AgentAuditor["audit"],
): Promise<DocumentationAgentFileToolBoundaryObservation> {
  const documentationScenario = scenario.documentationScenario;
  let observation: DocumentationAgentFileToolBoundaryObservation | undefined;
  await withInMemoryDocumentationScenario(
    documentationScenario,
    respondToAudit,
    async (options, _readDocument, _defaultAgent, _auditor, environment) => {
      const agent = new InMemoryDocumentationWritingAgent(
        environment.stagedDocuments,
        documentationScenario.updated,
      );
      await composeDocumentationSync({ ...options, agentRunner: agent });
      const request = requiredAgentRequest(agent.requests, "producer");
      let recordedOptions: Parameters<ClaudeQueryExecutor>[1] | undefined;
      const queryExecutor: ClaudeQueryExecutor = (prompt, options) => {
        recordedOptions = options;
        return Promise.resolve({ result: prompt });
      };
      await new ClaudeAgentRunner(queryExecutor).run(request);
      const agentOptions = requiredAgentRunOptions(recordedOptions);
      const preToolUseHook = agentOptions.hooks?.PreToolUse?.at(0)?.hooks.at(0);
      if (preToolUseHook === undefined) {
        throw new Error(
          "Agent run options do not enforce pre-tool-use containment",
        );
      }
      const containedPath = join(
        request.workingDirectory,
        posix.basename(scenario.containedPath),
      );
      const escapedPaths = [
        scenario.escapedPaths[0],
        join(
          dirname(request.workingDirectory),
          posix.basename(scenario.escapedPaths[1]),
        ),
      ];
      const hookOptions = { signal: new AbortController().signal };
      const invokeHook = async (path: string): Promise<unknown> =>
        await preToolUseHook(
          {
            hook_event_name: AGENT_PRE_TOOL_USE_HOOK_EVENT,
            session_id: request.prompt,
            transcript_path: path,
            cwd: request.workingDirectory,
            tool_name: scenario.tool,
            tool_input: { [AGENT_FILE_TOOL_PATH_INPUT_FIELD]: path },
            tool_use_id: path,
          },
          path,
          hookOptions,
        );
      observation = {
        promptPaths: parseDocumentationSyncPromptInput(
          request.prompt,
        ).documents.map(({ stagedPath }) => stagedPath),
        workingDirectory: request.workingDirectory,
        requestTools: request.tools,
        requestAllowedTools: request.allowedTools,
        optionPermissionMode: agentOptions.permissionMode,
        optionAllowedTools: agentOptions.allowedTools ?? [],
        tool: scenario.tool,
        containedHookResult: await invokeHook(containedPath),
        escapedHookResults: await Promise.all(escapedPaths.map(invokeHook)),
      };
    },
  );
  if (observation === undefined) {
    throw new Error("Agent file-tool boundary produced no observation");
  }
  return observation;
}

function requiredAgentRunOptions(
  options: Parameters<ClaudeQueryExecutor>[1] | undefined,
): Parameters<ClaudeQueryExecutor>[1] {
  if (options === undefined) {
    throw new Error("Claude agent runner did not invoke its query executor");
  }
  return options;
}

interface DocumentationRejectionObservation extends DocumentationObservedContent {
  readonly error: unknown;
  readonly agentRequestCount: number;
  readonly auditRequestCount: number;
  readonly promotionCallCount: number;
  readonly atomicWriteCount: number;
}

interface DocumentationPathFailureObservation {
  readonly failureCase: DocumentationPathFailureCase;
  readonly error: unknown;
  readonly agentRequestCount: number;
  readonly promotionCallCount: number;
  readonly backingFileContents: readonly string[];
}

interface DocumentationFifoObservation {
  readonly outcome: (typeof DOCUMENTATION_FIFO_STAGE_OUTCOME)[keyof typeof DOCUMENTATION_FIFO_STAGE_OUTCOME];
  readonly agentRequestCount: number;
  readonly promotionCallCount: number;
}

interface DocumentationAtomicPromotionObservation extends DocumentationObservedContent {
  readonly error: unknown;
  readonly result: { readonly paths: readonly string[] } | undefined;
  readonly openHandleCount: number;
}

interface DocumentationRollbackObservation extends DocumentationObservedContent {
  readonly primary: PrimaryDocumentation;
  readonly rollbackCase: DocumentationRollbackCase;
  readonly error: unknown;
  readonly failureCount: number;
}

interface DocumentationPromotionFailureObservation extends DocumentationObservedContent {
  readonly failureCase: DocumentationPromotionFailureCase;
  readonly interveningPath: string | undefined;
  readonly error: unknown;
  readonly atomicWriteCount: number;
  readonly atomicFailureCount: number;
}

interface DocumentationAuditObservation extends DocumentationObservedContent {
  readonly auditCase: DocumentationAuditCase;
  readonly error: unknown;
  readonly actualReleaseData: ReleaseData | undefined;
  readonly actualDocuments: readonly unknown[];
  readonly promotionCallCount: number;
}

interface DocumentationPromptObservation {
  readonly scenario: DocumentationSyncScenario;
  readonly producerWorkingDirectory: string;
  readonly producerRequestCount: number;
  readonly actualProducerInput: unknown;
  readonly producerInstruction: string;
  readonly encodedVersion: string;
  readonly auditRequestCount: number;
  readonly actualAuditInput: unknown;
  readonly producerPrompt: string;
}

async function observeDocumentationPathFailures(
  failureCases: readonly DocumentationPathFailureCase[],
  respondToAudit: AgentAuditor["audit"],
): Promise<readonly DocumentationPathFailureObservation[]> {
  return await Promise.all(
    failureCases.map(
      async (failureCase) =>
        await releaseFiles.withDirectory(
          PRODUCT_DIRECTORY_PREFIX,
          async (productDir) =>
            await releaseFiles.withDirectory(
              EXTERNAL_DIRECTORY_PREFIX,
              async (externalDir) => {
                await materializeDocumentationPathFailure(
                  failureCase,
                  productDir,
                  externalDir,
                );
                const filesystem = inMemoryDocumentationFilesystem();
                const agent = new PassiveDocumentationAgent();
                const auditor = new RecordingDocumentationAuditor(
                  respondToAudit,
                );
                const promoter = new RecordingDocumentationPromoter();
                let error: unknown;
                try {
                  await composeDocumentationSync({
                    releaseData: failureCase.releaseData,
                    config: failureCase.config,
                    productDir,
                    agentRunner: agent,
                    stageDocumentation: filesystem.stageDocumentation,
                    readDocument: filesystem.readDocument,
                    promoteDocumentation: promoter.promote,
                    faithfulnessAuditor: createDocumentationFaithfulnessAuditor(
                      auditor,
                      productDir,
                    ),
                  });
                } catch (caught) {
                  error = caught;
                }
                const backingFileContents: string[] = [];
                if (
                  failureCase.kind
                    === DOCUMENTATION_PATH_FAILURE_KIND.CANONICAL_ESCAPE
                ) {
                  backingFileContents.push(
                    await releaseFiles.readText(
                      join(externalDir, failureCase.backingPath),
                    ),
                  );
                }
                if (
                  failureCase.kind
                    === DOCUMENTATION_PATH_FAILURE_KIND.FINAL_SYMLINK
                ) {
                  backingFileContents.push(
                    await releaseFiles.readText(
                      join(productDir, failureCase.backingPath),
                    ),
                  );
                }
                return {
                  failureCase,
                  error,
                  agentRequestCount: agent.requests.length,
                  promotionCallCount: promoter.calls.length,
                  backingFileContents,
                };
              },
            ),
        ),
    ),
  );
}

async function observeDocumentationFailure(
  input: DocumentationFailureInput,
  respondToAudit: AgentAuditor["audit"],
): Promise<DocumentationRejectionObservation> {
  const { kind: failureCase, scenario } = input;
  const promoter = new RecordingDocumentationPromoter();
  const agent = failureCase === DOCUMENTATION_FAILURE_CASE.GENERATION
    ? new FailingDocumentationAgent()
    : failureCase === DOCUMENTATION_FAILURE_CASE.INCOMPLETE_SET
    ? new FirstDocumentationWritingAgent(scenario.updated)
    : new PassiveDocumentationAgent();
  let observation: DocumentationRejectionObservation | undefined;
  await withDocumentationScenario(
    scenario,
    respondToAudit,
    async (options, readProductDocument) => {
      const auditor = new RecordingDocumentationAuditor(respondToAudit);
      let error: unknown;
      try {
        await composeDocumentationSync({
          ...options,
          agentRunner: agent,
          readDocument: failureCase === DOCUMENTATION_FAILURE_CASE.READ_BACK
            ? failingDocumentationReader
            : options.readDocument,
          faithfulnessAuditor: createDocumentationFaithfulnessAuditor(
            auditor,
            options.productDir,
          ),
          promoteDocumentation: promoter.promote,
        });
      } catch (caught) {
        error = caught;
      }
      observation = {
        ...(await observeDocumentationContent(scenario, readProductDocument)),
        error,
        agentRequestCount: agent.requests.length,
        auditRequestCount: auditor.requests.length,
        promotionCallCount: promoter.calls.length,
        atomicWriteCount: 0,
      };
    },
  );
  if (observation === undefined) {
    throw new Error("Documentation failure case produced no observation");
  }
  return observation;
}

async function observeDocumentationVersionValidation(
  input: DocumentationVersionValidationInput,
  respondToAudit: AgentAuditor["audit"],
): Promise<DocumentationRejectionObservation> {
  const { kind: validationCase, scenario } = input;
  const agent = validationCase === DOCUMENTATION_VERSION_VALIDATION_CASE.VERSION_VARIANT
    ? new DocumentationWritingAgent(scenario.updated)
    : validationCase === DOCUMENTATION_VERSION_VALIDATION_CASE.PARTIAL_REWRITE
    ? new PartiallyUpdatingDocumentationAgent()
    : new PassiveDocumentationAgent();
  const auditor = new RecordingDocumentationAuditor(respondToAudit);
  const promoter = new RecordingDocumentationPromoter();
  let observation: DocumentationRejectionObservation | undefined;
  await withDocumentationScenario(
    scenario,
    respondToAudit,
    async (options, readProductDocument) => {
      let error: unknown;
      try {
        await composeDocumentationSync({
          ...options,
          agentRunner: agent,
          faithfulnessAuditor: createDocumentationFaithfulnessAuditor(
            auditor,
            options.productDir,
          ),
          promoteDocumentation: promoter.promote,
        });
      } catch (caught) {
        error = caught;
      }
      observation = {
        ...(await observeDocumentationContent(scenario, readProductDocument)),
        error,
        agentRequestCount: agent.requests.length,
        auditRequestCount: auditor.requests.length,
        promotionCallCount: promoter.calls.length,
        atomicWriteCount: 0,
      };
    },
  );
  if (observation === undefined) {
    throw new Error("Documentation version validation produced no observation");
  }
  return observation;
}

async function observeDocumentationIdentityRejection(
  input: DocumentationIdentityInput,
  respondToAudit: AgentAuditor["audit"],
): Promise<DocumentationRejectionObservation> {
  const { kind: identityCase, scenario } = input;
  return await releaseFiles.withDirectory(EXTERNAL_DIRECTORY_PREFIX, async (externalDir) => {
    let observation: DocumentationRejectionObservation | undefined;
    await withDocumentationScenario(
      scenario,
      respondToAudit,
      async (options, readProductDocument, agent) => {
        const primary = primaryDocumentation(scenario);
        const auditor = new RecordingDocumentationAuditor(respondToAudit);
        const promoter = new RecordingDocumentationPromoter();
        let atomicWriteCount = 0;
        let error: unknown;
        switch (identityCase) {
          case DOCUMENTATION_IDENTITY_CASE.STAGED_SYMLINK:
            error = await captureError(
              async () =>
                await composeDocumentationSync({
                  ...options,
                  agentRunner: new StagedSymlinkReplacingAgent(
                    scenario.updated,
                    primary.path,
                    join(externalDir, primary.path),
                  ),
                  faithfulnessAuditor: createDocumentationFaithfulnessAuditor(
                    auditor,
                    options.productDir,
                  ),
                  promoteDocumentation: promoter.promote,
                }),
            );
            break;
          case DOCUMENTATION_IDENTITY_CASE.PRODUCT_READ:
          case DOCUMENTATION_IDENTITY_CASE.STAGED_READ: {
            const target = identityCase === DOCUMENTATION_IDENTITY_CASE.PRODUCT_READ
              ? DOCUMENTATION_READ_RACE_TARGET.PRODUCT
              : DOCUMENTATION_READ_RACE_TARGET.STAGED;
            const canonicalProductDir = await releaseFiles.realpath(options.productDir);
            const opener = new RetargetingDocumentationFileOpener(
              target === DOCUMENTATION_READ_RACE_TARGET.PRODUCT
                ? (path) => path === join(canonicalProductDir, primary.path)
                : (path) => !isPathContained(canonicalProductDir, path),
              join(externalDir, primary.path),
              target === DOCUMENTATION_READ_RACE_TARGET.PRODUCT
                ? primary.originalContent
                : primary.updatedContent,
            );
            const writer = new RecordingDocumentationAtomicWriter();
            const filesystem = inMemoryDocumentationFilesystem({
              openDocumentationFile: opener.open,
              writeDocumentAtomic: writer.write,
            });
            error = await captureError(
              async () => await composeWithDocumentationFilesystem(options, filesystem),
            );
            atomicWriteCount = writer.writes;
            break;
          }
          case DOCUMENTATION_IDENTITY_CASE.CANONICAL_RESOLUTION: {
            const canonicalProductDir = await releaseFiles.realpath(options.productDir);
            const resolver = new RetargetingDocumentationCanonicalPathResolver(
              join(canonicalProductDir, primary.path),
              join(externalDir, primary.path),
              primary.originalContent,
            );
            const writer = new RecordingDocumentationAtomicWriter();
            const filesystem = inMemoryDocumentationFilesystem({
              resolveCanonicalDocumentationPath: resolver.resolve,
              writeDocumentAtomic: writer.write,
            });
            error = await captureError(
              async () => await composeWithDocumentationFilesystem(options, filesystem),
            );
            atomicWriteCount = writer.writes;
            break;
          }
          case DOCUMENTATION_IDENTITY_CASE.DUPLICATE_FILE: {
            const aliasPath = scenario.paths.at(1);
            if (aliasPath === undefined) {
              throw new Error(
                "Generated documentation identity case requires two paths",
              );
            }
            await releaseFiles.remove(join(options.productDir, aliasPath));
            await releaseFiles.link(
              join(options.productDir, primary.path),
              join(options.productDir, aliasPath),
            );
            error = await captureError(
              async () =>
                await composeDocumentationSync({
                  ...options,
                  promoteDocumentation: promoter.promote,
                }),
            );
            break;
          }
          case DOCUMENTATION_IDENTITY_CASE.STAGED_REPLACEMENT: {
            const writer = new RecordingDocumentationAtomicWriter();
            const filesystem = inMemoryDocumentationFilesystem({
              writeDocumentAtomic: writer.write,
            });
            const identityPromoter = new InterveningDocumentationIdentityPromoter(
              join(options.productDir, primary.path),
              join(externalDir, primary.path),
              primary.originalContent,
              filesystem.promoteDocumentation,
            );
            error = await captureError(
              async () =>
                await composeDocumentationSync({
                  ...options,
                  promoteDocumentation: identityPromoter.promote,
                }),
            );
            atomicWriteCount = writer.writes;
            break;
          }
          case DOCUMENTATION_IDENTITY_CASE.PROMOTION_REPLACEMENT: {
            const canonicalProductDir = await releaseFiles.realpath(options.productDir);
            const writer = new IdentityReplacingDocumentationAtomicWriter(
              join(canonicalProductDir, primary.path),
              join(externalDir, primary.path),
              primary.originalContent,
            );
            const filesystem = inMemoryDocumentationFilesystem({
              writeDocumentAtomic: writer.write,
            });
            error = await captureError(
              async () => await composeWithDocumentationFilesystem(options, filesystem),
            );
            atomicWriteCount = writer.writes;
            break;
          }
        }
        observation = {
          ...(await observeDocumentationContent(scenario, readProductDocument)),
          error,
          agentRequestCount: agent.requests.length,
          auditRequestCount: auditor.requests.length,
          promotionCallCount: promoter.calls.length,
          atomicWriteCount,
        };
      },
    );
    if (observation === undefined) {
      throw new Error("Documentation identity case produced no observation");
    }
    return observation;
  });
}

async function observeDocumentationFifoRejection(
  scenario: DocumentationSyncScenario,
  respondToAudit: AgentAuditor["audit"],
): Promise<DocumentationFifoObservation> {
  const primary = primaryDocumentation(scenario);
  const promoter = new RecordingDocumentationPromoter();
  let observation: DocumentationFifoObservation | undefined;
  await withDocumentationScenario(
    scenario,
    respondToAudit,
    async (options, _readProductDocument, agent) => {
      const fifoPath = join(options.productDir, primary.path);
      await releaseFiles.remove(fifoPath);
      await releaseFiles.makePipe(fifoPath);
      const sync = composeDocumentationSync({
        ...options,
        promoteDocumentation: promoter.promote,
      });
      observation = {
        outcome: await sync.then(
          () => DOCUMENTATION_FIFO_STAGE_OUTCOME.RESOLVED,
          () => DOCUMENTATION_FIFO_STAGE_OUTCOME.REJECTED,
        ),
        agentRequestCount: agent.requests.length,
        promotionCallCount: promoter.calls.length,
      };
    },
  );
  if (observation === undefined) {
    throw new Error("Documentation FIFO case produced no observation");
  }
  return observation;
}

async function observeAtomicDocumentationPromotion(
  scenario: DocumentationSyncScenario,
  respondToAudit: AgentAuditor["audit"],
): Promise<DocumentationAtomicPromotionObservation> {
  const opener = new TrackingDocumentationFileOpener();
  const writer = createDocumentationAtomicWriter(releaseFiles, {
    writeFile: async (path, content) => await releaseFiles.writeText(path, content),
    rename: async (from, to) => {
      if (opener.openHandleCount > 0) {
        throw new Error(
          "Atomic rename attempted with an open documentation handle",
        );
      }
      await releaseFiles.rename(from, to);
    },
    rm: async (path) => await releaseFiles.remove(path),
  });
  const filesystem = inMemoryDocumentationFilesystem({
    openDocumentationFile: opener.open,
    writeDocumentAtomic: writer,
  });
  let observation: DocumentationAtomicPromotionObservation | undefined;
  await withDocumentationScenario(
    scenario,
    respondToAudit,
    async (options, readProductDocument) => {
      let result: { readonly paths: readonly string[] } | undefined;
      let error: unknown;
      try {
        result = await composeWithDocumentationFilesystem(options, filesystem);
      } catch (caught) {
        error = caught;
      }
      observation = {
        ...(await observeDocumentationContent(scenario, readProductDocument)),
        error,
        result,
        openHandleCount: opener.openHandleCount,
      };
    },
  );
  if (observation === undefined) {
    throw new Error("Atomic documentation promotion produced no observation");
  }
  return observation;
}

async function observeDocumentationRollback(
  input: DocumentationRollbackInput,
  respondToAudit: AgentAuditor["audit"],
): Promise<DocumentationRollbackObservation> {
  const { kind: rollbackCase, scenario } = input;
  const primary = primaryDocumentation(scenario);
  return await releaseFiles.withDirectory(EXTERNAL_DIRECTORY_PREFIX, async (externalDir) => {
    let observation: DocumentationRollbackObservation | undefined;
    await withDocumentationScenario(
      scenario,
      respondToAudit,
      async (options, readProductDocument) => {
        let error: unknown;
        let failureCount: number;
        if (rollbackCase === DOCUMENTATION_ROLLBACK_CASE.POST_PROMOTION_EDIT) {
          const writer = new PostPromotionEditFailingAtomicWriter(
            join(options.productDir, primary.path),
            primary.interveningContent,
          );
          const filesystem = inMemoryDocumentationFilesystem({
            writeDocumentAtomic: writer.write,
          });
          error = await captureError(
            async () => await composeWithDocumentationFilesystem(options, filesystem),
          );
          failureCount = writer.failures;
        } else {
          const fileSystem = new PostRenameIdentityReplacingAtomicFileSystem(
            join(externalDir, primary.path),
            primary.updatedContent,
          );
          const filesystem = inMemoryDocumentationFilesystem({
            writeDocumentAtomic: createDocumentationAtomicWriter(releaseFiles, fileSystem),
          });
          error = await captureError(
            async () => await composeWithDocumentationFilesystem(options, filesystem),
          );
          failureCount = fileSystem.failures;
        }
        observation = {
          scenario,
          actual: (
            await observeDocumentationContent(scenario, readProductDocument)
          ).actual,
          primary,
          rollbackCase,
          error,
          failureCount,
        };
      },
    );
    if (observation === undefined) {
      throw new Error("Documentation rollback produced no observation");
    }
    return observation;
  });
}

async function observeDocumentationPromotionFailure(
  input: DocumentationPromotionFailureInput,
  respondToAudit: AgentAuditor["audit"],
): Promise<DocumentationPromotionFailureObservation> {
  const { kind: failureCase, scenario } = input;
  let observation: DocumentationPromotionFailureObservation | undefined;
  await withDocumentationScenario(
    scenario,
    respondToAudit,
    async (options, readProductDocument) => {
      let error: unknown;
      let atomicWriteCount = 0;
      let atomicFailureCount = 0;
      let interveningPath: string | undefined;
      if (failureCase === DOCUMENTATION_PROMOTION_FAILURE_CASE.SECOND_WRITE) {
        const writer = new FailingSecondDocumentationAtomicWriter();
        const filesystem = inMemoryDocumentationFilesystem({
          writeDocumentAtomic: writer.write,
        });
        error = await captureError(
          async () =>
            await composeDocumentationSync({
              ...options,
              promoteDocumentation: filesystem.promoteDocumentation,
            }),
        );
        atomicWriteCount = writer.successfulWrites;
        atomicFailureCount = writer.failures;
      } else {
        interveningPath = failureCase === DOCUMENTATION_PROMOTION_FAILURE_CASE.POST_STAGING_EDIT
          ? lastDocumentationPath(scenario)
          : scenario.paths.at(1);
        if (interveningPath === undefined) {
          throw new Error(
            "Generated promotion failure has no intervening path",
          );
        }
        const interveningContent = scenario.intervening[interveningPath];
        if (interveningContent === undefined) {
          throw new Error(
            `Generated promotion failure has no intervening content for ${interveningPath}`,
          );
        }
        if (
          failureCase === DOCUMENTATION_PROMOTION_FAILURE_CASE.POST_STAGING_EDIT
        ) {
          const writer = new RecordingDocumentationAtomicWriter();
          const filesystem = inMemoryDocumentationFilesystem({
            writeDocumentAtomic: writer.write,
          });
          const promoter = new InterveningDocumentationEditPromoter(
            options.productDir,
            interveningPath,
            interveningContent,
            filesystem.promoteDocumentation,
          );
          error = await captureError(
            async () =>
              await composeDocumentationSync({
                ...options,
                promoteDocumentation: promoter.promote,
              }),
          );
          atomicWriteCount = writer.writes;
        } else {
          const writer = new InterveningDuringPromotionAtomicWriter(
            join(options.productDir, interveningPath),
            interveningContent,
          );
          const filesystem = inMemoryDocumentationFilesystem({
            writeDocumentAtomic: writer.write,
          });
          error = await captureError(
            async () =>
              await composeDocumentationSync({
                ...options,
                promoteDocumentation: filesystem.promoteDocumentation,
              }),
          );
        }
      }
      observation = {
        scenario,
        actual: (
          await observeDocumentationContent(scenario, readProductDocument)
        ).actual,
        failureCase,
        interveningPath,
        error,
        atomicWriteCount,
        atomicFailureCount,
      };
    },
  );
  if (observation === undefined) {
    throw new Error("Documentation promotion failure produced no observation");
  }
  return observation;
}

async function observeDocumentationAudit(
  input: DocumentationAuditInput,
  respondToAudit: AgentAuditor["audit"],
): Promise<DocumentationAuditObservation> {
  const { kind: auditCase, scenario } = input;
  const promoter = new RecordingDocumentationPromoter();
  let observation: DocumentationAuditObservation | undefined;
  await withDocumentationScenario(
    scenario,
    respondToAudit,
    async (options, readProductDocument) => {
      const faithfulnessAuditor = createDocumentationFaithfulnessAuditor(
        new RecordingDocumentationAuditor(respondToAudit),
        options.productDir,
      );
      let actualReleaseData: ReleaseData | undefined;
      let actualDocuments: readonly unknown[] = [];
      let error: unknown;
      try {
        await composeDocumentationSync({
          ...options,
          faithfulnessAuditor: async ({ releaseData, documents }) => {
            actualReleaseData = releaseData;
            actualDocuments = auditCase === DOCUMENTATION_AUDIT_CASE.REJECT_BEFORE_PROMOTION
              ? documents.map(({ path }) => path)
              : documents;
            if (auditCase === DOCUMENTATION_AUDIT_CASE.REJECT_BEFORE_PROMOTION) {
              await faithfulnessAuditor({ releaseData, documents });
            }
          },
          promoteDocumentation: promoter.promote,
        });
      } catch (caught) {
        error = caught;
      }
      const content = await observeDocumentationContent(
        scenario,
        readProductDocument,
      );
      observation = {
        ...content,
        auditCase,
        error,
        actualReleaseData,
        actualDocuments,
        promotionCallCount: promoter.calls.length,
      };
    },
  );
  if (observation === undefined) {
    throw new Error("Documentation audit produced no observation");
  }
  return observation;
}

async function observeDocumentationPrompt(
  input: DocumentationPromptInput,
  respondToAudit: AgentAuditor["audit"],
): Promise<DocumentationPromptObservation> {
  const { scenario } = input;
  const auditor = new RecordingDocumentationAuditor(respondToAudit);
  let observation: DocumentationPromptObservation | undefined;
  await withDocumentationScenario(
    scenario,
    respondToAudit,
    async (options, _readProductDocument, agent) => {
      await composeDocumentationSync({
        ...options,
        faithfulnessAuditor: createDocumentationFaithfulnessAuditor(
          auditor,
          options.productDir,
        ),
      });
      const producerRequest = requiredAgentRequest(agent.requests, "producer");
      const auditRequest = requiredAgentRequest(auditor.requests, "audit");
      observation = {
        scenario,
        producerWorkingDirectory: producerRequest.workingDirectory,
        producerRequestCount: agent.requests.length,
        actualProducerInput: parseDocumentationSyncPromptInput(
          producerRequest.prompt,
        ),
        producerInstruction: documentationSyncPromptInstruction(
          producerRequest.prompt,
        ),
        encodedVersion: encodeReleasePromptData(scenario.releaseData.version),
        auditRequestCount: auditor.requests.length,
        actualAuditInput: parseDocumentationPromptDataBlock(
          auditRequest.prompt,
        ),
        producerPrompt: producerRequest.prompt,
      };
    },
  );
  if (observation === undefined) {
    throw new Error("Documentation prompt produced no observation");
  }
  return observation;
}

async function captureError(
  operation: () => Promise<unknown>,
): Promise<unknown> {
  try {
    await operation();
    return undefined;
  } catch (error) {
    return error;
  }
}

async function materializeDocumentationPathFailure(
  failureCase: DocumentationPathFailureCase,
  productDir: string,
  externalDir: string,
): Promise<void> {
  switch (failureCase.kind) {
    case DOCUMENTATION_PATH_FAILURE_KIND.CANONICAL_ESCAPE:
      await releaseFiles.writeText(
        join(externalDir, failureCase.backingPath),
        failureCase.backingContent,
      );
      await releaseFiles.symlink(externalDir, join(productDir, failureCase.linkPath));
      return;
    case DOCUMENTATION_PATH_FAILURE_KIND.FINAL_SYMLINK:
      await releaseFiles.writeText(
        join(productDir, failureCase.backingPath),
        failureCase.backingContent,
      );
      await releaseFiles.symlink(
        join(productDir, failureCase.backingPath),
        join(productDir, failureCase.linkPath),
      );
      return;
    case DOCUMENTATION_PATH_FAILURE_KIND.DIRECTORY_TARGET:
      await releaseFiles.makeDirectories(join(productDir, failureCase.configuredPath));
      return;
    case DOCUMENTATION_PATH_FAILURE_KIND.TRAVERSAL:
    case DOCUMENTATION_PATH_FAILURE_KIND.MISSING_FILE:
      return;
  }
}

function parseDocumentationPromptDataBlock(prompt: string): unknown {
  const blockStart = prompt.indexOf(DOCUMENTATION_SYNC_PROMPT_DATA_BLOCK_OPEN);
  const blockEnd = prompt.lastIndexOf(
    DOCUMENTATION_SYNC_PROMPT_DATA_BLOCK_CLOSE,
  );
  if (
    blockStart < 0
    || blockEnd < 0
    || prompt.indexOf(DOCUMENTATION_SYNC_PROMPT_DATA_BLOCK_CLOSE) !== blockEnd
  ) {
    throw new Error("Documentation prompt contains an invalid data envelope");
  }
  const encodedStart = blockStart + DOCUMENTATION_SYNC_PROMPT_DATA_BLOCK_OPEN.length;
  const source = releaseSourceFromPrompt(prompt);
  if (source === null || typeof source !== "object") {
    throw new Error("Documentation prompt has no release source input");
  }
  return {
    ...source,
    ...JSON.parse(prompt.slice(encodedStart, blockEnd).trim()),
  };
}

/** Runs `spx release docs sync` with its file and configuration boundaries in memory. */
async function runDocumentationSyncCli(options: ComposeDocumentationSyncOptions): Promise<void> {
  await runDocumentationSyncCliWith(options, {
    readProductContext: async () => [],
    resolveDocumentationConfig: async (productDir) => await resolveDocumentationConfig(productDir, readInMemoryConfig),
    stageDocumentation: options.stageDocumentation,
    readDocument: options.readDocument,
    promoteDocumentation: options.promoteDocumentation,
  });
}

/** What one `spx release docs sync` run takes from outside the command. */
interface DocumentationSyncCliOptions {
  readonly productDir: ComposeDocumentationSyncOptions["productDir"];
  readonly releaseData: ComposeDocumentationSyncOptions["releaseData"];
  readonly agentRunner: ComposeDocumentationSyncOptions["agentRunner"];
  readonly faithfulnessAuditor: ComposeDocumentationSyncOptions["faithfulnessAuditor"];
}

/** Runs `spx release docs sync` with the command's default dependencies but the given ones. */
async function runDocumentationSyncCliWith(
  options: DocumentationSyncCliOptions,
  dependencies: Partial<DocumentationSyncCommandDependencies> = {},
): Promise<void> {
  const stderr: string[] = [];
  const program = new Command();
  const invocation: CliInvocation = {
    methodologyTreeRoot: undefined,
    io: {
      writeStdout: () => undefined,
      writeStderr: (output) => stderr.push(output),
      writePassThrough: () => undefined,
      writePassThroughError: () => undefined,
      setExitCode: () => undefined,
      exit: () => {
        throw new Error(stderr.join(""));
      },
    },
    resolveEffectiveInvocationDir: () => options.productDir,
    resolveProductContext: () => ({
      effectiveInvocationDir: options.productDir,
      productDir: options.productDir,
    }),
  };
  createReleaseDomain({
    createDocumentationAgentRunner: () => options.agentRunner,
    createDocumentationFaithfulnessAuditor: () => options.faithfulnessAuditor,
    documentationSyncCommandDependencies: {
      ...DEFAULT_DOCUMENTATION_SYNC_COMMAND_DEPENDENCIES,
      ...dependencies,
      resolveReleaseData: () => Promise.resolve(options.releaseData),
    },
  }).register(program, invocation);
  await program.parseAsync(
    [RELEASE_CLI.COMMAND, RELEASE_CLI.DOCS_COMMAND, RELEASE_CLI.SYNC_COMMAND],
    { from: SPX_COMMANDER_PARSE_SOURCE },
  );
}

export {
  captureError,
  DOCUMENTATION_FIFO_STAGE_OUTCOME,
  type DocumentationTexts,
  observeAtomicDocumentationPromotion,
  observeConfiguredDocumentationPathSet,
  observeConfiguredDocumentationSync,
  observeDefaultDocumentationSync,
  observeDocumentationAgentFileToolBoundary,
  observeDocumentationAudit,
  observeDocumentationFailure,
  observeDocumentationFifoRejection,
  observeDocumentationIdentityRejection,
  observeDocumentationPathAliases,
  observeDocumentationPathFailures,
  observeDocumentationPathMappings,
  observeDocumentationPathSemantics,
  observeDocumentationPromotionFailure,
  observeDocumentationPrompt,
  observeDocumentationRollback,
  observeDocumentationVersionPreservation,
  observeDocumentationVersionValidation,
  observeFirstReleaseDocumentationSync,
  observeIndependentDocumentationConfigResolution,
  observeProtectedVersionRewrite,
  observeVersionlessSubsequentReleaseDocumentationSync,
  ReleaseDataDrivenDocumentationAgent,
  runDocumentationSyncCliWith,
  serializeDocumentationConfig,
};
