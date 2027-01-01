# `hstack` command surface

The complete target surface of the CLI. A change to any command follows this document, or
changes it first. [`design.md`](./design.md) describes how what is built works today.

Written against core 0.50 and the matching server, which the CLI already uses. Some of what is
marked **new** needs further packages, named in [Build order](#build-order).

- [Sessions](#sessions)
- [Grammar](#grammar)
- [Command reference](#command-reference)
- [Shared contract](#shared-contract)
- [Safety rules](#safety-rules)
- [Capability table](#capability-table)
- [Changes from today](#changes-from-today)
- [Build order](#build-order)
- [Why it is this way](#why-it-is-this-way)

---

## Sessions

DIDs, ids and fingerprints are shortened with `…`. Real commands take them whole.

### First use

```console
$ hstack identity new
Write these down now. They are shown once and stored nowhere.
  Identity phrase (keep it offline, apart from the kit):  academic acid acrobat …
  Recovery kit:                                           shadow pistol academic …
  Your DID:  did:key:z6MkpTq…R4wa
  This device can act for you. Delegation zdpuA7…k2  (write this beside the identity phrase)
  Successor file: ./R4wa.successor  (not secret; copy it off this machine, with the kit)
  Kept here: a device key. The identity's own key is not stored.

$ hstack stack new home ~/notes/home.db --owner-name "Rae"
Created /home/rae/notes/home.db, owned by did:key:z6MkpTq…R4wa.
Saved as "home" and made the default.

$ hstack identity set-successor
Records on your card in "home" who may succeed you. This can never be changed. Continue? y

$ hstack type define --commons note task
Defined org.haverstack/note@1, org.haverstack/task@1.

$ hstack new note "Water the plants"
1k3f9q2m7xbd
```

### Daily writing and finding

```console
$ hstack new note                       # your editor opens on a draft; save as often as you like
1k3f9r8c2wnh
Draft open. Write it to the stack with: hstack commit
$ hstack commit
1k3f9r8c2wnh  v1

$ hstack new task --set title="Renew passport" --set done=false --tag errand
1k3fa04t5gje

$ hstack ls
ID            TYPE  UPDATED    SUMMARY
1k3fa04t5gje  task  2 min ago  Renew passport
1k3f9r8c2wnh  note  9 min ago  Trip planning
1k3f9q2m7xbd  note  1 h ago    Water the plants

$ hstack ls _entity                      # cards and other system records are listed by name
$ hstack ls --include-system             # or with everything else
$ hstack ls -q passport
$ hstack ls task --where done=false --tag errand --sort content.title
$ hstack ls --updated-since 7d
$ hstack show 1k3f9r8c2wnh
$ hstack edit 1k3fa04t5gje --set done=true
1k3fa04t5gje  v2
```

### Fixing a mistake

```console
$ hstack rm 1k3f9r8c2wnh
Deleted 1k3f9r8c2wnh. Undo: hstack undelete 1k3f9r8c2wnh
$ hstack undelete 1k3f9r8c2wnh

$ hstack log 1k3f9r8c2wnh
SEQ  WHEN        VERSION  WHAT
1    12-31 09:02  1       create
2    12-31 09:40  2       patch
3    12-31 10:05  3       delete
4    12-31 10:06  4       undelete

$ hstack show 1k3f9r8c2wnh --version 1
$ hstack revert 1k3f9r8c2wnh --version 1
1k3f9r8c2wnh  v5 (content of v1)

$ hstack edit 1k3f9q2m7xbd
$ hstack commit                         # someone else changed the record in the meantime
error: version conflict: you started at v2, the record is at v3.
Your draft is kept. Look: hstack show 1k3f9q2m7xbd   Then: hstack commit 1k3f9q2m7xbd --if-version 3
```

### Sharing with a friend

Sharing means something only on a hosted stack. Rae owns `club`.

```console
$ hstack identity new                   # Sam, once
$ hstack stack show                     # Sam sends Rae the DID shown
Stack: (none)    You: did:key:z6MksAm…9fQe

$ hstack stack add club https://club.example         # Rae
$ hstack stack use club
$ hstack --as-identity type define --commons note    # once per stack
Identity phrase (this is your key): ▊
$ hstack --as-identity identity set-successor        # so that recovery works here too
Identity phrase (this is your key): ▊
Records on your card in "club" who may succeed you. This can never be changed. Continue? y
$ hstack new note "Reading list for January"
1k3fd4m8s6pz
$ hstack alias add @sam did:key:z6MksAm…9fQe
$ hstack access add 1k3fd4m8s6pz --to @sam
error: permission: …
Sharing needs you signed in as your identity: add --as-identity, or run hstack identity login
$ hstack --as-identity access add 1k3fd4m8s6pz --to @sam
Identity phrase (this is your key): ▊
read on 1k3fd4m8s6pz → did:key:z6MksAm…9fQe (@sam)

$ hstack access ls 1k3fd4m8s6pz
On this record
  read   did:key:z6MksAm…9fQe  @sam
Through grants on note
  not shown: listing grants needs you signed in as your identity (--as-identity)

$ hstack --as-identity access add 1k3fd4m8s6pz --to anyone     # publish it
$ hstack --as-identity access rm 1k3fd4m8s6pz --to anyone      # and take it back

# Sam, on their own machine:
$ hstack stack add club https://club.example         # first profile, so the default
$ hstack show 1k3fd4m8s6pz
```

### Running a group's stack

Rae will do this often, so they sign in to `club` as their identity. Until that ends, no
command there asks for the phrase.

```console
$ hstack identity login
Identity phrase (this is your key): ▊
Signed in to "club" as did:key:z6MkpTq…R4wa until 2027-01-07. The key is not stored.

$ hstack new _group --set name="Book club"
1k3fb2d9qa7m
$ hstack alias add @club 1k3fb2d9qa7m
$ hstack stack edit --roster @club
Roster set. Members cannot read it yet: hstack access add @club --to @club/member
$ hstack access add @club --to @club/member

$ hstack alias add @ana did:key:z6MkaNa…7tLp
$ hstack member add @club @sam --role admin
$ hstack member add @club @ana
$ hstack member ls @club
ROLE    SINCE       WHO
admin   2026-12-31  did:key:z6MkpTq…R4wa  @me
admin   2026-12-31  did:key:z6MksAm…9fQe  @sam
member  2026-12-31  did:key:z6MkaNa…7tLp  @ana

$ hstack type define --commons note poll vote
$ hstack access add --type note --to @club/member --can create,read-any,update-own
$ hstack access add --type poll --to @club/member --can create,read-any
$ hstack access add --type vote --to @club/member --can create,read-any,update-own,delete-own
$ hstack charter new @club --template twoAdmins

# On Sam's machine: an admin, also signed in with `identity login`. Sam is bound; the owner is not.
$ hstack member rm @club @ana
error: permission: … the charter of this group asks for more approval for remove-member
$ hstack charter propose @club remove-member @ana
1k3fc7h1v5rs
# Rae:
$ hstack charter approve 1k3fc7h1v5rs
# Sam:
$ hstack member rm @club @ana

$ hstack log --governance
```

(`@club` and `@ana` on Sam's machine are aliases Sam set the same way.)

### Installing an app

On your own file:

```console
$ hstack app plan reader.json --to did:key:z6MkrEa…3hVx
New app: Reader (com.example.reader), key ending …rEa3hVx
  defines  com.example.reader/bookmark@1
  asks     com.example.reader/bookmark: create, read-any, update-any
  asks     org.haverstack/note: read-any            (commons)
Fingerprint 9c1e…77ab
$ hstack app install reader.json --to did:key:z6MkrEa…3hVx --fingerprint 9c1e…77ab
Installed com.example.reader.
```

On a hosted stack, the app asks and the owner answers:

```console
$ hstack -s club request ls
ID    APP                  KEY           ASKED
r_81  com.example.reader   …rEa3hVx      5 min ago
$ hstack -s club request show r_81          # the same plan text, with its fingerprint
$ hstack -s club request approve r_81       # shows the plan again, asks y/N
$ hstack -s club app ls
$ hstack -s club app uninstall com.example.reader
```

### Backing up

```console
$ hstack -s home stack copy ~/backup/2026-12-31/home.db
Copied 214 records, 6 types, 31 files (48 MB). Version history and journal included.
The backup is the whole folder: home.db and attachments/.
$ hstack -s ~/backup/2026-12-31/home.db ls --limit 3        # it is a working stack
```

A hosted stack copies the same way, signed in as its owner: `hstack -s club stack copy club/club.db`
(add `--as-identity` from a device key).
Keys are not in the copy; your phrases are what back those up.

### Losing a laptop

Local file: copy the backup folder onto the new machine and `hstack stack add home <file>`.
Hosted stack, on the new machine:

```console
$ hstack key new newlaptop --identity did:key:z6MkpTq…R4wa
Identity phrase (this is your key): ▊                 # typed, never a flag
Delegation zdpuB3…9x  (write this beside the identity phrase)

$ hstack stack add club https://club.example --key newlaptop
$ hstack -s club identity login
Identity phrase (this is your key): ▊
Signed in to "club" as did:key:z6MkpTq…R4wa until 2027-01-07. The key is not stored.

$ hstack delegation revoke zdpuA7…k2                  # the old laptop's device key
Revoked. That device key is refused from its next request.
$ hstack token ls                                     # and its login, if it had one
ID    LABEL          FOR                       CREATED           EXPIRES
t_07  did-challenge  did:key:z6MkpTq…R4wa @me  2026-12-29 18:20  2027-01-05
t_12  did-challenge  did:key:z6MkpTq…R4wa @me  2026-12-31 09:14  2027-01-07
$ hstack token revoke t_07
```

Do both: revoking a delegation does not end a login, nor the other way round. If the old laptop
was signed in as the owner, also look for tokens and grants you did not make
(`hstack token ls`, `hstack access ls`).

If your identity phrase may have been seen, or you did not write the lost device's delegation
id down, revoking is not enough or not possible. Run
`hstack identity recover R4wa.successor` and type your recovery kit: it ends every delegation
the old identity signed and moves your access to a new identity. It needs the successor file
as well as the kit, works once, and only in stacks where you ran `identity set-successor`.

### Adding a device without typing the phrase on it

```console
# On the new device:
$ hstack key new tablet
did:key:z6MkNw8…4cJt

# On a machine you trust:
$ hstack identity approve did:key:z6MkNw8…4cJt -o tablet.ucan
Lets did:key:z6MkNw8…4cJt read and write as you, until revoked.
Identity phrase (this is your key): ▊
Delegation zdpuC9…m4  (write this beside the identity phrase)
Wrote tablet.ucan  (not secret; copy it to the device)

# On the new device:
$ hstack stack add journal https://rae.example --key tablet --delegation tablet.ucan
```

Rae's own `club` has a roster, so there the tablet would need `identity login`
([why](#keys-identities-delegations)).

### Agent: learning the tool

```console
$ hstack help guide                    # conventions, safety rules, recipes
$ hstack help --json                   # every command, argument and flag
$ hstack stack show --json
{"data":{"stack":"work","kind":"local","you":null,"owner":"did:key:z6Mk…",
 "access":"full","capabilities":{…}},"warnings":[]}
$ hstack type ls --json
$ hstack type show task --json
```

### Agent: making a stack with types

```console
$ hstack key new agent
did:key:z6MkaGt…2mKd
$ hstack stack new work ./agent/work.db --owner agent --json
$ hstack -s work type define --commons note --json
$ hstack -s work type define - --json <<'EOF'
{"id":"com.example.work/ticket@1","name":"Ticket",
 "schema":{"title":{"kind":"string","required":true},
           "state":{"kind":"enum","values":["open","closed"],"required":true}}}
EOF
$ hstack -s work new ticket --set title="Fix login" --set state=open --json
```

On a hosted stack the agent reads a token from the environment:
`hstack stack add prod https://stack.example --token-env HSTACK_TOKEN`.

### Agent: bulk changes

```console
$ hstack ls ticket --where state=open --until 90d --ids
$ hstack ls ticket --where state=open --until 90d --ids \
    | hstack edit - --set state=closed --json
{"data":[{"id":"1k3…","ok":true,"version":2},
         {"id":"1k4…","ok":false,"error":{"code":"permission","message":"…"}}],
 "warnings":[]}
$ echo $?
10
```

### Agent: recovering from a conflict

```console
$ hstack edit 1k3f9q2m7xbd --body-file new.md --if-version 2 --json
{"error":{"code":"version_conflict","message":"…",
  "details":{"recordId":"1k3f9q2m7xbd","expectedVersion":2,"actualVersion":3}},"warnings":[]}
$ echo $?
5
$ hstack show 1k3f9q2m7xbd --json                    # current
$ hstack show 1k3f9q2m7xbd --version 2 --json        # what the change was based on
$ hstack edit 1k3f9q2m7xbd --body-file merged.md --if-version 3 --json
```

---

## Grammar

```
hstack [global flags] <verb> <ids…> [flags]           records
hstack [global flags] <noun> <verb> <args…> [flags]   everything else
```

**Records are the default noun.** Their verbs sit at the top level. Global flags may also
follow the command.

### Verbs

| Verb    | Means, on every noun                                   |
| ------- | ------------------------------------------------------ |
| `new`   | Create a thing that did not exist                      |
| `ls`    | List                                                   |
| `show`  | Read things you name. Never changes anything           |
| `edit`  | Change a thing that exists                             |
| `add`   | Put something into a list or set that a thing holds    |
| `rm`    | Take something out of where it was. It can be put back |
| `purge` | Destroy data for good                                  |

Verbs with one noun or one job:

| Verb                                         | Means                                             | Why not one of the above                              |
| -------------------------------------------- | ------------------------------------------------- | ----------------------------------------------------- |
| `undelete`                                   | Reverse a soft delete                             | core's word; `restore` is ambiguous                   |
| `revert`                                     | Write an older version's content as a new version | core's `restoreVersion`; same reason                  |
| `log`                                        | What happened, in order                           | a history is not a list of things                     |
| `watch`                                      | Report changes as they happen                     | does not end                                          |
| `migrate`                                    | Move a record to another type version             | replaces content whole; not an `edit`                 |
| `define`                                     | Put a schema under a type id (create, or extend)  | core's word; `new` would fail on a repeat             |
| `use`                                        | Choose the default stack                          |                                                       |
| `copy`                                       | Write a whole stack to a new file                 |                                                       |
| `get`                                        | Write a file's bytes out                          | `show` prints descriptions, not bytes                 |
| `check`                                      | Test read compatibility                           |                                                       |
| `plan` `install` `uninstall`                 | The app install lifecycle                         | core's words; far more than `add`/`rm`                |
| `approve` `decline`                          | Answer a request, a proposal, or a new device     |                                                       |
| `login` `logout` (under `identity`)          | Sign in to a stack as your identity for a while   | nothing is created; it ends by itself                 |
| `propose`                                    | Open a charter ballot                             |                                                       |
| `commit`                                     | Write a draft into the stack                      | saving in the editor changes only the draft           |
| `set-successor` `recover` (under `identity`) | Record a successor; succeed an identity           | permanent, and must not look ordinary                 |
| `split` (under `key`)                        | Write a sealing key down as shares                |                                                       |
| `revoke` (`delegation`, `token`)             | Refuse a credential from now on                   | core's word; the credential itself is still out there |

### Global flags

| Flag              | Means                                                                                     |
| ----------------- | ----------------------------------------------------------------------------------------- |
| `-s, --stack <x>` | The stack: a saved name, a path or a URL. Else `$HAVERSTACK_STACK`, else the default      |
| `--json`          | One JSON document on stdout ([contract](#output))                                         |
| `--yes`           | Confirm a [permanent action](#confirmation). Never stands in for `--fingerprint`          |
| `--as-identity`   | Sign in as your identity itself for this one command, by typing its phrase. Terminal only |
| `-V`              | The CLI's version (`--version` is a record version)                                       |

### Shared flags

Each means this everywhere it appears.

| Flag                                                          | Means                                                                                                             |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `--to <target>`                                               | What it is directed at: who receives access, a key or token; what a link points at; the type a migration moves to |
| `--by <who>`                                                  | The author of a record                                                                                            |
| `--via <who>`                                                 | The app or device that wrote a record for its author                                                              |
| `--type <type>`                                               | What type. Repeatable where it filters or limits                                                                  |
| `--in <id\|root>`                                             | The containing record                                                                                             |
| `--tag <tag>`                                                 | A tag (repeatable)                                                                                                |
| `--label <label>`                                             | The label of a link, attached file or token                                                                       |
| `--key <name>`                                                | A key in this machine's store                                                                                     |
| `-c, --commit`                                                | Commit the draft when the editor closes                                                                           |
| `--unlisted`, `--listed`                                      | Withhold a record from listings, or put it back                                                                   |
| `--include-deleted`, `--include-unlisted`, `--include-system` | Also read what is left out by default                                                                             |
| `--can <actions>`                                             | What is allowed, comma-separated, in core's names for that kind of grant                                          |
| `--version <n>`                                               | Which version of a record                                                                                         |
| `--if-version <n>`                                            | Write only if the record is still at this version. One record at a time                                           |
| `--since`, `--until <time>`                                   | Created in this window                                                                                            |
| `--updated-since`, `--updated-until`                          | Updated in this window                                                                                            |
| `--expires <time\|never>`                                     | Until when a delegation or token holds                                                                            |
| `--set <field=value>`                                         | Set a content field (repeatable)                                                                                  |
| `--unset <field>`                                             | Remove a content field (repeatable)                                                                               |
| `--data <file\|->`                                            | A record's content as JSON: a patch, or a charter's rules                                                         |
| `--body <text>`                                               | The body field, inline                                                                                            |
| `--body-file <file\|->`                                       | The body field, from a file or stdin                                                                              |
| `--ids`                                                       | Print ids only, one a line                                                                                        |
| `--limit <n\|all>`, `--cursor <c>`                            | [Paging](#paging)                                                                                                 |
| `--fingerprint <f>`                                           | The exact plan being approved                                                                                     |
| `--shares <k/n>`                                              | Split into `n` phrases, any `k` of which rebuild the key                                                          |
| `-o <file>`                                                   | Where to write output that is a file                                                                              |
| `--body-field <field>`                                        | Which text field is the body                                                                                      |
| `--explorer`                                                  | Also open a file manager on the draft                                                                             |

`--data` is always the content of a record. A file that is itself what the command is about (a
schema, a manifest, a list of needs) is an argument: `type define`, `type check`, `app plan`.
`--can` is the one flag whose words depend on its object, because core's do: record access
is `read`, `write`; type grants are `create`, `read-own`, `read-any`, `update-own`,
`update-any`, `delete-own`, `delete-any`; delegations are `create`, `read`, `update`,
`delete`.

Positional exceptions, each for the most frequent use of a command: `new <type> [body]`,
`ls [type]` and `watch [type]` (same as `--type`), and `member add|rm <group> <who>`,
`charter propose <group> <action> [who]` and `identity approve <did>`, where the person or device
is the thing acted on, as a tag is in `tag add`, not a target it is directed at.

Some flags change what a command takes, because a separate verb would be a second word for the
same job: `log --governance`, `file ls --unused` and `draft purge --stale` take no id,
`access add|rm --type` names a type in place of a record, and `type define --commons` and
`--sealed` take type names or an id in place of a file.

### Naming things

| Written                           | Is                                                                                                        |
| --------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `1k3f9q2m7xbd`                    | A record. Always the whole id                                                                             |
| `did:key:z6Mk…`                   | A person, app or device                                                                                   |
| `@name`                           | An [alias](#aliases) you set: exactly the DID or id it holds                                              |
| `@me`, `@owner`                   | Who you are acting as; the stack's owner. `@me` is an error where nobody is signed in, as on a local file |
| `<group>/member`, `<group>/admin` | A group's roster at a role, `<group>` being an id or `@name`                                              |
| `anyone`                          | Everybody, signed in or not. Record access only                                                           |
| `authenticated`                   | Anybody with a DID. Type grants only                                                                      |
| `record:<id>@<url>`               | A record in another stack. Links only                                                                     |
| `external:<ns>/<id>`              | Something outside any stack. Links only (`ls` may omit `/<id>`)                                           |

- **A display name or handle never selects anyone.** They are not unique and others can
  write them. An `@name` is unique because it is yours, and was bound to one id by you.
- Listings show the DID's tail beside any name, so two cards named Sam look different.
- A target a command cannot use is refused by name and told the right form, never
  converted. A group given with no role is an error.
- `anyone` and `authenticated` are never a default, an alias or the result of expanding
  anything. A person types the word.
- `@name` expands only where an id or DID is expected. In `--set` values and body text it
  is ordinary text.

**Types** may be written in full (`com.example/task@2`) or by the last segment (`task`)
when one family in the stack ends that way; otherwise the error lists the choices. Without
`@n` a type means the whole family when filtering or granting, and the newest version when
creating or migrating. Access commands echo the full family they acted on. System types are
written as core writes them (`_group`, `_grant`).

---

## Command reference

**Today** column: `kept`, `changed` (exists, behaves or is spelled differently) or `new`.
Needs: **S** server only, **L** local file only, **T** terminal only, **P** permanent
(confirmed, see [Confirmation](#confirmation)).

`hstack help` shows one screen:

```
Write     new  edit  commit  draft  rm  undelete
Find      ls  show  watch
Organize  tag  link  file  type
Share     access  alias  member  charter
History   log  revert  migrate  purge
Apps      app  request  token
Stacks    stack
Identity  identity  key  delegation
Help      help
```

### Records

| Command             | Flags                                                                                                                               | Example                                 | Today   | Needs |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- | ------- | ----- |
| `new <type> [body]` | content flags, `--tag`, `--in`, `--unlisted`, `--id`, `--commit`, `--minimal`, `--body-field`, `--key`, `--of`, `--explorer`        | `hstack new note "Call Sam" --tag todo` | changed |       |
| `edit <id>…`        | content flags, `--in`, `--unlisted`, `--listed`, `--if-version`, `--commit`, `--body-field`, `--explorer`                           | `hstack edit 1k3… --set done=true`      | changed |       |
| `show <id>…`        | `--version`, `--include-deleted`                                                                                                    | `hstack show 1k3… --version 2`          | changed |       |
| `ls [type]`         | see [Filters](#filters)                                                                                                             | `hstack ls task --where done=false`     | changed |       |
| `rm <id>…`          | `--if-version`                                                                                                                      | `hstack rm 1k3…`                        | changed |       |
| `undelete <id>…`    | `--if-version`                                                                                                                      | `hstack undelete 1k3…`                  | changed |       |
| `purge <id>…`       | `--purge-files`, `--if-version`                                                                                                     | `hstack purge 1k3… --purge-files`       | changed | P     |
| `log <id>`          | `--limit`, `--cursor`                                                                                                               | `hstack log 1k3…`                       | changed |       |
| `log --governance`  | `--limit`, `--cursor`                                                                                                               | `hstack log --governance`               | new     |       |
| `revert <id>`       | `--version` (required), `--if-version`                                                                                              | `hstack revert 1k3… --version 2`        | new     |       |
| `migrate <id>`      | `--to <type>`, content flags, `--if-version`                                                                                        | `hstack migrate 1k3… --to task@2`       | new     |       |
| `watch [type]`      | `--type`, `--in`, `--by`, `--via`, `--kind created\|changed\|removed\|purged`, `--include-unlisted`, `--include-system`, `--cursor` | `hstack watch note --json`              | new     | S     |
| `commit [id]`       | `--if-version` (the version you have now read, in place of the one the draft started from)                                          | `hstack commit`                         | changed |       |
| `draft ls`          |                                                                                                                                     | `hstack draft ls`                       | changed |       |
| `draft purge [id]`  | `--stale` (every draft whose file is gone; not confirmed, nothing is lost)                                                          | `hstack draft purge --stale`            | changed | P     |

`<id>…` takes several ids, or `-` for ids on stdin. `new` prints
the new id and nothing else on stdout, whether it wrote the record or opened a draft of it.
`show` with several ids prints each in turn; adding `--version` to them is a usage error.
`show --version` with the current number shows the record as it is. `migrate` starts from
the current content, applies the content flags and validates the result against `--to`.

`--unlisted`, on `new` or `edit`, and `--listed` carry core's resharing gate: the owner or
the record's creator, signed in as themselves. Core refuses a device key, the creator's too.

**Content flags** are `--set`, `--unset`, `--data`, `--body` and `--body-file`.

**How `new` and `edit` write:**

1. With a positional body or a content flag: write now. No editor. `edit` also writes now
   for `--in`, `--unlisted` or `--listed` alone; on `new`, those and `--tag` apply to the new
   record however its content is written.
2. With none, at a terminal: open the editor on a **draft**, a file on this machine. Saving in
   the editor changes only the draft. `commit` writes it to the stack.
3. With none and no terminal: a usage error naming the content flags.

- A GUI editor is left running and the command returns. A terminal editor is waited for, since it
  needs the terminal. Closing either one writes nothing to the stack.
- `--commit` waits for the editor, then commits: one command for a short note. The stack is closed
  meanwhile, so waiting holds no lock. It needs an editor that waits (`code --wait`). If the file
  comes back unchanged it writes nothing, keeps the draft and says so. With a content flag there
  is no draft, so `--commit` is a usage error.
- `--tag`, `--in` and `--unlisted` on a `new` that opens the editor are kept with the draft and
  written by `commit`. The editor takes one record at a time.
- `edit <id>` on a record with a draft reopens the draft. One you never changed is first rebuilt
  from the record as it now is, so looking at a record never leaves an old copy to trip over.
- `commit` and `draft purge` without an id act on the only draft. With several they are a
  usage error that lists them; `draft purge --stale` needs no id.
- `commit` removes the draft once everything is written. If anything stops it, the draft is kept.
  Content that does not validate also reopens the editor, at a terminal, with the errors at the top.
- `commit` is checked against the version the draft started from. After a conflict, read the
  record, bring your draft up to date, and commit with `--if-version` and the version you read.
  There is no unchecked commit.
- `--set` values are read by the field's kind: numbers, booleans, arrays and objects as
  JSON, everything else as written. A patch replaces each named top-level field whole.
- A call that changes content and placement or listing makes one write each: `--in` and
  `--unlisted`, then content, then `--listed`. Only content moves the version, so a failure up
  to there is safe to repeat as typed, and a record is never listed with its old content.
  `--if-version` guards every write; `--listed` is checked against the version the content write
  produced. A failure says what was and was not done, and the version the record is now at.

**Aspects beyond content** (tags, links, files, access, roster) have their own nouns, since
core writes each separately.

### Filters

All combine. Content filters and `--search` depend on what the stack supports.

| Flag                                     | Matches                                                               | Today   |
| ---------------------------------------- | --------------------------------------------------------------------- | ------- |
| `[type]`, `--type` (repeatable)          | A family, or one version with `@n`                                    | changed |
| `--in <id\|root>`                        | Children of a record, or root records                                 | changed |
| `--tag` (repeatable)                     | Has all of these tags                                                 | kept    |
| `--by <who>`, `--via <who>` (repeatable) | Author; writing app or device                                         | new     |
| `--app <appId>` (repeatable)             | Self-reported writing software                                        | new     |
| `--since`, `--until`                     | Creation time                                                         | new     |
| `--updated-since`, `--updated-until`     | Update time                                                           | new     |
| `--where <field=value>` (repeatable)     | Exact content value; dot paths allowed                                | new     |
| `--has <field>` (repeatable)             | Field holds a value                                                   | new     |
| `-q, --search <text>`                    | Full-text                                                             | new     |
| `--to <target>`, `--label <label>`       | Has a link to this, and/or with this label                            | new     |
| `--file <fileId\|any>`                   | Refers to this file. With `--label`, has it attached under that label | new     |
| `--include-deleted`                      | Deleted records too                                                   | new     |
| `--include-unlisted`                     | Unlisted records too (owner only)                                     | new     |
| `--include-system`                       | System records too, when no type is named                             | new     |

Order and output: `--sort createdAt|updatedAt|version|content.<field>` (default: newest
created first; a named sort ascends), `--asc`, `--desc`, `--limit`, `--cursor`, `--ids` (ids
only, one a line, and [all of them](#paging)).

**System records** (cards, groups, grants, installs, `_attachment` metadata and every other
`_` type) are left out of an `ls` that names no type, filtered or not. `ls _entity`, or any
system type named, lists them; `--include-system` lists them with the rest. `watch` follows
the same rule. With a type named, `--include-system` changes nothing.

- Core has no negated filter, so the CLI names every other family in the stack's type list as
  the query's type filter. The store applies it, so `--limit` and `cursor` hold as usual.
- A stack with no such family gives an empty list, and no query is sent.
- `watch` drops system changes as they arrive, so types defined later are not missed.

`--label` is a file's label beside `--file`, and a link's otherwise; `--to` and `--file` together
take no `--label`. `--file any` needs a `--label` (`--file any --label cover`), since core cannot
ask for a file of any kind.

A `--where` value is read as `--set` reads it when one type is named; otherwise as JSON if it
parses, else as a string (`--where 'code="42"'` forces a string).

### Parts of a record

`<record>` is one id, or `-` for ids on stdin. These writes leave `version` alone. Those
that change a record (`tag`, `link`, `file add|rm`) also take `--if-version`.

| Command                                  | Flags                                                | Example                                        | Today   | Needs |
| ---------------------------------------- | ---------------------------------------------------- | ---------------------------------------------- | ------- | ----- |
| `tag add <record> <tag>…`                |                                                      | `hstack tag add 1k3… urgent`                   | changed |       |
| `tag rm <record> <tag>…`                 |                                                      | `hstack tag rm 1k3… urgent`                    | changed |       |
| `link add <record>`                      | `--label`, `--to`                                    | `hstack link add 1k3… --label about --to 1k4…` | changed |       |
| `link rm <record>`                       | `--label`, `--to`                                    | `hstack link rm 1k3… --label about --to 1k4…`  | changed |       |
| `file add <record> <path\|fileId>…`      | `--label` (default `embed`)                          | `hstack file add 1k3… cover.jpg --label cover` | changed |       |
| `file rm <record> <name\|fileId>…`       | `--label`                                            | `hstack file rm 1k3… cover.jpg`                | changed |       |
| `file ls <record>`                       | `--limit`, `--cursor`                                | `hstack file ls 1k3…`                          | new     |       |
| `file ls --unused`                       | `--grace <duration>`, `--ids`, `--limit`, `--cursor` | `hstack file ls --unused`                      | new     |       |
| `file new <path>…`                       | (uploads, attaches to nothing)                       | `hstack file new talk.pdf`                     | new     |       |
| `file get <record> <name>` or `<fileId>` | `-o`                                                 | `hstack file get 1k3… cover.jpg -o c.jpg`      | new     |       |
| `file purge <fileId>…`                   | takes `-` for ids on stdin                           | `hstack file purge 4be1…`                      | new     | P     |

- `file add` reads 64 hex characters as a fileId; write `./<name>` to force a path.
- `file get` without `-o` writes the recorded filename in the current directory; `-o -`
  writes to stdout, and `--json` needs a file. A name matching two files is refused.
- `-o` never overwrites an existing file, here or elsewhere.

`file ls --unused` lists files nothing refers to, leaving out any uploaded within `--grace`
(default 24h). It is owner only. Erasing them is `file purge`, which refuses a file that something
refers to by then:

```sh
hstack file ls --unused --ids | hstack file purge - --yes
```

Every upload's metadata is also a record: `hstack ls _attachment`.

### Types

Types are not records.

| Command                         | Flags           | Example                                                      | Today   |
| ------------------------------- | --------------- | ------------------------------------------------------------ | ------- |
| `type ls`                       |                 | `hstack type ls`                                             | changed |
| `type show <type>`              |                 | `hstack type show task`                                      | changed |
| `type define <file\|->`         |                 | `hstack type define ticket.json`                             | changed |
| `type define --commons`         | names, or `all` | `hstack type define --commons note task`                     | new     |
| `type define --sealed <typeId>` |                 | `hstack type define --sealed com.example.club/sealed-note@1` | new     |
| `type check <type> <file\|->`   |                 | `hstack type check task needs.json`                          | new     |

`type define` accepts an additive change in place and refuses any other with core's own
message. The CLI defines no types of its own.

### Access

One noun for both of core's layers: who can reach **a record**, or **every record of a
type**.

| Command                    | Flags                                    | Example                                                                 | Today   |
| -------------------------- | ---------------------------------------- | ----------------------------------------------------------------------- | ------- |
| `access add <record>`      | `--to`, `--can` (default `read`)         | `hstack access add 1k3… --to @sam --can read,write`                     | changed |
| `access add --type <type>` | `--to`, `--can` (required)               | `hstack access add --type note --to @club/member --can create,read-own` | changed |
| `access rm <record>`       | `--to` with optional `--can`, or `--all` | `hstack access rm 1k3… --to @sam --can write`                           | changed |
| `access rm --type <type>`  | `--to` with optional `--can`             | `hstack access rm --type note --to @sam --can update-own`               | changed |
| `access ls [record]`       | `--type`, `--to`                         | `hstack access ls --to @sam`                                            | changed |

- `access ls <record>` shows what is on the record and, separately, the grants on its type.
  It does not compute who ends up with what; core decides that.
- `access add|rm <record>` take `--if-version`, so that publishing widens access only over
  the content you reviewed.
- On a hosted stack, listing and withdrawing grants is for the owner acting alone, since
  core reads unlisted grants too. Anyone else gets the record's own permissions, with
  core's refusal of the grants as a warning.
- `access ls` with no record lists type grants. `--to <did>` lists grants that cover that
  DID, groups and `authenticated` included. Record access cannot be searched by person:
  core has no such filter.
- `write` does not imply `read`, and core refuses `write` without it.
- `access rm` means the same on both: with `--can` it takes away those actions and leaves the
  rest, without it everything that names the target. For a type it does so in each grant on the
  family naming that target: it writes a grant of what remains, if anything does, then withdraws the
  old one. Core refuses a grant whose update or delete lacks its matching read, so such a call
  changes nothing. No match lists what there is.
- `access rm <record> --all`, in place of `--to` and `--can`, removes every permission on the record.
  Grants on its type still apply.
- `access rm --to` matches grants naming exactly that target. One that reaches a person through a
  group shows in `access ls --to <did>`, and is withdrawn from the group.
- On a local file, access is recorded but **not enforced**: whoever holds the file has all
  of it. The command warns.

### Aliases

Local to this CLI. An alias for a DID works with every stack; one for a record id belongs
to the stack it was made in.

| Command                     | Example                               | Today |
| --------------------------- | ------------------------------------- | ----- |
| `alias add @name <id\|did>` | `hstack alias add @sam did:key:z6Mk…` | new   |
| `alias ls`                  | `hstack alias ls`                     | new   |
| `alias rm @name`            | `hstack alias rm @sam`                | new   |

### Groups and charters

Groups, cards and charters are records: `new _group`, `new _entity`, `edit`, `rm` and `ls`
reach them. These commands cover what general ones would get wrong.

| Command                                  | Flags                                                   | Example                                          | Today |
| ---------------------------------------- | ------------------------------------------------------- | ------------------------------------------------ | ----- |
| `member add <group> <who>`               | `--role member\|admin`                                  | `hstack member add @club @sam --role admin`      | new   |
| `member rm <group> <who>`                |                                                         | `hstack member rm @club @sam`                    | new   |
| `member ls <group>`                      |                                                         | `hstack member ls @club`                         | new   |
| `charter new <group>`                    | `--template twoAdmins\|recall\|yearlyTerms` or `--data` | `hstack charter new @club --template recall`     | new   |
| `charter show <group>`                   | rules, open polls and who has voted                     | `hstack charter show @club`                      | new   |
| `charter propose <group> <action> [who]` |                                                         | `hstack charter propose @club remove-admin @sam` | new   |
| `charter approve <poll>`                 |                                                         | `hstack charter approve 1k3…`                    | new   |

- `member add` sets standing in one write. Without `--role` it adds a member and leaves an
  existing admin alone; `--role member` demotes.
- `member ls` shows when each admin became one and any term the charter sets. It does not
  decide whether a term has lapsed. `SINCE` is blank where you cannot read the history.
- Managing a group, and a ballot that counts as approval, need you signed in as your identity
  (or with a plain key): core accepts neither from a device key.
- Actions are core's: `add-member`, `remove-member`, `add-admin`, `remove-admin`,
  `delete`, `undelete`. Polls need `type define --commons poll vote`.
- A voter withdraws with `rm <vote-id>`, which needs `delete-own` on votes.
- Carrying out a change is the ordinary command (`member rm`), which core accepts or refuses.
- Charters bind nothing on a local file or the owner acting alone.

### Apps, requests, tokens

| Command                  | Flags                                                                 | Example                                                | Today | Needs |
| ------------------------ | --------------------------------------------------------------------- | ------------------------------------------------------ | ----- | ----- |
| `app plan <manifest>`    | `--to <did>` (the app's key)                                          | `hstack app plan m.json --to did:key:z6Mk…`            | new   | L     |
| `app install <manifest>` | `--to`, `--fingerprint`                                               | `hstack app install m.json --to … --fingerprint 9c1e…` | new   | L     |
| `app ls`                 | installs with their keys and grants                                   | `hstack app ls`                                        | new   |       |
| `app uninstall <appId>`  |                                                                       | `hstack app uninstall com.example.reader`              | new   |       |
| `request new <manifest>` | asks for the key you are signed in with                               | `hstack request new m.json`                            | new   | S     |
| `request ls`             |                                                                       | `hstack request ls`                                    | new   | S     |
| `request show <id>`      |                                                                       | `hstack request show r_81`                             | new   | S     |
| `request approve <id>`   | `--fingerprint`                                                       | `hstack request approve r_81 --fingerprint 9c1e…`      | new   | S     |
| `request decline <id>`   |                                                                       | `hstack request decline r_81`                          | new   | S     |
| `token new`              | `--to <did>`, `--acting-for <did>`, `--label`, `--expires` (required) | `hstack token new --to @me --expires 30d`              | new   | S     |
| `token ls`               |                                                                       | `hstack token ls`                                      | new   | S     |
| `token revoke <id>`      |                                                                       | `hstack token revoke t_12`                             | new   | S     |

- `app install` and `request approve` without `--fingerprint` show the plan and ask y/N at
  a terminal, then apply that plan's fingerprint. Without a terminal they refuse.
- Plans show the last twelve characters of the app's key, to compare with what it shows.
- A new token is printed once, on stdout. The CLI keeps no copy.
- On a server an app is installed by its own request. Core's spec puts the owner's half of
  a hosted install in the server's review, so `app plan|install` are for local files.
  `app uninstall` is a set of ordinary owner writes and works on both.
- The app asks with `request new`; the owner answers with the rest. `request new` needs a plain
  key: the server refuses a delegated session, a device key's included.

### Stacks

A saved name is a **profile**: where a stack is and how you sign in to it.

| Command                        | Flags                                                                                | Example                                      | Today   |
| ------------------------------ | ------------------------------------------------------------------------------------ | -------------------------------------------- | ------- |
| `stack new <name> <file>`      | `--owner <did\|key name>`, `--owner-name <name>`                                     | `hstack stack new home ~/notes/home.db`      | new     |
| `stack add <name> <path\|url>` | [sign-in flags](#signing-in), `--expect-owner <did>`, `--allow-insecure`             | `hstack stack add club https://club.example` | changed |
| `stack ls`                     |                                                                                      | `hstack stack ls`                            | kept    |
| `stack use <name>`             |                                                                                      | `hstack stack use club`                      | kept    |
| `stack rm <name>`              | forgets the profile; the stack and keys stay                                         | `hstack stack rm club`                       | kept    |
| `stack show`                   | which stack, who you are, owner, roster, what it supports; works with no stack       | `hstack stack show`                          | new     |
| `stack edit`                   | [sign-in flags](#signing-in), `--expect-owner <did\|none>`, `--roster <group\|none>` | `hstack -s club stack edit --key laptop`     | new     |
| `stack copy <new-file>`        |                                                                                      | `hstack -s home stack copy backup/home.db`   | new     |

#### Signing in

**Sign-in flags** say how a profile signs in: `--key <name>`,
`--token-env <VAR>` or `--anonymous`, and `--delegation <file>` beside a key.

#### Working with stacks

- `stack show`, `edit` and `copy` act on the current stack, as chosen by `-s`. `use` and `rm` name
  a saved profile, since they act on the name.
- `stack add` refuses a name already saved; `stack edit` changes one. Of its flags only `--roster`
  writes to the stack. The rest change the profile on this machine, and need a saved one.
- `stack new` without `--owner` uses the identity on this device, and refuses if there is
  not exactly one.
- **One stack to a folder.** Core keeps a stack's files in `attachments/` beside the `.db`,
  so two stacks there would share them, and one would list the other's as unused.
  `stack new` and `stack copy` refuse a folder that already holds a `.db` or `attachments/`.
- `stack add <url>` with no sign-in flag uses the key `default`, creating it if there is none,
  and prints its DID for the owner to give access to. The first profile saved becomes the default.
- `--token-env` stores the variable's name, never its value.
- `stack copy` names the stack it copied. It needs the owner for a hosted source and a stack
  that can list its files. It refuses a source written to while it copies. Server tokens and
  pending install requests are not part of a stack. There is no copy into a server.
- `stack edit --roster` changes `_config.rosterId`. It grants nobody anything, and prints
  the `access add` that lets members read the roster.

### Keys, identities, delegations

A person has up to three kinds of key. Only the last is kept on a computer:

| Key               | For                                                  | Lives                            | If it is lost or stolen                     |
| ----------------- | ---------------------------------------------------- | -------------------------------- | ------------------------------------------- |
| **Identity key**  | Being you: adding devices, sharing, managing groups  | On paper, as the identity phrase | `identity recover`, which works once        |
| **Successor key** | Naming your new identity when the first is lost      | On paper, apart from the first   | Nothing replaces it: guard the identity key |
| **Device key**    | Everyday reading and writing as you, by a delegation | On the device                    | `delegation revoke`, then make another      |

**A phrase is the key itself, written as words.** It is not a password for a key kept somewhere
else: whoever has the words is you, from any computer, and words cannot be revoked. Type them only
on a machine you trust. The CLI holds the key in memory while it signs, and never stores it.

- `key` also covers a **plain key**, whose DID is nobody's delegate (a server's, an agent's), and a
  group's **sealing key**.
- A key keeps the delegation made for it, by `key new --identity` or given to
  `stack add --delegation`, and signs in as that identity.
- A **profile** names one key, or one token variable. `identity login` puts a **login** in front of
  it for one stack: a token for the identity itself, until it expires.
- The **successor file** holds an identity's DID and its successor commitment. It is not
  secret, and recovery cannot happen without it.
- **A key's name is never reused.** `identity new`, `key new` and `key add` refuse a name already in
  the store, before any phrase is shown or asked for. `identity new --key <name>` picks another
  when `stack add` has already made `default`.

| Command                         | Flags                                                        | Example                                                                       | Today | Needs |
| ------------------------------- | ------------------------------------------------------------ | ----------------------------------------------------------------------------- | ----- | ----- |
| `identity new`                  | `--shares`, `--key` (device key, default `default`), `-o`    | `hstack identity new --shares 3/5`                                            | new   | T     |
| `identity login [did]`          | signs in to this stack as the identity, for 7 days           | `hstack -s club identity login`                                               | new   | S T   |
| `identity logout`               | forgets this stack's login on this machine                   | `hstack -s club identity logout`                                              | new   | S     |
| `identity approve <did>`        | lets a device's key act for you; `-o`                        | `hstack identity approve did:key:z6Mk… -o tablet.ucan`                        | new   | T     |
| `identity ls`                   |                                                              | `hstack identity ls`                                                          | new   |       |
| `identity show [did]`           | keys and delegation ids here; `-o` writes the successor file | `hstack identity show`                                                        | new   |       |
| `identity set-successor [file]` | records the successor on your card in this stack             | `hstack identity set-successor`                                               | new   | P     |
| `identity recover <file>`       | the successor file; asks for the kit or shares               | `hstack identity recover R4wa.successor`                                      | new   | T P   |
| `key new <name>`                | `--identity <did>` (a device key for it; terminal only)      | `hstack key new laptop --identity did:key:z6Mk…`                              | new   |       |
| `key new <name> --sealing`      | `--shares` (terminal only)                                   | `hstack key new club --sealing --shares 3/5`                                  | new   |       |
| `key add <name>`                | types the shares of a sealing key                            | `hstack key add club`                                                         | new   | T     |
| `key split <name>`              | `--shares` (sealing keys only)                               | `hstack key split club --shares 3/5`                                          | new   | T     |
| `key ls`                        | names, kinds, DIDs or key ids                                | `hstack key ls`                                                               | new   |       |
| `key purge <name>`              |                                                              | `hstack key purge laptop`                                                     | new   | P     |
| `delegation new`                | `--to`, `--type`…, `--can`, `--expires` (default 30d), `-o`  | `hstack delegation new --to did:key:z6Mk… --type note --can read -o bot.ucan` | new   |       |
| `delegation show <file>`        | ids, families, actions, expiry                               | `hstack delegation show bot.ucan`                                             | new   |       |
| `delegation revoke <id\|file>`  | owner only (`--as-identity` from a device key)               | `hstack delegation revoke zdpuA7…`                                            | new   |       |

**What a device key cannot do.** It reads and writes records as you. Core keeps the rest
for the identity itself: sharing, making a record unlisted or listed (`new --unlisted`
included), granting and listing grants, defining types, installing
apps, managing groups, approving a charter change, reading the governance log, listing
unlisted records, purging, copying a stack out, and anything else only the owner may do.
There are three ways to do those, and local files need none of them:

| Way                     | Use when                                    | Cost                                                                                                        |
| ----------------------- | ------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `--as-identity`         | Now and then                                | Type the phrase each time. Nothing is stored                                                                |
| `identity login`        | A run of such work, or a stack you help run | Type the phrase once per stack a week. Until then, whoever has the machine can do all you can on that stack |
| Owner is a key or token | A server or an agent                        | No recovery phrases for that owner                                                                          |

- When core refuses one of these to a device key, the CLI shows the refusal and adds one
  line naming `--as-identity` and `identity login`.
- **A login** is the token the server gives a key that signs in, good for 7 days and one stack. It
  is kept as an owner-only file in the state directory, never in the config. While it lasts, every
  command on that stack uses it in place of the profile's key, and `stack show` and the banner
  before a write say so and until when. When it ends the profile's key is used again, with a
  warning. A login the server refuses early is an `auth` error, and is forgotten.
- `identity login` without a DID uses the identity on this device. A local file refuses it: there is
  nothing to sign in to.
- `identity logout` does not end the token at the server, which gives no handle on it. The stack's
  owner ends one with `token ls` and `token revoke`; anyone else asks the owner, or waits it out.
- A login cannot add devices or sign anything as you: only the phrase can. An owner's login can do
  whatever the owner can there, purging and making longer-lived tokens included.
- `identity approve` signs what `key new --identity` does, for a key made on another machine, so the
  phrase is not typed there. It never expires; revoke it by its id. Compare the whole DID with
  the one the device shows. It is `delegation new` for a device of your own: that command signs
  with a device key and cannot reach further than it.
- **On a stack you own that has a roster, core refuses your device keys altogether**, reads
  included, unless the device is itself an admin there. Use `identity login`. Do not add the device
  to the roster: it would be an admin in its own right, which `delegation revoke` does not end, and
  a charter would count you twice.
- At each sign-in with a device key the CLI signs a session link naming the stack's types,
  which core requires.
- `delegation new` signs with the profile's key, within its own reach, and requires
  `--type` and `--can`. `-o` writes the whole chain. A delegation is not secret.
- Lift a revocation with `rm` on its `_revocation` record.
- Only the owner of the stack can revoke. If you lose a device that you used on someone
  else's stack, ask them to run `delegation revoke` with its id, so keep that id.
- `delegation revoke <file>` revokes the last link, the one issued to that file's holder.
- **The delegation id is the only handle on a lost device**, and only the machine that made
  it and you hold it. `identity new`, `key new --identity` and `identity approve` say to write it
  down.
- `identity new` writes the successor file (`-o` chooses where) and keeps a copy here. Keep
  one with the kit and with each share.
- `identity set-successor` is permanent: a card's successor cannot be changed. It takes the
  successor file from this machine, or from `[file]` on another. It needs you signed in as
  that identity or as the stack's owner (`--as-identity` from a device key), with a card you
  can write, and creates the card if there is none and you may. On a local file it needs no
  sign-in.
- `identity recover` takes the successor file and the recovery kit or shares, creates a new
  identity (new phrases, no successor of its own), and applies the succession to this stack.
  Run it again with `-s <other>` and `--as-identity` for each other stack that recorded the
  commitment; only the first run asks for the kit. If the file is lost,
  `identity show <did> -o` recreates it from a stack or backup whose card you can read.
- A profile with `--expect-owner` naming the old DID would fail with `owner_mismatch`.
  `identity recover` updates the profiles of each stack it is applied to. On another machine,
  run `stack edit --expect-owner` with the new DID.
- Recovery works once per identity. Grants, access, group roles and ownership move;
  authorship records do not change.

### Sealed records

Content encrypted before it leaves your machine. The general commands handle them.

```sh
hstack key new club --sealing --shares 3/5
hstack type define --sealed com.example.club/sealed-note@1
hstack new com.example.club/sealed-note --of note --key club "Door code 4471"
hstack show 1k3…            # opened if you hold the key, else "(sealed)"
hstack edit 1k3…            # opened, edited, resealed, always version-checked
```

- `--of` names the type inside and `--key` the sealing key; `--key` may be left out when
  you hold one sealing key.
- Sealed content cannot be searched or filtered, and attached files are not sealed.
- A draft of a sealed record is plain text on this machine until committed or purged.
- An existing record is not sealed in place: its history would stay readable. Make a sealed
  one and `purge` the original.
- A sealing key reaches another member as words shown on one terminal and typed into
  another: `key split` and `key add`. `--shares 1/1` hands over the whole key.

### Help

| Command          | Example                  | Today   |
| ---------------- | ------------------------ | ------- |
| `help [command]` | `hstack help access add` | changed |
| `help --json`    | `hstack help --json`     | new     |
| `help guide`     | `hstack help guide`      | new     |

`help --json` lists every command with arguments, flags, needs and whether it writes, built
from the parser so it cannot drift. `help guide` is one page: this grammar, the contract,
the safety rules and recipes.

---

## Shared contract

### Output

- **stdout is the result. stderr is everything else**: warnings, and the one-line banner
  naming the stack and your standing before a write.
- Without `--json`: tables and short sentences. Text a command prints as a target can be
  pasted back as one.
- With `--json`: exactly one document on stdout, success or failure.

```ts
{ data: …, warnings: [{ code, message }], cursor?: string | null }   // success
{ error: { code, message, details? }, warnings: […] }                // failure
```

| Command kind         | `data`                                                                    |
| -------------------- | ------------------------------------------------------------------------- |
| One record           | The record as core has it: same field names, ISO 8601 times               |
| List                 | An array; `cursor` present, `null` when nothing follows                   |
| Several ids or stdin | `[{ id, ok, record?, version?, error? }]`, even when one id came from `-` |
| Other writes         | An object naming what changed                                             |

In the per-id shape a successful read carries `record`, as under "One record", and a
successful write carries `version`. One id given as an argument has the one-record shape.

`watch --json` is the exception: one change per line, each with its resume `cursor`.
A sealed record is given as stored, with `opened: { typeId, content }` added if readable.

### Errors and exit codes

| Exit | `error.code`                                                 | What to do                                                                                   |
| ---- | ------------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| 0    |                                                              |                                                                                              |
| 1    | `network`, `timeout`, `internal`                             | Retry or report                                                                              |
| 2    | `usage`, `bad_request`                                       | Fix the command                                                                              |
| 3    | `not_found`                                                  |                                                                                              |
| 4    | `permission`, `auth`, `owner_mismatch`, `invalid_delegation` | Sign in differently or ask                                                                   |
| 5    | `version_conflict`                                           | Read again, then retry                                                                       |
| 6    | `conflict`, `schema_drift`, `migration`                      | Change what you are asking for                                                               |
| 7    | `validation`, `payload_too_large`                            | Fix the content                                                                              |
| 8    | `no_terminal`, `confirmation_required`                       | Run at a terminal, or add the flag the message names: `--yes`, or `--fingerprint` for a plan |
| 9    | `unsupported`                                                | This stack cannot do it                                                                      |
| 10   | `partial`                                                    | One or more ids failed, or all of them. Read the per-id results                              |

Codes core and the server define keep their names and messages; the rest are the CLI's.
The server's handshake codes (`invalid_did`, `unknown_nonce`, `expired_nonce`,
`invalid_signature`) are reported as `auth`, with the server's code in `details`.
`partial` is an exit status only: `data` still holds the per-id results. The CLI does not
reword a refusal or guess a permission in advance.

### Warnings

Something succeeded but needs a look: access on a local file, a truncated list, files left
behind by a purge, a file that could not be attached. Each has a stable `code` and never
changes the exit status.

### Paging

- `ls` returns 50 by default. `--limit <n>` or `all`; the CLI follows cursors to fill it.
- `ls --ids` returns every id unless `--limit` is given, since the ids are usually going to another
  command. It reads them all before printing any, so a read that fails partway prints none.
- A cut list always says so: a warning, and `cursor` to continue with `--cursor`. Without `--json`
  the warning comes after the list, on stderr, with both commands complete and ready to paste:

  ```
  Showing 50. There are more.
    Next page:   hstack ls note --tag trip --cursor eyJ2Ijox…
    Everything:  hstack ls note --tag trip --limit all
  ```

- Core can give a cursor with nothing after it, so the CLI looks ahead before it says there are more.
- `ls` never opens a pager, so it acts the same in a script. To scroll: `hstack ls --limit all | less`.
- `log`, `file ls` and other lists read to the end unless `--limit` is given: a shortened
  history is a wrong answer.
- The end is `cursor: null`, never a short page. There are no totals: core gives none, since a count
  could reveal records you may not read.

### Writes and versions

- `--if-version` is optional on flag writes; a patch leaves unnamed fields alone anyway.
  Drafts and sealed edits are always checked.
- Access, tags, links, files and moves do not change `version`, so a version check guards
  against changed content, not against one another. Those commands report what the record now
  says, and `no change` if it already did.
- With several ids, each is tried; one failure does not stop the rest.

### Times

A time is `2026-12-31`, a full ISO 8601 time, or a duration `30m`, `12h`, `7d`, `2w`. A
duration counts back for `--since`, `--until`, `--updated-since` and `--updated-until`, and forward
for `--expires`. A date without an
offset is local.

### Input

- Stdin is read only where `-` is written, once per command: `--data -`, `--body-file -`,
  a `<manifest>` or schema `<file>`, or ids.
- Ids from stdin are one per line.
- No command reads stdin or prompts unless the rules above say so.

### Confirmation

Permanent actions: `purge`, `file purge`, `draft purge` (not `--stale`), `key purge`,
`identity set-successor`, `identity recover`.

- At a terminal they say what will be lost and ask.
- Without one, or with ids on stdin, they fail with `confirmation_required` unless given `--yes`.
- Nothing else asks for confirmation. `app install` and `request approve` ask you to review
  a plan, which `--fingerprint` answers and `--yes` does not.

---

## Safety rules

| Rule                                                      | How it shows                                                                                                                                                                                                                                                            |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Recovery phrases: shown and typed on a real terminal only | `identity new`, `identity login`, `identity approve`, `identity recover`, `key new --identity`, `key new --sealing --shares`, `key add`, `key split`, `--as-identity` refuse without one. No flag, variable, file or JSON carries a phrase; `--json` is refused on them |
| Private and sealing keys are never printed                | No `key` command shows one. The only words form is a phrase, under the rule above                                                                                                                                                                                       |
| Tokens are never stored in the config                     | `stack add --token-env` keeps the name; `token new` prints once. `identity login` keeps its token in an owner-only file in the state directory, for one stack and at most 7 days                                                                                        |
| An install applies only the plan reviewed                 | `app install`, `request approve` apply by fingerprint; a changed plan is a `conflict`                                                                                                                                                                                   |
| Permanent actions are named, never a default              | `purge` is its own verb, on every noun; `rm` never destroys                                                                                                                                                                                                             |
| Everything else works without a terminal and never waits  | [Input](#input), [Confirmation](#confirmation); `new`/`edit` refuse rather than open an editor                                                                                                                                                                          |
| `anyone` and `authenticated` are spelled by the person    | Only literal values of `--to`; no default, alias or shorthand produces them                                                                                                                                                                                             |
| Core decides permission                                   | No command pre-checks or computes it; refusals are core's own                                                                                                                                                                                                           |

Secrets at rest follow `design.md`: key files, and login tokens, are `0600`.

---

## Capability table

| Capability                                    | Command                                                                      | Conditions                                                                                  |
| --------------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| **Setup**                                     |                                                                              |                                                                                             |
| Create a local stack with its owner           | `stack new`                                                                  |                                                                                             |
| Copy a whole stack to a new file              | `stack copy`                                                                 | Hosted source: owner, and file listing                                                      |
| Profiles                                      | `stack add\|ls\|use\|rm`                                                     |                                                                                             |
| Sign in with a key or a token from a variable | `stack add --key`, `--token-env`                                             | Hosted                                                                                      |
| Which stack, who you are, what it supports    | `stack show`                                                                 |                                                                                             |
| **Records**                                   |                                                                              |                                                                                             |
| Create, change                                | `new`, `edit`                                                                |                                                                                             |
| Move                                          | `edit --in`                                                                  |                                                                                             |
| Delete, undelete, purge                       | `rm`, `undelete`, `purge`                                                    | Purge is owner only                                                                         |
| Filters and sorts                             | [`ls`](#filters)                                                             | Content and search filters depend on the stack                                              |
| `contentByType`, `contentFieldByType`         | Left out                                                                     | Built from migration functions, which the CLI lacks; `content.<field>` covers sorting       |
| `presentAt: latest`                           | Left out                                                                     | Same: no migration functions                                                                |
| Paging                                        | `--limit`, `--cursor`                                                        |                                                                                             |
| Unlisted records                              | `new`/`edit --unlisted`, `--listed`, `ls --include-unlisted`                 | Changing: owner or creator, not a device key. Listing them: owner only                      |
| Version history, read an old version          | `log`, `show --version`                                                      | Needs write access                                                                          |
| Go back to a version                          | `revert`                                                                     |                                                                                             |
| Change journal                                | `log`                                                                        | Needs write access                                                                          |
| Migrate one record                            | `migrate`                                                                    | Owner, or an installed app in its own types                                                 |
| Follow changes                                | `watch`                                                                      | Server with a change feed                                                                   |
| **Files**                                     |                                                                              |                                                                                             |
| Attach, detach, list                          | `file add\|rm\|ls`                                                           |                                                                                             |
| Download, upload alone                        | `file get`, `file new`                                                       |                                                                                             |
| Erase, collect garbage                        | `file ls --unused`, `file purge`                                             | Owner only. Files with no metadata record are found only where the stack can list its files |
| **Types**                                     |                                                                              |                                                                                             |
| List, show, define, commons, compatibility    | `type ls\|show\|define\|check`                                               | Defining is owner only                                                                      |
| **Access**                                    |                                                                              |                                                                                             |
| Permissions, type grants                      | `access`                                                                     | Enforced only when hosted; grants are owner only                                            |
| People's cards                                | `new _entity`, `edit`, `ls _entity`                                          |                                                                                             |
| Groups and roles                              | `new _group`, `member`                                                       |                                                                                             |
| The stack's roster                            | `stack edit --roster`, `stack show`                                          | Owner only to set                                                                           |
| Governance log                                | `log --governance`                                                           | A roster; owner or member; not a device key                                                 |
| Charters and ballots                          | `charter`                                                                    | Enforced only when hosted                                                                   |
| **Apps**                                      |                                                                              |                                                                                             |
| Plan, install                                 | `app plan`, `app install`; `request` when hosted                             | Plan/install by manifest is local only                                                      |
| List, uninstall                               | `app ls`, `app uninstall`                                                    |                                                                                             |
| Ask to be installed                           | `request new`                                                                | Server taking install requests                                                              |
| Review, approve, decline                      | `request`                                                                    | Server; owner                                                                               |
| Server tokens                                 | `token`                                                                      | Server; owner                                                                               |
| **Identity**                                  |                                                                              |                                                                                             |
| Keys                                          | `key`                                                                        |                                                                                             |
| Identities with recovery phrases              | `identity new\|ls\|show`                                                     | Terminal to create                                                                          |
| Act as the identity itself                    | `--as-identity`, `identity login\|logout`                                    | Terminal; login is for a server                                                             |
| Add a device                                  | `key new --identity`, `identity approve`                                     | Terminal                                                                                    |
| Issue, inspect, use, revoke delegations       | `delegation new\|show`, `stack add --delegation`, `delegation revoke`        | Server accepting delegations; revoke is owner                                               |
| Recovery by succession                        | `identity set-successor`, `identity recover`                                 | Successor file, commitment recorded beforehand; once only                                   |
| Sealing keys, shares, sealed records          | `key new --sealing`, `key split\|add`, `new --of`                            |                                                                                             |
| **Help**                                      |                                                                              |                                                                                             |
| Machine-readable listing, agent guide         | `help --json`, `help guide`                                                  |                                                                                             |
| **Out of scope**                              | Running a server, syncing, bulk migration by function, full-screen interface |                                                                                             |

### Dedicated commands over records

The general commands reach the records below wherever core lets them be written (`_config`
is never listed, and `_succession` is written only by a succession). A dedicated
command is here for one of: **K**, it holds knowledge you would otherwise need; **M**, it
prevents a dangerous mistake.

| Command                             | Record                   | Why general commands are not enough                                                          |
| ----------------------------------- | ------------------------ | -------------------------------------------------------------------------------------------- |
| `access` (records)                  | permissions              | M: not content; core writes them one element at a time, so `edit` cannot without overwriting |
| `access --type`                     | `_grant`                 | K, M: grantee shape, action names, matching the right grants to withdraw                     |
| `tag`, `link`                       | associations             | K: not content; safe under two writers only element by element                               |
| `file`                              | `_attachment`            | K: bytes, hashes and the reference that keeps a file alive                                   |
| `member`                            | `_group` links           | M: a role change is two edges in one write; split, it trips the last-admin and charter rules |
| `stack edit --roster`               | `_config`                | K: the field, and the read access it does not give                                           |
| `charter`                           | `_charter`, polls        | K: templates and the option id that makes a ballot count                                     |
| `app`                               | `_install`               | M: an install is types, a card and grants together, applied as one reviewed plan             |
| `delegation revoke`                 | `_revocation`            | K: finds the id in a delegation file                                                         |
| `identity set-successor`, `recover` | `_entity`, `_succession` | M: permanent; `_succession` cannot be written any other way                                  |

---

## Changes from today

No aliases are kept.

| Today                                         | Becomes                                     | How           |
| --------------------------------------------- | ------------------------------------------- | ------------- |
| `--stack`                                     | `-s, --stack`                               | kept          |
| `--version` (the CLI's)                       | `-V`                                        | renamed       |
| `stack add <name> --path\|--url`              | `stack add <name> <path\|url>`              | kept, changed |
| `stack add --expected-owner`                  | `--expect-owner`                            | renamed       |
| `stack ls`, `stack use`, `stack rm`           | same                                        | kept          |
| `types`                                       | `type ls`                                   | renamed       |
| `types show`, `types define`                  | `type show`, `type define`                  | renamed       |
| `ls [typeId]`                                 | `ls [type]`                                 | kept, changed |
| `ls` returning everything                     | 50, or all with `--limit all` or `--ids`    | changed       |
| `ls <typeId>` meaning one version, `--base`   | a type without `@n` is the family           | merged        |
| `ls --parent`, `--root`                       | `--in <id\|root>`                           | merged        |
| `ls --tag`, `--limit`                         | same                                        | kept          |
| `show`                                        | `show`; deleted needs `--include-deleted`   | kept, changed |
| `show --history`, `versions`                  | `log`                                       | merged        |
| `new`, `edit`                                 | same; content flags write without a draft   | kept, changed |
| `new --parent`                                | `--in`                                      | renamed       |
| `new --body <field>`                          | `--body-field` (`--body` is now the text)   | renamed       |
| `new --id`, `--minimal`, `--explorer`         | same                                        | kept          |
| `-c, --commit`                                | same                                        | kept          |
| `--wait`, `--no-wait`                         | decided by the editor; `--commit` waits     | removed       |
| `status`                                      | `draft ls`                                  | renamed       |
| `commit [id]`                                 | same                                        | kept          |
| `commit --force`                              | `commit --if-version`                       | changed       |
| `discard [id] [--stale]`                      | `draft purge`                               | renamed       |
| `rm`                                          | `rm`                                        | kept, changed |
| `rm --hard`                                   | `purge`                                     | renamed       |
| `restore`                                     | `undelete`                                  | renamed       |
| `tag add`, `tag rm`                           | same; several tags, ids from stdin          | kept, changed |
| `link add`, `link rm`                         | same; bare record id accepted               | kept, changed |
| `perm add\|rm\|ls`                            | `access add\|rm\|ls <record>`               | merged        |
| `perm rm --to` with no bits                   | `access rm --to` without `--can`            | renamed       |
| `perm add --read --write`                     | `--can read,write`                          | renamed       |
| `grant add\|rm <type> <actions…>`, `grant ls` | `access add\|rm\|ls --type … --can`         | merged        |
| `attach add <id> --label --file`              | `file add <record> <path> [--label]`        | renamed       |
| `attach rm <id> --label --file-id`            | `file rm <record> <name\|fileId>`           | renamed       |
| `--to group:<id>/<role>`, `entity:<did>`      | `<id>/<role>` or `@name/<role>`; a bare DID | renamed       |
| `grant ls --to group:<id>/any`                | ask for `/member` and `/admin` separately   | removed       |
| `--json` printing bare values                 | the [envelope](#output)                     | changed       |

---

## Build order

Each step ships whole nouns, so the CLI stays coherent after it. A step updates
`design.md`, the README and `help`.

1. **Foundation:** open local stacks with `delegationVerifier()` from `@haverstack/ucan`, a
   new dependency. No new commands.
2. **Contract:** `--json` envelope, error codes, exit codes, `-V`, times, type names.
3. **Read:** `ls` filters and paging, `show --version`, `log`, `help --json`.
4. **Write:** content flags, `commit`, `draft`, `undelete`, `purge`, `revert`,
   several ids and `-`, confirmation.
5. **Parts and types:** `tag`, `link`, `file` (without `purge`, `--unused`), `type`. Makes
   `@haverstack/commons` a runtime dependency.
6. **Stacks:** `stack new\|show\|add\|copy`, `key` (signing), `--token-env`, `alias`.
   Until step 9, `stack new` needs `--owner`.
7. **Access:** `access` replaces `perm` and `grant`; `member`, `stack edit`,
   `log --governance`.
8. **Owner housekeeping:** `file purge`, `file ls --unused`, `migrate`, `watch`.
9. **Identity:** `identity`, `key new --identity`, `--as-identity`, `delegation`. Adds
   `@haverstack/keys`. `identity login` needs the token a sign-in returns, which `APIAdapter`
   keeps to itself, so the CLI does that handshake with `@haverstack/core/wire`.
10. **Apps:** `app`, `request`, `token`. The server's request and token routes are not in
    `APIAdapter`, so the CLI calls them itself.
11. **Groups' extras:** `charter`, sealing keys and sealed records.
12. **`help guide`**, once there is a whole surface to guide.

---

## Why it is this way

**Writing without an editor.** `new` and `edit` take content by flag, argument or stdin.
A second pair would double the verbs for one difference, where the text comes from.

**The editor writes a draft; `commit` writes the stack.** Closing a window should not change
something other people can read, and saving on close fails with any editor that returns at once.
The price is a second command after the editor, which `--commit` removes for a short note. It is not
`save`, which is what you do in the editor, nor `publish`, which sounds like sharing.

**Restore, versions, history.** Three words for two ideas. `undelete` reverses a delete and
`revert` goes back to a version; `restore` could mean either. `log` is the one history, read
from the journal, which covers every change; `show --version` reads an old one.

**Top-level verbs, noun groups, self-listing nouns, git words.** Records are the default
noun; everything else is `noun verb`. No noun runs bare. A git word is used only
where it will not mislead: `commit` finishes a draft, `log` is the history, and `revert` adds a
version and rewrites nothing. `discard` and `status` became `draft purge` and `draft ls`, since a
draft is a thing like any other. Recording a successor is `identity set-successor`, so that
`commit` never names something permanent.

**`perm` and `grant`.** A person asks one question, who can do what, so there is one noun.
The subject tells the layers apart (a record, or `--type`), and `--can` keeps core's words
so the difference in precision stays visible.

**Stacks, profiles, keys, identities.** `stack` is about stacks, and a profile is only a saved
way to reach one, so it needs no noun: `stack edit` changes either. Keys are things on this
machine. Identities are people, whose own key is on paper and never stored here.

**Naming.** Record ids are whole: they are short, and prefixes collide by design. DIDs get
`@names` you assign. Cards' names are never looked up, because they are not unique and a
grantee with `create` on cards can write one.

**Device keys by default.** `identity new` leaves a device key, as core's model has it: a
lost laptop is then a revocation and not your one succession. The price is that sharing and
running a hosted stack need `--as-identity` or `identity login`. Local use pays nothing.

**`identity login`, not a stored identity key.** Someone who runs a group daily would otherwise
type the phrase for every admin action. Keeping the key on the machine would end that, against
core's advice, and make a stolen laptop cost the one succession. A login costs a phrase a week per
stack, and losing it is a token to revoke. It is not called `unlock`: no locked key is waiting here.

**`identity approve`.** A new or less trusted device should not need the phrase typed on it. The key
is made there, and only its DID and a delegation, neither secret, travel. Logging in from another
machine, and a hardware key, could later serve `identity login` without changing the command.

**System records in listings.** Core's query hides only deleted, unlisted and `_config`, so
that backups and reference checks miss nothing. A person listing their notes is doing neither,
and each upload, grant and install would add a row they did not write.

**`ls` stops at 50.** A listing should stay readable as a stack grows, and it always says when it
was cut. The price is that a script which wants every record must ask, with `--limit all`. `--ids` is
not cut: its ids feed another command, which would change the first 50 and look finished.

**`file ls --unused`, not a garbage collector.** Listing and erasing are already verbs, so a third
that did both would need its own flag to be destructive, one flag away from a routine report.

**Confirmation.** Only what cannot be undone, with `--yes` for scripts. Prompts on
reversible actions train people to say yes.

**Envelope for `--json`.** Warnings, cursors and errors need somewhere to live that does not
change the shape of a record.

**`purge`, not `rm --hard`.** Core's word, and a permanent act should not be one flag away
from a routine one.

**Differences from core's words.** `revert` (`restoreVersion`); `access` (permissions and
grants); `member` (roster associations); `tag`/`link`/`file` (association kinds); a
profile and an `@name` have no core equivalent.
