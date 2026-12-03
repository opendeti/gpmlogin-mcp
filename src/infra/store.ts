import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { DEFAULT_INSTANCE_ID, STORE_LOCK_TIMEOUT_MS } from "../config/constants.js";
import { GpmError, maskSecretPreview } from "../domain/errors.js";
import type {
  GpmInstanceRecord,
  GpmInstancesFile,
  GpmServerInfo,
  PublicInstanceSummary,
  ResolvedInstance,
} from "../domain/types.js";
import { normalizeToken, validateInstanceId, validateMcpUrl } from "../domain/validation.js";
import { atomicWriteJson, KeyedMutex, withFileLock } from "./file-lock.js";

export interface GpmStoreOptions {
  readonly dataDir: string;
  readonly fallbackDataDir?: string;
  readonly defaultUrl: string;
  readonly envToken?: string;
}

export interface SaveInstanceInput {
  readonly instanceId?: string;
  readonly url: string;
  readonly token?: string;
  readonly keepExistingToken?: boolean;
  readonly label?: string;
  readonly setDefault?: boolean;
  readonly serverInfo?: GpmServerInfo;
  readonly verifiedAt?: string;
}

export class GpmStore {
  readonly dataDir: string;
  readonly fallbackDataDir?: string;
  readonly instancesFile: string;
  private readonly instancesLockFile: string;
  private readonly defaultUrl: string;
  private readonly envToken?: string;
  private readonly mutex = new KeyedMutex();

  constructor(options: GpmStoreOptions) {
    this.dataDir = path.resolve(options.dataDir);
    if (options.fallbackDataDir) {
      this.fallbackDataDir = path.resolve(options.fallbackDataDir);
    }
    this.instancesFile = path.join(this.dataDir, "instances.json");
    this.instancesLockFile = path.join(this.dataDir, "instances.lock");
    this.defaultUrl = options.defaultUrl;
    if (options.envToken) {
      this.envToken = options.envToken;
    }
  }

  async initialize(): Promise<void> {
    await mkdir(this.dataDir, { recursive: true });
  }

  private async readInstancesFile(filePath: string): Promise<GpmInstancesFile | null> {
    if (!existsSync(filePath)) return null;
    try {
      const raw = await readFile(filePath, "utf8");
      const parsed = JSON.parse(raw) as Partial<GpmInstancesFile>;
      if (!parsed || typeof parsed !== "object" || !parsed.instances || typeof parsed.instances !== "object") {
        return null;
      }
      const defaultInstanceId =
        typeof parsed.defaultInstanceId === "string" && parsed.defaultInstanceId.trim()
          ? parsed.defaultInstanceId.trim()
          : DEFAULT_INSTANCE_ID;
      return {
        version: 1,
        defaultInstanceId,
        instances: parsed.instances,
      };
    } catch {
      return null;
    }
  }

  private async loadEffectiveCatalog(): Promise<{
    catalog: GpmInstancesFile;
    source: "store" | "fallback_store";
  }> {
    const primary = await this.readInstancesFile(this.instancesFile);
    if (primary && Object.keys(primary.instances).length > 0) {
      return { catalog: primary, source: "store" };
    }
    if (this.fallbackDataDir) {
      const fallbackFile = path.join(this.fallbackDataDir, "instances.json");
      const fallback = await this.readInstancesFile(fallbackFile);
      if (fallback && Object.keys(fallback.instances).length > 0) {
        return { catalog: fallback, source: "fallback_store" };
      }
    }
    return {
      catalog: primary ?? { version: 1, defaultInstanceId: DEFAULT_INSTANCE_ID, instances: {} },
      source: "store",
    };
  }

  private async withInstancesLock<T>(operation: () => Promise<T>): Promise<T> {
    return this.mutex.run("instances", () =>
      withFileLock(this.instancesLockFile, STORE_LOCK_TIMEOUT_MS, operation, "instances.json"),
    );
  }

  private toPublicSummary(
    record: GpmInstanceRecord,
    defaultInstanceId: string,
    source: "store" | "fallback_store",
  ): PublicInstanceSummary {
    const preview = maskSecretPreview(record.token);
    return {
      instanceId: record.id,
      ...(record.label ? { label: record.label } : {}),
      url: record.url,
      tokenConfigured: Boolean(record.token),
      ...(preview ? { tokenPreview: preview } : {}),
      isDefault: record.id === defaultInstanceId,
      source,
      ...(record.lastVerifiedAt ? { lastVerifiedAt: record.lastVerifiedAt } : {}),
      ...(record.lastServerInfo ? { lastServerInfo: record.lastServerInfo } : {}),
    };
  }

  async listInstances(): Promise<{
    defaultInstanceId: string;
    instances: PublicInstanceSummary[];
  }> {
    const { catalog, source } = await this.loadEffectiveCatalog();
    const records = Object.values(catalog.instances).sort((a, b) => {
      if (a.id === catalog.defaultInstanceId) return -1;
      if (b.id === catalog.defaultInstanceId) return 1;
      return a.id.localeCompare(b.id);
    });

    const summaries = records.map((record) => this.toPublicSummary(record, catalog.defaultInstanceId, source));

    if (summaries.length === 0 && this.envToken) {
      const preview = maskSecretPreview(this.envToken);
      summaries.push({
        instanceId: DEFAULT_INSTANCE_ID,
        label: "Environment default",
        url: this.defaultUrl,
        tokenConfigured: true,
        ...(preview ? { tokenPreview: preview } : {}),
        isDefault: true,
        source: "env",
      });
    }

    return {
      defaultInstanceId: catalog.defaultInstanceId,
      instances: summaries,
    };
  }

