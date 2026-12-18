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
