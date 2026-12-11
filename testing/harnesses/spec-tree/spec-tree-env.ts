/**
 * The spec-tree test environment apart from where its product directory lives: the helpers that
 * write, read and materialize a product tree through a file tree. `spec-tree.ts` builds it on the
 * real file system for level 2, `in-memory-spec-tree.ts` in memory for level 1.
 *
 * @module harnesses/spec-tree/spec-tree-env
 */

import { resolve, sep } from "node:path";

import { configFileForFormat, DEFAULT_CONFIG_FILE_FORMAT, serializeConfigFileSections } from "@/config/index";
import type { Config } from "@/config/types";
import type { SpecTreeEnvFixtureWriterMethod } from "@/domains/spec/fixture-writer-methods";
import type { FileTree } from "@/lib/file-system/file-tree";
import {
  type FilesystemSpecTreeSourceOptions,
  getKindDefinition,
  KIND_REGISTRY,
  projectSpecTree,
  readSpecTree,
  SPEC_TREE_CONFIG,
  SPEC_TREE_EVIDENCE_FILE,
  SPEC_TREE_GRAMMAR,
  type SpecTreeProjection,
  type SpecTreeRegistry,
  type SpecTreeSnapshot,
  type SpecTreeSource,
} from "@/lib/spec-tree";
import { evidenceFileNameFor, evidenceSubject } from "@testing/generators/spec-tree/evidence-file-name";
import {
  buildRepresentativeFixture,
  createSource,
  orderIndexText,
  type RepresentativeSpecTreeFixture,
} from "@testing/generators/spec-tree/spec-tree";

/** The message a materialization or read rejects with when its path resolves outside the temp product directory. */
export const SPEC_TREE_ENV_PATH_ESCAPE_MESSAGE = "Path escapes product directory";

const RESIDUAL_PLACEHOLDER_FILE = "placeholder.md";

/** What a test sets about the source that reads an environment's product directory. */
export interface TreeSourceOptions {
  readonly registry?: FilesystemSpecTreeSourceOptions["registry"];
  readonly selection?: FilesystemSpecTreeSourceOptions["selection"];
  readonly includePath?: FilesystemSpecTreeSourceOptions["includePath"];
}

type SpecTreeEnvFixtureWriter = (relativePath: string, contents: string) => Promise<void>;

export type WithSpecTreeEnvOptions = {
  readonly registry?: SpecTreeRegistry;
  readonly fixture?: RepresentativeSpecTreeFixture;
};

export type SpecTreeEnv =
  & {
    readonly productDir: string;
    /** The file tree that holds the product directory. */
    readonly files: FileTree;
    readFile(relativePath: string): Promise<string>;
    /** The spec-tree source that reads the product directory under its own methodology declaration. */
    treeSource(options?: TreeSourceOptions): SpecTreeSource;
  }
  & {
    readonly [method in SpecTreeEnvFixtureWriterMethod]: SpecTreeEnvFixtureWriter;
  };

export type CurrentSpecTreeEnv = SpecTreeEnv & {
  readonly fixture: RepresentativeSpecTreeFixture;
  memorySource(fixture?: RepresentativeSpecTreeFixture): SpecTreeSource;
  filesystemSource(): SpecTreeSource;
  materialize(fixture?: RepresentativeSpecTreeFixture): Promise<void>;
  readMemorySnapshot(fixture?: RepresentativeSpecTreeFixture): Promise<SpecTreeSnapshot>;
  readFilesystemSnapshot(): Promise<SpecTreeSnapshot>;
  projectMemory(fixture?: RepresentativeSpecTreeFixture): Promise<SpecTreeProjection>;
  projectFilesystem(): Promise<SpecTreeProjection>;
};

export async function writeOrderedDirectory(env: SpecTreeEnv, directory: string): Promise<void> {
  await env.writeRaw(
    [SPEC_TREE_CONFIG.ROOT_DIRECTORY, directory, RESIDUAL_PLACEHOLDER_FILE].join(SPEC_TREE_GRAMMAR.PATH_SEPARATOR),
    "",
  );
}

/** A generated entry the environment writes at `fixturePath`. */
export type MaterializableEntry = {
  readonly fixturePath: string;
  readonly contents: string;
};

/**
 * Writes each generated entry into the environment's product directory and returns the snapshot the
 * spec-tree read operation produces from that directory. It returns the observation only; the
 * linked test decides which entries the snapshot must recognize.
 */
export async function readMaterializedSpecTree(
  env: SpecTreeEnv,
  entries: readonly MaterializableEntry[],
): Promise<SpecTreeSnapshot> {
  for (const entry of entries) {
    await env.writeRaw(entry.fixturePath, entry.contents);
  }
  return readSpecTree({ source: env.treeSource() });
}

