export interface GpmServerInfo {
  readonly name: string;
  readonly title?: string;
  readonly version?: string;
  readonly protocolVersion?: string;
  readonly instructions?: string;
}

export interface GpmInstanceRecord {
  readonly id: string;
  readonly label?: string;
  readonly url: string;
  readonly token?: string;
  readonly isDefault?: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly lastVerifiedAt?: string;
  readonly lastServerInfo?: GpmServerInfo;
}

export interface GpmInstancesFile {
  readonly version: 1;
  readonly defaultInstanceId: string;
  readonly instances: Record<string, GpmInstanceRecord>;
}

export interface ResolvedInstance {
  readonly id: string;
  readonly label?: string;
  readonly url: string;
  readonly token?: string;
  readonly source: "store" | "fallback_store" | "env" | "default_url";
  readonly isDefault: boolean;
}

export interface PublicInstanceSummary {
  readonly instanceId: string;
  readonly label?: string;
  readonly url: string;
  readonly tokenConfigured: boolean;
  readonly tokenPreview?: string;
  readonly isDefault: boolean;
  readonly source: "store" | "fallback_store" | "env" | "default_url";
  readonly lastVerifiedAt?: string;
  readonly lastServerInfo?: GpmServerInfo;
}

export interface TrackedRunningProfile {
  readonly instanceId: string;
  readonly profileId: string;
  readonly remoteDebuggingPort?: number;
  readonly websocketDebuggingUrl?: string;
  readonly startedAt: string;
  readonly cdpAlive?: boolean;
  readonly browserVersion?: string;
}

export interface UpstreamToolDescriptor {
  readonly name: string;
  readonly title?: string;
  readonly description?: string;
  readonly inputSchema?: Record<string, unknown>;
  readonly annotations?: Record<string, unknown>;
}

export interface UpstreamCallResult {
  readonly ok: boolean;
  readonly isError: boolean;
  readonly text: string;
  readonly parsed?: unknown;
  readonly structuredContent?: Record<string, unknown>;
}

export interface TileLayoutOptions {
  readonly columns?: number;
  readonly width?: number;
  readonly height?: number;
  readonly startX?: number;
  readonly startY?: number;
  readonly gapX?: number;
  readonly gapY?: number;
}
