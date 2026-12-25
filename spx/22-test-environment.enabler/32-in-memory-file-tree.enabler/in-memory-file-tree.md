---
id: 01a22896-4325-799d-83e2-499f7d65d0f2
---

# In-Memory File Tree

PROVIDES an in-memory file tree behind the same read and write interface the spec-tree source and the status store use
SO THAT a level-1 test that needs a product directory, a spec tree or status claims
CAN build and read that state in memory without touching the file system

## Test.Property: file tree

- [write-read-round-trip](tests/in-memory-file-tree.property.l1.test.ts): For every generated set of files and directories written to the in-memory file tree, each read returns the content last written at its path, each listing returns exactly the entries written directly below its directory, a read of a path never written fails as a read of a missing path on the file system fails, and after a file's removal a read of its path fails the same way and no listing names it.

## Test.Scenario: real boundary

- [agrees-with-file-system](tests/in-memory-file-tree.scenario.l2.test.ts):
  - Given one generated product tree written both to the in-memory file tree and to a temporary directory on the real file system
  - When the spec-tree source reads the tree from each
  - Then both reads return the same Nodes, specs and status claims
