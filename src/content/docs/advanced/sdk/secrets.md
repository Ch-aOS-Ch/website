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
token = secrets.get("api.token", generate="hex:32").data   # generated in memory when missing
```

- `get(keys, default=..., generate=...)`: a `str` key returns the value, a list returns `{key: value}`. A missing key fails the call, unless you give a `default` or a `generate` spec (not both). An empty list always fails.

- `cat(keys)`: the same lookup, as `data["values"]`, a list of `(key, value)` pairs.

- `get_all()`: the whole decrypted file (already parsed as a dict).

- `has(key)`: whether the key exists. It reads the encrypted file only, so it needs no decryption keys at all.

Keys are paths: `db.password` is `password` inside `db`. Only the dot nests, so literal keys like `proxmoxve:apiToken` work as they are written in the file.

### Exposing a secret at a path: `as_file`

Some libraries and CLI tools only accept a filesystem path (TLS certificates, SSH keys, service account JSON) rather than an in-memory string. `as_file(key, *, mode="file", filename="secret")` decrypts one secret, exposes it at a path for the duration of the `with` block without touching disk, and yields a `ResultPayload[SecretFile]`:

```python
import ssl
import subprocess

from chaos.sdk.secrets import SecretFile, SecretsClient

with SecretsClient(team="acme.devops.prod", providers=["bw.age"]).session() as sec:
    # Default mode="file": 0o600 file in RAM (/dev/shm or macOS RAM disk)
    with sec.as_file("tls.ca_cert", filename="ca.pem") as res:
        cert: SecretFile = res.unwrap()
        ssl_ctx = ssl.create_default_context(cafile=cert)  # SecretFile is os.PathLike

    # mode="pipe": single-read /dev/fd/N (Linux) or FIFO (macOS)
    with sec.as_file("db.ca_cert", mode="pipe") as res:
        f = res.unwrap()
        subprocess.run(["psql", f"sslrootcert={f.path}"], pass_fds=f.pass_fds)
```

- `mode="file"` (default): writes a `0o600` file in RAM (`/dev/shm` on Linux, RAM disk on macOS). It can be read any number of times (and `stat()`-ed) and is removed on exit. `filename` sets the file's basename inside the ephemeral directory (path separators and `.`/`..` are rejected).

- `mode="pipe"`: streams the secret through a pipe (`/dev/fd/N` on Linux) or a `0o600` FIFO (macOS) that can be read **once**. On Linux, the file descriptor only exists in the current process, so pass `pass_fds=f.pass_fds` to `subprocess.run` when a child process needs to open it.

- `SecretFile` (importable from `chaos.sdk.secrets`) carries `.path` and `.pass_fds`, and implements `os.PathLike` (`__fspath__`), so it can be passed directly where a path is expected.

- A `str` value is written as-is; any other type (mapping, list, number) is serialized as JSON.

- Failures (invalid `mode` or `filename`, missing/undecryptable secret, RAM file/pipe setup failure) yield `ResultPayload(success=False)` and leave nothing behind. Exceptions raised inside the `with` block propagate untouched while the RAM file or pipe is still cleaned up.

## Generating without saving

Sometimes you want a value whether or not it is in the file, without writing to it: a throwaway environment, a dry run, a test. `get(..., generate=spec)` and `resolve(specs)` fill missing keys with a generated value. `generate(spec)` makes one on its own.

```python
from chaos.sdk.secrets import SecretsClient

secrets = SecretsClient(team="acme.dev.ops")

pw = SecretsClient.generate("password:24")        # no file, no keys, no session

with secrets.session() as sec:
    one = sec.get("api.token", generate="hex:32").data
    many = sec.get(["db.user", "db.pass"], generate="password:24").data
