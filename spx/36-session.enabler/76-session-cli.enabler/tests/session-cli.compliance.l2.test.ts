import { readdir } from "node:fs/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { SESSION_STATUSES } from "@/domains/session/types";
import { sessionCliDefinition } from "@/interfaces/cli/session/definition";
import { sampleLiteralTestValue } from "@testing/generators/literal/literal";
import { arbitraryHandoffHeader, sampleSessionId } from "@testing/generators/session/session";
import { sampleWorktreeTestValue, WORKTREE_TEST_GENERATOR } from "@testing/generators/worktree/worktree";
import {
  buildHandoffStdin,
  buildSessionMarkdownBody,
  HANDOFF_ID_TAG_PATTERN,
  SESSION_FORBIDDEN_JSON_RECORD_FIELD,
} from "@testing/harnesses/session/harness";
import { extractSessionFile } from "@testing/harnesses/session/session-store";
import { createSessionHarness, runSessionCli, type SessionHarness } from "@testing/harnesses/session/temp-harness";
import {
  createWorktreeLayoutEnv,
  type DisposableWorktreeLayoutEnv,
} from "@testing/harnesses/worktree-layout/worktree-layout";
import { VITEST_TEST_TIMEOUT } from "@testing/vitest-policy";

const [TODO] = SESSION_STATUSES;
const sessionDomain = sessionCliDefinition.domain.commandName;
const sessionSubcommand = sessionCliDefinition.subcommands;
const sessionOption = sessionCliDefinition.options;

describe("session CLI real boundary", () => {
  let layout: DisposableWorktreeLayoutEnv | undefined;
  let harness: SessionHarness | undefined;
  let mainCheckoutDir = "";

  beforeAll(async () => {
    const worktreeName = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolWorktreeName());
    const createdLayout = await createWorktreeLayoutEnv({ bare: false, worktrees: [{ name: worktreeName }] });
    try {
      const createdHarness = await createSessionHarness();
      layout = createdLayout;
      harness = createdHarness;
      mainCheckoutDir = createdLayout.worktree(worktreeName);
    } catch (error) {
      await createdLayout.cleanup();
      throw error;
    }
  }, VITEST_TEST_TIMEOUT);

  afterAll(async () => {
    if (harness !== undefined) await harness.cleanup();
    if (layout !== undefined) await layout.cleanup();
  });

  function requireHarness(): SessionHarness {
    if (harness === undefined) throw new Error("Shared session harness was not initialized");
    return harness;
  }

  it("permitted: a main-checkout handoff writes the session with no checklist and exits 0", async () => {
    const sharedHarness = requireHarness();
    const result = await runSessionCli(
      [sessionDomain, sessionSubcommand.handoff.commandName, sessionOption.sessionsDir.flag, sharedHarness.sessionsDir],
      buildHandoffStdin(sampleLiteralTestValue(arbitraryHandoffHeader()), buildSessionMarkdownBody("Boundary")),
      mainCheckoutDir,
    );

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toMatch(HANDOFF_ID_TAG_PATTERN);
    expect(extractSessionFile(result.stdout)).not.toHaveLength(0);
    expect(result.stderr.trim()).toHaveLength(0);
    expect(await readdir(sharedHarness.statusDir(TODO))).toHaveLength(1);
  });

  it("ALWAYS: `session list --json` writes parseable JSON keyed by status with flat records, exit 0", async () => {
    const sharedHarness = requireHarness();
    const id = sampleSessionId();
    await sharedHarness.writeSession(TODO, id);

    const result = await runSessionCli([
      sessionDomain,
      sessionSubcommand.list.commandName,
      sessionOption.json.flag,
      sessionOption.sessionsDir.flag,
      sharedHarness.sessionsDir,
    ]);

    expect(result.exitCode).toBe(0);
    const parsed = JSON.parse(result.stdout) as Record<string, Array<Record<string, unknown>>>;
    expect(parsed[TODO].some((record) => record.id === id)).toBe(true);
    for (const record of parsed[TODO]) {
      expect(record).not.toHaveProperty(SESSION_FORBIDDEN_JSON_RECORD_FIELD.PATH);
      expect(record).not.toHaveProperty(SESSION_FORBIDDEN_JSON_RECORD_FIELD.METADATA);
    }
  });
});
