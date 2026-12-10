import { describe, expect, it } from "vitest";

import { arbitraryRichContextTargetRequest } from "@testing/generators/spec-tree/rich-context";
import {
  assertProperty,
  PROPERTY_CLASSIFICATION,
  propertyTestEnvelopeTimeoutMs,
} from "@testing/harnesses/property/property";
import {
  contextListJson,
  contextListText,
  contextShowEntries,
  contextShowJson,
  contextShowText,
  entryPaths,
} from "@testing/harnesses/spec/context";
import { withInMemoryRichContextEnv } from "@testing/harnesses/spec/in-memory-context";

describe("spec context target-order permutation stability", () => {
  it(
    "produces byte-identical list and show output for every reordering of every requested operand set, with each shared entry once",
    async () => {
      await withInMemoryRichContextEnv(async (env, paths) => {
        await assertProperty(
          // Any multiset of accepted operands — aliases of one identity,
          // repeated operands, and any mix of product-root, ancestor, target,
          // and sibling targets — beside a reordering of the same operands.
          arbitraryRichContextTargetRequest(paths),
          async ({ operands, reordered }) => {
            const requested = { ...env.collaborators, targets: operands, cwd: env.productDir };
            const permuted = { ...env.collaborators, targets: reordered, cwd: env.productDir };
            expect(await contextShowText(permuted)).toBe(await contextShowText(requested));
            expect(await contextShowJson(permuted)).toBe(await contextShowJson(requested));
            expect(await contextListJson(permuted)).toBe(await contextListJson(requested));
            expect(await contextListText(permuted)).toBe(await contextListText(requested));
            const shown = entryPaths(await contextShowEntries(requested));
            expect(new Set(shown).size).toBe(shown.length);
          },
          PROPERTY_CLASSIFICATION.SMALL_L1,
        );
      });
    },
    propertyTestEnvelopeTimeoutMs(PROPERTY_CLASSIFICATION.SMALL_L1),
  );
});
