/**
 * In-memory read-recorder harness for level-1 tests: injected function tables, path resolver,
 * and module-metadata object, with zero `node:fs` imports.
 *
 * @module testing/harnesses/testing/read-recorder-memory
 */

import { EventEmitter } from "node:events";
import { posix } from "node:path";
import { fileURLToPath } from "node:url";

import {
  applyRecordedPathsToMeta,
  installReadRecorder,
  READ_ENTRY_POINTS,
  READ_SURFACE,
  type ReadEntryPoint,
  type ReadRecorderFunctionTable,
  type ReadRecorderPathLike,
  type ReadSurface,
} from "@/test/languages/read-recorder-install";
import { sampleStateStoreTestValue, STATE_STORE_TEST_GENERATOR } from "@testing/generators/state-store/state-store";
import {
  type GeneratedReadCase,
  type GeneratedReadPlan,
  locationDirectory,
  READ_STEP,
  type ReadEncoding,
  readStepName,
} from "@testing/generators/testing/read-recorder";

/** How a read ended: the content it yielded and whether it was decoded, or the error it failed with. */
export const READ_OUTCOME_KIND = {
  READ: "read",
  FAILED: "failed",
} as const;

export type ReadOutcome =
  | { readonly kind: typeof READ_OUTCOME_KIND.READ; readonly decoded: boolean; readonly content: string }
  | { readonly kind: typeof READ_OUTCOME_KIND.FAILED; readonly code: unknown; readonly message: string };

/** Whether the file a delegation read targets exists. */
export const READ_TARGET = {
  PRESENT: "present",
  MISSING: "missing",
} as const;
export type ReadTarget = (typeof READ_TARGET)[keyof typeof READ_TARGET];

export interface ReadPlanObservation {
  readonly root: string;
  readonly recordedPaths: readonly string[] | undefined;
  readonly originalOutcomes: readonly ReadOutcome[];
  readonly wrappedOutcomes: readonly ReadOutcome[];
}

export interface DelegationObservation {
  readonly original: ReadOutcome;
  readonly wrapped: ReadOutcome;
}

export interface InvalidTargetObservation {
  readonly original: ReadOutcome;
  readonly wrapped: ReadOutcome;
  readonly recordedPaths: readonly string[] | undefined;
}

export type InMemoryTableSnapshot = ReadonlyMap<string, unknown>;

export interface InMemoryRestorationObservation {
  readonly before: InMemoryTableSnapshot;
  readonly installed: InMemoryTableSnapshot;
  readonly after: InMemoryTableSnapshot;
}

export interface InMemoryMetadataEffectObservation {
  readonly originalOutcome: ReadOutcome;
  readonly wrappedOutcome: ReadOutcome;
  readonly targetPath: string;
  readonly metadataBefore: Readonly<Record<string, unknown>>;
  readonly metadataAfter: Readonly<Record<string, unknown>>;
  readonly tableBefore: InMemoryTableSnapshot;
  readonly tableAfter: InMemoryTableSnapshot;
  /** The write functions of the injected tables that were called, by name. */
  readonly writes: readonly string[];
  /** Everything the console and the two standard streams were given while the recorder was installed. */
  readonly printed: readonly string[];
}

type EntryPointName = (typeof READ_ENTRY_POINTS)[number]["name"];

interface InMemoryReadWorld {
  readonly root: string;
  cwd: string;
  readonly files: Map<string, string>;
  readonly links: Map<string, string>;
  readonly tables: Record<ReadSurface, ReadRecorderFunctionTable>;
  readonly resolvePath: (target: ReadRecorderPathLike) => string | undefined;
  readonly readThrough: (
    entryPoint: ReadEntryPoint,
    target: unknown,
    encoding: BufferEncoding | undefined,
  ) => Promise<string | Buffer>;
  readonly writes: readonly string[];
}

function invalidTargetError(target: unknown): NodeJS.ErrnoException {
  const error = new TypeError(`Invalid read target: ${String(target)}`) as NodeJS.ErrnoException;
  error.code = "ERR_INVALID_ARG_TYPE";
  return error;
}

function notFoundError(path: string): NodeJS.ErrnoException {
  const error = new Error(`ENOENT: no such file or directory, open '${path}'`) as NodeJS.ErrnoException;
  error.code = "ENOENT";
  return error;
}

function coercePathTarget(target: unknown): string {
  if (typeof target === "string") return target;
  if (Buffer.isBuffer(target)) return target.toString("utf8");
  if (target instanceof URL) {
    if (target.protocol !== "file:") throw invalidTargetError(target);
    return fileURLToPath(target);
  }
  throw invalidTargetError(target);
}

