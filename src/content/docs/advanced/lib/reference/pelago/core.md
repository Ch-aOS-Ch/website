---
title: "Pelago Core Reference"
---

# Pelago Core Reference

Python Module: `chaos.lib.pelago`

## Functions and Operations

### `create_pelago_program()`

```python
create_pelago_program(payload: 'PelagoPayload', loaded_isles: 'dict[str, type[Isle]]') -> 'ResultPayload[Callable[[], None]]'
```

Creates a Pulumi program function that dynamically routes configurations to their
respective Isle implementations or native Pulumi generic resources.

**Parameters:**

- **`payload`** (*`PelagoPayload`*): The payload containing stack configuration.
- **`loaded_isles`** (*`dict[str, type[Isle]]`*): A dictionary of loaded Isles keyed by their names.

**Returns:**

- ResultPayload[Callable[[], None]]: A result payload containing the created Pulumi program function.

---

### `gather_provision()`

```python
gather_provision(payload: 'PelagoPayload') -> 'tuple[DataGatherRequest | None, ResultPayload[dict[str, Any]]]'
```

Gathers necessary information for provisioning a Pulumi stack based on the provided payload.

**Parameters:**

- **`payload`** (*`PelagoPayload`*): The initial payload containing stack configuration.

**Returns:**

- tuple[DataGatherRequest | None, ResultPayload[dict[str, Any]]]: Discovered Isles/resources and required secrets.

---

### `get_pelago_outputs()`

```python
get_pelago_outputs(payload: 'PelagoPayload') -> 'ResultPayload[dict[str, Any]]'
```

Extracts the registered outputs from the Pulumi stack.

**Parameters:**

- **`payload`** (*`PelagoPayload`*): The payload containing the stack instance.

**Returns:**

- ResultPayload[dict[str, Any]]: A dictionary containing raw output key-values.

---

### `inject_outputs_into_fleet()`

```python
inject_outputs_into_fleet(chobolo_config_oc: 'DictConfig', outputs: 'dict[str, Any]') -> 'None'
```

Merges resolved Pulumi outputs into the Ch-obolo fleet configuration,
including host addresses and dynamic SSH credentials.

---

### `prepare_isle_secrets()`

```python
prepare_isle_secrets(payload: 'PelagoPayload', *, session: 'KeySession | None' = None) -> 'ResultPayload[None]'
```

Decrypts the secrets and syncs the Isles' declared secrets, before Pulumi runs.

**Parameters:**

- **`payload`**: The PelagoPayload, after `gather_provision`.
- **`session`**: An open key session to reuse, so the keys are not fetched again.

---

### `prepare_provision()`

```python
prepare_provision(payload: 'PelagoPayload', chobolo_config: 'DictConfig | None' = None) -> 'tuple[DataGatherRequest | None, ResultPayload[dict[str, Any] | None]]'
```

Everything a provision needs before Pulumi runs, and every question it has.

Resolves the configs and the Ch-obolo (`load_configs`), selects the Pelago
entries of `payload.stack_name` (into `payload.pelago`) and gathers the
Isles' questions. The entries come from the Ch-obolo's `pelago` section, or
from `payload.pelago` when given directly (then no Ch-obolo is required).
`data` carries `chobolo_config` and `isle_classes`.

---

### `pulumi_cancel()`

```python
pulumi_cancel(payload: 'PelagoPayload') -> 'ResultPayload[None]'
```

Cancels any pending or active Pulumi operations on the stack, clearing locks.

**Parameters:**

- **`payload`** (*`PelagoPayload`*): The payload containing stack configuration.

**Returns:**

- ResultPayload[None]: A result payload indicating success or failure of the cancel operation.

---

### `pulumi_destroy()`

```python
pulumi_destroy(payload: 'PelagoPayload', on_output: 'Callable[[str], None] | None' = None) -> 'ResultPayload[None]'
```

Destroys all resources in the Pulumi stack.

**Parameters:**

