---
title: "Managing Secrets via the Lib"
description: "Programmatic secrets management, in-memory decryption, and key rotation using the Ch-aOS Lib."
---

Handling secrets programmatically can be delicate. You want to enforce strict encryption, prevent credential leakage into logs or stack traces, and eliminate unencrypted plaintext files from disk.

The Ch-aOS Lib exposes its complete cryptographic engine directly to your Python applications, allowing you to decrypt YAML/JSON secrets files on the fly, fetch keys from external providers (Bitwarden, Doppler, Infisical, 1Password), and manage key rotation programmatically.

---

## The Secrets Context (`SecretsContext`)

Every secret operation in the Lib is parameterized through a `SecretsContext` DTO. This payload defines the environment, team scope, file overrides, and ephemeral provider configuration.

```python
from chaos.sdk.core import ProviderConfigPayload, ProviderSpec, SecretsContext

# 1. Standard context for local workspace
local_context = SecretsContext(
    team=None,
    sops_file_override=None,
    secrets_file_override=None,
    i_know_what_im_doing=True # Skips interactive confirmation prompts
)

# 2. Context with a configured provider profile (e.g. Bitwarden via alias)
provider_cfg = ProviderConfigPayload(
    specs=["bw.age"],  # profile name resolved from ~/.config/chaos/config.yml
)

# 3. Context with an explicit provider item (e.g. Doppler or 1Password)
advanced_context = SecretsContext(
    team="my_company.my_team.backend",
    provider_config=ProviderConfigPayload(
        specs=[ProviderSpec(provider="dp", item_id="core-infra/prd/AGE_KEY", key_type="age")]
    ),
    i_know_what_im_doing=True,
)
```

The same specs can be written as strings, the way the CLI's `-p` takes them: `"dp.age:core-infra/prd/AGE_KEY"` for a given item, `"dp.age"` for the item in your `secret_providers` config, or `"default"`. And `provider` doesn't have to be a name: a `Provider` instance you built yourself is used as is, instead of being loaded by name: `ProviderSpec(provider=MyProvider(...), item_id="...", key_type="age")`.

---

## Decrypting Secrets on the Fly

The primary use case is decrypting secrets files directly into memory to instantiate runtime configurations without persisting credentials to disk.

The `decrypt_secrets` helper handles path resolution, provider authentication, volatile memory buffers, and SOPS execution under the hood:

```python
import omegaconf
from chaos.sdk.core import SecretsContext
from chaos.sdk.secrets import decrypt_secrets, get_sops_files

context = SecretsContext(team="my_company.my_team.backend")

# Resolve full file paths and global config
# This exists so we can use these loaded files
# in other operations (so you don't need to
#   re-load them, which is expensive (IO))
secrets_file, sops_file, global_config = get_sops_files(
    sops_file_override=context.sops_file_override,
    secrets_file_override=context.secrets_file_override,
    team=context.team
)

# Decrypt the file! Returns a ResultPayload whose `data` is the decrypted YAML/JSON string, kept in RAM
result = decrypt_secrets(
    secrets_file=secrets_file,
    sops_file=sops_file,
    context=context,
)

if result.success:
    # Parse into an OmegaConf dictionary
    secrets_dict = omegaconf.OmegaConf.create(result.data)
    print(f"Database Host: {secrets_dict.databases.primary.host}")
else:
    for err in result.error:
        print(f"[ERROR] {err}")
```

---

## Declared Secrets (`SecretRequirement`)