/** Where an environment's product directory lives, and how it is read back. */
export type TestEnvBoundary = {
  readonly productDir: string;
  readonly files: FileTree;
  treeSource(options?: TreeSourceOptions): SpecTreeSource;
};

/** Writes the product configuration into the product directory, and returns the helpers over it. */
export async function createTestEnv(config: Config, boundary: TestEnvBoundary): Promise<SpecTreeEnv> {
  const { files, productDir } = boundary;
  const writeAt = async (relativePath: string, contents: string): Promise<void> =>
    files.writeText(resolvePath(productDir, relativePath), contents);
  const configFile = configFileForFormat(productDir, DEFAULT_CONFIG_FILE_FORMAT);
  const serialized = serializeConfigFileSections(configFile.format, config);
  if (!serialized.ok) {
    throw new Error(serialized.error);
  }
  await writeAt(configFile.filename, serialized.value);
  return {
    productDir,
    files,
    writeNode: writeAt,
    writeDecision: writeAt,
    writeRaw: writeAt,
    readFile: async (relativePath) => files.readText(resolvePath(productDir, relativePath)),
    treeSource: (options) => boundary.treeSource(options),
  };
}

/** The environment with a representative fixture and the helpers that materialize and read it. */
export function createCurrentSpecTreeEnv(env: SpecTreeEnv, options: WithSpecTreeEnvOptions): CurrentSpecTreeEnv {
  const registry = options.registry ?? KIND_REGISTRY;
  const fixture = options.fixture ?? buildRepresentativeFixture(registry);

  return Object.create(Object.prototype, {
    ...Object.getOwnPropertyDescriptors(env),
    fixture: valueDescriptor(fixture),
    memorySource: valueDescriptor((sourceFixture = fixture) => createSource(sourceFixture.entries)),
    filesystemSource: valueDescriptor(() => env.treeSource({ registry })),
    materialize: valueDescriptor((sourceFixture = fixture) => materializeSpecTreeFixture(env, registry, sourceFixture)),
    readMemorySnapshot: valueDescriptor((sourceFixture = fixture) =>
      readSpecTree({ source: createSource(sourceFixture.entries), registry })
    ),
    readFilesystemSnapshot: valueDescriptor(() =>
      readSpecTree({
        source: env.treeSource({ registry }),
        registry,
      })
    ),
    projectMemory: valueDescriptor(async (sourceFixture = fixture) =>
      projectSpecTree(await readSpecTree({ source: createSource(sourceFixture.entries), registry }))
    ),
    projectFilesystem: valueDescriptor(async () =>
      projectSpecTree(
        await readSpecTree({
          source: env.treeSource({ registry }),
          registry,
        }),
      )
    ),
  }) as CurrentSpecTreeEnv;
}

function valueDescriptor<T>(value: T): PropertyDescriptor {
  return {
    value,
    enumerable: true,
    writable: false,
    configurable: false,
  };
}

async function materializeSpecTreeFixture(
  env: SpecTreeEnv,
  registry: SpecTreeRegistry,
  fixture: RepresentativeSpecTreeFixture,
): Promise<void> {
  await env.writeRaw(
    productFilePath(fixture),
    statementContent(fixture.product.title),
  );
  await env.writeNode(
    nodeSpecPath(registry, fixture.root),
    nodeContent(nodeTitle(fixture.root), nodeOpening(registry, fixture.root)),
  );
  await env.writeNode(
    nodeSpecPath(registry, fixture.child, fixture.root),
    nodeContent(nodeTitle(fixture.child), nodeOpening(registry, fixture.child)),
  );
  await env.writeNode(
    nodeSpecPath(registry, fixture.peer),
    nodeContent(nodeTitle(fixture.peer), nodeOpening(registry, fixture.peer)),
  );
  await env.writeDecision(
    decisionPath(registry, fixture.decision, fixture.root),
    statementContent(decisionTitle(fixture.decision)),
  );
  for (const evidence of [fixture.childEvidence, fixture.peerEvidence]) {
    await env.writeRaw(evidencePath(registry, fixture, evidence), EVIDENCE_FILE_CONTENT);
  }
}

const EVIDENCE_FILE_CONTENT = "";

