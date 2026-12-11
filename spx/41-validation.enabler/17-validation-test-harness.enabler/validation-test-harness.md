# Validation Test Harness

PROVIDES validation-specific in-memory and real-product environments, command and pipeline execution, controlled tool boundaries, case registration, cleanup, and diagnostics driven by coherent validation scenarios
SO THAT validation CLI, language validation, markdown validation, formatting, configuration, discovery, and scope evidence
CAN exercise production behavior without repeating product setup, dependency bags, execution policy, or assertion configuration

## Assertions

### Compliance

- ALWAYS: the harness consumes domains from `spx/41-validation.enabler/13-validation-test-generators.enabler` and owns reusable validation setup, controlled dependencies, cleanup, execution policy, and failure diagnostics ([audit])
- NEVER: executed validation assertion files construct tool identities, product layouts, dependency bags, runner settings, reusable values, or cleanup policy; they register harness cases and assert the governed outcome ([audit])
- NEVER: harness modules redeclare production-owned validation vocabulary or independently derive values owned by the validation test generator ([audit])

### Audit: validation environments

- validation-environments: ALWAYS: level-1 validation scenarios materialize in memory and level-2 validation scenarios in isolated real product directories, and cleanup removes temporary products and generated artifacts on success and failure while preserving the original result and diagnostics
- success-paths: ALWAYS: a validation success path over the file system or an available tool runs in memory, and the one case that shows the real system agrees runs against it; every other controlled dependency is limited to the testing methodology's named exception cases
