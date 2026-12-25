import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { createLocalDeliveryBackend, deliverySurfaceFileName } from "@/lib/result-delivery";
import {
  composeScopeDir,
  defaultStateStoreFileSystem,
  STATE_STORE_TEXT_ENCODING,
  type StateStoreFileSystem,
} from "@/lib/state-store";
import {
  arbitraryDeliveryMarker,
  arbitraryDeliveryScope,
  arbitraryDistinctDeliveryBodies,
  sampleResultDeliveryValue,
} from "@testing/generators/result-delivery";
import { sampleStateStoreTestValue, STATE_STORE_TEST_GENERATOR } from "@testing/generators/state-store/state-store";
import { createInMemoryStateStoreFileSystem } from "@testing/harnesses/state/in-memory-file-system";
import { withTempDir } from "@testing/harnesses/with-temp-dir";

async function surfaceFiles(fs: StateStoreFileSystem, scopeDir: string): Promise<readonly string[]> {
  const entries = await fs.readdir(scopeDir, { withFileTypes: true });
  return entries.filter((entry) => entry.isFile()).map((entry) => entry.name);
}

describe("Scenario L2: local result delivery against the real file system", () => {
  it("holds one surface carrying the second body after two deliveries in memory and on disk", async () => {
    const scope = sampleResultDeliveryValue(arbitraryDeliveryScope());
    const marker = sampleResultDeliveryValue(arbitraryDeliveryMarker());
    const [firstBody, secondBody] = sampleResultDeliveryValue(arbitraryDistinctDeliveryBodies());
    const fileName = deliverySurfaceFileName(marker);

    const memoryDir = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
    const memoryFs = createInMemoryStateStoreFileSystem();
    const memoryBackend = createLocalDeliveryBackend({ surfacesDir: memoryDir, fs: memoryFs });
    const memoryScope = composeScopeDir(memoryDir, scope);
    if (!memoryScope.ok) throw new Error(memoryScope.error);
    await memoryBackend.deliver({ scope, marker, body: firstBody });
    await memoryBackend.deliver({ scope, marker, body: secondBody });

    const memoryFiles = await surfaceFiles(memoryFs, memoryScope.value);
    const memoryBody = await memoryFs.readFile(join(memoryScope.value, fileName), STATE_STORE_TEXT_ENCODING);

    await withTempDir("spx-result-delivery-boundary-", async (realDir) => {
      const realBackend = createLocalDeliveryBackend({ surfacesDir: realDir, fs: defaultStateStoreFileSystem });
      const realScope = composeScopeDir(realDir, scope);
      if (!realScope.ok) throw new Error(realScope.error);
      await realBackend.deliver({ scope, marker, body: firstBody });
      await realBackend.deliver({ scope, marker, body: secondBody });

      const realFiles = await surfaceFiles(defaultStateStoreFileSystem, realScope.value);
      const realBody = await defaultStateStoreFileSystem.readFile(
        join(realScope.value, fileName),
        STATE_STORE_TEXT_ENCODING,
      );

      expect(memoryFiles).toEqual([fileName]);
      expect(realFiles).toEqual(memoryFiles);
      expect(memoryBody).toBe(secondBody);
      expect(realBody).toBe(memoryBody);
    });
  });
});