/** The co-located evidence file of `evidence`: a test file in its parent node's evidence directory, named from the entry's id. */
function evidencePath(
  registry: SpecTreeRegistry,
  fixture: RepresentativeSpecTreeFixture,
  evidence: RepresentativeSpecTreeFixture["childEvidence"],
): string {
  const parent = [fixture.root, fixture.child, fixture.peer].find((node) => node.id === evidence.parentId);
  if (parent === undefined) throw new Error(`Evidence ${evidence.id} names no fixture node as its parent`);
  const grandparent = [fixture.root, fixture.peer].find((node) => node.id === parent.parentId);
  return joinSpecTreeFixturePath(
    SPEC_TREE_CONFIG.ROOT_DIRECTORY,
    grandparent === undefined ? "" : nodeDirectoryName(registry, grandparent),
    nodeDirectoryName(registry, parent),
    SPEC_TREE_EVIDENCE_FILE.DIRECTORY_NAME,
    evidenceFileNameFor(
      [evidenceSubject(evidence.id), SPEC_TREE_EVIDENCE_FILE.MODES[0], SPEC_TREE_EVIDENCE_FILE.LEVELS[0]],
      SPEC_TREE_EVIDENCE_FILE.TAILS.TYPESCRIPT,
    ),
  );
}

/** The opening keyword the registry declares for the node's kind, so the fixture's Digest projects; none when the kind declares none. */
function nodeOpening(registry: SpecTreeRegistry, node: RepresentativeSpecTreeFixture["root"]): string | undefined {
  const definition: { readonly opening?: string } = getKindDefinition(node.kind, registry);
  return definition.opening;
}

function productFilePath(fixture: RepresentativeSpecTreeFixture): string {
  return joinSpecTreeFixturePath(
    SPEC_TREE_CONFIG.ROOT_DIRECTORY,
    `${fixture.product.title}${SPEC_TREE_CONFIG.PRODUCT.SUFFIX}`,
  );
}

function nodeSpecPath(
  registry: SpecTreeRegistry,
  node: RepresentativeSpecTreeFixture["root"],
  parent?: RepresentativeSpecTreeFixture["root"],
): string {
  return joinSpecTreeFixturePath(
    SPEC_TREE_CONFIG.ROOT_DIRECTORY,
    parent === undefined ? "" : nodeDirectoryName(registry, parent),
    nodeDirectoryName(registry, node),
    `${node.slug}${SPEC_TREE_GRAMMAR.SPEC_FILE.PRIOR_SUFFIX}`,
  );
}

function decisionPath(
  registry: SpecTreeRegistry,
  decision: RepresentativeSpecTreeFixture["decision"],
  parent: RepresentativeSpecTreeFixture["root"],
): string {
  const definition = getKindDefinition(decision.kind, registry);
  return joinSpecTreeFixturePath(
    SPEC_TREE_CONFIG.ROOT_DIRECTORY,
    nodeDirectoryName(registry, parent),
    `${orderIndexText(decision.orderSegments)}${SPEC_TREE_GRAMMAR.ORDER.SEPARATOR}${decision.slug}${definition.suffix}`,
  );
}

function nodeDirectoryName(
  registry: SpecTreeRegistry,
  node: RepresentativeSpecTreeFixture["root"],
): string {
  const definition = getKindDefinition(node.kind, registry);
  return `${orderIndexText(node.orderSegments)}${SPEC_TREE_GRAMMAR.ORDER.SEPARATOR}${node.slug}${definition.suffix}`;
}

function nodeTitle(node: RepresentativeSpecTreeFixture["root"]): string {
  return node.title ?? node.slug;
}

function decisionTitle(decision: RepresentativeSpecTreeFixture["decision"]): string {
  return decision.title ?? decision.slug;
}

/** A node spec body: its title and the opening its kind declares, or a statement paragraph when the kind declares none. */
function nodeContent(title: string, opening: string | undefined): string {
  if (opening === undefined) return statementContent(title);
  return `# ${title}\n\n${opening} generated fixture content\nSO THAT spec-tree tests\nCAN read current nodes\n`;
}

/** A product or decision body: its title and a statement paragraph carrying no fixed opening keyword. */
function statementContent(title: string): string {
  return `# ${title}\n\nGenerated fixture content governs spec-tree tests\nthat read current nodes.\n`;
}

function joinSpecTreeFixturePath(...segments: readonly string[]): string {
  return segments.filter((segment) => segment.length > 0).join(SPEC_TREE_GRAMMAR.PATH_SEPARATOR);
}

function resolvePath(productDir: string, relativePath: string): string {
  const root = resolve(productDir);
  const absolute = resolve(root, relativePath);
  if (absolute !== root && !absolute.startsWith(root + sep)) {
    throw new Error(`${SPEC_TREE_ENV_PATH_ESCAPE_MESSAGE}: ${relativePath}`);
  }
  return absolute;
}
