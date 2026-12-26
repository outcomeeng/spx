# Known Issues: 31-spec-tree.enabler

## 11-graph-library-boundary names the spec-tree library by its old directory

**Evidence:** lines 3, 7, 11, 24 and 25 of [`11-graph-library-boundary.adr.md`](11-graph-library-boundary.adr.md) name `spx/23-spec-tree.enabler`. The directory is `spx/23-spec-tree.domain`.

**Impact:** a reader who follows the path finds no such directory. The name is plain text, so markdown validation reports nothing.

**Settlement condition:** a Change that declares this Decision Record names `spx/23-spec-tree.domain` there.