function createInMemoryReadWorld(root: string): InMemoryReadWorld {
  const files = new Map<string, string>();
  const links = new Map<string, string>();
  const descriptors = new Map<number, string>();
  let nextDescriptor = 100;
  let cwd = root;
  const writes: string[] = [];
  const recordingWriters = (names: readonly string[]): ReadRecorderFunctionTable =>
    Object.fromEntries(names.map((name) => [name, () => {
      writes.push(name);
      return undefined;
    }]));

  const resolveExisting = (rawPath: string): string | undefined => {
    const resolved = posix.resolve(cwd, rawPath);
    const linked = links.get(resolved) ?? resolved;
    return files.has(linked) ? linked : undefined;
  };

  const readBytes = (target: unknown, encoding: BufferEncoding | null | undefined): string | Buffer => {
    if (typeof target === "number") {
      const content = descriptors.get(target);
      if (content === undefined) throw notFoundError(String(target));
      return encoding ? content : Buffer.from(content, "utf8");
    }
    const rawPath = coercePathTarget(target);
    const existing = resolveExisting(rawPath);
    if (existing === undefined) throw notFoundError(rawPath);
    const content = files.get(existing) ?? "";
    return encoding ? content : Buffer.from(content, "utf8");
  };

  const openDescriptor = (target: unknown): number => {
    const rawPath = coercePathTarget(target);
    const existing = resolveExisting(rawPath);
    if (existing === undefined) throw notFoundError(rawPath);
    const descriptor = nextDescriptor;
    nextDescriptor += 1;
    descriptors.set(descriptor, files.get(existing) ?? "");
    return descriptor;
  };

  const fsTable: ReadRecorderFunctionTable = {
    ...recordingWriters(["writeFileSync", "writeFile", "appendFileSync", "appendFile", "writeSync", "write"]),
    readFileSync: (target, options?: unknown) => {
      const encoding = typeof options === "object" && options !== null && "encoding" in options
        ? (options as { encoding?: BufferEncoding | null }).encoding
        : undefined;
      return readBytes(target, encoding);
    },
    readFile: (target, options?: unknown, callback?: unknown) => {
      const done = (typeof options === "function" ? options : callback) as (
        error: Error | null,
        data?: string | Buffer,
      ) => void;
      const encoding = typeof options === "object" && options !== null && "encoding" in options
        ? (options as { encoding?: BufferEncoding | null }).encoding
        : undefined;
      try {
        done(null, readBytes(target, encoding));
      } catch (error) {
        done(error as Error);
      }
      return undefined;
    },
    openSync: (target) => openDescriptor(target),
    open: (target, _flags?: unknown, callback?: unknown) => {
      const done = (typeof _flags === "function" ? _flags : callback) as (
        error: Error | null,
        descriptor?: number,
      ) => void;
      try {
        done(null, openDescriptor(target));
      } catch (error) {
        done(error as Error);
      }
      return undefined;
    },
    createReadStream: (target, options?: unknown) => {
      const emitter = new EventEmitter();
      const encoding = typeof options === "object" && options !== null && "encoding" in options
        ? (options as { encoding?: BufferEncoding }).encoding
        : undefined;
      queueMicrotask(() => {
        try {
          emitter.emit("data", readBytes(target, encoding));
          emitter.emit("end");
        } catch (error) {
          emitter.emit("error", error);
        }
      });
      return emitter;
    },
  };

  const promisesTable: ReadRecorderFunctionTable = {
    ...recordingWriters(["writeFile", "appendFile"]),
    readFile: async (target, options?: unknown) => {
      const encoding = typeof options === "object" && options !== null && "encoding" in options
        ? (options as { encoding?: BufferEncoding | null }).encoding
        : undefined;
      return readBytes(target, encoding);
    },
    open: async (target) => {
      const descriptor = openDescriptor(target);
      return {
        readFile: async (options?: { encoding?: BufferEncoding | null }) => readBytes(descriptor, options?.encoding),
        close: async () => {
          descriptors.delete(descriptor);
        },
      };
    },
  };

  const tables: Record<ReadSurface, ReadRecorderFunctionTable> = {
    [READ_SURFACE.FS]: fsTable,
    [READ_SURFACE.PROMISES]: promisesTable,
  };

  const resolvePath = (target: ReadRecorderPathLike): string | undefined => {
    try {
      if (typeof target === "number") return undefined;
      return resolveExisting(coercePathTarget(target));
    } catch {
      return undefined;
    }
  };

  const readThrough = async (
    entryPoint: ReadEntryPoint,
    target: unknown,
    encoding: BufferEncoding | undefined,
  ): Promise<string | Buffer> => {
    const name = entryPoint.name as EntryPointName;
    if (entryPoint.surface === READ_SURFACE.PROMISES) {
      if (name === "readFile") {
        return promisesTable.readFile(target as ReadRecorderPathLike, { encoding: encoding ?? null }) as Promise<
          string | Buffer
        >;
      }
      const handle = await (promisesTable.open(target as ReadRecorderPathLike) as Promise<{
        readFile(opts: { encoding: BufferEncoding | null }): Promise<string | Buffer>;
        close(): Promise<void>;
      }>);
      try {
        return await handle.readFile({ encoding: encoding ?? null });
      } finally {
        await handle.close();
      }
    }

    if (name === "readFileSync") {
      return fsTable.readFileSync(target as ReadRecorderPathLike, { encoding: encoding ?? null }) as string | Buffer;
    }
    if (name === "readFile") {
      return new Promise((resolveRead, rejectRead) => {
        fsTable.readFile(
          target as ReadRecorderPathLike,
          { encoding: encoding ?? null },
          (error: Error | null, data?: string | Buffer) => error ? rejectRead(error) : resolveRead(data!),
        );
      });
    }
    if (name === "openSync") {
      const descriptor = fsTable.openSync(target as ReadRecorderPathLike) as number;
      try {
        return readBytes(descriptor, encoding ?? null);
      } finally {
        descriptors.delete(descriptor);
      }
    }
    if (name === "open") {
      const descriptor = await new Promise<number>((resolveOpen, rejectOpen) => {
        fsTable.open(
          target as ReadRecorderPathLike,
          0,
          (error: Error | null, opened?: number) => error ? rejectOpen(error) : resolveOpen(opened!),
        );
      });
      try {
        return readBytes(descriptor, encoding ?? null);
      } finally {
        descriptors.delete(descriptor);
      }
    }
    return new Promise((resolveRead, rejectRead) => {
      const chunks: Array<string | Buffer> = [];
      const stream = fsTable.createReadStream(target as ReadRecorderPathLike, { encoding }) as EventEmitter;
      stream.on("data", (chunk: string | Buffer) => chunks.push(chunk));
      stream.on("error", rejectRead);
      stream.on(
        "end",
        () => resolveRead(typeof chunks[0] === "string" ? chunks.join("") : Buffer.concat(chunks as Buffer[])),
      );
    });
  };

  return {
    root,
    get cwd() {
      return cwd;
    },
    set cwd(value: string) {
      cwd = value;
    },
    files,
    links,
    tables,
    resolvePath,
    readThrough,
    writes,
  };
}

