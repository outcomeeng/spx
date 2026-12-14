# Frontmatter Key Enforcement

GOVERNS compile- and lint-time enforcement of session frontmatter keys through a custom ESLint rule tied to the `SESSION_FRONT_MATTER` runtime registry
SO THAT session readers, writers, and tests
CAN RELY ON AST-level validation catching raw frontmatter key string literals before they drift from [spx/36-session.domain/11-session-frontmatter.pdr.md](11-session-frontmatter.pdr.md)

## Audit: lint enforcement boundaries

- reference-session-front-matter-registry: ALWAYS: reference `SESSION_FRONT_MATTER` for every session frontmatter key read or written outside the registry definition module.
- eslint-rule-fixture-coverage: ALWAYS: cover the custom ESLint rule with fixtures exercising both a violating call site and the exempted registry definition module.
- no-raw-frontmatter-key-literals: NEVER: spell a session frontmatter key as a raw string literal outside the registry definition module.
- no-grep-text-scanning: NEVER: rely on grep or raw text scanning for frontmatter-key compliance in place of the AST-based ESLint rule.
- no-agent-named: NEVER: this decision record names a concrete coding-agent harness, agent id, CLI binary, or host multiplexer.
