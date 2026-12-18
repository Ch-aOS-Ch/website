---
title: "Welcome to the Ch-aOS Project Suite"
---

**Ch-aOS** is an open-source Python SDK and CLI suite that unifies **Pyinfra**, **Pulumi/Terraform**, and **RAM-only SOPS** into a single declarative YAML + Python workflow. Start by configuring your own local machine, then scale smoothly to SSH fleets and provisioned cloud or bare-metal clusters without glue scripts.

## Core Principles

- **Declarative**: Define the desired state of your system using simple YAML files. The Ch-aOS SDK takes care of the rest, ensuring your system matches your declaration.

- **Modular**: Extend the functionality of Ch-aOS by creating or adding Souls. Whether you need to manage a different distribution, handle dotfiles, or integrate with a new secret provider, the architecture makes it possible.

- **Safe**: Preview changes before they are applied with dry runs. Manage your secrets securely with integrated support for `sops` and various secret providers.

- **Didactic**: Learn as you go with a built-in documentation system. The `chaos explain` command provides detailed information on every feature, command, and concept.

## How It Works

At its heart, **Ch-aOS is an API-first Python Software Development Kit (SDK)** built on proven engines: **Pyinfra** for agentless local and SSH configuration, **Pulumi Automation API** (and Terraform/HCL) for cloud and bare-metal provisioning via Pelago, **SOPS** for in-memory secret management, and **OmegaConf** for configuration loading. While it ships with a composable CLI, the true power lies in its SDK: it uses "Ch-obolos" (pure YAML files) for desired state and executes "Roles" (typed Python classes) to apply changes idempotently. This strict separation of data from logic keeps your infrastructure readable, testable, reusable, and version-controllable.

## Little example:

So, you have some secrets you want to use in your operating system, you want to place them in some files or something, but you don't want to keep decrypting, copying and printing them.

So, I've made a little role that is a jinja2 secrets templater, you can see it in action as well!

![SOPS in-memory secret templating rendering SSH and Wireguard configs](../../assets/sec_template.gif)

:::caution[Why is this SO VERBOSE?]
Well, that's Ch-aOS's optional and local [Logbook](../advanced/logbook/)!
:::

Ready to get started? Head over to the **[Getting Started](./getting-started/)** guide.

Want to learn more about advanced features? Check some of the **[Advanced Topics](/advanced/providers/)**!

Want to create your own Souls or use the SDK? Dive into the **[Soul Development](/souls/development/)** documentation!

Or you just want to follow the code's planned features? Check out our **[Chopping Board](./chopping-board.md)**!
