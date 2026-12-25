---
id: 01a0ebc4-fb66-7372-9288-a126c73f17d1
malleability: spec
---

# Canonical Descriptor Digest

PROVIDES deterministic descriptor-section serialization and digest computation
SO THAT testing and persisted execution state
CAN detect stale observations without depending on raw config file formatting

## Assertions

### Audit: canonical digest

- resolved-sections-digested: ALWAYS: descriptor digests are computed from resolved descriptor sections after defaults are applied
- stable-functions-exported: ALWAYS: config exports a stable canonical descriptor JSON function and SHA-256 digest function for resolved descriptor sections
- canonical-json-form: ALWAYS: canonical descriptor JSON sorts object keys recursively, preserves array order, and emits no insignificant whitespace
- utf8-sha256-digest: ALWAYS: digest bytes are UTF-8 bytes of canonical descriptor JSON and SHA-256 is provided by `node:crypto`
- no-unrelated-input: NEVER: include unrelated descriptor sections or raw config formatting in a descriptor digest
