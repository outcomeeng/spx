/**
 * Inert synthetic TypeScript source snippets and target paths for verifying the
 * composed verification-handler and spec-tree import boundaries against the
 * real `eslint.config.ts`.
 *
 * @module testing/fixtures/verify/verification-handler-boundary
 */

export const VERIFICATION_HANDLER_BOUNDARY_FIXTURE = {
  ruleId: "no-restricted-imports",
  syntaxRuleId: "no-restricted-syntax",
  allowedCliDescriptorPath: "src/interfaces/cli/verify.ts",
  cliRegistryPath: "src/interfaces/cli/registry.ts",
  cliEntryPath: "src/cli.ts",
  binDirPrefix: "bin/",
  scriptsDirPrefix: "scripts/",
  cliDirPrefix: "src/interfaces/cli/",
  commandsDirPrefix: "src/commands/",
  verifyCommandsDirPrefix: "src/commands/verify/",
  verificationExecDirPrefix: "src/commands/verification-exec/",
  libDirPrefix: "src/lib/",
  specTreeLibraryDirPrefix: "src/lib/spec-tree/",
  sources: {
    verifyHandlerAliasImport: `import { verifyStartCommand } from "@/commands/verify/cli";

export const handlerRef = verifyStartCommand;
`,
    verificationExecBarrelImport: `import { executeRunCommand } from "@/commands/verification-exec";

export const handlerRef = executeRunCommand;
`,
    verificationExecSubmoduleImport: `import { resolveVerificationRunner } from "@/commands/verification-exec/runner-registry";

export const handlerRef = resolveVerificationRunner;
`,
    cliEntryRelativeVerifyImport: `import { verifyStartCommand } from "./commands/verify/cli";

export const handlerRef = verifyStartCommand;
`,
    dotSegmentVerifyImport: `import { verifyStartCommand } from "@/commands/./verify/cli";

export const handlerRef = verifyStartCommand;
`,
    dotDotSegmentVerifyImport: `import { verifyStartCommand } from "@/commands/spec/../verify/cli";

export const handlerRef = verifyStartCommand;
`,
    typeOnlyVerifyImport: `import type { VerifyCliDeps } from "@/commands/verify/cli";

export type Ref = VerifyCliDeps;
`,
    reExportNamedVerify: `export { verifyStartCommand } from "@/commands/verify/cli";
`,
    reExportAllVerificationExec: `export * from "@/commands/verification-exec";
`,
    dynamicVerifyImport: `export async function loadHandler(): Promise<unknown> {
  return import("@/commands/verify/cli");
}
`,
    dynamicRelativeVerifyImport: `export async function loadHandler(): Promise<unknown> {
  return import("../verify/cli");
}
`,
    tsImportTypeVerify: `export type Ref = import("@/commands/verify/cli").VerifyCliDeps;
`,
    tsImportTypeRelativeVerify: `export type Ref = import("../verify/cli").VerifyCliDeps;
`,
    bothVerifyAndExecImports: `import { executeRunCommand } from "@/commands/verification-exec";
import { verifyStartCommand } from "@/commands/verify/cli";

export const handlerRefs = { verifyStartCommand, executeRunCommand };
`,
    relativeSiblingVerifyImport: `import { verifyStartCommand } from "../verify/cli";

export const handlerRef = verifyStartCommand;
`,
    relativeDotSiblingVerifyImport: `import { verifyStartCommand } from "./../verify/cli";

export const handlerRef = verifyStartCommand;
`,
    relativeDirectVerifyImport: `import { verifyStartCommand } from "./verify/cli";

export const handlerRef = verifyStartCommand;
`,
    relativeDirectVerificationExecImport: `import { executeRunCommand } from "./verification-exec";

export const handlerRef = executeRunCommand;
`,
    relativeSiblingVerificationExecImport: `import { executeRunCommand } from "../verification-exec";

export const handlerRef = executeRunCommand;
`,
    cliRegistryRelativeDescriptorImport: `import { verifyDomain } from "./verify";

export const registeredDomain = verifyDomain;
`,
    specTreeInternalAliasImport: `import { SPEC_TREE_CONFIG } from "@/lib/spec-tree/config";

export const specTreeKinds = SPEC_TREE_CONFIG.KINDS;
`,
    specTreeRelativeDirectImport: `import { SPEC_TREE_CONFIG } from "./spec-tree/config";

export const specTreeKinds = SPEC_TREE_CONFIG.KINDS;
`,
    specTreeRelativeSiblingImport: `import { SPEC_TREE_CONFIG } from "../spec-tree/config";

export const specTreeKinds = SPEC_TREE_CONFIG.KINDS;
`,
    bothBoundariesViolated: `import { verifyStartCommand } from "@/commands/verify/cli";
import { SPEC_TREE_CONFIG } from "@/lib/spec-tree/config";

export const refs = { verifyStartCommand, kinds: SPEC_TREE_CONFIG.KINDS };
`,
    publicDomainAndSpecTreeImport: `import { VERIFY_SCOPE_TYPE } from "@/domains/verify/verify";
import { SPEC_TREE_CONFIG } from "@/lib/spec-tree";

export const refs = { scopeType: VERIFY_SCOPE_TYPE.FILE, kinds: SPEC_TREE_CONFIG.KINDS };
`,
    enumSyntaxViolation: `export enum DisallowedEnum {
  Value = "value",
}
`,
  },
} as const;
