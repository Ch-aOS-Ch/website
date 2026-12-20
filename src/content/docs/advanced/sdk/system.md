---
title: "System"
---

`SystemClient` covers everything around the other commands: your defaults, Ch-obolo templates, what is installed, explanations and the Styx registry.

```python
from chaos.sdk.system import SystemClient

system = SystemClient()

system.set_defaults(chobolo_file="~/infra/chobolo.yml", secrets_file="~/infra/secrets.yml")

template = system.init(targets=["rke2"]).data
roles = system.check(checks="roles", json=True).data
explained = system.explain(topics=["secrets"], details="basic").data
```

- `set_defaults(chobolo_file=..., secrets_file=..., sops_file=...)`: writes the files every command uses when you don't pass one.

- `init(targets=[...])`: generates a Ch-obolo template from the installed Roles and returns it in `data` (the CLI is what writes it to `chobolo_template.yml`, or prints it with `-t`). `init_command="secrets"` is the interactive secrets setup, CLI only.

- `check(checks=...)`: what is installed: `roles`, `aliases`, `providers`, `boats`, `isles`, `explanations`, `limanis`, `templates`, or the keys of your `secrets` file, also, check for all `deps`.

- `explain(topics=[...])`: the explanations Roles and plugins ship, at a `details` and `complexity` level (details is a filter that will run only on the CLI).

- `styx(styx_commands="list" | "invoke" | "destroy", entries=[...])`: lists, installs or removes plugins from the Styx registry.

## Use cases

### Pre-flight environment check in automation scripts

Verify required binaries (`sops`, `age`, `pulumi`) and installed Roles before kicking off a deployment pipeline:

```python
from chaos.sdk.system import SystemClient

system = SystemClient()
deps = system.check(checks="deps", json=True).unwrap()
roles = system.check(checks="roles", json=True).unwrap()
```

### Bootstrapping a fresh workstation or CI runner

Install the required Souls from Styx, configure default paths, and generate a starter Ch-obolo template in one script:

```python
from pathlib import Path
from chaos.sdk.system import SystemClient

system = SystemClient()
system.styx(styx_commands="invoke", entries=["ch-aronte", "chaos-dots"]).unwrap()
system.set_defaults(chobolo_file="~/infra/chobolo.yml", secrets_file="~/infra/secrets.yml").unwrap()

template = system.init(targets=["users", "pkgs"]).unwrap()
Path("chobolo_template.yml").write_text(str(template), encoding="utf-8")
```
