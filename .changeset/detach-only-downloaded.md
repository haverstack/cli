---
'@haverstack/cli': minor
---

`commit` detaches an attachment only if the edit downloaded it, no file in the working
directory holds its content, and every file there was read and attached. A failed or partial
download, an unreadable file or directory, a replacement that fails to upload, or an
attachment added during the edit no longer loses an attachment. Edits started with an earlier
version detach nothing. `downloadEmbeds` now resolves to `{ downloaded, warnings }`, and
`reconcileAttachments` takes the downloaded fileIds as a fourth argument.
