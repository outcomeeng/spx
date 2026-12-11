/**
 * The whole spec and test files the node-status harnesses write into a product, as inert text.
 *
 * @module testing/fixtures/node-status/payloads
 */

/** A spec that links no verification. */
export const CLASSIFICATION_SPEC = `# Fixture

PROVIDES fixture infrastructure
SO THAT node-status tests
CAN classify nodes
`;

/** A test file that holds one passing case. */
export const CLASSIFICATION_TEST = `import { expect, it } from "vitest";

it("holds", () => {
  expect(true).toBe(true);
});
`;

/** No malleability front matter, two linked tests, and two audit rules. */
export const LINKED_SPEC = `# Fixture

PROVIDES fixture infrastructure
SO THAT node-status tests
CAN pin results to read paths

## Assertions

### Scenarios

- Given a first input, when it is processed, then the first output is produced ([test](tests/first.scenario.l1.test.ts))
- Given a second input, when it is processed, then the second output is produced ([test](tests/second.scenario.l1.test.ts))

### Compliance

- ALWAYS: the first rule holds ([audit:rule-one])
- NEVER: the second rule is broken ([audit:rule-two])
`;

/** The linked spec, declaring the `spec` malleability. */
export const SPEC_MALLEABLE_SPEC = `---
malleability: spec
---
# Fixture

PROVIDES fixture infrastructure
SO THAT node-status tests
CAN pin results to read paths

## Assertions

### Scenarios

- Given a first input, when it is processed, then the first output is produced ([test](tests/first.scenario.l1.test.ts))
- Given a second input, when it is processed, then the second output is produced ([test](tests/second.scenario.l1.test.ts))

### Compliance

- ALWAYS: the first rule holds ([audit:rule-one])
- NEVER: the second rule is broken ([audit:rule-two])
`;

/** The linked spec, declaring the `verification` malleability. */
export const VERIFICATION_MALLEABLE_SPEC = `---
malleability: verification
---
# Fixture

PROVIDES fixture infrastructure
SO THAT node-status tests
CAN pin results to read paths

## Assertions

### Scenarios

- Given a first input, when it is processed, then the first output is produced ([test](tests/first.scenario.l1.test.ts))
- Given a second input, when it is processed, then the second output is produced ([test](tests/second.scenario.l1.test.ts))

### Compliance

- ALWAYS: the first rule holds ([audit:rule-one])
- NEVER: the second rule is broken ([audit:rule-two])
`;

/** The linked spec with a linked eval. */
export const EVAL_LINKED_SPEC = `# Fixture

PROVIDES fixture infrastructure
SO THAT node-status tests
CAN pin results to read paths

## Assertions

### Scenarios

- Given a first input, when it is processed, then the first output is produced ([test](tests/first.scenario.l1.test.ts))
- Given a second input, when it is processed, then the second output is produced ([test](tests/second.scenario.l1.test.ts))
- Given a third input, when it is evaluated, then the third output is produced ([eval](evals/tests/third.scenario.l1.test.ts))

### Compliance

- ALWAYS: the first rule holds ([audit:rule-one])
- NEVER: the second rule is broken ([audit:rule-two])
`;

/** One linked test, eval, and probe, and one audit rule. */
export const ALL_EVIDENCE_SPEC = `# Fixture

PROVIDES fixture infrastructure
SO THAT node-status tests
CAN pin results of every verification type to read paths

## Assertions

### Scenarios

- Given a first input, when it is processed, then the first output is produced ([test](tests/first.scenario.l1.test.ts))
- Given a second input, when it is evaluated, then the second output is produced ([eval](evals/tests/second.scenario.l1.test.ts))
- Given a third input, when the running node is observed, then the third output is produced ([probe](probes/tests/third.scenario.l1.test.ts))

### Compliance

- ALWAYS: the first rule holds ([audit:rule-one])
`;

/** One linked test and two 4.0 Audit rows under an `### Audit` heading. */
export const AUDIT_ROWS_SPEC = `# Fixture

PROVIDES fixture infrastructure
SO THAT node-status tests
CAN fold Assertion audit results into a claim

## Assertions

### Scenarios

- Given a first input, when it is processed, then the first output is produced ([test](tests/first.scenario.l1.test.ts))

### Audit: lifecycle

- no-implicit-removal: NEVER: a draft is removed without an explicit deletion.
- real-storage-in-tests: ALWAYS: the tests use real temporary repositories and files.
`;

/** The 4.0 Audit-row spec with its Audit group heading at level 2. */
export const AUDIT_ROWS_LEVEL_TWO_SPEC = `# Fixture

PROVIDES fixture infrastructure
SO THAT node-status tests
CAN fold Assertion audit results into a claim

## Assertions

### Scenarios

- Given a first input, when it is processed, then the first output is produced ([test](tests/first.scenario.l1.test.ts))

## Audit: lifecycle

- no-implicit-removal: NEVER: a draft is removed without an explicit deletion.
- real-storage-in-tests: ALWAYS: the tests use real temporary repositories and files.
`;