async function outcomeOf(
  world: InMemoryReadWorld,
  entryPoint: ReadEntryPoint,
  target: unknown,
  encoding: BufferEncoding | undefined,
): Promise<ReadOutcome> {
  try {
    const content = await world.readThrough(entryPoint, target, encoding);
    return { kind: READ_OUTCOME_KIND.READ, decoded: typeof content === "string", content: content.toString("utf8") };
  } catch (error) {
    const failure = error as { code?: unknown; message: string };
    return { kind: READ_OUTCOME_KIND.FAILED, code: failure.code, message: failure.message };
  }
}

function snapshotTables(tables: Record<ReadSurface, ReadRecorderFunctionTable>): InMemoryTableSnapshot {
  const entries: Array<readonly [string, unknown]> = [];
  for (const [surface, table] of Object.entries(tables)) {
    for (const [name, value] of Object.entries(table)) {
      entries.push([`${surface}.${name}`, value]);
    }
  }
  return new Map(entries);
}

async function performPlan(world: InMemoryReadWorld, plan: GeneratedReadPlan): Promise<ReadOutcome[]> {
  world.cwd = world.root;
  const outcomes: ReadOutcome[] = [];
  for (const step of plan.steps) {
    if (step.kind === READ_STEP.CHDIR) {
      world.cwd = posix.join(world.root, locationDirectory(plan, step.location));
    } else {
      outcomes.push(await outcomeOf(world, step.entryPoint, readStepName(plan, step), undefined));
    }
  }
  return outcomes;
}

