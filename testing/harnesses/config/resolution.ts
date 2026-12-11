import { join } from "node:path";

import {
  CONFIG_FILE_DEFINITIONS,
  CONFIG_FILE_FORMAT_ORDER,
  CONFIG_FILE_READ_KIND,
  type ConfigFileFormat,
  parseConfigFileSections,
  type readProductConfigFile,
  type resolveConfig,
  serializeConfigFileSections,
} from "@/config/index";
import type { Config } from "@/config/types";
import {
  CONFIG_TEST_FIELDS,
  CONFIG_TEST_GENERATOR,
  sampleConfigTestValue,
} from "@testing/generators/config/descriptors";
import { readConfigFileInTree, resolveConfigInTree, writeConfigFile } from "@testing/harnesses/config/in-memory-config";
import { createInMemoryFileTree } from "@testing/harnesses/test-environment/in-memory-file-tree";

function serializeConfig(format: ConfigFileFormat, config: Config): string {
  const serialized = serializeConfigFileSections(format, config);
  if (!serialized.ok) {
    throw new Error(serialized.error);
  }
  return serialized.value;
}

function writeConfigPath(directory: string, format: ConfigFileFormat): string {
  return join(directory, CONFIG_FILE_DEFINITIONS[format].filename);
}

export type ResolutionScopeObservation = {
  readonly section: string;
  readonly expectedSection: unknown;
  readonly result: Awaited<ReturnType<typeof resolveConfig>>;
};

export type ConfigFormatObservation = {
  readonly expectedConfig: Config;
  readonly format: ConfigFileFormat;
  readonly parsed: ReturnType<typeof parseConfigFileSections> | null;
  readonly read: Awaited<ReturnType<typeof readProductConfigFile>>;
  readonly reparsed: ReturnType<typeof parseConfigFileSections> | null;
  readonly serialized: ReturnType<typeof serializeConfigFileSections> | null;
};

type ObservationConsumer<T> = (observation: T) => void | Promise<void>;

export async function forEachResolutionScopeObservation(
  consume: ObservationConsumer<ResolutionScopeObservation>,
): Promise<void> {
  const scenario = sampleConfigTestValue(CONFIG_TEST_GENERATOR.resolutionScopeScenario());
  const { section, defaults } = scenario.descriptor;
  const tokenSection = (token: string): Config => ({ [section]: { [CONFIG_TEST_FIELDS.TOKEN]: token } });

  for (const format of CONFIG_FILE_FORMAT_ORDER) {
    {
      const tree = createInMemoryFileTree();
      const parentDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
      const targetDir = join(parentDir, scenario.productDirectory);
      await writeConfigFile(tree, parentDir, tokenSection(scenario.parentToken));
      await tree.writeText(
        join(targetDir, scenario.unrecognizedName),
        serializeConfig(format, tokenSection(scenario.nestedToken)),
      );
      await tree.writeText(
        writeConfigPath(join(targetDir, scenario.nestedDirectory), format),
        serializeConfig(format, tokenSection(scenario.nestedToken)),
      );

      const result = await resolveConfigInTree(tree)(targetDir, [scenario.descriptor.descriptor]);
      await consume({ section, expectedSection: defaults, result });
    }

    {
      const tree = createInMemoryFileTree();
      const parentDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
      const targetDir = join(parentDir, scenario.productDirectory);
      await writeConfigFile(tree, parentDir, tokenSection(scenario.parentToken));
      await writeConfigFile(tree, targetDir, tokenSection(scenario.rootToken), format);
      await tree.writeText(
        join(targetDir, scenario.unrecognizedName),
        serializeConfig(format, tokenSection(scenario.nestedToken)),
      );
      await tree.writeText(
        writeConfigPath(join(targetDir, scenario.nestedDirectory), format),
        serializeConfig(format, tokenSection(scenario.nestedToken)),
      );

      const result = await resolveConfigInTree(tree)(targetDir, [scenario.descriptor.descriptor]);
      await consume({ section, expectedSection: tokenSection(scenario.rootToken)[section], result });
    }
  }
}

export async function forEachConfigFormatObservation(
  consume: ObservationConsumer<ConfigFormatObservation>,
): Promise<void> {
  const scenario = sampleConfigTestValue(CONFIG_TEST_GENERATOR.configFormatScenario());

  for (const format of CONFIG_FILE_FORMAT_ORDER) {
    const tree = createInMemoryFileTree();
    const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
    await writeConfigFile(tree, productDir, scenario.config, format);

    const read = await readConfigFileInTree(tree)(productDir);
    const parsed = read.ok && read.value.kind === CONFIG_FILE_READ_KIND.OK
      ? parseConfigFileSections(read.value.file)
      : null;
    const serialized = parsed?.ok === true && read.ok && read.value.kind === CONFIG_FILE_READ_KIND.OK
      ? serializeConfigFileSections(read.value.file.format, parsed.value)
      : null;
    const reparsed = serialized?.ok === true && read.ok && read.value.kind === CONFIG_FILE_READ_KIND.OK
      ? parseConfigFileSections({ ...read.value.file, raw: serialized.value })
      : null;
    await consume({ expectedConfig: scenario.config, format, parsed, read, reparsed, serialized });
  }
}
