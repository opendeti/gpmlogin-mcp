export const GPM_AGENT_INSTRUCTIONS = `
You are interacting with GPMLogin Global (v5.1+) via Deti's GPMLogin MCP plugin.

Follow this contract strictly:
1. Diagnostics first: Call gpm_doctor if unsure whether GPMLogin MCP is reachable or configured.
2. Never expose secrets: Never repeat Bearer tokens or proxy credentials in user-facing replies.
3. Profile creation & launch:
   - Call gpm_list_browser_versions before specifying browser_version in gpm_create_profile.
   - Use gpm_start_profile to launch a profile and obtain remote_debugging_port and websocket_debugging_url for Playwright/CDP automation (Chromium cores only; Firefox profiles do not expose CDP).
   - Use gpm_start_profiles_batch / gpm_stop_profiles_batch to launch or stop multiple profiles concurrently.
   - Always call gpm_stop_profile when finished with a browser session.
4. Destructive safety:
   - gpm_delete_profile defaults to mode="soft" (recoverable trash).
   - NEVER use mode="hard" unless the user explicitly confirms permanent deletion, and pass confirmHardDelete=true.
5. Multi-instance routing:
   - Pass instanceId to target a specific GPMLogin host when multiple instances are saved; omit it to use the default instance.
6. Forward compatibility:
   - Use gpm_list_upstream_tools and gpm_call_raw if GPMLogin adds newer upstream MCP tools.
`.trim();
