import { validationCliComplianceCases, validationCliScenarioCases } from "@testing/harnesses/validation/cli-scenarios";
import {
  validationPipelineJsonComplianceCases,
  validationPipelineSkipComplianceCases,
  validationPipelineSkipScenarioCases,
} from "@testing/harnesses/validation/pipeline";
import { registerHarnessTestCases } from "@testing/harnesses/vitest-registration";

registerHarnessTestCases([
  ...validationCliScenarioCases,
  ...validationCliComplianceCases,
  ...validationPipelineJsonComplianceCases,
  ...validationPipelineSkipComplianceCases,
  ...validationPipelineSkipScenarioCases,
]);
