---
'@haverstack/cli': minor
---

`edit` writes downloaded attachments only directly inside the working directory. Stored
filenames are reduced to a safe local name, so they can't escape it, replace `record.md` or
the lock file, or overwrite each other or any file already there.
