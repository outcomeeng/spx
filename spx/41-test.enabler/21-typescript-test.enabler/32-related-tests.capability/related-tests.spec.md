---
id: 01a2c1cc-871e-7929-acb7-30926f23cd59
---

# Related Tests

PROVIDES the TypeScript tests that reach a set of changed files, and for each test the changed files it reaches
SO THAT the tests of a changed set and the owners of a release range
CAN be found by one request for all changed files together

## Assertions

### Test.Compliance: related tests

- changed-files-per-test: ALWAYS: one request for several changed files selects every candidate test that reaches at least one of them and no other, and reports, for each selected test, the exact changed files it reaches; the result for a test depends neither on the other changed files nor on the other candidates, modules that import each other included.
- shared-module-reads: NEVER: one request reads a module more than once, or reads other modules for several changed files together than for one of them alone.
- related-test-result: ALWAYS: a request reports each matching candidate once in the order of its first appearance among the candidates, even when the request repeats it, and names each reached changed file once; a candidate that is missing or is no TypeScript test is left out.
- empty-request-reads-nothing: ALWAYS: a request for a product without TypeScript, or without changed files, has an empty result and reads no file.
- failed-read-named: ALWAYS: a read of a candidate test or an imported module that fails for another reason than a missing file fails the request and names that path.
