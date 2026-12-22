---
title: "The Ch-aOS SDK"
---

The SDK is the Python face of Ch-aOS: everything the CLI does, as plain method calls that return data instead of printing it. It is not a wrapper around the CLI, actually, quite the opposite, `chaos apply`, `chaos secrets` and friends all use these same clients, so whatever works in your terminal works the same from your scripts.

## Getting started

The SDK is the `ch-aos` package (`chaos.sdk`). Its `apply` and `provision` extras bring pyinfra and Pulumi; without them, `Chaos().apply` and `Chaos().provision` raise `ModuleNotFoundError` saying which extra to install. It is not on PyPI yet: from a clone of the repository, use `pip install './packages/chaos-lib[all]'`. It ships its type hints (PEP 561), so type checkers like mypy and pyright read them.

```python
from chaos.sdk import Chaos

chaos = Chaos(team="acme.dev.ops")

token = chaos.secrets.get("rke2_token")
if token.success:
    print("got it!")
```

`Chaos` is the entry point. It holds the context every call uses (team, secrets and sops files, secret providers) and hands you one client per domain, all sharing that context:

| Attribute | Client | What it does |
|---|---|---|
| `chaos.secrets` | `SecretsClient` | [Read, write and sync secrets, manage keys](./secrets.md) |
| `chaos.ramble` | `RambleClient` | [Encrypted (or not) notes](./ramble.md) |
| `chaos.team` | `TeamClient` | [Teams, people and their access](./team.md) |
| `chaos.system` | `SystemClient` | [Defaults, templates, checks, explanations and Styx](./system.md) |
| `chaos.apply` | `ApplyClient` | [Apply Roles to hosts, step by step](./apply.md) |
| `chaos.provision` | `ProvisionClient` | [Provision infrastructure with Pelago](./provision.md) |

You don't have to go through `Chaos` because each client can be imported and built on its own, from its own module.

```python
from chaos.sdk.secrets import SecretsClient

secrets = SecretsClient(secrets_file="./secrets.yml", sops_file="./.sops.yaml")
```

Every client (and `Chaos`) takes the same context arguments:

- `team`: a team (`company.team.person`), whose secrets and sops files are used.

- `secrets_file` / `sops_file`: explicit files, overriding the team and the global config.

- `providers`: where to fetch decryption keys from: `"bw.age:ITEM_ID"` (a given item), `"bw.age"` (the item in your `secret_providers` config) or `"default"`. A `ProviderSpec` works too, and can carry a provider you built yourself: `ProviderSpec(provider=MyProvider(...), item_id="...", key_type="age")`.

- `ephemeral_keys`: key material for this process only, like `{"age": ["AGE-SECRET-KEY-..."]}`.

- `i_know_what_im_doing`: the `-y` of the CLI. It skips confirmations, but it never generates secrets on its own.

- `skip_rambles`: leaves the rambles alone when rotating keys.

If you've read through the lib, you might know what this is, it's the `SecretsContext` payload! It gets centralized for reuse on multiple calls, that's why it's all here.

## Results

Every call returns a `ResultPayload`. Expected failures (a missing secret, a wrong key, a host that won't answer) don't raise, they come back in the result:

- `success`: whether it worked.

- `data`: what you asked for.

- `message`: things worth telling the user.

- `error`: what went wrong (or, on success, warnings).

- `exceptions`: the exceptions behind a failure, when the code that failed kept them. They stay in your process: `to_dict()`, and so the API and the MCP tools, never send them, since their text can carry what `error` deliberately leaves out (paths, a full command line).

```python
from chaos.sdk import Chaos

result = Chaos().secrets.get("db.password")
if not result.success:
    for err in result.error:
        print(f"ERROR: {err}")
```

For scripts that prefer to fail fast instead of checking `result.success` every time, `ResultPayload` provides two helpers:

- `unwrap()`: returns `data` when `success` is `True`, otherwise raises `ResultError` (importable from `chaos.sdk.core`, carrying `.result`, `.errors` and `.exceptions`). When the result kept exceptions, the first one is the error's `__cause__`, so the traceback shows where it actually failed.
- `unwrap_or(default)`: returns `data` when `success` is `True` and `data` is not `None`, otherwise `default`.

## Questions: gather, answer, call

Some calls need answers first, things like confirming a deletion, a sudo password, whether the missing secrets should be generated. Those clients have a `gather` method that returns the questions (a `DataGatherRequest`) or `None` when there is nothing to ask.

We use the same rule all the time: **each question (`field.name`) is the name of a parameter of the call**. Put the answer in the same params you pass to the call and you're done:

```python
from chaos.sdk import Chaos

chaos = Chaos()
params = {"ramble": "journal.old-page"}

request = chaos.ramble.gather("delete", **params)
for field in request.fields if request else []:
    if field.input_type == "boolean":
        params[field.name] = True
    # and so on and so forth, we use this internally
    # to do prints and questions programmatically

result = chaos.ramble.delete(**params)
```

Two kinds of questions answer one item of a parameter instead of the whole parameter, and say so in `field.metadata`:

- `{"index": i}`: the answer replaces item `i` of a list parameter (like `targets` in `ramble.read`).

- `{"key": k}`: the answer is entry `k` of a dict parameter (like `values` in `secrets.sync`).

Each field also carries how to ask it (`input_type`: `boolean`, `choice`, `secret`, `string` or `integer`), the `prompt`, the `choices` and a `default`, so a frontend can ask without knowing the command.

## Writing plugins (Souls)

If you are authoring plugins rather than driving Ch-aOS from scripts, `chaos.sdk.souls` re-exports all base classes and contracts (`Role`, `Isle`, `Boat`, `Limani`, `Provider`, `KeyBackend`, `Engine`, `SecretGenerator`). See the [Souls documentation](../../souls/development.md) for how to build and register them.

## Use cases

### End-to-end automation sharing one key session

Open one `SecretsClient.session()` when a script spans multiple domains (`secrets`, `apply`, `ramble`) so password managers and KMS providers are queried once:

```python
from chaos.sdk import Chaos

chaos = Chaos(team="acme.dev.ops", providers=["bw.age"])

with chaos.secrets.session() as sec:
    sec.set_values({"app.api_key": sec.generate("hex:32")}, overwrite=True).unwrap()

    with chaos.apply.run(tags=["app"], fleet=True, secrets=True, session=sec.key_session) as run:
        run.start().unwrap()
        run.delta().unwrap()
        if run.has_changes:
            run.plan().unwrap()
            run.execute().unwrap()

    runbook = chaos.ramble.read(targets=["ops.rotation"], session=sec.key_session).unwrap()
```

### Building a custom frontend without blocking on `input()`

Because every client exposes `gather()` and returns `ResultPayload`, you can drive Ch-aOS from a web UI, Slack bot, or background worker without tying it to a terminal:

```python
from chaos.sdk import Chaos

chaos = Chaos(team="acme.dev.ops")
params = {"roles": ["rke2"]}

request = chaos.secrets.gather("sync", **params)
if request is not None:
    # Render request.fields in your UI/bot and collect answers by field.name
    for field in request.fields:
        if field.name == "generate_missing":
            params["generate_missing"] = True

result = chaos.secrets.sync(**params)
```

## Going deeper

The clients are thin: each method builds a payload and calls a handler. When you need a step the clients don't expose, like running the apply phases one by one with your own logic in between, the [Lib](../lib/overview.md) documents those payloads, handlers and phases.
