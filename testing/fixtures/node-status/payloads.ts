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

/** Two 4.0 Audit rows and no other Assertion. */
export const AUDIT_ONLY_SPEC = `# Fixture

PROVIDES fixture infrastructure
SO THAT node-status tests
CAN derive the State of a node whose only Assertions are Audit rows

## Assertions

### Audit: lifecycle

- no-implicit-removal: NEVER: a draft is removed without an explicit deletion.
- real-storage-in-tests: ALWAYS: the tests use real temporary repositories and files.
`;

/** The Audit-only spec, declaring the `verification` malleability. */
export const AUDIT_ONLY_VERIFICATION_MALLEABLE_SPEC = `---
malleability: verification
---
# Fixture

PROVIDES fixture infrastructure
SO THAT node-status tests
CAN derive the State of a node whose only Assertions are Audit rows

## Assertions

### Audit: lifecycle

- no-implicit-removal: NEVER: a draft is removed without an explicit deletion.
- real-storage-in-tests: ALWAYS: the tests use real temporary repositories and files.
`;

/** The Audit-only spec's two Audit rows beside one plain Test Scenario row that links no test. */
export const PLAIN_TEST_AND_AUDIT_SPEC = `# Fixture

PROVIDES fixture infrastructure
SO THAT node-status tests
CAN derive the State of a node whose Test Assertion links no test file beside its Audit rows

## Assertions

### Test.Scenario: capture

- basic-capture:
  - Given an empty list
  - When a person submits "dentist"
  - Then the list holds exactly one task, titled "dentist"

### Audit: lifecycle

- no-implicit-removal: NEVER: a draft is removed without an explicit deletion.
- real-storage-in-tests: ALWAYS: the tests use real temporary repositories and files.
`;

/** The plain-Test-and-Audit spec, declaring the `verification` malleability. */
export const PLAIN_TEST_AND_AUDIT_VERIFICATION_MALLEABLE_SPEC = `---
malleability: verification
---
# Fixture

PROVIDES fixture infrastructure
SO THAT node-status tests
CAN derive the State of a node whose Test Assertion links no test file beside its Audit rows

## Assertions

### Test.Scenario: capture

- basic-capture:
  - Given an empty list
  - When a person submits "dentist"
  - Then the list holds exactly one task, titled "dentist"

### Audit: lifecycle

- no-implicit-removal: NEVER: a draft is removed without an explicit deletion.
- real-storage-in-tests: ALWAYS: the tests use real temporary repositories and files.
`;

/** The Audit-only spec's two Audit rows beside one assertion line whose audit tag names no rule slug. */
export const AUDIT_ROWS_AND_PLAIN_AUDIT_TAG_SPEC = `# Fixture

PROVIDES fixture infrastructure
SO THAT node-status tests
CAN derive the State of a node whose Audit rows stand beside an audit tag without a rule slug

## Assertions

### Audit: lifecycle

- no-implicit-removal: NEVER: a draft is removed without an explicit deletion.
- real-storage-in-tests: ALWAYS: the tests use real temporary repositories and files.

### Compliance

- ALWAYS: the drafts keep the order they were created in ([audit])
`;

/** The Audit-only spec's two Audit rows beside one assertion line that carries no evidence tag. */
export const AUDIT_ROWS_AND_UNTAGGED_ASSERTION_SPEC = `# Fixture

PROVIDES fixture infrastructure
SO THAT node-status tests
CAN derive the State of a node whose Audit rows stand beside an assertion line without a tag

## Assertions

### Audit: lifecycle

- no-implicit-removal: NEVER: a draft is removed without an explicit deletion.
- real-storage-in-tests: ALWAYS: the tests use real temporary repositories and files.

### Compliance

- ALWAYS: the drafts keep the order they were created in
`;

/** The Audit-only spec's two Audit rows beside one row of a second Audit group that opens with no slug. */
export const AUDIT_ROWS_AND_UNSLUGGED_AUDIT_ROW_SPEC = `# Fixture

PROVIDES fixture infrastructure
SO THAT node-status tests
CAN derive the State of a node whose Audit rows stand beside an Audit row without a slug

## Assertions

### Audit: lifecycle

- no-implicit-removal: NEVER: a draft is removed without an explicit deletion.
- real-storage-in-tests: ALWAYS: the tests use real temporary repositories and files.

## Audit: order

- ALWAYS: the drafts keep the order they were created in.
`;
