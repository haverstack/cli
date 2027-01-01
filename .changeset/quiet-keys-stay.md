---
'@haverstack/cli': minor
---

`stack add` no longer overwrites a private key: if the profile name's key file already
exists, it refuses and saves no profile. Keys are stored with `@haverstack/keys`, as a bare
JWK. Key files in the old shape aren't read, so add those profiles again under a new name
or after moving the file away.
