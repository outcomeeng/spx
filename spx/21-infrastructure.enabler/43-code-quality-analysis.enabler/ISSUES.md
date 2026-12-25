# Issues

## `import/no-duplicates` resolves by specifier string, not module path

`eslint.config.ts` registers `eslint-plugin-import` without an `import/resolver`
setting, so the error-tier `import/no-duplicates` rule detects duplicate imports
by comparing module-specifier strings rather than resolving specifiers to a
shared module path. A TypeScript-aware resolver is not configured: the resolver
dependency is not installed, and the codebase imports through `@/` aliases
consistently, so the realistic duplicate pattern is identical specifier strings,
which string comparison already catches.

Revisit only if alias-vs-relative duplicate detection becomes necessary — two
different specifiers that resolve to the same module. That would require
installing and configuring a TypeScript-aware `import/resolver` and confirming it
does not regress the lint run; the previously present resolver block was removed
because its dependency was absent and it broke the run.

## The SonarCloud exclusions ADR's two Testing rules derive no Assertion

**Evidence:** `21-sonarcloud-project-exclusions.adr.md` states two Testing
compliance rules: `.sonarcloud.properties` never carries SonarQube Cloud
fixture-exclusion or issue-exclusion configuration, and Lefthook never declares a
pre-commit or pre-push command for SonarQube fixture-exclusion synchronization or
analysis. `code-quality-analysis.md` derives no Assertion from either rule.
`tests/sonarcloud-project-exclusions.compliance.l1.test.ts` checks both rules, and
no Assertion of the spec links it.

**Impact:** A reader of the spec finds no Assertion for either rule, so the Node's
test Evidence includes a test that settles no Assertion of its spec, and the
status claim keys no result to the two rules.

**Settlement condition:** `code-quality-analysis.md` derives a Compliance
Assertion from each of the two rules, and each Assertion links
`tests/sonarcloud-project-exclusions.compliance.l1.test.ts`.
