---
title: "Roles Soul Development"
description: "Developing custom Ch-aOS Roles, implementing the 3-stage SDK lifecycle (get_context, delta, plan), managing secrets, and Pyinfra API integration."
---

In Ch-aOS, roles are Python classes that inherit from our base SDK `Role` class (`chaos.lib.roles.role.Role`). They leverage Pyinfra's [API mode](https://docs.pyinfra.com/en/3.x/api/reference.html) to orchestrate infrastructure, giving you the full power of Python and OOP.

This documentation covers everything you need to know about developing robust, declarative, and idempotent roles in Ch-aOS.

---

## The 3-Stage SDK Lifecycle

Ch-aOS roles are not just linear bash scripts. They adhere to a strict 3-stage lifecycle to ensure atomicity, clear change diffs, and deep execution tracking:

1. **`get_context(state, host, chobolo, secrets)`**: Gathers remote facts from the target host (e.g. installed packages, user accounts, files, directory state).

2. **`delta(context)`**: Compares the host context against the desired state defined in your Ch-obolo. Returns a `Delta` object containing `to_add` and `to_remove`.

3. **`plan(state, host, delta)`**: Enqueues Pyinfra operations onto the execution graph based on the computed delta.

By adhering to this lifecycle, your role supports accurate dry-runs (`--dry`), live diff inspection, fast parallel fact gathering, and comprehensive telemetry in the [Logbook](../advanced/logbook.md).

---

## Declaring and Implementing a Role

### 1. Register Entry Point in `pyproject.toml`

```toml
[project.entry-points."chaos.roles"]
my-role = "my_chaos_soul.roles:MyAwesomeRole"
```

### 2. Implement the Role Class

```python
# src/my_chaos_soul/roles.py
from typing import Any
from pyinfra.api.host import Host
from pyinfra.api.state import State
from pyinfra.api.operation import add_op
from pyinfra.operations import server, files
from pyinfra.facts.files import Directory, File

from chaos.sdk.core import Delta, ResultPayload
from chaos.sdk.souls import Role


class MyAwesomeRole(Role):
    name = "my-role"
    needs_secrets = True
    necessary_chobolo_keys = ["my_role_dirs"]
    necessary_secret_dict_keys = ["api_token"]

    def get_context(
        self,
        state: State,
        host: Host,
        chobolo: dict[str, Any] = {},
        secrets: dict[str, Any] = {},
    ) -> dict[str, Any]:
        """Fetch current state from the remote host using facts."""
        existing_dirs = []
        target_dirs = chobolo.get("my_role_dirs", [])

        for dir_path in target_dirs:
            if host.get_fact(Directory, path=dir_path):
                existing_dirs.append(dir_path)

        return {
            "existing_dirs": existing_dirs,
            "target_dirs": target_dirs,
        }

    def delta(self, context: dict[str, Any] = {}) -> Delta:
        """Compute the diff between actual host state and desired state."""
        target = set(context.get("target_dirs", []))
        existing = set(context.get("existing_dirs", []))

        to_create = list(target - existing)
        to_delete = []

        return Delta(
            to_add={"dirs": to_create},
            to_remove={"dirs": to_delete},
            metadata={},
        )

    def plan(
        self,
        state: State,
        host: Host,
        delta: Delta = Delta(),
    ) -> ResultPayload:
        """Stack Pyinfra operations based on the calculated delta."""
        for d in delta.to_add.get("dirs", []):
            add_op(
                state,
                files.directory,
                name=f"Create directory {d}",
                path=d,
                present=True,
                user="root",
                mode="755",
            )

        return ResultPayload(
            success=True,
            message=["Directories planned successfully"],
            error=[],
            data={},
        )
```

---

## Simplified Direct Roles

If you are developing a simple utility role and do not require pre-computed diff calculations:

```python
from pyinfra.api.operation import add_op
from pyinfra.operations import server
from chaos.sdk.core import ResultPayload
from chaos.sdk.souls import Role


class MySimpleRole(Role):
    name = "my-simple-role"

    def plan(self, state, host, delta):
        add_op(
            state,
            server.shell,
            name="Run simple update command",
            commands=["apt-get update -y"],
        )
        return ResultPayload(success=True, message=["Done!"])
```

