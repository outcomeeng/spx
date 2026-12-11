/**
 * Inert product trees, one for each declaration whose grammar a read selects, by product-relative path.
 *
 * @module fixtures/spec-tree/grammar-selection
 */

/** The text of each file of a product tree, by its product-relative path. */
export type GrammarSelectionTree = Readonly<Record<string, string>>;

export const GRAMMAR_SELECTION_TREE = {
  FOUR_LINE: {
    "spx/10-ledger.substrate/ledger.spec.md": "---\nid: 01890a5d-ac96-774b-bcce-b302099a8101\nmalleability: spec\n---\n\n# Ledger\n",
    "spx/20-routing.domain/routing.spec.md": "---\nid: 01890a5d-ac96-774b-bcce-b302099a8102\nmalleability: spec\n---\n\n# Routing\n",
    "spx/30-console.surface/console.spec.md": "---\nid: 01890a5d-ac96-774b-bcce-b302099a8103\nmalleability: spec\n---\n\n# Console\n",
    "spx/40-archive.enabler/archive.md": "# Archive\n",
    "spx/50-metrics.outcome/metrics.md": "# Metrics\n",
    "spx/gradient.spec.md": "---\nid: 01890a5d-ac96-774b-bcce-b302099a8057\nkind: product\n---\n\n# Gradient\n",
  },
  THREE_LINE: {
    "spx/10-forge.enabler/forge.md": "# Ledger\n",
    "spx/20-relay.outcome/relay.md": "# Routing\n",
    "spx/30-panel.surface/panel.spec.md": "---\nid: 01890a5d-ac96-774b-bcce-b302099a8104\nmalleability: spec\n---\n\n# Console\n",
    "spx/40-vault.substrate/vault.spec.md": "---\nid: 01890a5d-ac96-774b-bcce-b302099a8105\nmalleability: spec\n---\n\n# Archive\n",
    "spx/gradient.product.md": "# Gradient\n",
  },
  MIGRATING: {
    "spx/10-anvil.substrate/anvil.spec.md": "---\nid: 01890a5d-ac96-774b-bcce-b302099a8106\nmalleability: spec\n---\n\n# Ledger\n",
    "spx/20-beacon.domain/beacon.spec.md": "---\nid: 01890a5d-ac96-774b-bcce-b302099a8107\nmalleability: spec\n---\n\n# Routing\n",
    "spx/30-cockpit.enabler/cockpit.md": "# Console\n",
    "spx/40-depot.outcome/depot.md": "# Archive\n",
    "spx/gradient.spec.md": "---\nid: 01890a5d-ac96-774b-bcce-b302099a8057\nkind: product\n---\n\n# Gradient\n",
  },
  TWO_ROOTS: {
    "spx/gradient.product.md": "# Gradient\n",
    "spx/gradient.spec.md": "---\nid: 01890a5d-ac96-774b-bcce-b302099a8057\nkind: product\n---\n\n# Gradient\n",
  },
  ROOT_WITHOUT_KIND: {
    "spx/gradient.spec.md": "---\nid: 01890a5d-ac96-774b-bcce-b302099a8057\n---\n\n# Gradient\n",
  },
  MALFORMED_ROOT_FRONT_MATTER: {
    "spx/gradient.spec.md": "---\nkind: [\n---\n",
  },
} as const satisfies Record<string, GrammarSelectionTree>;
