#!/usr/bin/env node
import { DEFAULT_GPMLOGIN_MCP_URL } from "./config/constants.js";
import { loadRuntimeConfig } from "./config/env.js";
import { formatCleanErrorPayload } from "./domain/errors.js";
import { GpmService } from "./gpm/gpm-service.js";
import { StderrLogger } from "./infra/logger.js";
import { GpmStore } from "./infra/store.js";

function parseArgs(argv: string[]): { positional: string[]; flags: Record<string, string | boolean> } {
  const positional: string[] = [];
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i] ?? "";
    if (token.startsWith("--")) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith("--")) {
        flags[key] = next;
        i += 1;
      } else {
        flags[key] = true;
      }
    } else {
      positional.push(token);
    }
  }
  return { positional, flags };
}

function stringFlag(flags: Record<string, string | boolean>, key: string): string | undefined {
  const val = flags[key];
  return typeof val === "string" ? val : undefined;
}

function numberFlag(flags: Record<string, string | boolean>, key: string): number | undefined {
  const raw = stringFlag(flags, key);
  if (!raw) return undefined;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function boolFlag(flags: Record<string, string | boolean>, key: string): boolean {
  const val = flags[key];
  if (val === true) return true;
  if (typeof val === "string") return val === "true" || val === "1";
  return false;
}

function printJson(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

function printUsage(): void {
  process.stdout.write(
    [
      "Deti GPMLogin MCP CLI",
      "",
      "Commands:",
      "  doctor [--instance <id>] [--offline]",
      "  instance list",
      "  instance save [id] [--url <url>] [--token <token>] [--label <label>] [--default] [--no-verify]",
      "  instance default <id>",
      "  instance remove <id>",
      "  profiles list [--page N] [--size N] [--search text] [--sort 0..3] [--instance <id>]",
      "  profiles get <id> [--instance <id>]",
      "  profiles start <id> [--skip-proxy-check] [--size W,H] [--pos X,Y] [--scale N] [--instance <id>]",
      "  profiles stop <id> [--instance <id>]",
      "  versions [--instance <id>]",
      "  groups list [--page N] [--size N] [--search text] [--instance <id>]",
      "  proxies list [--page N] [--size N] [--search text] [--instance <id>]",
      "  extensions list [--instance <id>]",
      "  upstream-tools [--instance <id>]",
      "",
    ].join("\n"),
  );
}

async function main(): Promise<void> {
  const { positional, flags } = parseArgs(process.argv.slice(2));
  const [cmd, sub, arg] = positional;

  if (!cmd || cmd === "help" || cmd === "--help" || cmd === "-h") {
    printUsage();
    return;
  }

  const config = loadRuntimeConfig();
  const logger = new StderrLogger(config.logLevel, "deti-gpmlogin-cli");
  const store = new GpmStore({
    dataDir: config.dataDir,
    ...(config.fallbackDataDir ? { fallbackDataDir: config.fallbackDataDir } : {}),
    defaultUrl: config.defaultUrl,
    ...(config.envToken ? { envToken: config.envToken } : {}),
  });
  await store.initialize();

  const gpm = new GpmService({
    store,
    dataDirSource: config.dataDirSource,
    requestTimeoutMs: config.requestTimeoutMs,
    startTimeoutMs: config.startTimeoutMs,
    logger,
  });

  const instanceId = stringFlag(flags, "instance");

  try {
    if (cmd === "doctor") {
      printJson(
        await gpm.doctor({
          ...(instanceId ? { instanceId } : {}),
          verifyLive: !boolFlag(flags, "offline"),
        }),
      );
      return;
    }

    if (cmd === "instance") {
      if (sub === "list") {
        printJson(await gpm.listInstances());
        return;
      }
      if (sub === "save") {
        const targetId = arg ?? stringFlag(flags, "id") ?? "default";
        const url = stringFlag(flags, "url") ?? config.defaultUrl ?? DEFAULT_GPMLOGIN_MCP_URL;
        const token = stringFlag(flags, "token") ?? process.env.GPMLOGIN_API_TOKEN?.trim();
        const label = stringFlag(flags, "label");
        printJson(
          await gpm.saveInstance({
            instanceId: targetId,
            url,
            ...(token ? { token } : {}),
            ...(label ? { label } : {}),
            setDefault: boolFlag(flags, "default"),
            verifyLive: !boolFlag(flags, "no-verify"),
          }),
        );
        return;
      }
      if (sub === "default" && arg) {
        printJson(await gpm.setDefaultInstance(arg));
        return;
      }
      if (sub === "remove" && arg) {
        printJson(await gpm.removeInstance(arg));
        return;
      }
      printUsage();
      process.exitCode = 1;
      return;
    }

    if (cmd === "profiles") {
      if (sub === "list") {
        printJson(
          await gpm.callUpstreamTool(
            "list_profiles",
            {
              page: numberFlag(flags, "page"),
              page_size: numberFlag(flags, "size"),
              search: stringFlag(flags, "search"),
              sort: numberFlag(flags, "sort"),
            },
            { ...(instanceId ? { instanceId } : {}) },
          ),
        );
        return;
      }
      if (sub === "get" && arg) {
        printJson(
          await gpm.callUpstreamTool("get_profile", { id: arg }, { ...(instanceId ? { instanceId } : {}) }),
        );
        return;
      }
      if (sub === "start" && arg) {
        const scale = numberFlag(flags, "scale");
        const pos = stringFlag(flags, "pos");
        const size = stringFlag(flags, "size");
        const port = numberFlag(flags, "port");
        const extraArgs = stringFlag(flags, "args");
        printJson(
          await gpm.startProfile({
            id: arg,
            ...(port !== undefined ? { remote_debugging_port: port } : {}),
            ...(scale !== undefined ? { window_scale: scale } : {}),
            ...(pos !== undefined ? { window_pos: pos } : {}),
            ...(size !== undefined ? { window_size: size } : {}),
            ...(boolFlag(flags, "skip-proxy-check") ? { skip_proxy_check: true } : {}),
            ...(extraArgs !== undefined ? { addition_args: extraArgs } : {}),
            ...(instanceId ? { instanceId } : {}),
          }),
        );
        return;
      }
      if (sub === "stop" && arg) {
        printJson(await gpm.stopProfile({ id: arg, ...(instanceId ? { instanceId } : {}) }));
        return;
      }
      printUsage();
      process.exitCode = 1;
      return;
    }

    if (cmd === "versions") {
      printJson(
        await gpm.callUpstreamTool("list_browser_versions", {}, { ...(instanceId ? { instanceId } : {}) }),
      );
      return;
    }

    if (cmd === "groups" && sub === "list") {
      printJson(
        await gpm.callUpstreamTool(
          "list_groups",
          {
            page: numberFlag(flags, "page"),
            page_size: numberFlag(flags, "size"),
            search: stringFlag(flags, "search"),
          },
          { ...(instanceId ? { instanceId } : {}) },
        ),
      );
      return;
    }

    if (cmd === "proxies" && sub === "list") {
      printJson(
        await gpm.callUpstreamTool(
          "list_proxies",
          {
            page: numberFlag(flags, "page"),
            page_size: numberFlag(flags, "size"),
            search: stringFlag(flags, "search"),
          },
          { ...(instanceId ? { instanceId } : {}) },
        ),
      );
      return;
    }

    if (cmd === "extensions" && sub === "list") {
      printJson(
        await gpm.callUpstreamTool("list_extensions", {}, { ...(instanceId ? { instanceId } : {}) }),
      );
      return;
    }

    if (cmd === "upstream-tools") {
      printJson(await gpm.listUpstreamTools(instanceId));
      return;
    }

    printUsage();
    process.exitCode = 1;
  } catch (error) {
    printJson(formatCleanErrorPayload(error));
    process.exitCode = 1;
  } finally {
    await gpm.close();
  }
}

await main();
