import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { createLocalDeliveryBackend, deliverySurfaceFileName } from "@/lib/result-delivery";
import { composeScopeDir, STATE_STORE_TEXT_ENCODING, type StateStoreFileSystem } from "@/lib/state-store";
import {
  arbitraryDeliveryBody,
  arbitraryDeliveryMarker,
  arbitraryDeliveryScope,
  arbitraryDistinctDeliveryBodies,
  arbitraryDistinctDeliveryMarkers,
  sampleResultDeliveryValue,
} from "@testing/generators/result-delivery";
import { sampleStateStoreTestValue, STATE_STORE_TEST_GENERATOR } from "@testing/generators/state-store/state-store";
import { createInMemoryStateStoreFileSystem } from "@testing/harnesses/state/in-memory-file-system";

async function surfaceFiles(fs: StateStoreFileSystem, scopeDir: string): Promise<readonly string[]> {
  const entries = await fs.readdir(scopeDir, { withFileTypes: true });
  return entries.filter((entry) => entry.isFile()).map((entry) => entry.name);
}

describe("the local backend upserts one marker-addressed surface", () => {
  it("creates the surface on first delivery and updates it in place on re-delivery", async () => {
    const scope = sampleResultDeliveryValue(arbitraryDeliveryScope());
    const marker = sampleResultDeliveryValue(arbitraryDeliveryMarker());
    const [firstBody, secondBody] = sampleResultDeliveryValue(arbitraryDistinctDeliveryBodies());
    const surfacesDir = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
    const fs = createInMemoryStateStoreFileSystem();

    const backend = createLocalDeliveryBackend({ surfacesDir, fs });
    const scopeDir = composeScopeDir(surfacesDir, scope);
    if (!scopeDir.ok) throw new Error(scopeDir.error);
    const surfacePath = join(scopeDir.value, deliverySurfaceFileName(marker));

    const first = await backend.deliver({ scope, marker, body: firstBody });
    expect(first.ok).toBe(true);
    expect(await surfaceFiles(fs, scopeDir.value)).toHaveLength(1);
    expect(await fs.readFile(surfacePath, STATE_STORE_TEXT_ENCODING)).toBe(firstBody);

    const second = await backend.deliver({ scope, marker, body: secondBody });
    expect(second.ok).toBe(true);
    expect(await surfaceFiles(fs, scopeDir.value)).toHaveLength(1);
    expect(await fs.readFile(surfacePath, STATE_STORE_TEXT_ENCODING)).toBe(secondBody);
  });

  it("addresses a distinct surface for each marker under one scope", async () => {
    const scope = sampleResultDeliveryValue(arbitraryDeliveryScope());
    const [firstMarker, secondMarker] = sampleResultDeliveryValue(arbitraryDistinctDeliveryMarkers());
    const body = sampleResultDeliveryValue(arbitraryDeliveryBody());
    const surfacesDir = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
    const fs = createInMemoryStateStoreFileSystem();

    const backend = createLocalDeliveryBackend({ surfacesDir, fs });
    const scopeDir = composeScopeDir(surfacesDir, scope);
    if (!scopeDir.ok) throw new Error(scopeDir.error);

    await backend.deliver({ scope, marker: firstMarker, body });
    await backend.deliver({ scope, marker: secondMarker, body });

    expect(await surfaceFiles(fs, scopeDir.value)).toHaveLength(2);
  });
});
