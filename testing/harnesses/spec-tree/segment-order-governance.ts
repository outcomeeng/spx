import { METHODOLOGY_CONFIG_FIELDS } from "@/config/methodology";
import type { SegmentOrderGovernanceCase } from "@testing/generators/spec-tree/segment-order-governance";
import { methodologyTreeConfig } from "@testing/harnesses/spec/context";
import { type InMemoryContextEnv, withInMemoryContextEnv } from "@testing/harnesses/spec/in-memory-context";

/**
 * Materializes the case's tree under a product declaring the case's methodology line and hands the
 * callback the environment; the callback owns every predicate.
 */
export function withSegmentOrderGovernanceEnv(
  governance: SegmentOrderGovernanceCase,
  callback: (env: InMemoryContextEnv) => Promise<void>,
): Promise<void> {
  return withInMemoryContextEnv(
    methodologyTreeConfig({ [METHODOLOGY_CONFIG_FIELDS.VERSION]: governance.line }),
    async (env) => {
      for (const [path, text] of Object.entries(governance.files)) await env.writeRaw(path, text);
      await callback(env);
    },
  );
}
