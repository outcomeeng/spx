# Kind Registry Architecture

CONSTRAINS where spx declares its spec-tree kinds
TO one registry, `KIND_REGISTRY`, which owns each kind's category, label, suffix, aliases, opening form, and admitted children for the node kinds of every methodology grammar SPX reads
SO THAT path parsing, rendering, assembly, validation, authoring, and configuration derive every view of that vocabulary from one place and hold no second one

## Verification

### Test.Compliance: openings and children

- one-opening: ALWAYS: every output-node kind resolves to exactly one opening keyword, directly or through parent-kind inheritance; a variant inherits its parent's
- three-x-openings: ALWAYS: the 3.x node kinds carry fixed opening selectors, `enabler` selecting `PROVIDES` and `outcome` selecting `WE BELIEVE THAT`, so a tree that declares a 3.x migration source renders its source-version nodes
- one-children-set: ALWAYS: every node kind entry carries its admitted children, a fixed set or inheritance from the parent kind, and resolves to exactly one such set
- no-other-opening: ALWAYS: the product kind carries no opening, and a decision carries no opening keyword
- decision-digest: ALWAYS: at every methodology version a decision's Digest is its decision statement, the first prose paragraph after its title
- no-digest-without-opening: ALWAYS: an output-node kind with no resolved opening keyword cannot supply a Digest
- root-kind-name: ALWAYS: the 4.0 root, which has no directory suffix, declares its kind in its front matter, and that `kind` is read against the product kind's name rather than a separately declared value
- declaration-admits: ALWAYS: the grammar a product's methodology declaration selects, under [spx/13-agent-capability-lifecycle.pdr.md](spx/13-agent-capability-lifecycle.pdr.md), decides which registered kinds a read admits

### Audit: one registry

- declared-once: ALWAYS: every admitted kind is declared exactly once in `SPEC_TREE_CONFIG.KINDS`
- complete-entries: ALWAYS: every kind entry carries category, label, suffix, and aliases, and every node kind entry carries its opening selector
- derived-views: ALWAYS: `Kind` is `keyof typeof KIND_REGISTRY`, and node and decision types and every derived registry are computed from that object without parallel kind, suffix, category, label, alias, or opening constants
- descriptor-beside-registry: ALWAYS: the spec-tree configuration descriptor is co-located with the registry
- no-second-mapping: NEVER: a renderer, parser, assembler, validator, or command module owns a separate kind-to-opening or kind-to-admitted-children mapping
- no-registry-interception: NEVER: tests intercept the production registry; they pass explicit test-scoped registries
