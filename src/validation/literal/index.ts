import { readFile } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";

import { applyPathFilter as applyPrimitivePathFilter } from "@/config/primitives/path-filter";
import { DEFAULT_SCOPE_CONFIG } from "@/lib/file-inclusion/config";
import { EXPLICIT_OVERRIDE_LAYER, resolveScope, type ScopeResolverDependencies } from "@/lib/file-inclusion/pipeline";
import type { ScopeEntry } from "@/lib/file-inclusion/types";
import type { FileTree } from "@/lib/file-system/file-tree";
import { type ValidationPathConfig } from "@/validation/config/descriptor";
import { validationPathFilterHasNoMatchingIncludes } from "@/validation/config/path-filter";
import { pathPassesTypeScriptScope } from "@/validation/config/scope";
import type { ScopeConfig } from "@/validation/types";

import { type LiteralConfig, literalConfigDescriptor, resolveAllowlist } from "./config";
import {
  buildIndex,
  collectLiterals,
  defaultVisitorKeys,
  type DetectionResult,
  detectReuse,
  type LiteralOccurrence,
} from "./detector";
import { isTestFile, isTypescriptSource } from "./walker";

export { literalConfigDescriptor, resolveAllowlist } from "./config";
export type { LiteralConfig } from "./config";
export {
  buildIndex,
  collectLiterals,
  defaultVisitorKeys,
  detectReuse,
  FIXTURE_WRITER_CALLS,
  LITERAL_KIND,
  MODULE_NAMING_SKIP,
  parseLiteralReuseResult,
  REMEDIATION,
} from "./detector";
export type {
  DetectionResult,
  DupeFinding,
  LiteralIndex,
  LiteralKind,
  LiteralLocation,
  LiteralOccurrence,
  Remediation,
  ReuseFinding,
  VisitorKeysMap,
} from "./detector";

export interface ValidateLiteralReuseInput {
  readonly productDir: string;
  readonly explicitFiles?: readonly string[];
  readonly config?: LiteralConfig;
  readonly pathConfig?: ValidationPathConfig;
  readonly scopeConfig?: ScopeConfig;
}

export interface ValidateLiteralReuseDeps {
  readonly scopeDeps?: ScopeResolverDependencies;
  readonly fileTree?: FileTree;
}

export interface ValidateLiteralReuseResult {
  readonly findings: DetectionResult;
  readonly indexedOccurrencesByFile: ReadonlyMap<string, readonly LiteralOccurrence[]>;
  readonly filteredByValidationPathNoMatches?: boolean;
  readonly explicitPathNoMatches?: boolean;
}

export const DEFAULT_LITERAL_COLLECT_OPTIONS = {
  visitorKeys: defaultVisitorKeys,
  minStringLength: literalConfigDescriptor.defaults.minStringLength,
  minNumberDigits: literalConfigDescriptor.defaults.minNumberDigits,
} as const;

export function createEmptyLiteralAllowlist(): ReadonlySet<string> {
  return new Set();
}

export async function validateLiteralReuse(
  input: ValidateLiteralReuseInput,
  deps?: ValidateLiteralReuseDeps,
): Promise<ValidateLiteralReuseResult> {
  const config = input.config ?? literalConfigDescriptor.defaults;
  const fileTree = deps?.fileTree ?? deps?.scopeDeps?.fileTree;
  const explicitPaths = input.explicitFiles?.map((f) => {
    const abs = isAbsolute(f) ? f : resolve(input.productDir, f);
    return relative(input.productDir, abs).split(/[\\/]/g).join("/");
  });

  if (
    input.pathConfig !== undefined
    && (explicitPaths === undefined || explicitPaths.length === 0)
    && validationPathFilterHasNoMatchingIncludes(input.pathConfig)
  ) {
    return {
      findings: { srcReuse: [], testDupe: [] },
      indexedOccurrencesByFile: new Map(),
      filteredByValidationPathNoMatches: true,
    };
  }

  const scope = await resolveScope(
    input.productDir,
    {
      walkRoot: input.productDir,
      explicit: explicitPaths,
      domainPathFilter: input.pathConfig,
    },
    DEFAULT_SCOPE_CONFIG,
    deps?.scopeDeps,
  );

  const literalScopeConfig = input.scopeConfig;
  const pathFiltered = applyPathFilter(scope.included, input.pathConfig);
  const filtered = literalScopeConfig === undefined
    ? pathFiltered
    : pathFiltered.filter((entry) =>
      entry.decisionTrail.some((decision) => decision.layer === EXPLICIT_OVERRIDE_LAYER)
      || pathPassesTypeScriptScope(entry.path, literalScopeConfig)
    );

  const candidateFiles = filtered
    .filter((entry) => isTypescriptSource(entry.path))
    .map((entry) => resolve(input.productDir, entry.path));

  const collectOptions = {
    visitorKeys: defaultVisitorKeys,
    minStringLength: config.minStringLength,
    minNumberDigits: config.minNumberDigits,
  };

  const srcOccurrences: LiteralOccurrence[] = [];
  const testOccurrencesByFile = new Map<string, readonly LiteralOccurrence[]>();
  const indexedOccurrencesByFile = new Map<string, readonly LiteralOccurrence[]>();

  for (const abs of candidateFiles) {
    const rel = relative(input.productDir, abs).split(/[\\/]/g).join("/");

    const content = await readSafe(abs, fileTree);
    if (content === null) continue;

    const occurrences = collectLiterals(content, rel, collectOptions);
    indexedOccurrencesByFile.set(rel, occurrences);
    if (isTestFile(rel)) {
      testOccurrencesByFile.set(rel, occurrences);
    } else {
      srcOccurrences.push(...occurrences);
    }
  }

  const srcIndex = buildIndex(srcOccurrences);
  const findings = detectReuse({
    srcIndex,
    testOccurrencesByFile,
    allowlist: resolveAllowlist(config),
  });

  return {
    findings,
    indexedOccurrencesByFile,
    filteredByValidationPathNoMatches: input.scopeConfig?.filteredByValidationPathNoMatches,
    explicitPathNoMatches: input.scopeConfig?.explicitPathNoMatches,
  };
}

async function readSafe(path: string, fileTree?: FileTree): Promise<string | null> {
  try {
    return fileTree !== undefined ? await fileTree.readText(path) : await readFile(path, "utf8");
  } catch (err: unknown) {
    if (typeof err === "object" && err !== null && "code" in err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === "ENOENT" || code === "EISDIR") return null;
    }
    throw err;
  }
}

function applyPathFilter(
  entries: readonly ScopeEntry[],
  pathConfig: ValidationPathConfig | undefined,
): readonly ScopeEntry[] {
  if (pathConfig === undefined) {
    return entries;
  }
  const explicitEntries = entries.filter((entry) =>
    entry.decisionTrail.some((decision) => decision.layer === EXPLICIT_OVERRIDE_LAYER)
  );
  const automaticEntries = entries.filter((entry) =>
    !entry.decisionTrail.some((decision) => decision.layer === EXPLICIT_OVERRIDE_LAYER)
  );
  if (validationPathFilterHasNoMatchingIncludes(pathConfig)) {
    return explicitEntries;
  }
  const admittedPaths = new Set(
    applyPrimitivePathFilter(
      automaticEntries.map((entry) => entry.path),
      pathConfig,
    ),
  );
  return [
    ...explicitEntries,
    ...automaticEntries.filter((entry) => admittedPaths.has(entry.path)),
  ];
}