Roles (`necessary_secret_dict_keys`) and Isles (`secrets_needed`) declare the secrets they need as plain keys or `SecretRequirement` objects (description, optional/default, `pattern`, `aliases`, `generate`; see [Declaring Secrets](../../souls/roles.md#declaring-secrets)). Everything that consumes those declarations goes through the same helpers, so you can check them yourself:

```python
from chaos.sdk.secrets import (
    normalize_requirements,
    resolve_requirements,
    SecretRequirement,
)

requirements = normalize_requirements([
    "db.password",
    SecretRequirement(key="pin", pattern=r"\d{4}", description="4-digit PIN."),
])

# secrets_dict: the decrypted secrets (see above)
values, errors = resolve_requirements(secrets_dict, requirements)
# `values` maps each key to its value; `errors` lists every missing/malformed one (never the values)
```

To fill missing secrets that have a `generate` recipe instead of reporting them, use `resolve_or_generate`. The values are generated in memory and checked against `pattern`, and nothing is written. `requirement_from_spec` turns one loose spec (`None`, `"hex:32"`, `{"type": ...}`, a mapping of `SecretRequirement` fields, or a `SecretRequirement`) into a requirement for a key. Unknown fields are refused. Together they are what `SecretsClient.resolve` runs:

```python
from chaos.sdk.secrets import requirement_from_spec, resolve_or_generate

requirements = {
    "db.pass": requirement_from_spec("db.pass", {"generate": "password:32", "pattern": r".{32}"}),
    "api.url": requirement_from_spec("api.url", None),
}
values, errors = resolve_or_generate(secrets_dict, requirements)
```

Lookup is exact: only `.` nests, and `"."` is the whole file. `chaos.lib.secret_backends.preflight.contract_preflight` runs the same check over the **encrypted** file (SOPS never encrypts keys), so presence can be verified without any decryption key.

---

## Setting a Value

`handleSecSet` writes one value through the engine: the file is copied, the value is set on the copy with `sops set --value-stdin` (never in process arguments) and the copy atomically replaces the original. Only the new value changes in the file.

```python
from chaos.sdk.core import SecretsContext
from chaos.sdk.secrets import handleSecSet, SecretsSetPayload

context = SecretsContext(team="my_company.my_team.backend")

# A value you already have
handleSecSet(SecretsSetPayload(key="api.token", value=token, context=context))

# A generated one (same specs as `chaos secrets set --generate`)
result = handleSecSet(SecretsSetPayload(key="rke2_token", generate="hex:32", context=context))

# Existing keys are refused unless overwrite=True
handleSecSet(SecretsSetPayload(key="api.token", value=new_token, overwrite=True, context=context))
```

To write several values at once, call the engine directly: `get_crypto_engine().set_values(context, {"a.b": 1, "c": "x"}, on_event=print)` is all-or-nothing.

---

## Syncing Declared Secrets

`chaos secrets sync` follows the usual gather pattern: `gatherSecSync` says what it needs, you put the answers in the payload, and `handleSecSync` writes everything at once.

- A `generate_missing` boolean field, when some missing secrets have a `generate` recipe. Answer it with `payload.generate_missing`.
- One `secret` field per missing secret without a recipe, named after its key (its prompt carries the description). Answer them in `payload.values`.

```python
from chaos.sdk.core import SecretsContext
from chaos.sdk.secrets import SecretsSyncPayload, gatherSecSync, handleSecSync

payload = SecretsSyncPayload(roles=["rke2"], stacks=["prod"], context=SecretsContext())

request = gatherSecSync(payload)  # reads the encrypted file only: no keys needed
for field in request.fields if request else []:
    if field.name == "generate_missing":
        payload.generate_missing = True
    else:
        payload.values[field.name] = my_vault.read(field.name)

result = handleSecSync(payload)
print(result.data["written"], result.data["pending"], result.error)
```

Nothing is written for what was not answered: generatable secrets left unsaved are listed in `result.message` and `result.data["pending"]`.

`apply` and `provision` use the same field: `gather_apply` and `gather_provision` add `generate_missing` when a declared secret is missing and has a recipe, and `prepare_role_secrets` / `prepare_isle_secrets` only write when `ApplyPayload.generate_missing` / `PelagoPayload.generate_missing` is True. Under the hood they all call `chaos.lib.secret_backends.sync.sync_secrets(context, declared, secrets, generate=..., provided=...)`.

---

## Secret Generators

`generate` specs are resolved by `chaos.lib.secret_backends.generators.factory`:

```python
from chaos.sdk.secrets import generate_value

generate_value("hex:32")                                              # like `openssl rand -hex 32`
generate_value("password:24")
generate_value({"type": "password", "length": 24, "charset": "ascii"})
generate_value("ssh_private_key")                                     # {"private": ..., "public": ...}
```

Built-in types: `password` (`length`, `charset`: `alphanumeric`/`safe`/`ascii`), `hex` (`bytes`), `base64` (`bytes`), `uuid` and `ssh_private_key` (`algorithm`: `ed25519`/`rsa`, `bits`).

To add a type, create `chaos/lib/secret_backends/generators/<type>.py` with a `<Type>Generator` class (e.g. `wireguard_private_key.py` → `WireguardPrivateKeyGenerator`). It is picked up by name, with no registration, and shows up in `chaos secrets set --generate <tab>`:

```python
from collections.abc import Mapping
from typing import Any

from chaos.lib.secret_backends.generators.generator import SecretGenerator, int_range


class HexGenerator(SecretGenerator):
    options = {"bytes": int}   # allowed options and their types
    shorthand = "bytes"        # what "hex:32" fills

    def _validate(self, options: Mapping[str, Any]) -> list[str]:
        return int_range(options, "bytes", 1, 4096)

    def generate(self, options: Mapping[str, Any]) -> str:
        import secrets

        return secrets.token_hex(options.get("bytes", 32))
```

Values are produced in memory only; `generate` may return a string or a `dict[str, str]` (stored as a mapping).

---

## Programmatic Key Rotation & Management

You can automate security workflows—such as adding a developer's public key upon onboarding or updating key groups in CI/CD pipelines—using the Lib handlers:

```python
from chaos.sdk.core import SecretsContext
from chaos.sdk.secrets import handleRotateAdd, SecretsRotatePayload

context = SecretsContext(
    team="my_company.my_team.backend",
    i_know_what_im_doing=True
)

# Define rotation payload for an Age public key
payload = SecretsRotatePayload(
    type="age",
    keys=["age1ql3z7hjy54pw3hyww5ayyfg7zqgvc7w3j2elw8zmrj2kg5sfn9aqmcac8p"],
    context=context,
    update_confirmed=True # Automatically re-encrypt all secret files
)

result = handleRotateAdd(payload)

if result.success:
    print("Key added and secrets re-encrypted successfully!")
    for msg in result.message:
        print(f"[INFO] {msg}")
else:
    print(f"Key rotation failed:")
    for err in result.error:
        print(f"[ERROR] {err}")
```

---

## Shamir's Secret Sharing Configuration

To configure Shamir $M$-of-$N$ threshold policies programmatically:

```python
from chaos.sdk.core import SecretsContext
from chaos.sdk.secrets import handleSetShamir, SecretsSetShamirPayload

context = SecretsContext(i_know_what_im_doing=True)

# Enforce a 2-of-N threshold on rule index 0
shamir_payload = SecretsSetShamirPayload(
    index=0,
    share=2,
    context=context,
    update_confirmed=True
)

result = handleSetShamir(shamir_payload)
if result.success:
    print("Shamir threshold successfully updated across all secrets!")
else:
    print(f"Failed to update Shamir threshold:")
    for err in result.error:
        print(f"[ERROR] {err}")
```

---

## Ephemeral Memory Guarantees

When using Secret Providers, the Lib wraps operations in ephemeral context managers (POSIX `/dev/shm` or temporary RAM disks on macOS). All credentials and private keys are wiped immediately after the operation concludes:

```python
from chaos.sdk.core import SecretsContext
from chaos.sdk.secrets import get_crypto_engine, SecretsPrintPayload

engine = get_crypto_engine()
payload = SecretsPrintPayload(
    context=SecretsContext(team="my_company.my_team"),
    as_json=True,
)

result = engine.decrypt(payload)
if result.success:
    # Decrypted content is available in result.data['dec']
    print("Decrypted payload loaded into memory.")
else:
    print(f"Decryption failed:")
    for err in result.error:
        print(f"[ERROR] {err}")
```
