---
title: "Team"
---

`TeamClient` manages teams: the repository with each team's secrets and sops configuration, who is in it, and who can decrypt what.

```python
from chaos.sdk.team import TeamClient

team = TeamClient()

team.clone(target="git@github.com:acme/dev-team.git", path="./dev-team")
team.activate(path="./dev-team")
print(team.list_teams(company="acme").data)
```

- `init(target, path)`: creates a team repository (`company.team`), with its sops configuration and secrets folders.

- `clone(target, path)` / `activate(path)`: brings an existing team repository in and makes it available.

- `list_teams(company=...)`: the active teams.

- `deactivate(company, teams)` / `prune(companies)`: forget teams, or clean up the ones whose repositories are gone.

## People and access

```python
from chaos.sdk.team import TeamClient

team = TeamClient()

team.join(team="acme.dev", name="dex", key_type="age", key="age1...")
team.approve(team="acme.dev", name="dex", approver_name="ana")
result = team.permit(team="acme.dev", name="dex", environment="prod")
```

- `join`: asks to join a team with one of your public keys.

- `approve`: approves someone who asked to join.

- `permit`: gives a person's key access to an environment's secrets. `data` tells which key and rule it went to, so you can undo it with `SecretsClient.rotate_remove` and re-encrypt with `SecretsClient.reencrypt`.

- `remove`: takes a person out of the team. Their keys keep working on what is already encrypted until you rotate them out.

## Questions

`gather("init" | "deactivate" | "prune" | "join" | "approve" | "permit" | "remove", **params)` asks what is missing: confirmations (`confirmed`), and for `init` whether to create a git repository (`init_git`), replace an existing sops configuration (`overwrite_sops`), which key backends to use (`key_backends`) and whether to use Vault (`use_vault`, `continue_no_vault`). For the people commands, it asks for any of `team`, `name`, `key`... that you didn't pass.

## Use cases

### Automated member onboarding (join -> approve -> permit -> re-encrypt)

Grant a new team member access to an environment and immediately re-encrypt the environment's secrets using a single `KeySession`:

```python
from chaos.sdk import Chaos

chaos = Chaos(team="acme.dev.prod", providers=["bw.age"])

chaos.team.join(team="acme.dev", name="dex", key_type="age", key="age1newmember...").unwrap()
chaos.team.approve(team="acme.dev", name="dex", approver_name="ana").unwrap()
chaos.team.permit(team="acme.dev", name="dex", environment="prod").unwrap()

with chaos.secrets.session() as sec:
    sec.reencrypt().unwrap()
```

### Clean offboarding (remove -> rotate key out)

Removing a member from team metadata does not revoke their key from encrypted files — pair `team.remove()` with `SecretsClient.rotate_remove()` so future commits and existing files drop their recipient immediately:

```python
from chaos.sdk import Chaos

chaos = Chaos(team="acme.dev.prod", providers=["bw.age"])

chaos.team.remove(team="acme.dev", name="dex").unwrap()
with chaos.secrets.session() as sec:
    sec.rotate_remove(type="age", keys=["age1former..."], update_confirmed=True).unwrap()
```