```

- Only missing keys are generated, and each one gets its own value. With a list, `db.user` and `db.pass` never share a value, which is what `default=` would do.
- An invalid spec fails the call even when every key exists.
- **Nothing is saved.** Each run where the key is missing gives a new value. Use `set_value(key, generate=...)` or `sync(generate_missing=True)` to keep it.

### Each key with its own rules: `resolve`

`resolve` takes `{key: spec}` and turns each spec into a [`SecretRequirement`](../../souls/roles.md#declaring-secrets), so a key can have its own `type`, generator, `pattern`, `aliases` or `default`:

```python
with secrets.session() as sec:
    secs = sec.resolve({
        "db.pass": {"generate": {"type": "password", "length": 32}, "pattern": r".{32}"},
        "stripe.key": {"pattern": r"sk_(live|test)_\w+", "description": "Stripe dashboard > API keys."},
        "legacy.token": {"aliases": ["old.token"]},
        "smtp.relay": {"required": False, "default": "localhost"},
        "k2": "hex:32",
        "deploy": "ssh",
        "api.url": None,
    }).unwrap()
```

A spec can be:

| Spec | Means |
|---|---|
| `None` | Required, nothing to generate. |
| A `str` | A generate spec (`"hex:32"`, `"password:32"`, `"ssh"`). |
| A mapping | `SecretRequirement` fields: `type`, `generate`, `required`, `default`, `pattern`, `description`, `aliases`. Unknown fields are refused (it's `pattern`, not `regex`). A full generate recipe goes under `generate` (`{"generate": {"type": "password", "length": 32}}`); `type` is the value's type. |
| A `SecretRequirement` | Used as is. Its `key` must match. |

How each key is resolved:
- If it is missing and has `generate`, a value is generated and checked against `pattern`. The recipe wins over `required` and `default`.
- If it is missing without `generate`: a required key is an error, and an optional key takes its `default`. Without a default it is left out of the result: `default=None` means "no default", as in Roles and Isles.
- If it exists, it is checked against `type`, then against `pattern`.

`type` declares the value's type (`str`, `int`, `float`, `bool`, `list`, `dict`) and is checked strictly: nothing is converted, so a stored `"5432"` is not an `int`. That keeps the values in your vault typed the way your app reads them, with or without Ch-aOS in between. A `default` or a `generate` recipe that can't produce that type is refused up front.

Every spec is checked before decrypting, and every error is reported at once, naming the key (never the value). `specs` must be a **flat mapping** of dotted secret keys (`"db.pass"`, `"stripe.api_key"`, ...), not nested dicts — nested mappings are rejected as unknown `SecretRequirement` fields. As with `get(..., generate=)`, nothing is saved. An empty `specs` fails.

#### Loading a spec from disk: `resolve_path`

`resolve_path(path)` reads a `.yaml`/`.yml`, `.json`, or `.toml` spec file (accepting a `str` or `Path`, expanding `~`) and passes it straight to `resolve`:

```python
with secrets.session() as sec:
    creds = sec.resolve_path("specs.yaml").unwrap()
```

The same flat-mapping rule applies to `resolve_path`. In TOML, quote dotted keys so they stay flat (`"db.pass" = "password:32"`, `["stripe.api_key"]`). A nested group, which is the natural way to write it in YAML (`db:` with `pass:` under it), is refused before decrypting, and the error names the flat keys to use instead (`'db.pass'`). A missing file, an unknown extension, a parse error or a root that is not a mapping all come back as a failed result, never as an exception.

## Writing and deleting

```python
from chaos.sdk.secrets import SecretsClient

secrets = SecretsClient(team="acme.dev.ops")

secrets.set_value("api.token", value="s3cr3t")
secrets.set_value("rke2_token", generate="hex:32")
secrets.set_value("db.password", generate={"type": "password", "length": 40}, overwrite=True)

