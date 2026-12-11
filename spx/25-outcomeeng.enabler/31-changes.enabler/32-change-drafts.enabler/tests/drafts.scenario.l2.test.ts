import { describe, expect, it } from "vitest";

import { arbitraryDraftKind, POSIX_PERMISSION } from "@testing/generators/change-drafts";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { withInMemoryChangeDraftEnv } from "@testing/harnesses/change-drafts";
import { withChangeDraftEnv } from "@testing/harnesses/change-drafts-cli";

describe("change drafts over a real repository", () => {
  it("agrees-with-real-repository: a linked worktree's draft is listed and deleted from the main worktree, as in memory", async () => {
    const kind = sampleGeneratedValue(arbitraryDraftKind());
    for (const withEnv of [withInMemoryChangeDraftEnv, withChangeDraftEnv]) {
      await withEnv(async (env) => {
        const linked = await env.linkedWorktree();
        const draft = await linked.store.create(kind);
        const { mode: fileMode } = await env.inspect(draft.path);
        const { mode: directoryMode } = await env.inspect(env.kindDir(kind));

        expect(fileMode & POSIX_PERMISSION.GROUP_AND_OTHER).toBe(0);
        expect(directoryMode & POSIX_PERMISSION.GROUP_AND_OTHER).toBe(0);
        expect(await env.store.list(kind)).toEqual([draft]);
        expect((await env.store.delete(kind, draft.draftId)).removed).toBe(true);
        expect(await env.listPath(env.kindDir(kind))).toEqual([]);
      });
    }
  });
});
