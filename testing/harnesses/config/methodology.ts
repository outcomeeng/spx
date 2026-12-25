import {
  CONFIG_FILE_FORMAT,
  CONFIG_FILE_READ_KIND,
  configFileForFormat,
  type ConfigFileFormat,
  resolveConfigFromReadResult,
  serializeConfigFileSections,
} from "@/config/index";
import {
  METHODOLOGY_CONFIG_FIELDS,
  METHODOLOGY_SECTION,
  type MethodologyConfig,
  methodologyConfigDescriptor,
} from "@/config/methodology";
import { resolveMethodologyConfigFromReadResult } from "@/config/methodology-resolution";
import { productionRegistry } from "@/config/registry";
import type { Config, Result } from "@/config/types";
import { harnessEnvironmentConfigDescriptor } from "@/domains/agent-environment/config";
import {
  generatedHarnessMethodologyConfig,
  generatedHarnessMethodologyWithUnknownFieldsConfig,
  generatedInvalidMethodologyConfigs,
  generatedLineFormMethodologySection,
  generatedLineFormMigratingMethodologySection,
  generatedMethodologyLocationSection,
  generatedMethodologySection,
  generatedMethodologyVersionFormSections,
  generatedMigratingMethodologySection,
  generatedNonExactMethodologySection,
  generatedNonExactMigrationSourceSection,
  generatedSimilarHarnessMethodologyFieldConfig,
} from "@testing/generators/config/descriptors";
import { type InMemoryConfigEnv, withInMemoryConfig } from "@testing/harnesses/config/in-memory-config";

async function resolveMethodologyInMemory({ readConfigFile }: InMemoryConfigEnv): Promise<Result<MethodologyConfig>> {
  const detected = await readConfigFile();
  if (!detected.ok) return detected;
  return resolveMethodologyConfigFromReadResult(detected.value);
}

export interface MethodologyResolutionObservation {
  readonly methodology: Record<string, unknown>;
  readonly result: Result<Config>;
}

export interface MethodologyFormatObservation {
  readonly format: ConfigFileFormat;
  readonly parsed: Result<Config> | undefined;
  readonly serialized: Result<string>;
}

export interface MethodologyFormatsObservation {
  readonly expected: Result<MethodologyConfig>;
  readonly formats: readonly MethodologyFormatObservation[];
  readonly methodology: Record<string, unknown>;
}

export interface InvalidMethodologyObservation {
  readonly field: string;
  readonly result: Result<Config>;
}

export interface MethodologyVersionObservation {
  readonly declared: string | undefined;
  readonly result: Result<MethodologyConfig>;
}

export interface MethodologyVersionFormObservation {
  readonly form: string;
  readonly declared: string;
  readonly result: Result<MethodologyConfig>;
}

export interface LineFormMigrationObservation {
  /** The declared target version and the declared `MAJOR.MINOR` migration source. */
  readonly declared: { readonly version: string; readonly migratingFrom: string };
  /** The migration source's line from the generator's construction. */
  readonly migratingFromLine: string;
  readonly result: Result<MethodologyConfig>;
}

export interface MethodologyVersionFormsObservation {
  /** The `MAJOR.MINOR` line every declared form spells, from the generator's construction. */
  readonly line: string;
  readonly forms: readonly MethodologyVersionFormObservation[];
}

export async function observeMethodologyDefaultsResolveFromProductionRegistry(): Promise<Result<Config>> {
  return withInMemoryConfig({}, ({ resolveConfig }) => resolveConfig(productionRegistry));
}

export async function observeExplicitMethodologyConfigResolves(): Promise<MethodologyResolutionObservation> {
  const methodology = generatedMethodologySection();
  const result = await withInMemoryConfig(
    { [METHODOLOGY_SECTION]: methodology },
    ({ resolveConfig }) => resolveConfig([methodologyConfigDescriptor]),
  );
  return { methodology, result };
}

export function observeMethodologyConfigFormatsResolveEquivalently(): MethodologyFormatsObservation {
  const methodology = generatedMethodologySection();
  const config = { [METHODOLOGY_SECTION]: methodology };
  const expected = methodologyConfigDescriptor.validate(methodology);
  const formats = Object.values(CONFIG_FILE_FORMAT).map((format): MethodologyFormatObservation => {
    const serialized = serializeConfigFileSections(format, config);
    if (!serialized.ok) return { format, parsed: undefined, serialized };
    const parsed = resolveConfigFromReadResult({
      kind: CONFIG_FILE_READ_KIND.OK,
      file: configFileForFormat("", format, serialized.value),
    }, [methodologyConfigDescriptor]);
    return { format, parsed, serialized };
  });
  return { expected, formats, methodology };
}

export async function observeMalformedMethodologyConfigRejections(): Promise<readonly InvalidMethodologyObservation[]> {
  const observations: InvalidMethodologyObservation[] = [];
  for (const scenario of generatedInvalidMethodologyConfigs()) {
    const result = await withInMemoryConfig(
      scenario.config,
      ({ resolveConfig }) => resolveConfig([methodologyConfigDescriptor]),
    );
    observations.push({ field: scenario.field, result });
  }
  return observations;
}