- **`payload`** (*`PelagoPayload`*): The payload containing stack configuration.
- **`on_output`** (*`Callable[[str], None] | None`*): Optional callback for streaming destroy logs (nothing is printed when omitted).

**Returns:**

- ResultPayload[None]: A result payload indicating success or failure of the destroy operation.

---

### `pulumi_preview()`

```python
pulumi_preview(payload: 'PelagoPayload', on_output: 'Callable[[str], None] | None' = None) -> 'ResultPayload[dict[str, Any]]'
```

Generates a preview/plan of proposed changes without mutating cloud resources.

**Parameters:**

- **`payload`** (*`PelagoPayload`*): The payload containing stack configuration.
- **`on_output`** (*`Callable[[str], None] | None`*): Optional callback for streaming preview logs (nothing is printed when omitted).

**Returns:**

- ResultPayload[dict[str, Any]]: A result payload containing change summary metrics (creates, updates, deletes).

---

### `pulumi_refresh()`

```python
pulumi_refresh(payload: 'PelagoPayload', on_output: 'Callable[[str], None] | None' = None) -> 'ResultPayload[None]'
```

Refreshes the Pulumi stack state against cloud provider resources.

**Parameters:**

- **`payload`** (*`PelagoPayload`*): The payload containing stack configuration.
- **`on_output`** (*`Callable[[str], None] | None`*): Optional callback for streaming refresh logs (nothing is printed when omitted).

**Returns:**

- ResultPayload[None]: A result payload indicating success or failure of the refresh operation.

---

### `pulumi_up()`

```python
pulumi_up(payload: 'PelagoPayload', on_output: 'Callable[[str], None] | None' = None) -> 'ResultPayload[dict[str, Any] | None]'
```

Executes the Pulumi program by calling `pulumi up` on the provided stack.

**Parameters:**

- **`payload`** (*`PelagoPayload`*): The payload containing stack configuration.
- **`on_output`** (*`Callable[[str], None] | None`*): Optional callback for streaming execution logs (nothing is printed when omitted).

**Returns:**

- ResultPayload[dict[str, Any] | None]: A result payload containing the stack outputs upon success.

---

### `select_pelago_entries()`

```python
select_pelago_entries(entries: 'list[dict[str, Any]]', stack_name: 'str') -> 'list[dict[str, Any]]'
```

Selects the Pelago entries that belong to a stack.

The stack gets the entry whose `name` equals the stack name, plus the entries it depends
on (depends_on and ${name.attr} references), in file order. One Ch-obolo can then
describe several independent clusters, each in its own stack, without one stack creating
the other's resources.

**Raises:**

- `ValueError`: when no entry is named after the stack.

---

### `setup_pulumi()`

```python
setup_pulumi(payload: 'PelagoPayload') -> 'ResultPayload[Stack]'
```

Sets up a Pulumi stack based on the provided payload.

**Parameters:**

- **`payload`** (*`PelagoPayload`*): The payload containing stack configuration.

**Returns:**

- ResultPayload[Stack]: A result payload containing the created stack or error information.

---

### `teardown_pulumi()`

```python
teardown_pulumi(payload: 'PelagoPayload') -> 'ResultPayload[None]'
```

Cleans up a Pulumi stack by removing any secrets that were used during the setup phase.

**Parameters:**

- **`payload`** (*`PelagoPayload`*): The payload containing stack configuration.

**Returns:**

- ResultPayload[None]: A result payload indicating success or failure of the teardown operation.

!!! note
    This should be used inside of a try/finally block to ensure that the stack is properly cleaned up after use.

---

### `wait_for_ssh_readiness()`

```python
wait_for_ssh_readiness(chobolo_config_oc: 'DictConfig', timeout_seconds: 'int') -> 'ResultPayload[None]'
```

Waits until provisioned fleet hosts are accepting TCP connections on their SSH port.

Reports each ready host in `message`; fails listing the hosts that timed out.
