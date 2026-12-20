---
title: "Provision"
---

`ProvisionClient` provisions infrastructure with Pelago: the `pelago` entries of your Ch-obolo, built into a Pulumi program and run as a stack. Like the apply, a provision is a few steps: `stack` gives you a `ProvisionStack` to walk.

```python
from chaos.sdk.provision import ProvisionClient

client = ProvisionClient(team="acme.dev.ops")
params = {"stack_name": "dev", "chobolo": "./chobolo.yml"}

request = client.gather(**params)
for field in request.fields if request else []:
    if field.name == "secrets":
        params["secrets"] = True

with client.stack(**params) as stack:
    started = stack.start()
    if not started.success:
        raise SystemExit("\n".join(started.error))

    preview = stack.preview()
    print(preview.data["change_summary"])

    up = stack.up(on_output=print)
    outputs = up.data
```

## The params

`stack` and `gather` take the fields of `PelagoPayload`. The usual ones:

- `stack_name`: the Pelago entry to provision (with the entries it depends on).
- `project_name`: the Pulumi project (`chaos` by default).
- `chobolo`: the Ch-obolo with the `pelago` section, or `pelago=[...]` to pass the entries directly.
- `secrets` / `generate_missing`: the Isles' secrets, as in the apply.
- `targets`, `diff`, `no_refresh`: the same as the CLI flags.

`gather(**params)` asks for `secrets` (when an Isle needs them) and `generate_missing` (when some of them can be generated).

## The steps

- `start()`: resolves the Ch-obolo and the Pelago entries, decrypts the Isles' secrets, builds the program and opens the stack.
- `preview()`, `up()`, `destroy()`, `refresh()`: the Pulumi operations. `on_output` gets every line Pulumi prints. `up().data` holds the stack's outputs.
- `outputs()`, `cancel()`: read the outputs, or cancel a running operation and release its lock.
- `close()`: tears the stack down (the `with` block does it for you).

`start(program=False)` only opens the stack, which is all `outputs()` and `cancel()` need. The client has shortcuts for both:

```python
from chaos.sdk.provision import ProvisionClient

client = ProvisionClient()
print(client.outputs(stack_name="dev").data)
client.cancel(stack_name="dev")
```

`client.load_chobolo(**params)` returns the Ch-obolo the provision runs with (resolved from your configs, like `start()` does), without opening the stack: handy for putting the outputs of an existing stack into its fleet, as the next section does after `up()`.

## Applying Roles to what you provisioned

The CLI's `--apply-roles` is three steps you can do yourself: put the stack's outputs into the fleet, wait for SSH, and apply.

```python
from chaos.sdk import Chaos
from chaos.sdk.provision import inject_outputs_into_fleet, wait_for_ssh_readiness

chaos = Chaos(team="acme.dev.ops")

# One key session for both: the decryption keys are fetched once.
with chaos.secrets.session() as sec:
    with chaos.provision.stack(
        stack_name="dev", chobolo="./chobolo.yml", secrets=True, session=sec.key_session
    ) as stack:
        stack.start()
        outputs = stack.up().data or {}
        chobolo = stack.chobolo_config

    inject_outputs_into_fleet(chobolo, outputs)
    ready = wait_for_ssh_readiness(chobolo, 120)

    if ready.success:
        with chaos.apply.run(
            chobolo_config=chobolo,
            tags=["rke2"],
            fleet=True,
            secrets=True,
            password=sec.get("sudo_pass", "").unwrap(),
            session=sec.key_session,
        ) as run:
            run.start()
            run.delta()
            run.plan()
            run.execute()
```

`inject_outputs_into_fleet` understands outputs shaped as a `hosts` (or `fleet.hosts`) mapping or list, per-host outputs (`web_ip`, `db_host`...) and shared credentials (`ssh_key`, `ssh_user`, `ssh_port`...).

## Use cases

### Pull-request preview gate in CI

Run a non-mutating `preview()` in CI and block merges when a change would destroy resources unexpectedly:

```python
from chaos.sdk.provision import ProvisionClient

client = ProvisionClient(team="acme.infra.prod", providers=["bw.age"])
with client.stack(stack_name="prod", chobolo="./chobolo.yml", secrets=True) as stack:
    stack.start().unwrap()
    preview = stack.preview().unwrap()
    summary = preview.get("change_summary", {})
    if summary.get("delete", 0) > 0:
        raise SystemExit(f"Blocked: preview includes destructive changes ({summary})")
```

### Ephemeral test environment (`up` -> test -> `destroy`)

Spin up a throwaway stack for integration tests and guarantee teardown even if tests fail:

```python
from chaos.sdk.provision import ProvisionClient

client = ProvisionClient(team="acme.dev.ci")
with client.stack(stack_name="e2e", chobolo="./chobolo.yml", secrets=True) as stack:
    stack.start().unwrap()
    try:
        outputs = stack.up(on_output=print).unwrap() or {}
        # run_integration_tests(outputs)
    finally:
        stack.destroy(on_output=print).unwrap()
```

### Re-applying Roles to an existing stack without `up()`

Read the outputs of an already-provisioned stack, inject them into its resolved Ch-obolo, and re-run Day-2 configuration directly:

```python
from chaos.sdk import Chaos
from chaos.sdk.provision import inject_outputs_into_fleet

chaos = Chaos(team="acme.dev.ops")
outputs = chaos.provision.outputs(stack_name="dev").unwrap()
chobolo = chaos.provision.load_chobolo(stack_name="dev", chobolo="./chobolo.yml").unwrap()
inject_outputs_into_fleet(chobolo, outputs)

with chaos.secrets.session() as sec:
    with chaos.apply.run(
        chobolo_config=chobolo,
        tags=["nginx"],
        fleet=True,
        password=sec.get("sudo_pass", "").unwrap(),
        session=sec.key_session,
    ) as run:
        run.start().unwrap()
        run.delta().unwrap()
        if run.has_changes:
            run.plan().unwrap()
            run.execute().unwrap()
```
