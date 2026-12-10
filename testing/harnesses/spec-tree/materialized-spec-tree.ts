/**
 * Level-2 harness that materializes the representative fixture into a real temp product directory
 * once, and records what a test of the materialization reads.
 *
 * @module harnesses/spec-tree/materialized-spec-tree
 */

import { existsSync } from "node:fs";
import { dirname, join } from "node:path";

import type { SpecTreeProjection } from "@/lib/spec-tree";
import { MINIMAL_SPEC_TREE_CONFIG } from "@testing/generators/config/config";
import { arbitraryPathSegment } from "@testing/generators/git-name/git-name";
import { sampleGeneratedValue } from "@testing/generators/sample";
import type { RepresentativeSpecTreeFixture } from "@testing/generators/spec-tree/spec-tree";
import { withSpecTreeEnv } from "@testing/harnesses/spec-tree/spec-tree";

/** What materializing the representative fixture did. */
export interface MaterializedSpecTree {
  readonly fixture: RepresentativeSpecTreeFixture;
  readonly existedDuringCallback: boolean;
  readonly existsAfterCallback: boolean;
  /** The projection of the fixture's in-memory source, and of the directory it was materialized into. */
  readonly memory: SpecTreeProjection;
  readonly filesystem: SpecTreeProjection;
  /** What a write to a path one level above the product directory did. */
  readonly climbingWriteRefused: boolean;
  readonly climbingPathExists: boolean;
}

export async function observeMaterializedSpecTree(): Promise<MaterializedSpecTree> {
  const observations: Omit<MaterializedSpecTree, "existsAfterCallback">[] = [];
  let observedDir = "";
  await withSpecTreeEnv(MINIMAL_SPEC_TREE_CONFIG, async (env) => {
    observedDir = env.productDir;
    await env.materialize();
    const name = `${sampleGeneratedValue(arbitraryPathSegment())}-${env.fixture.root.slug}`;
    const climbingWriteRefused = await env.writeRaw(join("..", name), name).then(() => false, () => true);
    observations.push({
      fixture: env.fixture,
      existedDuringCallback: existsSync(env.productDir),
      memory: await env.projectMemory(),
      filesystem: await env.projectFilesystem(),
      climbingWriteRefused,
      climbingPathExists: existsSync(join(dirname(env.productDir), name)),
    });
  });
  const observation = observations.at(0);
  if (observation === undefined) throw new Error("the spec-tree environment ran no callback");
  return { ...observation, existsAfterCallback: existsSync(observedDir) };
}
