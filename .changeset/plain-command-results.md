---
'@haverstack/cli': minor
---

The exported command functions now resolve to `{ data, text }`: the plain result and the
text the CLI prints. They no longer take a `json` argument, `commitEdit` reports a failure
through `failed` and `data.status`, and `reconcileAttachments` also says which files it
attached and detached. The `hstack` command line behaves as before.
