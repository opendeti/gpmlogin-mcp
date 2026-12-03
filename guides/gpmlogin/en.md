# GPMLogin — AI Agent Guide

This plugin bridges **GPMLogin Global (v5.1+) native Streamable HTTP MCP API** to manage antidetect browser profiles, groups, proxies, extensions, and CDP sessions.

## Standard Workflow
1. **Check Connectivity:** Call `gpm_doctor` (or `gpm_list_instances`) to verify GPMLogin is reachable and configured.
2. **Save Connection (if unconfigured):** Call `gpm_instance_save` with `instanceId` (e.g. `default`, `vps-1`), `url` (default `http://127.0.0.1:9495/mcp`), and `token`. Never echo tokens back to the user.
3. **Create & Launch Profiles:**
   - Check core versions first via `gpm_list_browser_versions`.
   - Manage profiles with `gpm_list_profiles`, `gpm_get_profile`, `gpm_create_profile`, `gpm_update_profile`.
   - Launch one profile via `gpm_start_profile` and attach Playwright/CDP to `websocket_debugging_url` (or `127.0.0.1:<remote_debugging_port>`). Note: Firefox-core profiles do not expose CDP.
   - Launch/stop multiple profiles concurrently with `gpm_start_profiles_batch`, `gpm_stop_profiles_batch`, and inspect active sessions via `gpm_list_running_profiles`.
4. **Groups, Proxies & Extensions:** Use `gpm_*_group`, `gpm_*_proxy`, `gpm_list_extensions`, and `gpm_set_extension_state`.
5. **Deletion Safety:** `gpm_delete_profile` defaults to `mode: "soft"` (recoverable trash). Never call `mode: "hard"` without explicit user confirmation (`confirmHardDelete: true`).
6. **Forward Compatibility:** Use `gpm_list_upstream_tools` and `gpm_call_raw` for any new upstream tools added in future GPMLogin releases.
