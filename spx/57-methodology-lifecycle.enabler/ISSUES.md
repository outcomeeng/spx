# Issues

## The tree still carries artifacts of the migration source

**Evidence:** `spx.config.yaml` declares `version: 4.0.0` and `migratingFrom: 3.2.0`. 93 assertions under `spx/` carry the 3.0 `([review])` tag, which 3.2 and 4.0 do not know, and `spx/EXCLUDE` still stands.

**Impact:** the tree's own artifacts lag the declared migration source, so a reader meets tags and a file that neither declared version describes.

**Settlement condition:** the `([review])` tags are rewritten to the current audit form, `spx/EXCLUDE` is deleted, and `migratingFrom` is removed once no artifact of an earlier version remains.