export async function observeHarnessEnvironmentMethodologyRejection(): Promise<Result<Config>> {
  return withInMemoryConfig(
    generatedHarnessMethodologyConfig(),
    ({ resolveConfig }) => resolveConfig([harnessEnvironmentConfigDescriptor]),
  );
}

export async function observeMethodologyResolverHarnessUnknownFieldRejection(): Promise<Result<MethodologyConfig>> {
  return withInMemoryConfig(
    generatedHarnessMethodologyWithUnknownFieldsConfig(),
    resolveMethodologyInMemory,
  );
}

export async function observeUndeclaredMethodologyVersionResolution(): Promise<MethodologyVersionObservation> {
  const result = await withInMemoryConfig({}, resolveMethodologyInMemory);
  return { declared: undefined, result };
}

export async function observeDeclaredMethodologyVersionResolution(): Promise<MethodologyVersionObservation> {
  const methodology = generatedMethodologySection();
  const result = await withInMemoryConfig(
    { [METHODOLOGY_SECTION]: methodology },
    resolveMethodologyInMemory,
  );
  return { declared: methodology[METHODOLOGY_CONFIG_FIELDS.VERSION] as string, result };
}

/** Resolves a section declaring its version in the `MAJOR.MINOR` form. */
export async function observeLineFormMethodologyVersionResolution(): Promise<MethodologyVersionObservation> {
  const methodology = generatedLineFormMethodologySection();
  const result = await withInMemoryConfig(
    { [METHODOLOGY_SECTION]: methodology },
    resolveMethodologyInMemory,
  );
  return { declared: methodology[METHODOLOGY_CONFIG_FIELDS.VERSION] as string, result };
}

/** Resolves a migrating section whose migration source is declared in the `MAJOR.MINOR` form. */
export async function observeLineFormMigrationSourceResolution(): Promise<LineFormMigrationObservation> {
  const { section, forms } = generatedLineFormMigratingMethodologySection();
  const result = await withInMemoryConfig(
    { [METHODOLOGY_SECTION]: section },
    resolveMethodologyInMemory,
  );
  return {
    declared: {
      version: section[METHODOLOGY_CONFIG_FIELDS.VERSION] as string,
      migratingFrom: section[METHODOLOGY_CONFIG_FIELDS.MIGRATING_FROM] as string,
    },
    migratingFromLine: forms.line,
    result,
  };
}

/** Resolves one line declared in each accepted version form, one section per form. */
export async function observeMethodologyVersionFormsResolution(): Promise<MethodologyVersionFormsObservation> {
  const { forms, sections } = generatedMethodologyVersionFormSections();
  const observations: MethodologyVersionFormObservation[] = [];
  for (const [form, methodology] of Object.entries(sections)) {
    const result = await withInMemoryConfig(
      { [METHODOLOGY_SECTION]: methodology },
      resolveMethodologyInMemory,
    );
    observations.push({ form, declared: methodology[METHODOLOGY_CONFIG_FIELDS.VERSION] as string, result });
  }
  return { line: forms.line, forms: observations };
}

export async function observeMethodologyResolverSimilarHarnessField(): Promise<Result<MethodologyConfig>> {
  return withInMemoryConfig(
    generatedSimilarHarnessMethodologyFieldConfig(),
    resolveMethodologyInMemory,
  );
}

/** Resolves a section declaring both the target version and the version the product migrates from. */
export async function observeMigratingMethodologyResolution(): Promise<MethodologyResolutionObservation> {
  const methodology = generatedMigratingMethodologySection();
  const result = await withInMemoryConfig(
    { [METHODOLOGY_SECTION]: methodology },
    ({ resolveConfig }) => resolveConfig([methodologyConfigDescriptor]),
  );
  return { methodology, result };
}

/** Resolves a section whose version is malformed text, not an exact version in either accepted form. */
export async function observeNonExactMethodologyVersionResolution(): Promise<MethodologyResolutionObservation> {
  const methodology = generatedNonExactMethodologySection();
  const result = await withInMemoryConfig(
    { [METHODOLOGY_SECTION]: methodology },
    ({ resolveConfig }) => resolveConfig([methodologyConfigDescriptor]),
  );
  return { methodology, result };
}

/** Resolves a section whose migration source is malformed text, not an exact version in either accepted form. */
export async function observeNonExactMigrationSourceResolution(): Promise<MethodologyResolutionObservation> {
  const methodology = generatedNonExactMigrationSourceSection();
  const result = await withInMemoryConfig(
    { [METHODOLOGY_SECTION]: methodology },
    ({ resolveConfig }) => resolveConfig([methodologyConfigDescriptor]),
  );
  return { methodology, result };
}

/** Resolves a section carrying a location field beside an otherwise valid declaration. */
export async function observeMethodologyLocationFieldResolution(): Promise<MethodologyResolutionObservation> {
  const methodology = generatedMethodologyLocationSection();
  const result = await withInMemoryConfig(
    { [METHODOLOGY_SECTION]: methodology },
    ({ resolveConfig }) => resolveConfig([methodologyConfigDescriptor]),
  );
  return { methodology, result };
}
