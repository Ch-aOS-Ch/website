---
title: "Command: `chaos apply`"
description: "Declarative role execution, 3-stage lifecycle, Pyinfra engine, and fleet orchestration in Ch-aOS."
---

Well duh, how is a system management framework supposed to manage your infrastructure if it can't apply changes?

The `chaos apply` command is the core execution and orchestration engine of Ch-aOS. It executes declarative [Roles](../souls/roles.md) against target hosts to reconcile actual system state with the desired state declared in your [Ch-obolo configuration files](../core-concepts.md#ch-obolos-the-data).

Under the hood, Ch-aOS leverages `pyinfra` as its orchestration core while wrapping it in a structured 3-stage idempotent lifecycle:

---

## The 10-Phase Execution Lifecycle

When you execute `chaos apply`, the command progresses through 10 distinct operational phases:

1. **Configuration Resolution (`get_configs`)**: Resolves the active team workspace (`company.team.group`), active Ch-obolo path (or explicit `-c <chobolo>` override), `.sops.yaml`, and secrets files.

2. **Recursive Alias Expansion (`resolve_aliases`)**: Expands shorthand tags defined by installed Souls (e.g., `pkgs` -> `system_packages`, `usr` -> `users`).

3. **Dependency & Secret Pre-Flight (`gather_apply`)**: Loads the Roles and collects what they declare: Ch-obolo keys (`necessary_chobolo_keys`) and secrets (`necessary_secret_dict_keys`). If a role requires secrets and `--secrets` was omitted, Ch-aOS asks whether to provide them.

4. **Dynamic Fleet Discovery (`gather_fleet`)**: If running in fleet mode (`-f / --fleet`), loads [Boats](../advanced/boats.md) to discover inventory hosts and conducts parallel connectivity health checks.

5. **Secret Decryption & Sync (`prepare_role_secrets`)**: With `--secrets`, decrypts the secrets file in memory (fetching provider keys once) and checks every secret the Roles declare, presence and format, in a single pass and **before any SSH connection is opened**. Missing secrets with a `generate` recipe can be created and saved on the spot (see [Secrets](#secrets--authentication)); anything else that is missing or malformed stops the run here, with every problem listed at once.

6. **Pyinfra State Initialization (`setup_pyinfra`)**: Configures concurrency mode, sudo authentication, applies Paramiko encoding safety patches, and binds the [Limani database plugin](../souls/limani.md) for telemetry.

7. **Context Inspection (`run_context`)**: Executes `role.get_context(state, host, chobolo, secrets)`. Secret values are automatically tracked to ensure they are masked across stdout and audit logs.

8. **Delta Diffing (`run_delta`)**: Calls `role.delta(context)` returning a typed `Delta(to_add=..., to_remove=..., metadata=...)` object, rendering a visual diff in the terminal.

9. **Plan & Execution (`run_plan` & `execute_plans`)**:
   - In dry-run mode (`-d / --dry`), execution halts here after printing the delta.

   - In apply mode, calls `role.plan(state, host, delta)` and runs pyinfra operations across target hosts.

10. **Teardown & Audit Logbook (`teardown_pyinfra`)**: Displays execution metrics, records audit logs via Limani, optionally dumps JSON telemetry (`-x / --export-logs`), and unmounts all in-memory ephemeral key mounts.

---

## Key Options & Flags

### Tag Selection & Alias Support
Tags define which Roles run. Multiple tags can be passed to execute roles sequentially:

```bash
# Apply users and system-packages
chaos apply users system_packages

# Apply using Soul tag aliases
chaos apply usr pkgs
```

A tag can also be a Python file with the Role class to run, as `path/to/file.py:ClassName`. The role doesn't have to be packaged or installed, which is handy while you write it; the shell completes the path and then the Role classes in the file:

```bash
chaos apply ./roles/my_role.py:MyRole users
```

The class is always named after the `:`, even when the file has a single role. Loading the file runs it like any import, so only run files you trust. The API only takes installed role names.

### Execution Control
- `-d, --dry`: Dry-run mode. Computes context and renders the `Delta` diff without executing any changes on the host.

- `-e, --serial`: Runs operations sequentially, one host at a time. Recommended for rolling updates or stateful services.

- `-N, --no-wait`: Runs operations concurrently across all fleet hosts in parallel.

- `-y, -ikwid, --i-know-what-im-doing`: Bypasses all interactive confirmation prompts, including saving missing secrets that can be generated (see below). It never turns secrets on by itself: when a Role needs secrets and `-s` wasn't passed, you are still asked whether to use them, and with no terminal to ask the run stops before connecting to any host.

```bash
# Preview changes safely
chaos apply --dry system_packages

# Run sequentially across the fleet
chaos apply database_migration -f --serial
```

### Secrets & Authentication
- `-s, --secrets`: Signals that executed roles require decrypted secrets. Decrypts credentials into volatile RAM for the duration of the command. Forget it and a Role that needs secrets makes `chaos apply` ask whether to use them (even with `-y`); answering no stops the run before any host is touched.

  Before connecting to any host, every secret the Roles declare is checked (presence and format). When one is missing:

  - **It has a `generate` recipe** (e.g. the RKE2 join token): you are asked, together with the other questions at the start, whether to generate it and save it to the secrets file. With `-y` it is saved without asking; with no terminal to ask (e.g. CI) nothing is saved, the output says it can be generated, and the run stops since the secret is still missing. Once saved, later runs just use it.
  - **It has no recipe**: the run stops and lists it, with its description. Create it with [`chaos secrets set`](./secrets.md#secrets-set) or [`chaos secrets sync`](./secrets.md#secrets-sync).

- `-p, --provider [PROVIDER.KEY_TYPE[:ITEM_ID]]`: Fetch the decryption keys from a Secret Provider (Bitwarden, Doppler, Infisical, 1Password...) for zero-disk key retrieval: `-p bw.age:ITEM_ID` for a given item, `-p bw.age` for the item in your `secret_providers` config, `-p` alone for the default provider(s). Repeatable.

- `-P, --sudo-password-file <PATH>`: Reads the sudo password from a file.

- `-w, --password [PASSWORD]`: Passes sudo password via flag or standard input pipe:

```bash
# Pass sudo password securely via pipe
echo "$SUDO_PASS" | chaos apply users -sp bw.age -w # since this is a pipe, the system implies -y or --i-know-what-im-doing
```

### Fleet Management (`-f`, `--fleet`)
- `-f, --fleet [PATH]`: Targets remote hosts defined in the Ch-obolo or an external fleet inventory YAML file:

```bash
# Apply to fleet defined in Ch-obolo
chaos apply web_server -f

# Apply to external fleet inventory
chaos apply web_server -f /etc/chaos/fleet-production.yml
```

### Logging, Telemetry & Logbook
- `-l, --logbook`: Displays an interactive summary of execution events, operations run, and state deltas upon completion.

- `-x, --export-logs`: Automatically exports a full JSON execution trace to disk.

- `-i, --limani <PLUGIN>`: Selects a specific [Limani database soul](../souls/limani.md) (e.g. SQLite, PostgreSQL) to persist audit history.

- `-v, -vv, -vvv` or `--verbose <1|2|3>`: Configures logging verbosity.

```bash
# Apply with telemetry logbook and JSON export
chaos apply system_packages -lxi chrima.sqlite
```

### Configuration Overrides
- `-c <PATH>`: Explicitly overrides the Ch-obolo YAML path.

- `-t, --team <TEAM>`: Sets team context (`company.team.group`).

- `-S, --sops-file <PATH>`: Overrides `.sops.yaml` configuration file path.

- `-F, --secrets-file <PATH>`: Overrides encrypted secrets file path.
