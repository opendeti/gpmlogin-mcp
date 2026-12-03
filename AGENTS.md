# Deti GPMLogin MCP — Agent & Runtime Contract

Any AI agent or MCP client interacting with GPMLogin through this plugin MUST follow these rules:

1. **Diagnostics First:** Call `gpm_doctor` when unsure whether GPMLogin MCP is running or configured.
2. **Never Echo Secrets:** Never repeat Bearer tokens or proxy passwords in messages, logs, or committed files.
3. **Profile Workflow:** Call `gpm_list_browser_versions` before specifying `browser_version` in `gpm_create_profile`. After `gpm_start_profile`, connect Playwright/CDP to `websocket_debugging_url` (Chromium profiles only) and stop the profile with `gpm_stop_profile` when finished.
4. **Concurrent Multi-Profile Operations:** Use `gpm_start_profiles_batch` / `gpm_stop_profiles_batch` for parallel profile launches/stops, and `gpm_list_running_profiles` to inspect active CDP sessions.
5. **Hard Delete Guard:** Never call `gpm_delete_profile` with `mode: "hard"` without explicit user confirmation (`confirmHardDelete: true`).
6. **Multi-Instance Routing:** Pass `instanceId` to target a specific GPMLogin host when multiple instances are configured; omit `instanceId` to use the active default instance.
