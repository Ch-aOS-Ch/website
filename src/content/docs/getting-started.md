---
title: "Getting Started"
---

This guide will walk you through the initial setup of the `chaos` CLI and its core components.

## Installation

Ch-aOS installs with its signed installer. It needs `sudo` because, for safety, everything goes into a root-owned virtual environment, so only root can change the code that runs.

```bash
curl -LsSf https://raw.githubusercontent.com/Ch-aOS-Ch/Ch-aOS/refs/heads/main/install.sh | sudo bash
```

### Requirements

- Linux or macOS, with `curl`, `tar` and `gpg`.
- Python 3.11 to 3.15 as `python3` **for root**.

### Choosing components

By default everything is installed. The core is always there, however `apply`, `api` and `provision` can all be removed (with explicit `--components` in the install script). This is mainly for lean setups, as these parts import heavier stuff.

| Component | Adds | Brings in |
|---|---|---|
| `apply` | `chaos apply` (Roles and fleets) | pyinfra |
| `provision` | `chaos provision` (Pelago) | Pulumi, plus `apply` |
| `api` | `chaos api` (the HTTP API and MCP server, which chap needs) | FastAPI and its stack, plus `apply` |

Pass a comma-separated list after `--`, or `none` for only the core (default is `all`):

```bash
curl -LsSf https://raw.githubusercontent.com/Ch-aOS-Ch/Ch-aOS/refs/heads/main/install.sh | sudo bash -s -- --components apply,api
```

A component that is not installed is left out of `chaos -h` and of shell completion, and running it tells you which component it needs.

### What the installer does

1. Downloads the release and its signature, and verifies them against the Ch-aOS release key, whose fingerprint is pinned in the script.
2. Creates a fresh virtual environment under `/opt/chaos-app/` and installs every dependency from PyPI, checked against the sha256 hashes shipped in the signed release. It only installs wheels, so nothing is built on your machine. Ch-aOS itself comes from the release.
3. Points `/opt/chaos-app/venv` at the new environment and links `chaos` into `/usr/local/bin`.

### Updating and uninstalling

- **Update, or change components:** run the installer again. The new version is installed next to the current one and only replaces it once it is complete, so if anything fails, the installed version keeps working.
- **Uninstall:** `sudo rm -rf /opt/chaos-app /usr/local/bin/chaos`.

## Verify Installation

After installation, you can verify that the CLI is working and see the available commands.

1.  **Update the Soul cache:**
    Run the following command to make sure `chaos` discovers all installed Souls.
    ```bash
    chaos -u
    ```

2.  **View the help menu:**
    ```bash
    chaos -h
    ```

3.  **Check available components:**
    You can list all the roles, explanations, and aliases provided by your installed Souls.
    ```bash
    chaos check roles
    chaos check explanations
    ```

## First Run: Declarative Dotfiles on Your Workstation

The fastest way to experience the safety and power of Ch-aOS on your local machine without needing cloud accounts or hypervisors is managing your dotfiles.

### 1. Invoke the `chaos-dots` Soul from Styx
Download the official, cryptographically verified dotfiles Soul from the decentralized Styx registry:
```bash
chaos styx invoke chaos-dots
```

### 2. Generate a Documented Template
Bootstrap a human-friendly Ch-obolo template populated with helpful comments:
```bash
chaos init chobolo dotfiles --template --human > first-chobolo.yaml
```

Edit `first-chobolo.yaml` with your repository URL and target links:
```yaml
dotfiles:
  - url: "https://github.com/your-username/dotfiles.git"
    pull: false
    branch: "main"
    user: your-username
    links:
      - from: bookmarks
        to: .
      - from: .config
        to: .
      - from: bash
        to: .
        open: true
      - from: zsh
        to: .
        open: true
      - from: ramble
        to: .local/share/chaos/ramble
```

### 3. Safe Simulation (`--dry` mode)
Run a dry-run preview to inspect every planned symlink and automatic backup before touching disk:
```bash
chaos apply dotfiles --dry -c first-chobolo.yaml
```

The terminal will report the exact delta:
```text
INFO: Role 'dotfiles' on host: '@local' has the following delta:
  ----- To add: backups -----
    + Backup /home/user/.zsh_history to /home/user/.zsh_history.bak_1792500145

  ----- To add: links -----
    + Link /home/user/.dotfiles/chaos/dotfiles/zsh/.zsh_history -> /home/user/.zsh_history

INFO: dry mode is enabled. finishing the execution without applying changes.
```

When satisfied with the preview, apply the changes idempotently by removing the `--dry` flag:
```bash
chaos apply dotfiles -c first-chobolo.yaml
```

You are now ready to start using Ch-aOS!