export async function observeInMemoryReadPlan(plan: GeneratedReadPlan): Promise<ReadPlanObservation> {
  const root = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
  const world = createInMemoryReadWorld(root);
  for (const location of ["", ...plan.directories]) {
    for (const [index, fileName] of plan.files.entries()) {
      const filePath = posix.join(root, location, fileName);
      world.files.set(filePath, fileName);
      world.links.set(posix.join(root, location, plan.links[index]), filePath);
    }
  }

  const originalOutcomes = await performPlan(world, plan);
  const recorder = installReadRecorder({ tables: world.tables, resolvePath: world.resolvePath });
  try {
    const wrappedOutcomes = await performPlan(world, plan);
    return { root, recordedPaths: recorder.recordedPaths(), originalOutcomes, wrappedOutcomes };
  } finally {
    recorder.restore();
  }
}

export async function observeInMemoryEntryPointDelegation(
  entryPoint: ReadEntryPoint,
  readCase: GeneratedReadCase,
  encoding: ReadEncoding,
  targetState: ReadTarget,
): Promise<DelegationObservation> {
  const root = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
  const world = createInMemoryReadWorld(root);
  const target = posix.join(root, readCase.fileName);
  if (targetState === READ_TARGET.PRESENT) {
    world.files.set(target, readCase.content);
  }
  const original = await outcomeOf(world, entryPoint, target, encoding);
  const recorder = installReadRecorder({ tables: world.tables, resolvePath: world.resolvePath });
  try {
    return { original, wrapped: await outcomeOf(world, entryPoint, target, encoding) };
  } finally {
    recorder.restore();
  }
}

export async function observeInMemoryInvalidTargetRead(
  entryPoint: ReadEntryPoint,
  target: unknown,
): Promise<InvalidTargetObservation> {
  const root = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
  const world = createInMemoryReadWorld(root);
  const original = await outcomeOf(world, entryPoint, target, undefined);
  const recorder = installReadRecorder({ tables: world.tables, resolvePath: world.resolvePath });
  try {
    const wrapped = await outcomeOf(world, entryPoint, target, undefined);
    return { original, wrapped, recordedPaths: recorder.recordedPaths() };
  } finally {
    recorder.restore();
  }
}

export function observeInMemoryTableRestoration(): InMemoryRestorationObservation {
  const root = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
  const world = createInMemoryReadWorld(root);
  const before = snapshotTables(world.tables);
  const recorder = installReadRecorder({ tables: world.tables, resolvePath: world.resolvePath });
  let installed: InMemoryTableSnapshot;
  try {
    installed = snapshotTables(world.tables);
  } finally {
    recorder.restore();
  }
  return { before, installed, after: snapshotTables(world.tables) };
}

/** Records what is printed, through the console or a standard stream, until it is restored. */
function recordPrintedOutput(): { readonly printed: readonly string[]; readonly restore: () => void } {
  const printed: string[] = [];
  const restores: Array<() => void> = [];
  for (const stream of [process.stdout, process.stderr]) {
    const original = stream.write;
    stream.write = (chunk: unknown) => {
      printed.push(String(chunk));
      return true;
    };
    restores.push(() => {
      stream.write = original;
    });
  }
  for (const method of ["log", "info", "debug", "warn", "error"] as const) {
    const original = console[method];
    console[method] = (...values: unknown[]) => {
      printed.push(values.map(String).join(" "));
    };
    restores.push(() => {
      console[method] = original;
    });
  }
  return {
    printed,
    restore: () => {
      for (const restoreOne of restores) restoreOne();
    },
  };
}

export async function observeInMemoryMetadataEffect(
  readCase: GeneratedReadCase,
): Promise<InMemoryMetadataEffectObservation> {
  const root = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
  const world = createInMemoryReadWorld(root);
  const targetPath = posix.join(root, readCase.fileName);
  world.files.set(targetPath, readCase.content);

  const tableBefore = snapshotTables(world.tables);
  const metadata: Record<string, unknown> = { existingKey: readCase.fileName };
  const metadataBefore = { ...metadata };
  const originalOutcome = await outcomeOf(world, READ_ENTRY_POINTS[0], targetPath, "utf8");

  const output = recordPrintedOutput();
  let wrappedOutcome: ReadOutcome;
  try {
    const recorder = installReadRecorder({ tables: world.tables, resolvePath: world.resolvePath });
    try {
      wrappedOutcome = await outcomeOf(world, READ_ENTRY_POINTS[0], targetPath, "utf8");
    } finally {
      recorder.restore();
      applyRecordedPathsToMeta(metadata, recorder);
    }
  } finally {
    output.restore();
  }

  return {
    originalOutcome,
    wrappedOutcome,
    targetPath,
    metadataBefore,
    metadataAfter: { ...metadata },
    tableBefore,
    tableAfter: snapshotTables(world.tables),
    writes: world.writes,
    printed: output.printed,
  };
}
