---
id: 01a2c1cc-871d-7a01-8ea2-1fb7e476efeb
---

# Changed-File Ownership

PROVIDES the nodes that own each changed file of a release range through its tests, read at each end of the range by the grammar that end declares
SO THAT the release notes and the documentation updates
CAN describe every changed file by the specifications that govern it

## Assertions

### Test.Compliance: linked tests

- test-links-by-grammar: ALWAYS: at each end of the release range, a changed file that a linked test reaches has the node of the linking specification as an owner, for every node-local test link the specification declares, several on one line included, inside or outside its Assertions section, in each form the grammar of that end admits — the link of a 3.x test tag, and the link on the slug of a 4.0 row or Mapping heading — and a test link in a form that end's grammar does not admit claims no owner.
- non-local-links-claim-nothing: NEVER: a test link that climbs with `../` or stands tree-absolute from `spx/` makes a node an owner, whether written as a 3.x test tag or as a 4.0 slug link.
- every-linked-test-owner: ALWAYS: when several nodes link one shared test or reach one changed file through different tests, every such node stays an owner of that file, and each test claims only the changed files it reaches.
- one-reachability-scan: ALWAYS: each language that resolves related tests is asked at most once for each end of the release range, for all changed files together.
