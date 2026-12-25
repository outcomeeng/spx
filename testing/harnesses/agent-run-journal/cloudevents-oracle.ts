/**
 * The CloudEvents v1.0 oracle for the journal's conformance evidence.
 *
 * The oracle is owned outside the journal module: the official CloudEvents JSON schema captured
 * verbatim from the `cloudevents/spec` release tag, interpreted by zod's JSON-schema reader, plus
 * the specversion value and attribute-naming rule quoted from the same release's specification
 * text. The harness resolves and reads those inert fixtures by path and hands the linked test the
 * oracle; the test owns every predicate over it.
 *
 * @module testing/harnesses/agent-run-journal/cloudevents-oracle
 */

import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";

import { z } from "zod";

const CLOUDEVENTS_FIXTURE_ROOT = resolve(__dirname, "../../fixtures/cloudevents/v1.0.2");
const CAPTURE_MANIFEST_FILE = "capture.json";
const FIXTURE_ENCODING = "utf8";

const captureManifestSchema = z.object({
  schema: z.object({ file: z.string().min(1), sha256: z.string().regex(/^[0-9a-f]{64}$/) }),
  specversion: z.object({ value: z.string().min(1) }),
  attributeNaming: z.object({ pattern: z.string().min(1) }),
});

const DEFINITION_REF_PREFIX = "#/definitions/";

const attributeDeclarationSchema = z.object({
  $ref: z.string().optional(),
  type: z.union([z.string(), z.array(z.string())]).optional(),
});

const jsonSchemaDocumentSchema = z.object({
  properties: z.record(z.string(), attributeDeclarationSchema),
  required: z.array(z.string()).default([]),
  definitions: z.record(z.string(), attributeDeclarationSchema).default({}),
});

type JsonSchemaDocument = z.infer<typeof jsonSchemaDocumentSchema>;
type AttributeDeclaration = z.infer<typeof attributeDeclarationSchema>;

/** The JSON types one declared attribute allows, following its `$ref` into the document's definitions. */
function allowedTypes(document: JsonSchemaDocument, declaration: AttributeDeclaration): readonly string[] {
  const ref = declaration.$ref;
  const type = ref?.startsWith(DEFINITION_REF_PREFIX) === true
    ? new Map(Object.entries(document.definitions)).get(ref.slice(DEFINITION_REF_PREFIX.length))?.type
    : declaration.type;
  return type === undefined ? [] : Array.isArray(type) ? type : [type];
}

export interface CloudEventsOracle {
  /** The captured official CloudEvents event schema, as a validator. */
  readonly eventSchema: z.ZodType;
  /** The context attribute names the captured schema declares; every other event attribute is an extension. */
  readonly contextAttributeNames: ReadonlySet<string>;
  /** The context attribute names the captured schema requires. */
  readonly requiredAttributeNames: ReadonlySet<string>;
  /** For each declared context attribute, the JSON types the captured schema allows it. */
  readonly attributeTypes: ReadonlyMap<string, readonly string[]>;
  /** The specversion value the captured release requires a producer to emit. */
  readonly specversion: string;
  /** The attribute-naming rule the captured release states, as a pattern. */
  readonly attributeNamePattern: RegExp;
}

async function readFixtureJson(file: string): Promise<unknown> {
  return JSON.parse(await readFile(join(CLOUDEVENTS_FIXTURE_ROOT, file), FIXTURE_ENCODING));
}

/** Fixture-integrity check: the captured schema bytes must hash to the digest the manifest records. */
async function readVerifiedSchema(file: string, expectedSha256: string): Promise<unknown> {
  const bytes = await readFile(join(CLOUDEVENTS_FIXTURE_ROOT, file));
  const actualSha256 = createHash("sha256").update(bytes).digest("hex");
  if (actualSha256 !== expectedSha256) {
    throw new Error(
      `CloudEvents fixture ${file} diverges from its capture: sha256 ${actualSha256}, manifest records ${expectedSha256}`,
    );
  }
  return JSON.parse(bytes.toString(FIXTURE_ENCODING));
}

/** Load the captured CloudEvents release as an oracle independent of the journal module. */
export async function loadCloudEventsOracle(): Promise<CloudEventsOracle> {
  const manifest = captureManifestSchema.parse(await readFixtureJson(CAPTURE_MANIFEST_FILE));
  const schemaDocument = await readVerifiedSchema(manifest.schema.file, manifest.schema.sha256);
  const document = jsonSchemaDocumentSchema.parse(schemaDocument);
  const declarations = Object.entries(document.properties);
  return {
    eventSchema: z.fromJSONSchema(schemaDocument as Parameters<typeof z.fromJSONSchema>[0]),
    contextAttributeNames: new Set(declarations.map(([name]) => name)),
    requiredAttributeNames: new Set(document.required),
    attributeTypes: new Map(declarations.map(([name, declaration]) => [name, allowedTypes(document, declaration)])),
    specversion: manifest.specversion.value,
    attributeNamePattern: new RegExp(manifest.attributeNaming.pattern),
  };
}
