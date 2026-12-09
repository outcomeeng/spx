import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";
import { z } from "zod";

import { createJournal, JOURNAL_SEQ_BASE } from "@/lib/agent-run-journal";
import { createAppendableJournalStore } from "@/lib/appendable-journal-store";
import { FILE_TREE_TEXT_ENCODING } from "@/lib/file-system/file-tree";
import { defaultStateStoreFileSystem } from "@/lib/state-store";
import {
  arbitraryJournalSequenceInput,
  journalRunFilePath,
  sampleAgentRunJournalValue,
} from "@testing/generators/agent-run-journal";
import { loadCloudEventsOracle } from "@testing/harnesses/agent-run-journal/cloudevents-oracle";
import { createInMemoryStateStoreFileSystem } from "@testing/harnesses/state/in-memory-file-system";
import { withTempDir } from "@testing/harnesses/with-temp-dir";

const journalEventSchemaPath = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "contracts",
  "journal-event.schema.json",
);

const journalSchemaDocumentSchema = z.object({
  properties: z.record(
    z.string(),
    z.object({ type: z.union([z.string(), z.array(z.string())]).optional(), const: z.unknown().optional() }),
  ),
  required: z.array(z.string()),
});

type JournalSchemaDocument = z.infer<typeof journalSchemaDocumentSchema>;

async function readJournalEventSchema(): Promise<unknown> {
  return JSON.parse(await readFile(journalEventSchemaPath, FILE_TREE_TEXT_ENCODING));
}

/** The JSON types one journal attribute declares: its `type`, or the type of its `const`. */
function journalAttributeTypes(document: JournalSchemaDocument, name: string): readonly string[] {
  const declaration = document.properties[name];
  if (declaration?.type !== undefined) return Array.isArray(declaration.type) ? declaration.type : [declaration.type];
  return declaration?.const === undefined ? [] : [typeof declaration.const];
}

describe("Scenario: agent run journal at the real boundary", () => {
  it("holds the same events in the in-memory file tree and on the real file system, each conforming to the schema", async () => {
    const { inputs, identity } = sampleAgentRunJournalValue(arbitraryJournalSequenceInput());
    const contract = z.fromJSONSchema((await readJournalEventSchema()) as Parameters<typeof z.fromJSONSchema>[0]);

    const inMemory = createJournal(
      createAppendableJournalStore({
        runFilePath: journalRunFilePath(identity.streamid),
        fs: createInMemoryStateStoreFileSystem(),
      }),
      identity,
    );
    for (const input of inputs) await inMemory.append(input);
    await inMemory.seal();
    const inMemoryHistory = await inMemory.read(JOURNAL_SEQ_BASE);

    await withTempDir(identity.streamid, async (tempDir) => {
      const onDisk = createJournal(
        createAppendableJournalStore({
          runFilePath: join(tempDir, journalRunFilePath(identity.streamid)),
          fs: defaultStateStoreFileSystem,
        }),
        identity,
      );
      for (const input of inputs) await onDisk.append(input);
      await onDisk.seal();
      const onDiskHistory = await onDisk.read(JOURNAL_SEQ_BASE);

      expect(onDiskHistory).toEqual(inMemoryHistory);
      for (const event of onDiskHistory) {
        expect(contract.safeParse(event).success).toBe(true);
      }
    });
  });

  it("requires every attribute the captured CloudEvents schema requires, with the same type, and adds only declared optional attributes, data and stream extensions", async () => {
    const journal = journalSchemaDocumentSchema.parse(await readJournalEventSchema());
    const captured = await loadCloudEventsOracle();

    for (const name of captured.requiredAttributeNames) {
      expect(journal.required, name).toContain(name);
      expect(journalAttributeTypes(journal, name), name).toEqual(captured.attributeTypes.get(name));
    }

    for (const name of Object.keys(journal.properties)) {
      if (captured.requiredAttributeNames.has(name)) continue;
      const allowed = captured.attributeTypes.get(name);
      if (allowed === undefined) {
        // a stream extension: a name the captured schema leaves undeclared, following its naming rule
        expect(name).toMatch(captured.attributeNamePattern);
      } else {
        // an optional context attribute the captured schema declares, with a type it allows
        for (const type of journalAttributeTypes(journal, name)) expect(allowed, name).toContain(type);
      }
    }
  });
});
