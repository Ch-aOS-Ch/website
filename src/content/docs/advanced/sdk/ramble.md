---
title: "Ramble"
---

`RambleClient` manages rambles: YAML notes grouped in journals (`journal.page`), optionally encrypted with your team's keys.

```python
from chaos.sdk.ramble import RambleClient

ramble = RambleClient(team="acme.dev.ops")

ramble.create(target="runbooks.db-restore", content="concept: Restoring the DB\nwhat: ...\n")
ramble.encrypt(target="runbooks.db-restore", keys=["password"])

page = ramble.read(targets=["runbooks.db-restore"]).data
found = ramble.find(tag="database").data
ramble.move(old="runbooks.db-restore", new="runbooks.postgres-restore")
```

- `create(target, content=...)`: creates a journal, or a page inside one. Without `content` you get an empty page to fill (the CLI opens your editor on it).
- `read(targets=[...], session=...)`: `data` is `{target: content}`, decrypted when needed. `values=[...]` picks only some keys.
- `edit(target)`: returns the file to open (and whether it is encrypted); the editing itself is up to you.
- `find(find_term=..., tag=..., session=...)`: page names matching a term or a tag.
- `encrypt(target, keys=[...], session=...)`: encrypts the given keys of a page.
- `move(old, new)`, `delete(ramble)`: rename or remove pages and journals.
- `update_keys(session=...)`: re-encrypts every rambling with the current keys, after a rotation.

## Questions

`gather("create" | "edit" | "read" | "delete", **params)`:

- `delete` and `create` (over an existing page) ask for `confirmed`.
- `edit` and `read` ask which page you meant when you pass just a journal: the choices are full `journal.page` names. In `read`, each answer replaces one item of `targets` (`field.metadata["index"]`).

```python
from chaos.sdk.ramble import RambleClient

ramble = RambleClient()
params = {"targets": ["runbooks"]}

request = ramble.gather("read", **params)
for field in request.fields if request else []:
    params["targets"][field.metadata["index"]] = field.choices[0]

pages = ramble.read(**params).data
```

## Use cases

### Automated incident or deploy runbook recording

Create a structured YAML note from a deployment script and encrypt only the sensitive keys while leaving metadata searchable:

```python
from chaos.sdk import Chaos

chaos = Chaos(team="acme.dev.ops", providers=["bw.age"])
note = (
    "title: Release 2.4.0\n"
    "tags: [release, prod]\n"
    "recovery_token: temporary-token\n"
)

with chaos.secrets.session() as sec:
    chaos.ramble.create(target="releases.v2-4-0", content=note, confirmed=True).unwrap()
    chaos.ramble.encrypt(
        target="releases.v2-4-0", keys=["recovery_token"], session=sec.key_session
    ).unwrap()
```

### Searching and reading encrypted runbooks in one key session

Reuse a `KeySession` from `SecretsClient.session()` across `find()` and `read()` so decryption keys are fetched once even when searching many encrypted pages:

```python
from chaos.sdk import Chaos

chaos = Chaos(team="acme.dev.ops", providers=["bw.age"])

with chaos.secrets.session() as sec:
    matches = chaos.ramble.find(tag="database", session=sec.key_session).unwrap()
    if matches:
        pages = chaos.ramble.read(targets=matches, session=sec.key_session).unwrap()
```
