/**
 * The methodology foundation the built CLI delivers over one product, for level-2 tests. It returns
 * observations, never verdicts.
 *
 * @module harnesses/spec/packaged-foundation
 */

import { METHODOLOGY_CONFIG_FIELDS } from "@/config/methodology";
import { HOOK_SESSION_START_ENV } from "@/domains/hooks/session-start";
import { SPEC_CONTEXT_COMMAND_PATH, SPEC_DOMAIN_CLI } from "@/interfaces/cli/spec";
import { METHODOLOGY_CODING_AGENT, METHODOLOGY_CODING_AGENTS } from "@/lib/methodology";
import { SPEC_CONTEXT_ENTRY_TYPE } from "@/lib/spec-tree";
import { arbitraryPathSegment } from "@testing/generators/git-name/git-name";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { shippedFoundationCoreBody, shippedMethodologyVersion } from "@testing/harnesses/methodology/shipped-tree";
import { withSpecTreeEnv } from "@testing/harnesses/spec-tree/spec-tree";
import { runSpecCliWithIsolationInEnv } from "@testing/harnesses/spec/built-cli";
import {
  materializeCurrentGrammarTree,
  methodologyTreeConfig,
  parseContextEntries,
} from "@testing/harnesses/spec/context";

/** One run of `spx spec context show --methodology` through the built CLI. */
export interface PackagedFoundationRun {
  readonly exitCode: number | undefined;
  readonly stderr: string;
  readonly networkAttempts: readonly unknown[];
  /** The content of the first entry the run delivered, when that entry is a document. */
  readonly foundation: string | undefined;
}

export interface PackagedFoundation {
  /** The run that names Claude, with no marker in its environment. */
  readonly named: PackagedFoundationRun;
  /** The run with `CODEX_THREAD_ID` in its process environment and no `--coding-agent` flag. */
  readonly codexMarker: PackagedFoundationRun;
  /** The core body each shipped agent's bundle holds, by agent. */
  readonly coreBodies: Readonly<Record<string, string>>;
}

/** Runs both packaged-boundary cases over one temporary product that declares the shipped methodology version. */
export async function observePackagedFoundation(): Promise<PackagedFoundation> {
  const shipped = await shippedMethodologyVersion();
  const coreBodies: Record<string, string> = {};
  for (const agent of METHODOLOGY_CODING_AGENTS) {
    coreBodies[agent] = await shippedFoundationCoreBody(shipped.line, agent);
  }
  let foundation: PackagedFoundation | undefined;
  await withSpecTreeEnv(
    methodologyTreeConfig({ [METHODOLOGY_CONFIG_FIELDS.VERSION]: shipped.text }),
    async (env) => {
      const { target } = await materializeCurrentGrammarTree(env);
      const run = async (
        markers: Readonly<Record<string, string>>,
        codingAgent?: string,
      ): Promise<PackagedFoundationRun> => {
        const { networkAttempts, result } = await runSpecCliWithIsolationInEnv(
          env.productDir,
          markers,
          ...SPEC_CONTEXT_COMMAND_PATH.SHOW,
          target,
          SPEC_DOMAIN_CLI.JSON_OPTION,
          SPEC_DOMAIN_CLI.METHODOLOGY_OPTION,
          ...(codingAgent === undefined ? [] : [SPEC_DOMAIN_CLI.CODING_AGENT_OPTION, codingAgent]),
        );
        const first = result.exitCode === 0 ? parseContextEntries(result.stdout)[0] : undefined;
        return {
          exitCode: result.exitCode,
          stderr: result.stderr,
          networkAttempts,
          foundation: first?.type === SPEC_CONTEXT_ENTRY_TYPE.DOCUMENT ? first.content : undefined,
        };
      };
      const named = await run({}, METHODOLOGY_CODING_AGENT.CLAUDE);
      const codexMarker = await run({
        [HOOK_SESSION_START_ENV.CODEX_THREAD_ID]: sampleGeneratedValue(arbitraryPathSegment()),
      });
      foundation = { named, codexMarker, coreBodies };
    },
  );
  if (foundation === undefined) throw new Error("The packaged executable was not observed");
  return foundation;
}
