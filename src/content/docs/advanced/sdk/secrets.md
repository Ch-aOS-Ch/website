---
title: "Secrets"
---

`SecretsClient` works with the encrypted secrets file (SOPS) and the keys that can decrypt it. Values are never printed and never passed through process arguments: they go through stdin and memory only.

## Reading

```python
from chaos.sdk.secrets import SecretsClient

secrets = SecretsClient(team="acme.devops.prod")

token = secrets.get("rke2_token").data                      # one value
creds = secrets.get(["db.user", "db.password"]).data        # {key: value}
port = secrets.get("db.port", default="5432").data          # fallback when missing
certs = secrets.get(["cert.pem", "cert.pub"], default=None).data          # {key: value}, value defaults to None
```

- `get(keys, default=...)`: a `str` key returns the value, a list returns `{key: value}`. A missing key fails the call, unless you give a `default`.

- `cat(keys)`: the same lookup, as `data["values"]`, a list of `(key, value)` pairs.

- `get_all()`: the whole decrypted file (already parsed as a dict).

- `has(key)`: whether the key exists. It reads the encrypted file only, so it needs no decryption keys at all.

Keys are paths: `db.password` is `password` inside `db`. Only the dot nests, so literal keys like `proxmoxve:apiToken` work as they are written in the file.

## Writing

```python
from chaos.sdk.secrets import SecretsClient

secrets = SecretsClient(team="acme.dev.ops")

secrets.set_value("api.token", value="s3cr3t")
secrets.set_value("rke2_token", generate="hex:32")
secrets.set_value("db.password", generate={"type": "password", "length": 40}, overwrite=True)
```

`set_value` writes one key: the `value` you give, or one made by a generator. Existing keys are only replaced with `overwrite=True`. The file is decrypted once, changed in memory and encrypted once, then swapped atomically.

Generators, as a short form (`"hex:32"`) or a mapping:

| Type | Options |
|---|---|
| `password` | `length` (default 32), `charset` (`alphanumeric`, `safe` or `ascii`) |
| `hex` | `bytes` (default 32, so 64 characters) |
| `base64` | `bytes` (default 32, so 44 characters) |
| `uuid` | none (its just an UUID4) |
| `ssh_private_key` | `algorithm` (`ed25519` by default (will change to a post-quantum solution once that's available and stable), or `rsa`), `bits` (rsa only). Stores both the private and the public key. |

## One key lookup for many calls

Fetching decryption keys can be slow (a password manager CLI, a Vault login). `session()` fetches them once and reuses them for every call inside the block:

```python
from chaos.sdk.secrets import SecretsClient

with SecretsClient(team="acme.dev.ops", providers=["bw.age"]).session() as sec:
    sec.set_value("api.token", generate="hex:32")
    token = sec.get("api.token").data
```

Be careful with this, as decryption keys will remain in memory as long as the block lives.

## Syncing what Roles and Isles declare

Roles and Pelago Isles declare the secrets they need. `sync` creates the ones that are missing: the ones with a generator are generated (only if you say so), the others are asked for.

```python
import os

from chaos.sdk.secrets import SecretsClient

secrets = SecretsClient(team="acme.dev.ops")
params = {"roles": ["rke2"], "stacks": ["dev"]}

request = secrets.gather("sync", **params)
for field in request.fields if request else []:
    if field.name == "generate_missing":
        params["generate_missing"] = True
    elif field.name == "values":
        key = field.metadata["key"]
        params.setdefault("values", {})[key] = os.environ[key.upper().replace(".", "_")]

result = secrets.sync(**params)
```

`generate_missing` is never turned on for you, not even by `i_know_what_im_doing`: generating and saving secrets is always an explicit answer.

## Keys and the sops configuration

```python
from chaos.sdk.secrets import SecretsClient

secrets = SecretsClient(team="acme.dev.ops", skip_rambles=True)

print(secrets.list_keys(type="age").data)
secrets.rotate_add(type="age", keys=["age1..."], update_confirmed=True)
secrets.rotate_remove(type="age", keys=["age1old..."], update_confirmed=True)
secrets.set_shamir(index=0, share=2, confirmed=True)
secrets.reencrypt()
```

- `rotate_add` / `rotate_remove` add or remove recipients of a creation rule (`index`), or of a key group (`group_index`, or a new one with `create=True`). With `update_confirmed=True` the secrets (and rambles) are re-encrypted right away.

- `set_shamir` sets how many key groups are needed to decrypt (`share=0` removes it).

- `reencrypt` re-encrypts with whatever keys the sops configuration has now.

- `encrypt(file=...)` encrypts any file in place with the sops configuration.

- `export_keys` / `import_keys` move keys to and from a password manager (see `SecretsExportPayload` and `SecretsImportPayload`).

The ones that change files have questions: check `gather("rotate_add" | "rotate_remove" | "set_shamir" | "import_keys", ...)` first if you want to confirm with a human.
