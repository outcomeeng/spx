/**
 * Diagnose CLI — Commander registration descriptor for `spx diagnose`. Owns the
 * `--manifest` / `--format` parsing, wires the default check registry over the
 * real probes, and is the sole site of the process exit keyed to the overall
 * verdict.
 */
import { readFile } from "node:fs/promises";

import { type Command, Option } from "commander";

import { diagnoseCommand, type ManifestFileSystem } from "@/commands/diagnose";
import {
  createMethodologyContextProbe,
  createWorktreePoolSnapshotProvider,
  defaultMarketplaceInstallProbe,
  sessionEnvironmentProbeFromSnapshotProvider,
  sessionStoreProbeFromSnapshotProvider,
  worktreePoolProbeFromSnapshotProvider,
} from "@/commands/diagnose/probes";
import { defaultSpxReachabilityProbe } from "@/commands/diagnose/spx-reachability-probe";
import { marketplaceInstallRunner } from "@/domains/diagnose/checks/marketplace-install";
import { methodologyContextRunner } from "@/domains/diagnose/checks/methodology-context";
import { sessionEnvironmentRunner } from "@/domains/diagnose/checks/session-environment";
import { sessionStoreRunner } from "@/domains/diagnose/checks/session-store";
import { spxReachabilityRunner } from "@/domains/diagnose/checks/spx-reachability";
import { worktreePoolRunner } from "@/domains/diagnose/checks/worktree-pool";
import type { CheckRegistry } from "@/domains/diagnose/engine";
import { CHECK_NAME } from "@/domains/diagnose/manifest";
import { DIAGNOSE_FORMAT, type DiagnoseFormat } from "@/domains/diagnose/report";
import type { Domain } from "@/interfaces/cli/domain";
import type { CliInvocation, CliIo } from "@/interfaces/cli/product-context";
import type { FileTree } from "@/lib/file-system/file-tree";
import { resolveColorChoice } from "@/lib/styled-output/styled-output";
import { externalToken, renderTerminalText, terminal } from "@/lib/terminal-text/terminal-text";

/** Source-owned `spx diagnose` command and flag vocabulary, shared with the CLI tests. */
export const DIAGNOSE_CLI = {
  COMMAND: "diagnose",
  MANIFEST_FLAG: "--manifest",
  FORMAT_FLAG: "--format",
  COLOR_FLAG: "--color",
  NO_COLOR_FLAG: "--no-color",
} as const;

const DIAGNOSE_DOMAIN_DESCRIPTION =
  "Run deterministic environment-diagnostics checks, resolving facts from spx.config or a --manifest";

function defaultRegistry(productDir: string, methodologyTreeRoot: string | undefined): CheckRegistry {
  const worktreePoolSnapshot = createWorktreePoolSnapshotProvider();
  return {
    [CHECK_NAME.SPX_REACHABILITY]: spxReachabilityRunner(defaultSpxReachabilityProbe),
    [CHECK_NAME.SESSION_ENVIRONMENT]: sessionEnvironmentRunner(
      sessionEnvironmentProbeFromSnapshotProvider(worktreePoolSnapshot),
    ),
    [CHECK_NAME.WORKTREE_POOL]: worktreePoolRunner(worktreePoolProbeFromSnapshotProvider(worktreePoolSnapshot)),
    [CHECK_NAME.SESSION_STORE]: sessionStoreRunner(sessionStoreProbeFromSnapshotProvider(worktreePoolSnapshot)),
    [CHECK_NAME.MARKETPLACE_INSTALL]: marketplaceInstallRunner(defaultMarketplaceInstallProbe),
    [CHECK_NAME.METHODOLOGY_CONTEXT]: methodologyContextRunner(
      createMethodologyContextProbe({ treeRoot: methodologyTreeRoot, productDir }),
    ),
  };
}

function handleError(error: string, io: CliIo): never {
  // The error embeds user-supplied manifest path and check-name bytes, so it is
  // an external token of this composition, bounded to the display length.
  io.writeStderr(renderTerminalText(terminal`Error: ${externalToken(error)}\n`));
  return io.exit(1);
}

/** Collaborators injectable into the diagnose CLI descriptor; production defaults apply when omitted. */
export interface DiagnoseDomainDependencies {
  readonly registry?: (productDir: string, methodologyTreeRoot: string | undefined) => CheckRegistry;
  readonly fs?: ManifestFileSystem;
  readonly configFiles?: FileTree;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly isStdoutTty?: () => boolean;
}

/**
 * Creates the Commander registration descriptor for the `spx diagnose` command.
 */
export function createDiagnoseDomain(deps: DiagnoseDomainDependencies = {}): Domain {
  return {
    name: DIAGNOSE_CLI.COMMAND,
    description: DIAGNOSE_DOMAIN_DESCRIPTION,
    register: (program: Command, invocation: CliInvocation) => {
      program
        .command(DIAGNOSE_CLI.COMMAND)
        .description(DIAGNOSE_DOMAIN_DESCRIPTION)
        .option(
          `${DIAGNOSE_CLI.MANIFEST_FLAG} <path>`,
          "Path to a declarative diagnose manifest that fully instruments the diagnosis",
        )
        .addOption(
          new Option(`${DIAGNOSE_CLI.FORMAT_FLAG} <format>`, "Output format")
            .choices([DIAGNOSE_FORMAT.TEXT, DIAGNOSE_FORMAT.JSON])
            .default(DIAGNOSE_FORMAT.TEXT),
        )
        .addOption(new Option(`${DIAGNOSE_CLI.COLOR_FLAG}`, "Force colored output"))
        .addOption(new Option(`${DIAGNOSE_CLI.NO_COLOR_FLAG}`, "Disable colored output"))
        .action(async (options: { manifest?: string; format: DiagnoseFormat; color?: boolean }) => {
          const { productDir } = invocation.resolveProductContext();
          const result = await diagnoseCommand({
            manifestPath: options.manifest,
            productDir,
            format: options.format,
            color: resolveColorChoice({
              flag: options.color,
              noColor: (deps.env ?? process.env).NO_COLOR,
              isTty: deps.isStdoutTty ? deps.isStdoutTty() : Boolean(process.stdout.isTTY),
            }),
            registry: (deps.registry ?? defaultRegistry)(productDir, invocation.methodologyTreeRoot),
            fs: deps.fs ?? { readFile: (path) => readFile(path, "utf8") },
            ...(deps.configFiles === undefined ? {} : { configFiles: deps.configFiles }),
          });
          if (!result.ok) {
            handleError(result.error, invocation.io);
          }
          invocation.io.writeStdout(renderTerminalText(terminal`${result.value.output}\n`));
          invocation.io.setExitCode(result.value.exitCode);
        });
    },
  };
}

/**
 * Diagnose CLI — Commander registration descriptor for the `spx diagnose` command.
 */
export const diagnoseDomain: Domain = createDiagnoseDomain();