  async resolveInstance(requestedId?: string): Promise<ResolvedInstance> {
    const normalizedRequested = requestedId !== undefined ? validateInstanceId(requestedId) : undefined;
    const { catalog, source } = await this.loadEffectiveCatalog();
    const targetId = normalizedRequested ?? catalog.defaultInstanceId ?? DEFAULT_INSTANCE_ID;

    const saved = catalog.instances[targetId];
    if (saved) {
      return {
        id: saved.id,
        ...(saved.label ? { label: saved.label } : {}),
        url: saved.url,
        ...(saved.token ? { token: saved.token } : {}),
        source,
        isDefault: saved.id === catalog.defaultInstanceId,
      };
    }

    if (normalizedRequested && Object.keys(catalog.instances).length > 0) {
      throw new GpmError(
        "instance_not_found",
        `GPMLogin instance '${normalizedRequested}' is not configured. Call gpm_list_instances or gpm_instance_save first.`,
      );
    }

    if (this.envToken) {
      return {
        id: targetId,
        label: "Environment default",
        url: this.defaultUrl,
        token: this.envToken,
        source: "env",
        isDefault: true,
      };
    }

    if (normalizedRequested) {
      throw new GpmError(
        "instance_not_found",
        `GPMLogin instance '${normalizedRequested}' is not configured. Call gpm_instance_save first.`,
      );
    }

    return {
      id: DEFAULT_INSTANCE_ID,
      url: this.defaultUrl,
      source: "default_url",
      isDefault: true,
    };
  }

  async saveInstance(input: SaveInstanceInput): Promise<PublicInstanceSummary> {
    const id = validateInstanceId(input.instanceId ?? DEFAULT_INSTANCE_ID);
    const url = validateMcpUrl(input.url);
    const normalizedToken = normalizeToken(input.token);

    return this.withInstancesLock(async () => {
      await this.initialize();
      const existingFile = (await this.readInstancesFile(this.instancesFile)) ?? {
        version: 1 as const,
        defaultInstanceId: DEFAULT_INSTANCE_ID,
        instances: {},
      };

      const existing = existingFile.instances[id];
      const now = new Date().toISOString();
      const effectiveToken =
        normalizedToken ?? (input.keepExistingToken !== false ? existing?.token : undefined);

      const record: GpmInstanceRecord = {
        id,
        ...(input.label?.trim() ? { label: input.label.trim() } : existing?.label ? { label: existing.label } : {}),
        url,
        ...(effectiveToken ? { token: effectiveToken } : {}),
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
        ...(input.verifiedAt ? { lastVerifiedAt: input.verifiedAt } : existing?.lastVerifiedAt ? { lastVerifiedAt: existing.lastVerifiedAt } : {}),
        ...(input.serverInfo ? { lastServerInfo: input.serverInfo } : existing?.lastServerInfo ? { lastServerInfo: existing.lastServerInfo } : {}),
      };

      const isFirst = Object.keys(existingFile.instances).length === 0;
      const defaultInstanceId =
        input.setDefault || isFirst || !existingFile.instances[existingFile.defaultInstanceId]
          ? id
          : existingFile.defaultInstanceId;

      const updated: GpmInstancesFile = {
        version: 1,
        defaultInstanceId,
        instances: {
          ...existingFile.instances,
          [id]: record,
        },
      };

      await atomicWriteJson(this.instancesFile, updated);
      return this.toPublicSummary(record, defaultInstanceId, "store");
    });
  }

  async recordVerification(instanceId: string, serverInfo: GpmServerInfo): Promise<void> {
    await this.withInstancesLock(async () => {
      const existingFile = await this.readInstancesFile(this.instancesFile);
      if (!existingFile || !existingFile.instances[instanceId]) return;
      const existing = existingFile.instances[instanceId];
      const now = new Date().toISOString();
      const updated: GpmInstancesFile = {
        ...existingFile,
        instances: {
          ...existingFile.instances,
          [instanceId]: {
            ...existing,
            updatedAt: now,
            lastVerifiedAt: now,
            lastServerInfo: serverInfo,
          },
        },
      };
      await atomicWriteJson(this.instancesFile, updated);
    });
  }

  async setDefaultInstance(instanceId: string): Promise<PublicInstanceSummary> {
    const id = validateInstanceId(instanceId);
    return this.withInstancesLock(async () => {
      const existingFile = await this.readInstancesFile(this.instancesFile);
      const record = existingFile?.instances[id];
      if (!existingFile || !record) {
        throw new GpmError("instance_not_found", `GPMLogin instance '${id}' is not configured.`);
      }
      const updated: GpmInstancesFile = {
        ...existingFile,
        defaultInstanceId: id,
      };
      await atomicWriteJson(this.instancesFile, updated);
      return this.toPublicSummary(record, id, "store");
    });
  }

  async removeInstance(instanceId: string): Promise<{ removed: boolean; defaultInstanceId: string }> {
    const id = validateInstanceId(instanceId);
    return this.withInstancesLock(async () => {
      const existingFile = await this.readInstancesFile(this.instancesFile);
      if (!existingFile || !existingFile.instances[id]) {
        throw new GpmError("instance_not_found", `GPMLogin instance '${id}' does not exist.`);
      }
      const nextInstances = { ...existingFile.instances };
      delete nextInstances[id];
      const remainingIds = Object.keys(nextInstances).sort();
      const nextDefault =
        existingFile.defaultInstanceId === id
          ? (remainingIds[0] ?? DEFAULT_INSTANCE_ID)
          : existingFile.defaultInstanceId;
      const updated: GpmInstancesFile = {
        version: 1,
        defaultInstanceId: nextDefault,
        instances: nextInstances,
      };
      await atomicWriteJson(this.instancesFile, updated);
      return { removed: true, defaultInstanceId: nextDefault };
    });
  }
}
