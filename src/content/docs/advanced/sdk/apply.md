---
title: "Apply"
---

`ApplyClient` applies Roles to hosts. Unlike the other clients, an apply can't be just one call, because you look at what would change before changing it. So `run` gives you an `ApplyRun`, and you walk it step by step.

```python
from chaos.sdk import Chaos

chaos = Chaos(team="acme.dev.ops")
with chaos.secrets.session() as sec:
    params = {
        "tags": ["rke2"],
        "chobolo": "./chobolo.yml",
        "fleet": True,
        "password": sec.get("sudo_pass", "").unwrap(),
    }

    request = chaos.apply.gather(**params)
    for field in request.fields if request else []:
        if field.name in ("secrets", "fallback_to_local"):
            params[field.name] = True  # allow secrets to be used and for the apply to fallback to your machine

    with chaos.apply.run(**params, session=sec.key_session) as run:
        started = run.start()
        if not started.success:
            raise SystemExit("\n".join(started.error))

        run.delta()
        for d in run.deltas:
            print(d.host.name, d.role.name, "+", d.delta.to_add, "-", d.delta.to_remove)

        if run.has_changes:
            run.plan()
            result = run.execute()
```

## The params

`run` and `gather` take the same params, the fields of `ApplyPayload`. The usual ones:

- `tags`: the Roles to apply: installed role names (or aliases), role files (`"path/to/file.py:ClassName"`), Role classes or Role instances, mixed as you like. Two entries with the same role name are an error.

- `chobolo`: the Ch-obolo file (your default from `set_defaults` otherwise).

- `fleet`: `True` to apply to the Ch-obolo's fleet, or a path to a separate fleet file. Without it, the apply runs on localhost.

- `password` / `sudo_password_file`: the sudo password.

- `secrets`: decrypt and validate the Roles' secrets for this run.

- `generate_missing`: generate the missing secrets that have a generator (and save them).

- `dry`: change nothing, but do run the delta.

- `serial`, `no_wait`, `max_timeout`, `limani`, `logbook`, `export_logs`: the same as the CLI flags.

Roles don't have to be installed plugins:

```python
from chaos.sdk.apply import ApplyClient
from chaos.sdk.souls import Role


class Motd(Role):
    name = "motd"

    def __init__(self, text: str):
        super().__init__()
        self.text = text

    # get_context / delta / plan as in any Role


with ApplyClient().run(tags=["users", "./roles/nginx.py:Nginx", Motd("hello")]) as run:
    run.start()
```

## The questions

`gather(**params)` asks what the run still needs:

- `password`: when no sudo password was given.

- `secrets`: when a Role needs secrets and `secrets` is off. It is asked even with `i_know_what_im_doing`: secrets are never turned on for you.

- `generate_missing`: when there are missing secrets that can be generated.

- `fallback_to_local`: when there is no usable fleet, whether to apply to localhost instead (with `i_know_what_im_doing`, it falls back on its own).

A question left unanswered makes `start()` fail with a clear message, before any host is touched.

## The steps

- `start()`: `prepare()` then `connect()`.

- `prepare()`: resolves the configs, the Roles and the target hosts (into `run.payload.target_hosts`), touching no host.

- `connect()`: decrypts and validates the Roles' secrets, then connects to the hosts.

- `delta()`: collects every host's context and computes what each Role would change. The results go to `run.deltas`, a list of `RoleDelta` (`host`, `role`, `role_tag`, `delta`, `has_changes`). A host that fails is reported in `error` and the others go on.

- `plan()`: turns the deltas with changes into operations.

- `execute()`: runs them.

- `close()`: disconnects (and ends the logbook run). The `with` block does it for you, marking the run as a failure if any step failed or raised.

Splitting `start()` into `prepare()` and `connect()` is how you act on the hosts before connecting, the API, for instance, locks the hosts and sets the SSH key in between.

## Progress

Pass `on_stage` to follow the run:

```python
from chaos.sdk.apply import ApplyClient


def on_stage(stage: str, data: dict) -> None:
    print(stage, data)


with ApplyClient().run(tags=["users"], on_stage=on_stage) as run:
    run.start()
```

The stages are `roles_loading` (`tags`), `decrypting_secrets`, `setup_pyinfra` (`hosts`), `gathering_contexts` (`host_count`), `delta` (`role`, `host`, `to_add`, `to_remove`, once per Role and host) and `staging_plan` (`role`, `host`).

## Bringing your own pieces

- `chobolo_config=`: a Ch-obolo you already have in memory (an `omegaconf.DictConfig`), instead of reading `chobolo`. This is how the post-provision apply runs on the fleet a stack just created.
- `session=`: an open key session, so the keys are not fetched again (see `SecretsClient.session`).

## Use cases

### Drift detection in CI (`dry=True`)

Run `start()` and `delta()` against a fleet on a schedule and fail the job if any host drifted from the declared Ch-obolo, without mutating anything:

```python
from chaos.sdk import Chaos

chaos = Chaos(team="acme.infra.prod")
with chaos.secrets.session() as sec:
    with chaos.apply.run(
        tags=["base", "nginx"],
        fleet=True,
        dry=True,
        password=sec.get("sudo_pass", "").unwrap(),
        session=sec.key_session,
    ) as run:
        run.start().unwrap()
        run.delta().unwrap()
        if run.has_changes:
            drifted = [(d.host.name, d.role.name) for d in run.deltas if d.has_changes]
            raise SystemExit(f"Configuration drift detected: {drifted}")
```

### Acquiring host locks between `prepare()` and `connect()`

Split `start()` when your orchestrator needs the resolved host list before opening SSH connections (for example, to acquire distributed host locks or start a bastion tunnel):

```python
from chaos.sdk.apply import ApplyClient

client = ApplyClient(team="acme.infra.prod")
with client.run(tags=["nginx"], fleet=True, secrets=True) as run:
    run.prepare().unwrap()
    hosts = list(run.payload.target_hosts or [])
    # acquire_locks(hosts)
    run.connect().unwrap()
    run.delta().unwrap()
    if run.has_changes:
        run.plan().unwrap()
        run.execute().unwrap()
```

### Sharing one `KeySession` across secrets sync and apply

Sync missing auto-generatable secrets and immediately apply the Roles using the same fetched keys:

```python
from chaos.sdk import Chaos

chaos = Chaos(team="acme.dev.ops", providers=["bw.age"])
with chaos.secrets.session() as sec:
    sec.sync(roles=["rke2"], generate_missing=True).unwrap()
    with chaos.apply.run(
        tags=["rke2"],
        fleet=True,
        secrets=True,
        password=sec.get("sudo_pass", "").unwrap(),
        session=sec.key_session,
    ) as run:
        run.start().unwrap()
        run.delta().unwrap()
        if run.has_changes:
            run.plan().unwrap()
            run.execute().unwrap()
```