:::caution[Why the 3-Stage Lifecycle is Recommended]
While skipping `get_context` and `delta` is allowed, adhering to the 3-stage lifecycle gives you:
1. **Accurate Dry-Runs**: Users can preview changes without altering target systems.
2. **Parallel Context Gathering**: Ch-aOS gathers facts across all fleet hosts simultaneously before execution.
3. **Structured Audit Logs**: Fact histories and configuration diffs are automatically captured in the [Logbook](../advanced/logbook.md).
:::

---

## Declaring Secrets

Roles (`necessary_secret_dict_keys`) and Isles (`secrets_needed`) declare the secrets they depend on. Each entry is either a plain key or a `SecretRequirement`:

```python
from chaos.sdk.secrets import SecretRequirement

necessary_secret_dict_keys = [
    "db.password",  # plain key: required, no extra metadata
    SecretRequirement(
        key="api_token",
        description="API token for X (Settings -> Tokens).",  # shown in prompts and errors
        pattern=r"tok_[A-Za-z0-9]{32}",  # validated before running; the value is never printed
        aliases=["x.token"],  # other keys accepted in secrets.yml, tried in order
    ),
    SecretRequirement(key="verify_tls", required=False, default=True),
    SecretRequirement(key="cluster_token", generate="hex:32"),  # or {"type": "password", "length": 24}
]
```

| Field | Meaning |
| :--- | :--- |
| `key` | The key exactly as written in `secrets.yml`. Only `.` nests (`"db.password"` is `db: {password: ...}`); `"."` is the whole file. For Isles it is also the Pulumi config key. |
| `description` | What the secret is and where to get it. |
| `required` | When `False`, a missing secret is not an error: `default` is used if set, otherwise the key is left out. |
| `default` | Value for an optional secret that is missing. |
| `pattern` | Regex the value must fully match. |
| `generate` | How the value can be generated, as a short form (`"uuid"`, `"hex:32"`, `"password:24"`) or a mapping with the generator's `type` and options. Generators: `password` (`length`, `charset`: `alphanumeric`/`safe`/`ascii`), `hex` (`bytes`), `base64` (`bytes`), `uuid`, `ssh_private_key` (`algorithm`: `ed25519`/`rsa`, `bits`). Use it with `chaos secrets set <key> --generate <spec>`. |
| `aliases` | Alternative keys, looked up with the same rule. |
| `as_file` | `"file"` or `"pipe"`: hand the value out as a path instead. Only `SecretsClient.resolve` honors it for now (see [Secrets as paths](../advanced/sdk/secrets.md#secrets-as-paths-as_file)); Roles, Isles, preflight and sync ignore it. |
| `type` | The value's type: `str`, `int`, `float`, `bool`, `list` or `dict`. Checked strictly, nothing is converted: a stored `"5432"` is not an `int`, and a `bool` is not an `int` (an `int` is fine as a `float`). A `default` must have it, and so must what `generate` makes (`str`, or `dict` for `ssh_private_key`): a mismatch is refused when the secret is declared. When two declarations of the same key disagree, the first one wins and a warning is logged. |

Roles and Isles resolve secrets with exactly the same rule, and every missing or malformed secret is reported at once.

## Running a role without packaging it

While you write a role, you don't need to package and install it to try it: point `chaos apply` at the file and the class.

```bash
chaos apply ./my_role.py:MyRole --dry
```

From Python, pass the class or an instance (with whatever arguments its `__init__` takes) straight to `ApplyClient().run(tags=[...])`; see the [SDK](../advanced/sdk/apply.md). In the logbook, each role is recorded with its name and class.

## SDK Tips & Best Practices

1. **Immediate Execution during Context Gathering**: If you need to evaluate dynamic system conditions before generating the plan, you can query facts immediately using `host.get_fact(Command, 'command')` inside `get_context()`.

2. **Declarative Idempotency**: Always calculate changes in `delta()` using sets (`target - existing`). This ensures your role only runs operations when actual differences exist.

3. **Secret Injection**: Set `needs_secrets = True` and `necessary_secret_dict_keys = ["my_key"]` (or `SecretRequirement` objects, see [Declaring Secrets](#declaring-secrets)) on the class. Ch-aOS will ensure decrypted secrets are safely injected in-memory into the `secrets` dictionary passed to `get_context()`.
