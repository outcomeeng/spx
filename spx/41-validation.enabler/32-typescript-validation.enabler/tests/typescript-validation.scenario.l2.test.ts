import {
  typescriptValidationComplianceCases,
  typescriptValidationScenarioCases,
} from "@testing/harnesses/validation/typescript-pipeline";
import { registerHarnessTestCases } from "@testing/harnesses/vitest-registration";

registerHarnessTestCases(typescriptValidationScenarioCases);
registerHarnessTestCases(typescriptValidationComplianceCases);
