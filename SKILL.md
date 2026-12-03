# GPMLogin: Usage Guide

## What it's for
Manage GPMLogin Global (v5.1+) antidetect browser profiles, groups, proxies, extensions, and concurrent CDP browser sessions through GPMLogin's native Streamable HTTP MCP API (`http://127.0.0.1:9495/mcp` by default). Supports multi-instance routing (`instanceId`) and safe parallel launch/stop batches.

## Recipes
- **Check connectivity & config:** `gpm_doctor({ instanceId?, verifyLive: true })` → verify `reachable: true` and `readyForUse: true`.
- **Save / switch GPMLogin instance:** `gpm_instance_save({ instanceId: "default", url: "http://127.0.0.1:9495/mcp", token: "<BEARER_TOKEN>", setDefault: true })` → list with `gpm_list_instances()` or switch default with `gpm_set_default_instance({ instanceId })`. Omit `instanceId` on any tool to use the default instance; pass `instanceId` to target another host.
- **Create & update profile:** Call `gpm_list_browser_versions()` first if specifying `browser_version` → `gpm_create_profile({ name, group_id?, raw_proxy?, browser_type?, browser_version?, os_type?, ... })` (only `name` is required; omitted fields randomize fingerprint). Update with `gpm_update_profile({ id, ... })`; pass `raw_proxy: ""` to clear proxy.
- **Launch one profile & attach CDP:** `gpm_start_profile({ id, skip_proxy_check?, window_size?, window_pos?, window_scale?, remote_debugging_port?, addition_args? })` → connect Playwright/Puppeteer via `websocketDebuggingUrl` (or `http://127.0.0.1:<remoteDebuggingPort>`) for Chromium profiles → close with `gpm_stop_profile({ id })`.
- **Batch launch/stop in parallel:** `gpm_start_profiles_batch({ profileIds, concurrency: 4, tileLayout?: { columns: 3, width: 640, height: 500 }, skip_proxy_check? })` → inspect active sessions via `gpm_list_running_profiles({ probeCdp: true })` → close via `gpm_stop_profiles_batch({ profileIds })` or `gpm_stop_profiles_batch({ allTracked: true })`.
- **Manage groups, proxies, extensions:** Use `gpm_*_group`, `gpm_*_proxy` (`raw_proxy`: `ip:port`, `ip:port:user:pass`, or `http://` / `https://` / `socks5://`), `gpm_list_extensions()`, and `gpm_set_extension_state({ id, active, applied_group_ids? })`.
- **Delete profile safely:** Default is `gpm_delete_profile({ id, mode: "soft" })` (trash). Never call `mode: "hard"` without explicit user confirmation and `confirmHardDelete: true`.
- **Upstream forward compatibility:** Call `gpm_list_upstream_tools()` to discover new tools added in newer GPMLogin versions, then invoke them with `gpm_call_raw({ toolName, arguments? })`.

