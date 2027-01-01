---
'@haverstack/cli': minor
---

Move to `@haverstack/core` 0.50 and the matching adapters. Requires Node 22.5 or later, a current
stack server, and stores in the current format.

- `grant add`, `grant rm` and `grant ls --type` take a base id (`com.example/note`), not a versioned
  type id.
- `commit` writes parent, tags and changed content as separate fenced writes, and is safe to run
  again after a partial failure.
- `perm add` and `perm rm` each change read and write in a single write.
- Commands given a soft-deleted record say it is deleted and how to restore it.
- Authorship is shown as `createdBy`/`updatedBy`, naming the principal where one acted.
