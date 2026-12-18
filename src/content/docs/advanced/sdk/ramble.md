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
- `read(targets=[...])`: `data` is `{target: content}`, decrypted when needed. `values=[...]` picks only some keys.
- `edit(target)`: returns the file to open (and whether it is encrypted); the editing itself is up to you.
- `find(find_term=..., tag=...)`: page names matching a term or a tag.
- `encrypt(target, keys=[...])`: encrypts the given keys of a page.
- `move(old, new)`, `delete(ramble)`: rename or remove pages and journals.
- `update_keys()`: re-encrypts every rambling with the current keys, after a rotation.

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