## Tools
Every tool accepts optional `instanceId` (except `gpm_list_instances`) to target a saved host.
- `gpm_doctor` — Check local config, redacted token status, and live GPMLogin MCP reachability (`instanceId?`, `verifyLive?`).
- `gpm_list_instances` — List saved GPMLogin instances with masked `tokenPreview` and `defaultInstanceId`.
- `gpm_instance_save` — Add or update a GPMLogin HTTP MCP connection (`instanceId?`, `url?`, `token?`, `label?`, `setDefault?`, `verifyLive?`).
- `gpm_set_default_instance` — Switch active default instance (`instanceId`).
- `gpm_instance_remove` — Delete a saved instance config (`instanceId`).
- `gpm_list_upstream_tools` — Fetch raw `tools/list` from the connected GPMLogin MCP server (`instanceId?`).
- `gpm_call_raw` — Call any upstream GPMLogin tool directly (`toolName`, `arguments?`, `confirmHardDelete?`, `timeoutMs?`).
- `gpm_list_profiles` — List profiles paginated (`page?`, `page_size?`, `search?`, `sort?`).
- `gpm_get_profile` — Get full profile details & fingerprint (`id`).
- `gpm_create_profile` — Create a profile (`name`, optional fingerprint/proxy/OS/browser fields, `extra?`).
- `gpm_update_profile` — Partially update a profile (`id`, optional `name` and profile fields, `extra?`).
- `gpm_delete_profile` — Soft-delete to trash or permanently delete (`id`, `mode?: "soft"|"hard"`, `confirmHardDelete?`).
- `gpm_start_profile` — Start profile browser and return CDP port/WebSocket URL (`id`, `remote_debugging_port?`, `window_scale?`, `window_pos?`, `window_size?`, `skip_proxy_check?`, `addition_args?`).
- `gpm_stop_profile` — Close a running profile browser (`id`).
- `gpm_list_browser_versions` — List available Chromium and Firefox core versions (`instanceId?`).
- `gpm_start_profiles_batch` — Start multiple profiles concurrently with optional grid tiling (`profileIds`, `concurrency?`, `window_scale?`, `skip_proxy_check?`, `addition_args?`, `tileLayout?`).
- `gpm_stop_profiles_batch` — Stop multiple profiles concurrently (`profileIds?`, `allTracked?`, `concurrency?`).
- `gpm_list_running_profiles` — List session-tracked running profiles and optionally probe local CDP (`instanceId?`, `probeCdp?`).
- `gpm_list_groups` — List profile groups paginated (`page?`, `page_size?`, `search?`, `sort?`).
- `gpm_get_group` — Get one group by ID (`id`).
- `gpm_create_group` — Create a profile group (`name`, `sort_order?`).
- `gpm_update_group` — Rename or reorder a group (`id`, `name`, `sort_order?`; `sort_order` applies when `> 0`).
- `gpm_delete_group` — Delete a group by ID (`id`).
- `gpm_list_proxies` — List saved proxies paginated (`page?`, `page_size?`, `search?`, `sort?`).
- `gpm_get_proxy` — Get one saved proxy by ID (`id`).
- `gpm_create_proxy` — Save a proxy (`raw_proxy`).
- `gpm_update_proxy` — Update a saved proxy (`id`, `raw_proxy`).
- `gpm_delete_proxy` — Delete a saved proxy by ID (`id`).
- `gpm_list_extensions` — List installed browser extensions (`instanceId?`).
- `gpm_set_extension_state` — Enable or disable an extension globally or per group (`id`, `active`, `applied_group_ids?`).

## Errors and handling
Errors return `{ error: { code, message, retryable, details? } }`. Never repeat Bearer tokens or proxy credentials in user replies.
- `connection_refused` (`retryable: true`): Ensure GPMLogin v5.1+ is running and its MCP Server is enabled at the configured URL, then retry `gpm_doctor`.
- `timeout` (`retryable: true`): Request or browser start timed out (25s / 60s default); retry once, pass `skip_proxy_check: true` on slow proxies, or pass higher `timeoutMs` on `gpm_call_raw`.
- `auth_failed` (`retryable: false`): HTTP 401/403; ask the user for a valid GPMLogin Bearer token and save it via `gpm_instance_save`.
- `not_configured` / `instance_not_found` (`retryable: false`): Call `gpm_list_instances` to see saved aliases or configure one with `gpm_instance_save`.
- `hard_delete_confirmation_required` (`retryable: false`): Do not retry with `hard`; ask the user for explicit confirmation first or use `mode: "soft"`.
- `validation_error` (`retryable: false`): Fix invalid `instanceId`, URL, empty ID, or batch size (`1..50`) and retry.
- `upstream_error` (`retryable: false`, or `true` for HTTP 5xx): Inspect `message` (e.g., invalid profile/group/proxy ID or upstream failure); verify IDs via list tools or retry once on 5xx.
- `store_error` (`retryable: false`): Failed reading/writing `instances.json`; report the data directory permission/lock issue.
- Never read plugin source code or search disk to "understand how it works".

## Limits
- Requires GPMLogin Global v5.1+ running with Streamable HTTP MCP enabled (default `http://127.0.0.1:9495/mcp`).
- CDP endpoints (`remoteDebuggingPort`, `websocketDebuggingUrl`) are Chromium-only (`browser_type: 1`); Firefox profiles (`browser_type: 2`) do not expose CDP.
- Batch limits: `1..50` unique profile IDs per batch, `concurrency` `1..16` (default `4`). `tileLayout`: `columns` `1..8`, `width` `320..3840`, `height` `240..2160`.
- Pagination: `page >= 1`, `page_size` `1..200` (default `30`), `sort`: `0` newest (default), `1` oldest, `2` A-Z, `3` Z-A.
- Timeouts: `25s` default RPC, `60s` profile start (overridable `1,000..300,000 ms` via env); local CDP probe (`probeCdp: true`) times out at `1.5s` and only probes `localhost`/`127.0.0.1` instances.
- `gpm_list_running_profiles` and `gpm_stop_profiles_batch(allTracked: true)` only track profiles started in the current MCP process.