secrets.set_values(
    {"app.signing_key": secrets.generate("hex:32"), "db.user": "app"},
    overwrite=True,
)
secrets.delete_value("app.legacy_key", missing_ok=True)
secrets.delete_values(["old.a", "old.b"], missing_ok=True)
```

- `set_value(key, value=..., generate=..., overwrite=False)`: writes one key, either the given `value` or one made by a generator. Existing keys are only replaced with `overwrite=True`. The file is decrypted once, changed in memory and encrypted once, then swapped atomically.
- `set_values(values, overwrite=False)`: writes multiple `{key: value}` entries atomically in one rewrite. Refuses to overwrite any existing key unless `overwrite=True`, and fails if `values` is empty.
- `delete_value(key, missing_ok=False)` / `delete_values(keys, missing_ok=False)`: removes one or more keys atomically in one batch. Fails if a key is missing unless `missing_ok=True`.

Generators, as a short form (`"hex:32"`) or a mapping:

| Type | Aliases | Options |
|---|---|---|
| `password` | — | `length` (default 32), `charset` (`alphanumeric`, `safe` or `ascii`) |
| `hex` | — | `bytes` (default 32, so 64 characters) |
| `base64` | `b64` | `bytes` (default 32, so 44 characters) |
| `uuid` | — | none (it's just a UUID4) |
| `ssh_private_key` | `ssh`, `ssh_ed25519` | `algorithm` (`ed25519` by default (will change to a post-quantum solution once that's available and stable), or `rsa`), `bits` (rsa only). Returns `{"private": ..., "public": ...}` and stores both keys. |

## Preflight and validation

- `check(requirements, decrypt=False)`: validates declared requirements (an iterable of key strings, `SecretRequirement`s, or spec mappings, or a `{key: SecretRequirement}` mapping) against the secrets file. With `decrypt=False` (default), it runs a zero-key check against the plaintext SOPS key tree; with `decrypt=True`, it decrypts (reusing any open session) and also validates `type` and `pattern` regexes. Secret values are never included in the returned report.
- `preflight_keys(key_type="")`: inspects the sops configuration and configured providers to report which key types and provider challenges decryption will need, without decrypting.

## One key lookup for many calls

Fetching decryption keys can be slow (a password manager CLI, a Vault login). `session(on_event=...)` fetches them once and yields a scoped `SecretsClient` that reuses them for every call inside the block (thread-safe: it does not mutate the original client). Pass `on_event` (`Callable[[FetchEvent], None]`) to observe key-fetch events, and share `sec.key_session` with `ApplyClient.run`, `ProvisionClient.stack` or `RambleClient` calls via `session=`:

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

## Use cases

### App bootstrap from a spec file (no `.env`, no `os.environ`)

Commit a `specs.yaml` (or `.json` / `.toml`) declaring required vault keys, their types, optional defaults, regex patterns, and ephemeral generators:

```yaml
# specs.yaml
stripe.api_key:
  pattern: "^sk_(live|test)_\\w+$"
  description: "Stripe dashboard > API keys."
db.pass:
  generate: {type: password, length: 32}
db.port:
  type: int
  required: false
  default: 5432
api.token:
  generate: "hex:32"
  aliases: ["old.token"]
smtp.relay:
  required: false
  default: localhost
deploy.ssh: "ssh"
api.url: null
```

Then resolve everything in one decrypt straight into memory:

```python
from chaos.sdk.secrets import SecretsClient

with SecretsClient(team="acme.backend.prod", providers=["bw.age"]).session() as sec:
    creds = sec.resolve_path("specs.yaml").unwrap()

db_password = creds["db.pass"]
```

### Zero-key CI/CD gate on Pull Requests

Validate that every secret required by your app or Roles exists in `secrets.yml` **without giving the PR runner any decryption key** (`decrypt=False` reads only the plaintext SOPS key tree):

```python
from chaos.sdk.secrets import SecretRequirement, SecretsClient

sec = SecretsClient(secrets_file="./secrets.yml", sops_file="./.sops.yaml")
reqs = [
    SecretRequirement("stripe.api_key", pattern=r"^sk_live_\w+$"),
    SecretRequirement("rke2.token", generate="hex:32"),
]

# Runs on untrusted PRs with zero keys; pass decrypt=True on deploy jobs to also check patterns
report = sec.check(reqs, decrypt=False)
if not report.success:
    raise SystemExit("\n".join(report.error))
```

### Atomic batch rotation and cleanup

Rotate multiple credentials in one atomic SOPS rewrite and remove retired keys using a single multi-provider session:

```python
from chaos.sdk.secrets import SecretsClient

with SecretsClient(team="acme.infra.prod", providers=["dp.age", "bw.vault"]).session() as sec:
    sec.set_values(
        {
            "app.signing_key": sec.generate("hex:32"),
            "db.password": sec.generate({"type": "password", "length": 32}),
        },
        overwrite=True,
    ).unwrap()
    sec.delete_value("app.legacy_key", missing_ok=True).unwrap()
```
