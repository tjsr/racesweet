import {
  createServer as createHttpServer,
  type Server as HttpServer,
} from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { readFile, stat } from "node:fs/promises";
import {
  createServer as createHttpsServer,
  type Server as HttpsServer,
} from "node:https";
import type { AddressInfo, Socket } from "node:net";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import path from "node:path";
import type { EventCatalogState } from "../../catalog/eventCatalog.js";
import type { EventCatalogMutation } from "../../ledger/eventCatalogLedger.js";
import type { ReplaySeekTarget } from '../../model/eventReplay.js';
import type { DisplayComponent } from '../../model/displayScreen.js';
import type { CategoryId } from "../../processing/category.js";
import type { EventEntrantId } from "../../model/entrant.js";
import type { EventId, SessionId } from "../../model/raceevent.js";
import { buildDisplayProjection, type DisplaySnapshot } from '../../processing/displayProjection.js';
import type { ParticipantPassingRecord } from "../../model/timerecord.js";
import type {
  EventTimeRecord,
  TimeRecord,
  TimeRecordSource,
} from "../../model/timerecord.js";
import { RECORD_TX_CROSSING } from "../../model/timerecord.js";
import { parseUnparsedChipCrossings } from "../../parsers/genericTimeParser.js";
import { parseRfidLine } from "../../parsers/rfidtiming/rfidtiming.js";
import type {
  ApiProblem,
  ApplicationBootstrap,
  AuthenticatedUser,
  JsonValue,
  LoginRequest,
  RuntimeCapabilities,
  SetupRequest,
  UserRole,
} from "../../model/serverApi.js";
import {
  NodeJsonEventCatalogPersistence,
  NodeJsonRaceAdminPersistence,
  NodeJsonSystemConfigPersistence,
} from "../../persistence/nodePersistence.js";
import type { AdministrativeChanges } from "../../persistence/raceAdminPersistence.js";
import { EventCatalogService } from "../../service/eventCatalogService.js";
import { SystemConfigService } from "../../service/systemConfigService.js";
import {
  type ListenerServerConfig,
  type DataSourceConfig,
  type SystemConfiguration,
  getSessionAssignedSourceIds,
  normalizeSystemConfiguration,
} from "../systemConfig.js";
import { getOpenApiSpecification } from "../openapi.js";
import { RESTART_REQUIRED_AFTER } from "../restartVersion.js";
import { AuthStore } from "./authStore.js";
import { DomainEventHub } from "./domainEventHub.js";
import {
  type EventReplayCommand,
  type EventReplayMode,
  type EventReplayRecord,
  EventReplayHub,
} from "./eventReplayHub.js";
import { UploadStore } from "./uploadStore.js";
import { parseManualCrossingSubmission, type ManualCrossingSubmission } from "./manualCrossingRequest.js";
import {
  formatRfidDecoderBytesForDisplay,
  RfidDecoderListenerService,
} from "./rfidDecoderListenerService.js";
import { v5 as uuidv5 } from "uuid";
import type { IracingCrossingRecord } from "../../utils/iracingRelay.js";

type ListenerServer = HttpServer | HttpsServer;

const SESSION_COOKIE_NAME: string = "racesweet_session";
const LOGIN_ATTEMPT_WINDOW_MS: number = 60_000;
const LOGIN_BLOCK_DURATION_MS: number = 5 * 60_000;
const MAXIMUM_LOGIN_ATTEMPTS: number = 5;
const requiredSwaggerAssets: string[] = [
  "swagger-ui.css",
  "swagger-ui-bundle.js",
  "swagger-ui-standalone-preset.js",
];
const staticContentTypes: Record<string, string> = {
  ".css": "text/css; charset=utf-8",
  ".gif": "image/gif",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

const rolePermissions: Record<UserRole, string[]> = {
  admin: ["race:read", "race:write", "server:admin", "users:admin"],
  operator: ["race:read", "race:write"],
  viewer: ["race:read"],
};

export interface RaceSweetApplicationServerOptions {
  assetSource?: string;
  dataDirectory: string;
  eventRetention?: number;
  externalAssetSource?: string | null;
  swaggerAssetDirectory?: string;
}

export interface StartedRaceSweetServer {
  origin: string;
  port: number;
}

interface JsonObject {
  [key: string]: JsonValue;
}

interface LoginAttemptState {
  blockedUntil?: number;
  failures: number[];
}

const MAXIMUM_JSON_REQUEST_BODY_BYTES: number = 100 * 1024 * 1024;

const jsonValue = (value: object): JsonValue =>
  JSON.parse(JSON.stringify(value)) as JsonValue;

const readRequestBody = async <TValue>(
  request: IncomingMessage,
): Promise<TValue> =>
  new Promise<TValue>((resolve, reject): void => {
    let body: string = "";
    request.setEncoding("utf8");
    request.on("data", (chunk: string): void => {
      body += chunk;
      if (Buffer.byteLength(body, "utf8") > MAXIMUM_JSON_REQUEST_BODY_BYTES) {
        reject(new Error("Request body exceeds the 100 MiB JSON limit."));
        request.destroy();
      }
    });
    request.on("end", (): void => {
      try {
        resolve(JSON.parse(body || "{}") as TValue);
      } catch (error: unknown) {
        reject(error);
      }
    });
    request.on("error", reject);
  });

const parseCookies = (header: string | undefined): Record<string, string> =>
  Object.fromEntries(
    (header || "")
      .split(";")
      .map((item: string): string[] => item.trim().split("="))
      .filter((item: string[]): boolean => item.length >= 2)
      .map((item: string[]): [string, string] => [
        item[0] || "",
        decodeURIComponent(item.slice(1).join("=")),
      ]),
  );

const sendJson = (
  response: ServerResponse,
  status: number,
  value: object,
  headers: Record<string, string> = {},
): void => {
  response
    .writeHead(status, {
      "cache-control": "no-store",
      "content-type": "application/json; charset=utf-8",
      ...headers,
    })
    .end(JSON.stringify(value));
};

const sendProblem = (
  response: ServerResponse,
  status: number,
  error: string,
): void => {
  sendJson(response, status, { error, status } satisfies ApiProblem);
};

const sendHtml = (
  response: ServerResponse,
  status: number,
  html: string | Buffer,
): void => {
  response
    .writeHead(status, {
      "cache-control": "no-store",
      "content-type": "text/html; charset=utf-8",
    })
    .end(html);
};

const getUnavailablePage = (
  title: string,
  message: string,
  action: string,
): string => `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title}</title>
  <style>
    body { color: #202124; font: 16px/1.5 system-ui, sans-serif; margin: 3rem auto; max-width: 48rem; padding: 0 1.5rem; }
    h1 { color: #b3261e; }
    code { background: #f1f3f4; border-radius: 0.25rem; padding: 0.15rem 0.35rem; }
  </style>
</head>
<body>
  <main>
    <h1>${title}</h1>
    <p>${message}</p>
    <p>${action}</p>
  </main>
</body>
</html>`;

const getLocalScriptPaths = (html: string): string[] =>
  Array.from(html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["']/giu))
    .map((match: RegExpMatchArray): string => match[1] || "")
    .filter(
      (source: string): boolean =>
        source.length > 0 && !/^(?:data:|https?:|\/\/)/iu.test(source),
    )
    .map(
      (source: string): string => new URL(source, "http://localhost/").pathname,
    );

const isStaticAssetRequest = (requestPath: string): boolean =>
  path.posix.extname(requestPath) !== "";

const applicationAssetCacheControl = (requestPath: string): string =>
  /(?:^|[.-])[a-f0-9]{8,}(?:[.-]|$)/iu.test(path.posix.basename(requestPath))
    ? "public, max-age=31536000, immutable"
    : "no-cache";

const setSecurityHeaders = (response: ServerResponse): void => {
  response.setHeader(
    "content-security-policy",
    [
      "default-src 'self'",
      "connect-src 'self'",
      "font-src 'self' data:",
      "img-src 'self' data:",
      "script-src 'self' 'unsafe-inline'",
      "style-src 'self' 'unsafe-inline'",
    ].join("; "),
  );
  response.setHeader("referrer-policy", "same-origin");
  response.setHeader("x-content-type-options", "nosniff");
  response.setHeader("x-frame-options", "DENY");
};

const getSwaggerUiHtml = (): string => `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>RaceSweet API documentation</title>
  <link rel="stylesheet" href="/api/swagger-ui/swagger-ui.css">
</head>
<body>
  <div id="swagger-ui"></div>
  <script src="/api/swagger-ui/swagger-ui-bundle.js"></script>
  <script src="/api/swagger-ui/swagger-ui-standalone-preset.js"></script>
  <script src="/api/swagger-ui/swagger-ui-init.js"></script>
</body>
</html>`;

const getSwaggerUiInit = (): string => `window.onload = function () {
  window.ui = SwaggerUIBundle({
    dom_id: '#swagger-ui',
    deepLinking: true,
    layout: 'StandaloneLayout',
    presets: [SwaggerUIBundle.presets.apis, SwaggerUIStandalonePreset],
    url: '/api/openapi.json'
  });
};`;

const closeServer = async (server: ListenerServer): Promise<void> =>
  new Promise<void>((resolve, reject): void => {
    server.close((error?: Error): void => (error ? reject(error) : resolve()));
  });

const listen = async (
  server: ListenerServer,
  port: number,
  host?: string,
): Promise<number> =>
  new Promise<number>((resolve, reject): void => {
    server.once("error", reject);
    server.listen(port, host, (): void => {
      server.off("error", reject);
      resolve((server.address() as AddressInfo).port);
    });
  });

const listenerConfigsEqual = (
  left: ListenerServerConfig,
  right: ListenerServerConfig,
): boolean =>
  left.certificatePath === right.certificatePath &&
  left.enabled === right.enabled &&
  left.httpPort === right.httpPort &&
  left.httpsPort === right.httpsPort &&
  left.privateKeyPath === right.privateKeyPath;

const listeningPort = (
  server: ListenerServer | undefined,
): number | undefined => {
  if (!server?.listening) {
    return undefined;
  }
  const address: AddressInfo | string | null = server.address();
  return typeof address === "object" && address !== null
    ? address.port
    : undefined;
};

const safeConfiguration = (
  config: SystemConfiguration,
): ApplicationBootstrap["systemConfiguration"] => ({
  dataSources: config.dataSources.map((source) => ({
    enabled: source.enabled,
    id: source.id,
    name: source.name,
    type: source.type,
  })),
  eventSourceAssignments: config.eventSourceAssignments,
  sessionSourceAssignments: config.sessionSourceAssignments,
});

const sharedConfigurationForClient = (
  config: SystemConfiguration,
): SystemConfiguration => ({
  ...config,
  dataSources: config.dataSources.map((source) => ({
    ...source,
    apiConfig: source.apiConfig
      ? {
          ...source.apiConfig,
          authHeaderValue: "",
        }
      : undefined,
  })),
  listenerServer: undefined,
  remoteServer: undefined,
});

const requestProtocol = (request: IncomingMessage): "http" | "https" =>
  request.socket && "encrypted" in request.socket ? "https" : "http";

const isMutationMethod = (method: string | undefined): boolean =>
  method !== undefined && !["GET", "HEAD", "OPTIONS"].includes(method);

const getReplayMode = (value: string | null): EventReplayMode => {
  if (value === null || value === "replay") {
    return "replay";
  }
  if (value === "live") {
    return value;
  }
  throw new Error('Replay mode must be "live" or "replay".');
};

const getReplaySpeed = (value: string | null): number => {
  if (value === null) {
    return 1;
  }
  const speed: number = Number(value);
  if (!Number.isFinite(speed) || speed < 0.01 || speed > 1_000) {
    throw new Error("Replay speed must be a number between 0.01 and 1000.");
  }
  return speed;
};

const resolveDevelopmentAssetUrl = (
  assetSource: string,
  requestPath: string,
): URL => {
  const baseUrl: URL = new URL(assetSource);
  return requestPath === "/" ? baseUrl : new URL(requestPath, baseUrl.origin);
};

export class RaceSweetApplicationServer {
  private readonly assetSource: string | undefined;
  private readonly authStore: AuthStore;
  private commandQueue: Promise<void> = Promise.resolve();
  private readonly dataDirectory: string;
  private readonly eventHub: DomainEventHub;
  private readonly eventReplayHub = new EventReplayHub();
  private readonly displayStreams = new Map<ServerResponse, { interval: NodeJS.Timeout; token: string }>();
  private readonly externalAssetSource: string | undefined;
  private activeListenerConfig: ListenerServerConfig | undefined;
  private eventCatalogService: EventCatalogService | undefined;
  private externalHttpServer: HttpServer | undefined;
  private externalHttpsServer: HttpsServer | undefined;
  private internalServer: HttpServer | undefined;
  private readonly loginAttempts = new Map<string, LoginAttemptState>();
  private readonly launchedVersion: string;
  private readonly sockets = new Set<Socket>();
  private systemConfigService: SystemConfigService | undefined;
  private readonly raceAdminPersistence: NodeJsonRaceAdminPersistence;
  private readonly rfidDecoderListeners: RfidDecoderListenerService;
  private readonly swaggerAssetDirectory: string;
  private readonly uploadStore: UploadStore;

  public constructor(options: RaceSweetApplicationServerOptions) {
    this.assetSource = options.assetSource;
    this.dataDirectory = options.dataDirectory;
    this.externalAssetSource =
      options.externalAssetSource === null
        ? undefined
        : options.externalAssetSource || options.assetSource;
    this.authStore = new AuthStore(
      path.join(options.dataDirectory, "users.json"),
    );
    this.eventHub = new DomainEventHub(options.eventRetention);
    this.launchedVersion = RESTART_REQUIRED_AFTER;
    this.raceAdminPersistence = new NodeJsonRaceAdminPersistence(
      path.join(options.dataDirectory, "admin-overrides.json"),
    );
    this.rfidDecoderListeners = new RfidDecoderListenerService({
      onData: async (source: DataSourceConfig, data: Buffer): Promise<void> => {
        this.eventHub.publish(
          "source",
          "source.rfid-decoder-data",
          jsonValue({
            data: formatRfidDecoderBytesForDisplay(data),
            sourceId: source.id,
          }),
        );
      },
      onLines: (source, lines) => this.acceptRfidDecoderLines(source, lines),
    });
    this.swaggerAssetDirectory =
      options.swaggerAssetDirectory ||
      path.resolve("node_modules", "swagger-ui-dist");
    this.uploadStore = new UploadStore(
      path.join(options.dataDirectory, "uploads"),
    );
  }

  public initialize = async (): Promise<void> => {
    await this.authStore.initialize();
    this.eventCatalogService = await EventCatalogService.create(
      new NodeJsonEventCatalogPersistence(
        path.join(this.dataDirectory, "event-catalog.json"),
      ),
    );
    this.eventCatalogService.setOnPersistedLedger(async (): Promise<void> => this.refreshDisplayStreams());
    this.systemConfigService = await SystemConfigService.create(
      new NodeJsonSystemConfigPersistence(
        path.join(this.dataDirectory, "system-config.json"),
      ),
    );
    await this.rfidDecoderListeners.reload(
      this.systemConfigService.state.dataSources,
    );
  };

  public get listenerConfig(): ListenerServerConfig {
    this.assertInitialized();
    return this.systemConfigService!.state.listenerServer || { enabled: false };
  }

  public startInternal = async (): Promise<StartedRaceSweetServer> => {
    this.assertInitialized();
    if (this.internalServer) {
      const address: AddressInfo = this.internalServer.address() as AddressInfo;
      return {
        origin: `http://127.0.0.1:${address.port}`,
        port: address.port,
      };
    }
    this.internalServer = createHttpServer(
      (request: IncomingMessage, response: ServerResponse): void => {
        void this.handleRequest(request, response, this.assetSource);
      },
    );
    this.trackSockets(this.internalServer);
    const port: number = await listen(this.internalServer, 0, "127.0.0.1");
    return {
      origin: `http://127.0.0.1:${port}`,
      port,
    };
  };

  public reloadExternal = async (
    config: ListenerServerConfig,
  ): Promise<void> => {
    if (
      this.activeListenerConfig &&
      listenerConfigsEqual(this.activeListenerConfig, config)
    ) {
      return;
    }
    let nextHttpServer: HttpServer | undefined;
    let nextHttpsServer: HttpsServer | undefined;
    if (config.enabled && config.httpPort) {
      if (listeningPort(this.externalHttpServer) === config.httpPort) {
        nextHttpServer = this.externalHttpServer;
      } else {
        nextHttpServer = createHttpServer(
          (request: IncomingMessage, response: ServerResponse): void => {
            void this.handleRequest(
              request,
              response,
              this.externalAssetSource,
            );
          },
        );
        this.trackSockets(nextHttpServer);
      }
    }
    if (
      config.enabled &&
      config.httpsPort &&
      config.certificatePath &&
      config.privateKeyPath
    ) {
      const secureContext: { cert: Buffer; key: Buffer } = {
        cert: await readFile(config.certificatePath),
        key: await readFile(config.privateKeyPath),
      };
      if (listeningPort(this.externalHttpsServer) === config.httpsPort) {
        this.externalHttpsServer!.setSecureContext(secureContext);
        nextHttpsServer = this.externalHttpsServer;
      } else {
        nextHttpsServer = createHttpsServer(
          secureContext,
          (request: IncomingMessage, response: ServerResponse): void => {
            void this.handleRequest(
              request,
              response,
              this.externalAssetSource,
            );
          },
        );
        this.trackSockets(nextHttpsServer);
      }
    }
    await Promise.all([
      nextHttpServer && !nextHttpServer.listening && config.httpPort
        ? listen(nextHttpServer, config.httpPort)
        : undefined,
      nextHttpsServer && !nextHttpsServer.listening && config.httpsPort
        ? listen(nextHttpsServer, config.httpsPort)
        : undefined,
    ]);
    const previous: ListenerServer[] = [
      this.externalHttpServer,
      this.externalHttpsServer,
    ].filter(
      (server: ListenerServer | undefined): server is ListenerServer =>
        server !== undefined &&
        server !== nextHttpServer &&
        server !== nextHttpsServer,
    );
    this.externalHttpServer = nextHttpServer;
    this.externalHttpsServer = nextHttpsServer;
    this.activeListenerConfig = { ...config };
    await Promise.all(previous.map(closeServer));
  };

  public close = async (): Promise<void> => {
    this.eventHub.close();
    this.eventReplayHub.close();
    this.displayStreams.forEach(({ interval }, response): void => {
      clearInterval(interval);
      response.end();
    });
    this.displayStreams.clear();
    await this.rfidDecoderListeners.close();
    await this.uploadStore.close();
    const servers: ListenerServer[] = [
      this.internalServer,
      this.externalHttpServer,
      this.externalHttpsServer,
    ].filter(
      (server: ListenerServer | undefined): server is ListenerServer =>
        server !== undefined,
    );
    this.sockets.forEach((socket: Socket): void => {
      socket.destroy();
    });
    this.sockets.clear();
    await Promise.all(
      servers.map(closeServer).map((closing: Promise<void>): Promise<void> =>
        closing.catch((error: Error): void => {
          if (!error.message.includes("Server is not running")) {
            throw error;
          }
        }),
      ),
    );
    this.internalServer = undefined;
    this.externalHttpServer = undefined;
    this.externalHttpsServer = undefined;
    this.activeListenerConfig = undefined;
  };

  private acceptRfidDecoderLines = async (
    source: DataSourceConfig,
    lines: string[],
  ): Promise<void> => {
    if (lines.length === 0) {
      return;
    }
    await this.enqueueCommand(async (): Promise<void> => {
      const catalog = this.eventCatalogService!.catalog;
      const targets = catalog.sessions.filter((session) =>
        getSessionAssignedSourceIds(
          this.systemConfigService!.state,
          session.eventId,
          session.id,
        ).includes(source.id),
      );
      const beforeCount: number = this.eventCatalogService!.mutations.length;
      const sourceNamespace: string = uuidv5(source.id, uuidv5.URL);

      for (const target of targets) {
        const event = catalog.events.find(
          (candidate) => candidate.id === target.eventId,
        );
        if (!event) {
          continue;
        }
        const eventDate: Date = new Date(`${event.date}T00:00:00`);
        if (Number.isNaN(eventDate.getTime())) {
          throw new Error(
            `RFID decoder source "${source.name}" cannot use event "${event.name}" because its date is invalid.`,
          );
        }

        const existingRaceState =
          this.eventCatalogService!.getImportedRaceState(event.id, target.id) ||
          {};
        const existingRecords: TimeRecord[] = existingRaceState.records || [];
        const parsedRecords: EventTimeRecord[] = lines.flatMap(
          (line: string, index: number): EventTimeRecord[] => {
            try {
              const parsed: TimeRecord | undefined = parseUnparsedChipCrossings(
                eventDate,
                [parseRfidLine(line, sourceNamespace)],
              )[0];
              return parsed
                ? [
                    {
                      ...parsed,
                      eventId: event.id,
                      recordType: RECORD_TX_CROSSING,
                      sequence: existingRecords.length + index,
                      sessionId: target.id,
                      source: source.id,
                    },
                  ]
                : [];
            } catch (error: unknown) {
              console.warn(
                `Ignoring invalid RFID decoder line from source "${source.name}": ${error instanceof Error ? error.message : String(error)}`,
              );
              return [];
            }
          },
        );
        const existingRecordIds = new Set(
          existingRecords.map((record: TimeRecord): string => record.id),
        );
        const newRecords: TimeRecord[] = parsedRecords.filter(
          (record: TimeRecord): boolean => {
            if (existingRecordIds.has(record.id)) {
              return false;
            }
            existingRecordIds.add(record.id);
            return true;
          },
        );
        if (newRecords.length === 0) {
          continue;
        }
        const timeRecordSources: TimeRecordSource[] = [
          ...(existingRaceState.timeRecordSources || []),
          ...((existingRaceState.timeRecordSources || []).some(
            (recordSource: TimeRecordSource): boolean =>
              recordSource.name === source.name,
          )
            ? []
            : [{ id: source.id, name: source.name }]),
        ];
        await this.eventCatalogService!.updateImportedRaceState(
          event.id,
          target.id,
          {
            ...existingRaceState,
            records: [...existingRecords, ...newRecords],
            timeRecordSources,
          },
        );
        newRecords.forEach((record: TimeRecord): void => {
          this.eventReplayHub.publish({
            eventId: event.id,
            record,
            sessionId: target.id,
          });
        });
      }

      const mutations: EventCatalogMutation[] =
        this.eventCatalogService!.mutations.slice(beforeCount);
      if (mutations.length > 0) {
        this.eventHub.publish(
          "catalog",
          "catalog.mutations-applied",
          jsonValue({ mutations }),
        );
      }
    });
  };

  private acceptIracingCrossings = async (
    sourceId: string,
    sessionId: string,
    crossings: IracingCrossingRecord[],
  ): Promise<number> => {
    const source: DataSourceConfig | undefined =
      this.systemConfigService!.state.dataSources.find(
        (candidate: DataSourceConfig): boolean => candidate.id === sourceId,
      );
    if (!source || source.type !== "timing-iracing-agent") {
      throw new Error(`iRacing source "${sourceId}" was not found.`);
    }
    const catalog = this.eventCatalogService!.catalog;
    let acceptedCount: number = 0;
    const beforeCount: number = this.eventCatalogService!.mutations.length;
    await this.enqueueCommand(async (): Promise<void> => {
      const sourceNamespace: string = uuidv5(source.id, uuidv5.URL);
      const requestedSessionId: string | undefined =
        sessionId === "active" ? catalog.activeSessionId : sessionId;
      const targets = catalog.sessions.filter(
        (session) =>
          session.id === requestedSessionId &&
          getSessionAssignedSourceIds(
            this.systemConfigService!.state,
            session.eventId,
            session.id,
          ).includes(source.id),
      );
      for (const target of targets) {
        const event = catalog.events.find(
          (candidate) => candidate.id === target.eventId,
        );
        if (!event) {
          continue;
        }
        const existingRaceState =
          this.eventCatalogService!.getImportedRaceState(event.id, target.id) ||
          {};
        const existingRecords: TimeRecord[] = existingRaceState.records || [];
        const existingRecordIds: Set<string> = new Set(
          existingRecords.map((record: TimeRecord): string => record.id),
        );
        const newRecords: EventTimeRecord[] = crossings
          .filter(
            (crossing: IracingCrossingRecord): boolean =>
              !existingRecordIds.has(uuidv5(crossing.id, sourceNamespace)),
          )
          .map(
            (
              crossing: IracingCrossingRecord,
              index: number,
            ): EventTimeRecord & { chipCode: number } => ({
              ...crossing,
              eventId: event.id,
              id: uuidv5(crossing.id, sourceNamespace),
              sequence: existingRecords.length + index,
              sessionId: target.id,
              source: source.id,
              time: new Date(crossing.time),
            }),
          );
        if (newRecords.length === 0) {
          continue;
        }
        acceptedCount += newRecords.length;
        await this.eventCatalogService!.updateImportedRaceState(
          event.id,
          target.id,
          {
            ...existingRaceState,
            records: [...existingRecords, ...newRecords],
            timeRecordSources: [
              ...(existingRaceState.timeRecordSources || []),
              ...((existingRaceState.timeRecordSources || []).some(
                (recordSource): boolean => recordSource.id === source.id,
              )
                ? []
                : [{ id: source.id, name: source.name }]),
            ],
          },
        );
        newRecords.forEach((record: EventTimeRecord): void => {
          this.eventReplayHub.publish({
            eventId: event.id,
            record,
            sessionId: target.id,
          });
        });
      }
    });
    const mutations: EventCatalogMutation[] =
      this.eventCatalogService!.mutations.slice(beforeCount);
    if (mutations.length > 0) {
      this.eventHub.publish(
        "catalog",
        "catalog.mutations-applied",
        jsonValue({ mutations }),
      );
    }
    return acceptedCount;
  };

  private activeListenerStatus = (): ListenerServerConfig => {
    const configured: ListenerServerConfig = this.listenerConfig;
    const httpPort: number | undefined = listeningPort(this.externalHttpServer);
    const httpsPort: number | undefined = listeningPort(
      this.externalHttpsServer,
    );
    return {
      enabled: httpPort !== undefined || httpsPort !== undefined,
      httpPort: httpPort ?? configured.httpPort,
      httpsPort: httpsPort ?? configured.httpsPort,
    };
  };

  private assertInitialized = (): void => {
    if (!this.eventCatalogService || !this.systemConfigService) {
      throw new Error(
        "RaceSweetApplicationServer.initialize() must complete before the server starts.",
      );
    }
  };

  private trackSockets = (server: ListenerServer): void => {
    server.on("connection", (socket: Socket): void => {
      this.sockets.add(socket);
      socket.once("close", (): void => {
        this.sockets.delete(socket);
      });
    });
  };

  private authenticatedUser = (
    request: IncomingMessage,
  ): AuthenticatedUser | undefined => {
    const token: string | undefined = parseCookies(request.headers.cookie)[
      SESSION_COOKIE_NAME
    ];
    return this.authStore.getUserForSession(token);
  };

  private requireUser = (
    request: IncomingMessage,
    response: ServerResponse,
    permission: string,
  ): AuthenticatedUser | undefined => {
    const user: AuthenticatedUser | undefined = this.authenticatedUser(request);
    if (!user) {
      sendProblem(response, 401, "Authentication is required.");
      return undefined;
    }
    if (!rolePermissions[user.role].includes(permission)) {
      sendProblem(
        response,
        403,
        "Your RaceSweet role does not permit this operation.",
      );
      return undefined;
    }
    return user;
  };

  private validRequestOrigin = (request: IncomingMessage): boolean => {
    const origin: string | undefined = request.headers.origin;
    if (!origin) {
      return true;
    }
    const host: string | undefined = request.headers.host;
    return (
      host !== undefined && origin === `${requestProtocol(request)}://${host}`
    );
  };

  private getLoginAttemptKey = (request: IncomingMessage): string =>
    request.socket.remoteAddress || "unknown";

  private getLoginRetrySeconds = (
    request: IncomingMessage,
  ): number | undefined => {
    const now: number = Date.now();
    const key: string = this.getLoginAttemptKey(request);
    const state: LoginAttemptState | undefined = this.loginAttempts.get(key);
    if (!state) {
      return undefined;
    }
    if (state.blockedUntil && state.blockedUntil > now) {
      return Math.max(1, Math.ceil((state.blockedUntil - now) / 1_000));
    }
    const failures: number[] = state.failures.filter(
      (timestamp: number): boolean => now - timestamp < LOGIN_ATTEMPT_WINDOW_MS,
    );
    if (failures.length === 0) {
      this.loginAttempts.delete(key);
      return undefined;
    }
    this.loginAttempts.set(key, { failures });
    return undefined;
  };

  private recordLoginFailure = (
    request: IncomingMessage,
  ): number | undefined => {
    const now: number = Date.now();
    const key: string = this.getLoginAttemptKey(request);
    const current: LoginAttemptState = this.loginAttempts.get(key) || {
      failures: [],
    };
    const failures: number[] = [
      ...current.failures.filter(
        (timestamp: number): boolean =>
          now - timestamp < LOGIN_ATTEMPT_WINDOW_MS,
      ),
      now,
    ];
    if (failures.length >= MAXIMUM_LOGIN_ATTEMPTS) {
      const blockedUntil: number = now + LOGIN_BLOCK_DURATION_MS;
      this.loginAttempts.set(key, { blockedUntil, failures: [] });
      return Math.ceil(LOGIN_BLOCK_DURATION_MS / 1_000);
    }
    this.loginAttempts.set(key, { failures });
    return undefined;
  };

  private clearLoginFailures = (request: IncomingMessage): void => {
    this.loginAttempts.delete(this.getLoginAttemptKey(request));
  };

  private readonly handleRequest = async (
    request: IncomingMessage,
    response: ServerResponse,
    assetSource: string | undefined,
  ): Promise<void> => {
    setSecurityHeaders(response);
    const url: URL = new URL(request.url || "/", "http://localhost");
    try {
      if (url.pathname.startsWith("/api/")) {
        if (
          isMutationMethod(request.method) &&
          !this.validRequestOrigin(request)
        ) {
          sendProblem(
            response,
            403,
            "The request origin does not match this RaceSweet server.",
          );
          return;
        }
        await this.handleApiRequest(request, response, url);
        return;
      }
      if (url.pathname === "/api") {
        await this.serveSwaggerDocumentation(response);
        return;
      }
      const displayMatch: RegExpMatchArray | null = url.pathname.match(/^\/display\/([a-f0-9]{64})$/u);
      if (url.pathname.startsWith('/display/')) {
        response.setHeader('referrer-policy', 'no-referrer');
        const resolved = displayMatch
          ? await this.eventCatalogService?.resolveDisplayShareToken(displayMatch[1]!)
          : undefined;
        if (!resolved) {
          sendHtml(response, 404, getUnavailablePage('Display unavailable', 'This display is unavailable.', 'Check the link with the event operator.'));
          return;
        }
        await this.serveApplication('/', response, assetSource);
        return;
      }
      await this.serveApplication(url.pathname, response, assetSource);
    } catch (error: unknown) {
      if (!response.headersSent) {
        sendProblem(
          response,
          400,
          error instanceof Error ? error.message : String(error),
        );
      } else if (!response.writableEnded) {
        response.end();
      }
    }
  };

  private handleApiRequest = async (
    request: IncomingMessage,
    response: ServerResponse,
    url: URL,
  ): Promise<void> => {
    if (
      request.method === "GET" &&
      url.pathname === "/api/v1/runtime-version"
    ) {
      sendJson(response, 200, { launchedVersion: this.launchedVersion });
      return;
    }
    if (request.method === "GET" && url.pathname === "/api/openapi.json") {
      sendJson(response, 200, getOpenApiSpecification());
      return;
    }
    if (
      request.method === "GET" &&
      url.pathname.startsWith("/api/swagger-ui/")
    ) {
      await this.serveSwaggerAsset(url.pathname, response);
      return;
    }
    if (url.pathname.startsWith("/api/v1/auth/")) {
      await this.handleAuthentication(request, response, url);
      return;
    }
    if (url.pathname.startsWith('/api/v1/displays/view/')) {
      await this.handlePublicDisplay(request, response, url);
      return;
    }
    if (url.pathname.startsWith('/api/v1/displays/')) {
      await this.handleDisplayManagement(request, response, url);
      return;
    }

    if (request.method === "GET" && url.pathname === "/api/v1/bootstrap") {
      const user: AuthenticatedUser | undefined = this.requireUser(
        request,
        response,
        "race:read",
      );
      if (!user) {
        return;
      }
      const runtime: RuntimeCapabilities["runtime"] =
        url.searchParams.get("runtime") === "electron" ? "electron" : "web";
      sendJson(response, 200, this.createBootstrap(user, runtime));
      return;
    }
    if (request.method === "GET" && url.pathname === "/api/v1/events") {
      const user: AuthenticatedUser | undefined = this.requireUser(
        request,
        response,
        "race:read",
      );
      if (!user) {
        return;
      }
      const dispose: () => void = this.eventHub.subscribe(
        response,
        Array.isArray(request.headers["last-event-id"])
          ? request.headers["last-event-id"][0]
          : request.headers["last-event-id"] ||
              url.searchParams.get("cursor") ||
              undefined,
      );
      response.once("close", dispose);
      return;
    }
    if (request.method === "GET" && url.pathname === "/api/v1/reports/replay") {
      await this.handleEventReplay(request, response, url);
      return;
    }
    if (
      request.method === "POST" &&
      url.pathname === "/api/v1/reports/replay/control"
    ) {
      await this.handleEventReplayControl(request, response);
      return;
    }
    if (url.pathname === "/api/v1/mutations") {
      await this.handleMutations(request, response, url);
      return;
    }
    if (url.pathname === "/api/v1/timing/manual-crossings") {
      await this.handleManualCrossing(request, response);
      return;
    }
    if (url.pathname === "/api/v1/timing/crossing") {
      const user: AuthenticatedUser | undefined = this.requireUser(
        request,
        response,
        "race:write",
      );
      if (!user) {
        return;
      }
      if (request.method !== "POST") {
        sendProblem(response, 405, "Only POST is supported.");
        return;
      }
      const body: {
        crossings: IracingCrossingRecord[];
        sessionId: string;
        sourceId: string;
      } = await readRequestBody<{
        crossings: IracingCrossingRecord[];
        sessionId: string;
        sourceId: string;
      }>(request);
      const accepted: number = await this.acceptIracingCrossings(
        body.sourceId,
        body.sessionId,
        body.crossings,
      );
      sendJson(response, 200, { accepted });
      return;
    }
    if (url.pathname === "/api/v1/uploads") {
      await this.handleUpload(request, response, url);
      return;
    }
    if (url.pathname.startsWith("/api/v1/uploads/")) {
      const user: AuthenticatedUser | undefined = this.requireUser(
        request,
        response,
        "race:read",
      );
      if (!user || request.method !== "GET") {
        return;
      }
      const uploadId: string = url.pathname.slice("/api/v1/uploads/".length);
      if (!this.uploadStore.download(uploadId, response)) {
        sendProblem(response, 404, `Upload ${uploadId} was not found.`);
      }
      return;
    }
    if (url.pathname.startsWith("/api/v1/catalog/")) {
      await this.handleCatalogCommand(request, response, url);
      return;
    }
    if (url.pathname.startsWith("/api/v1/system/")) {
      await this.handleSystemCommand(request, response, url);
      return;
    }
    if (url.pathname === "/api/v1/race-admin") {
      await this.handleRaceAdmin(request, response);
      return;
    }
    sendProblem(response, 404, "API resource not found.");
  };

  private getDisplaySnapshot = async (token: string): Promise<DisplaySnapshot | undefined> => {
    const catalogService: EventCatalogService | undefined = this.eventCatalogService;
    const resolved = await catalogService?.resolveDisplayShareToken(token);
    if (!catalogService || !resolved) return undefined;
    return {
      items: resolved.revision.items,
      projection: buildDisplayProjection(
        catalogService.catalog,
        resolved.eventId,
        resolved.sessionId,
        (eventId: EventId, sessionId: SessionId) => catalogService.getImportedRaceState(eventId, sessionId),
      ),
      revision: resolved.revision.revision,
    };
  };

  private writeDisplayStream = async (response: ServerResponse, token: string): Promise<void> => {
    if (response.destroyed || response.writableEnded) return;
    try {
      const snapshot: DisplaySnapshot | undefined = await this.getDisplaySnapshot(token);
      if (!snapshot) {
        response.write('event: unavailable\ndata: {}\n\n');
        response.end();
        return;
      }
      response.write(`event: snapshot\ndata: ${JSON.stringify(snapshot)}\n\n`);
    } catch {
      if (!response.destroyed && !response.writableEnded) {
        response.write('event: unavailable\ndata: {}\n\n');
        response.end();
      }
    }
  };

  private refreshDisplayStreams = (): Promise<void> => Promise.all(
    [...this.displayStreams.entries()].map(([response, stream]): Promise<void> =>
      this.writeDisplayStream(response, stream.token).catch((): void => undefined)),
  ).then((): void => undefined);

  private handlePublicDisplay = async (
    request: IncomingMessage,
    response: ServerResponse,
    url: URL,
  ): Promise<void> => {
    if (request.method !== 'GET') {
      sendProblem(response, 405, 'Only GET is supported.');
      return;
    }
    const match: RegExpMatchArray | null = url.pathname.match(/^\/api\/v1\/displays\/view\/([a-f0-9]{64})\/(snapshot|events)$/u);
    response.setHeader('referrer-policy', 'no-referrer');
    const token: string = match?.[1] || '';
    if (!match) {
      sendProblem(response, 404, 'Display unavailable.');
      return;
    }
    const snapshot: DisplaySnapshot | undefined = await this.getDisplaySnapshot(token).catch((): undefined => undefined);
    if (!snapshot) {
      sendProblem(response, 404, 'Display unavailable.');
      return;
    }
    if (match[2] === 'snapshot') {
      sendJson(response, 200, snapshot);
      return;
    }
    response.writeHead(200, {
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'content-type': 'text/event-stream; charset=utf-8',
      'x-accel-buffering': 'no',
    });
    response.write(`retry: 2000\nevent: snapshot\ndata: ${JSON.stringify(snapshot)}\n\n`);
    const interval: NodeJS.Timeout = setInterval((): void => {
      void this.writeDisplayStream(response, token);
    }, 2_000);
    this.displayStreams.set(response, { interval, token });
    response.once('close', (): void => {
      clearInterval(interval);
      this.displayStreams.delete(response);
    });
  };

  private handleDisplayManagement = async (
    request: IncomingMessage,
    response: ServerResponse,
    url: URL,
  ): Promise<void> => {
    if (!this.requireUser(request, response, 'race:write')) return;
    this.assertInitialized();
    const service: EventCatalogService = this.eventCatalogService!;
    const body: JsonObject = await readRequestBody<JsonObject>(request);
    const beforeCount: number = service.mutations.length;
    let token: string | undefined;
    await this.enqueueCommand(async (): Promise<void> => {
      const templateMatch: RegExpMatchArray | null = url.pathname.match(/^\/api\/v1\/displays\/templates(?:\/([^/]+)(?:\/(draft|publish|unpublish|archive))?)?$/u);
      const shareMatch: RegExpMatchArray | null = url.pathname.match(/^\/api\/v1\/displays\/shares(?:\/([^/]+)\/(rotate|revoke))?$/u);
      if (request.method === 'POST' && templateMatch && !templateMatch[1] && typeof body.name === 'string') {
        await service.createDisplayTemplate(body.name);
      } else if (request.method === 'PUT' && templateMatch?.[2] === 'draft' &&
        typeof body.name === 'string' && Array.isArray(body.items)) {
        // The service validates every field of these untrusted JSON items before writing the ledger.
        await service.saveDisplayDraft(templateMatch[1]!, body.name, body.items as unknown as DisplayComponent[]);
      } else if (request.method === 'POST' && templateMatch?.[2] === 'publish') {
        await service.publishDisplayTemplate(templateMatch[1]!);
      } else if (request.method === 'POST' && templateMatch?.[2] === 'unpublish') {
        await service.unpublishDisplayTemplate(templateMatch[1]!);
      } else if (request.method === 'POST' && templateMatch?.[2] === 'archive') {
        await service.archiveDisplayTemplate(templateMatch[1]!, body.archived !== false);
      } else if (request.method === 'POST' && shareMatch && !shareMatch[1] &&
        typeof body.templateId === 'string' && typeof body.eventId === 'string' &&
        (body.sessionId === undefined || typeof body.sessionId === 'string') &&
        (body.expiresAt === undefined || typeof body.expiresAt === 'string')) {
        token = (await service.createDisplayShareLink(
          body.templateId, body.eventId, body.sessionId as SessionId | undefined, body.expiresAt,
        )).token;
      } else if (request.method === 'POST' && shareMatch?.[2] === 'rotate') {
        token = (await service.rotateDisplayShareLink(shareMatch[1]!)).token;
      } else if (request.method === 'POST' && shareMatch?.[2] === 'revoke') {
        await service.revokeDisplayShareLink(shareMatch[1]!);
      } else {
        throw new Error('Unsupported display management command.');
      }
      const accepted: EventCatalogMutation[] = service.mutations.slice(beforeCount);
      if (accepted.length > 0) {
        this.eventHub.publish('catalog', 'catalog.mutations-applied', jsonValue({ mutations: accepted }));
      }
    });
    sendJson(response, 200, {
      catalog: service.catalog,
      mutations: service.mutations.slice(beforeCount),
      token,
    });
  };

  private handleManualCrossing = async (
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> => {
    if (!this.requireUser(request, response, 'race:write')) {
      return;
    }
    if (request.method !== 'POST') {
      sendProblem(response, 405, 'Only POST is supported.');
      return;
    }
    this.assertInitialized();
    let submission: ManualCrossingSubmission;
    try { submission = parseManualCrossingSubmission(await readRequestBody<unknown>(request)); }
    catch { sendJson(response, 400, { status: 'rejected', reason: 'The manual timing request is invalid.' }); return; }
    const result: { status: 'accepted' | 'already-accepted' | 'conflict' | 'rejected'; reason?: string } = { status: 'accepted' };
    await this.enqueueCommand(async (): Promise<void> => {
      const catalogService: EventCatalogService = this.eventCatalogService!;
      const existing: EventCatalogMutation | undefined = catalogService.mutations.find(
        (mutation: EventCatalogMutation): boolean => mutation.id === submission.mutationId,
      );
      if (existing) {
        const action: string = submission.action || 'record';
        const matching: boolean = action === 'reverse'
          ? existing.type === 'manual-crossing-reversed' && existing.crossingId === submission.crossingId && existing.reason === (submission.reason?.trim() || undefined)
          : existing.type === (action === 'record' ? 'manual-crossing-recorded' : 'manual-crossing-corrected') &&
            'crossing' in existing && existing.crossing.crossingId === submission.crossingId &&
            isDeepStrictEqual(jsonValue({ ...submission.crossing, crossingId: submission.crossingId }), jsonValue(existing.crossing));
        result.status = matching
          ? 'already-accepted'
          : 'conflict';
        return;
      }
      try {
        switch (submission.action || 'record') {
        case 'record': await catalogService.recordManualCrossing(submission.crossing, {
          crossingId: submission.crossingId, mutationId: submission.mutationId,
        }); break;
        case 'correct': await catalogService.correctManualCrossing(submission.crossingId, submission.crossing, submission.mutationId); break;
        case 'reverse': await catalogService.reverseManualCrossing(submission.crossingId, submission.reason, submission.mutationId); break;
        case 'reconcile':
          if (!submission.crossing.entrantId) throw new Error('Select an eligible entrant before reconciliation.');
          await catalogService.reconcileManualCrossing(submission.crossingId, submission.crossing.entrantId, submission.crossing.participantId, submission.mutationId); break;
        }
      } catch (error: unknown) {
        result.status = 'rejected';
        result.reason = error instanceof Error && /^(?:Manual crossing|A manual crossing|The mutationId|Select an eligible)/u.test(error.message)
          ? error.message : 'The manual crossing could not be saved. Check the selected context and retry.';
        return;
      }
      const accepted: EventCatalogMutation | undefined = catalogService.mutations.find(
        (mutation: EventCatalogMutation): boolean => mutation.id === submission.mutationId,
      );
      if (accepted) {
        this.eventHub.publish('catalog', 'catalog.mutations-applied', jsonValue({ mutations: [accepted] }));
      }
      if (submission.crossing.status === 'scored') {
        const record: ParticipantPassingRecord | undefined = catalogService
          .getImportedRaceState(submission.crossing.eventId, submission.crossing.sessionId)
          ?.records?.find((candidate: TimeRecord): boolean => candidate.id === submission.crossingId) as ParticipantPassingRecord | undefined;
        if (record) {
          this.eventReplayHub.publish({
            eventId: submission.crossing.eventId,
            record,
            sessionId: submission.crossing.sessionId,
          });
        }
      }
    });
    if (result.status === 'conflict') {
      sendJson(response, 409, { crossingId: submission.crossingId, mutationId: submission.mutationId, status: 'conflict', reason: 'The mutationId has already been used for another crossing.' });
      return;
    }
    sendJson(response, result.status === 'rejected' ? 400 : 200, {
      crossingId: submission.crossingId,
      mutationId: submission.mutationId,
      status: result.status,
      reason: result.reason,
    });
  };

  private handleEventReplay = async (
    request: IncomingMessage,
    response: ServerResponse,
    url: URL,
  ): Promise<void> => {
    const user: AuthenticatedUser | undefined = this.requireUser(
      request,
      response,
      "race:read",
    );
    if (!user) {
      return;
    }
    this.assertInitialized();
    const eventIdValue: string | null = url.searchParams.get("eventId");
    if (!eventIdValue) {
      sendProblem(response, 400, "An eventId query parameter is required.");
      return;
    }
    const eventId: EventId = eventIdValue as EventId;
    const sessionIdValue: string | null = url.searchParams.get("sessionId");
    const sessionId: SessionId | undefined = sessionIdValue
      ? (sessionIdValue as SessionId)
      : undefined;
    const catalog: EventCatalogState = this.eventCatalogService!.catalog;
    if (!catalog.events.some((event) => event.id === eventId)) {
      sendProblem(response, 404, `Event ${eventIdValue} was not found.`);
      return;
    }
    const sessions = catalog.sessions.filter(
      (session) =>
        session.eventId === eventId &&
        (sessionId === undefined || session.id === sessionId),
    );
    if (sessionId !== undefined && sessions.length === 0) {
      sendProblem(
        response,
        404,
        `Session ${sessionIdValue} was not found in event ${eventIdValue}.`,
      );
      return;
    }
    const records: EventReplayRecord[] = sessions.flatMap(
      (session): EventReplayRecord[] => {
        const raceState = this.eventCatalogService!.getImportedRaceState(
          eventId,
          session.id,
        );
        return (raceState?.records || []).map(
          (record: TimeRecord): EventReplayRecord => ({
            eventId,
            record,
            sessionId: session.id,
          }),
        );
      },
    );
    try {
      const dispose: () => void = this.eventReplayHub.subscribe(
        response,
        { eventId, sessionId },
        getReplayMode(url.searchParams.get("mode")),
        getReplaySpeed(url.searchParams.get("speed")),
        records,
        url.searchParams.get("streamId") ?? randomUUID(),
      );
      response.once("close", dispose);
    } catch (error: unknown) {
      const message: string = error instanceof Error ? error.message : 'Replay subscription failed.';
      sendProblem(response, message.includes('different event') ? 409 : 400, message);
    }
  };

  private handleEventReplayControl = async (
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> => {
    const user: AuthenticatedUser | undefined = this.requireUser(
      request,
      response,
      "race:write",
    );
    if (!user) {
      return;
    }
    const body: {
      command?: EventReplayCommand;
      position?: number;
      speed?: number;
      streamId?: string;
      timestamp?: string;
    } = await readRequestBody<{
      command?: EventReplayCommand;
      position?: number;
      speed?: number;
      streamId?: string;
      timestamp?: string;
    }>(request);
    const commands: EventReplayCommand[] = [
      "pause",
      "reset",
      "resume",
      "seek",
      "set-speed",
      "start",
    ];
    if (
      typeof body.streamId !== 'string' || !body.streamId.trim() ||
      !body.command ||
      !commands.includes(body.command)
    ) {
      sendProblem(
        response,
        400,
        "A replay streamId and valid replay command are required.",
      );
      return;
    }
    try {
      if (body.command !== 'seek' && (body.position !== undefined || body.timestamp !== undefined)) {
        throw new Error('Seek targets are only valid for seek commands.');
      }
      if (body.command === 'seek' && (body.position === undefined) === (body.timestamp === undefined)) {
        throw new Error('Seek requires exactly one position or timestamp.');
      }
      const target: ReplaySeekTarget | undefined = body.command === 'seek'
        ? body.position !== undefined ? { position: body.position } : { timestamp: body.timestamp! }
        : undefined;
      const state = this.eventReplayHub.control(
        body.streamId,
        body.command,
        body.speed,
        target,
      );
      sendJson(response, 200, { state });
    } catch (error: unknown) {
      const message: string = error instanceof Error ? error.message : String(error);
      sendProblem(response, message.includes('was not found') ? 404 : 400, message);
    }
  };

  private handleAuthentication = async (
    request: IncomingMessage,
    response: ServerResponse,
    url: URL,
  ): Promise<void> => {
    if (request.method === "GET" && url.pathname === "/api/v1/auth/status") {
      sendJson(response, 200, {
        setupRequired: this.authStore.setupRequired,
        user: this.authenticatedUser(request),
      });
      return;
    }
    if (request.method === "POST" && url.pathname === "/api/v1/auth/setup") {
      const result: { token: string; user: AuthenticatedUser } =
        await this.authStore.createInitialAdmin(
          await readRequestBody<SetupRequest>(request),
          request.socket.remoteAddress,
        );
      this.sendAuthenticated(request, response, result);
      return;
    }
    if (request.method === "POST" && url.pathname === "/api/v1/auth/login") {
      const retrySeconds: number | undefined =
        this.getLoginRetrySeconds(request);
      if (retrySeconds) {
        sendJson(
          response,
          429,
          {
            error: "Too many failed login attempts. Try again later.",
            status: 429,
          } satisfies ApiProblem,
          {
            "retry-after": retrySeconds.toString(),
          },
        );
        return;
      }
      try {
        const result: { token: string; user: AuthenticatedUser } =
          await this.authStore.authenticate(
            await readRequestBody<LoginRequest>(request),
          );
        this.clearLoginFailures(request);
        this.sendAuthenticated(request, response, result);
      } catch {
        const nextRetrySeconds: number | undefined =
          this.recordLoginFailure(request);
        sendJson(
          response,
          nextRetrySeconds ? 429 : 401,
          {
            error: nextRetrySeconds
              ? "Too many failed login attempts. Try again later."
              : "Invalid username or password.",
            status: nextRetrySeconds ? 429 : 401,
          } satisfies ApiProblem,
          nextRetrySeconds
            ? { "retry-after": nextRetrySeconds.toString() }
            : {},
        );
      }
      return;
    }
    if (request.method === "POST" && url.pathname === "/api/v1/auth/logout") {
      this.authStore.logout(
        parseCookies(request.headers.cookie)[SESSION_COOKIE_NAME],
      );
      sendJson(
        response,
        200,
        {},
        {
          "set-cookie": `${SESSION_COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`,
        },
      );
      return;
    }
    if (url.pathname === "/api/v1/auth/users") {
      const user: AuthenticatedUser | undefined = this.requireUser(
        request,
        response,
        "users:admin",
      );
      if (!user) {
        return;
      }
      if (request.method === "GET") {
        sendJson(response, 200, { users: this.authStore.listUsers() });
        return;
      }
      if (request.method === "POST") {
        const body: LoginRequest & { role: UserRole } = await readRequestBody<
          LoginRequest & { role: UserRole }
        >(request);
        sendJson(response, 201, await this.authStore.createUser(body));
        return;
      }
    }
    sendProblem(response, 404, "Authentication resource not found.");
  };

  private sendAuthenticated = (
    request: IncomingMessage,
    response: ServerResponse,
    result: { token: string; user: AuthenticatedUser },
  ): void => {
    const secureAttribute: string =
      requestProtocol(request) === "https" ? "; Secure" : "";
    sendJson(response, 200, result.user, {
      "set-cookie": `${SESSION_COOKIE_NAME}=${encodeURIComponent(result.token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=43200${secureAttribute}`,
    });
  };

  private createBootstrap = (
    user: AuthenticatedUser,
    runtime: RuntimeCapabilities["runtime"],
  ): ApplicationBootstrap => {
    this.assertInitialized();
    const catalog: EventCatalogState = this.eventCatalogService!.catalog;
    return {
      catalog,
      permissions: rolePermissions[user.role],
      revision: this.eventHub.currentRevision,
      runtimeCapabilities: {
        canOpenLocalFiles: runtime === "electron",
        canSelectDirectories: true,
        canSelectFiles: true,
        runtime,
      },
      systemConfiguration: safeConfiguration(this.systemConfigService!.state),
      timing: {
        activeEventId: catalog.activeEventId,
        activeSessionId: catalog.activeSessionId,
        records: [],
      },
      user,
    };
  };

  private handleMutations = async (
    request: IncomingMessage,
    response: ServerResponse,
    url: URL,
  ): Promise<void> => {
    const requiredPermission: string =
      request.method === "GET" ? "race:read" : "race:write";
    const user: AuthenticatedUser | undefined = this.requireUser(
      request,
      response,
      requiredPermission,
    );
    if (!user) {
      return;
    }
    this.assertInitialized();
    if (request.method === "GET") {
      const mutations: EventCatalogMutation[] =
        this.eventCatalogService!.mutations;
      const offsetValue: number = Number.parseInt(
        url.searchParams.get("cursor") || "0",
        10,
      );
      const offset: number =
        Number.isSafeInteger(offsetValue) && offsetValue >= 0 ? offsetValue : 0;
      sendJson(response, 200, {
        cursor: mutations.length.toString(),
        mutations: mutations.slice(offset),
      });
      return;
    }
    if (request.method !== "PUT") {
      sendProblem(response, 405, "Only GET and PUT are supported.");
      return;
    }
    const body: { commandId?: string; mutations?: EventCatalogMutation[] } =
      await readRequestBody<{
        commandId?: string;
        mutations?: EventCatalogMutation[];
      }>(request);
    const mutations: EventCatalogMutation[] = body.mutations || [];
    await this.enqueueCommand(async (): Promise<void> => {
      const knownIds: Set<string> = new Set(
        this.eventCatalogService!.mutations.map(
          (mutation: EventCatalogMutation): string => mutation.id.toString(),
        ),
      );
      await this.eventCatalogService!.applyRemoteMutations(mutations);
      await this.refreshDisplayStreams();
      const accepted: EventCatalogMutation[] = mutations.filter(
        (mutation: EventCatalogMutation): boolean =>
          !knownIds.has(mutation.id.toString()),
      );
      if (accepted.length > 0) {
        this.eventHub.publish(
          "catalog",
          "catalog.mutations-applied",
          jsonValue({ mutations: accepted }),
          body.commandId,
        );
      }
    });
    sendJson(response, 200, {
      acknowledgedMutationIds: mutations.map(
        (mutation: EventCatalogMutation): string => mutation.id.toString(),
      ),
      cursor: this.eventCatalogService!.mutations.length.toString(),
    });
  };

  private handleCatalogCommand = async (
    request: IncomingMessage,
    response: ServerResponse,
    url: URL,
  ): Promise<void> => {
    const user: AuthenticatedUser | undefined = this.requireUser(
      request,
      response,
      "race:write",
    );
    if (!user) {
      return;
    }
    this.assertInitialized();
    const body: JsonObject = isMutationMethod(request.method)
      ? await readRequestBody<JsonObject>(request)
      : {};
    const commandId: string | undefined =
      typeof body.commandId === "string" ? body.commandId : undefined;
    const beforeCount: number = this.eventCatalogService!.mutations.length;
    let accepted: EventCatalogMutation[] = [];

    await this.enqueueCommand(async (): Promise<void> => {
      const eventMatch: RegExpMatchArray | null = url.pathname.match(
        /^\/api\/v1\/catalog\/events(?:\/([^/]+))?(?:\/(activate))?$/u,
      );
      const sessionMatch: RegExpMatchArray | null = url.pathname.match(
        /^\/api\/v1\/catalog\/events\/([^/]+)\/sessions(?:\/([^/]+))?(?:\/(activate))?$/u,
      );
      const categoryMatch: RegExpMatchArray | null = url.pathname.match(
        /^\/api\/v1\/catalog\/events\/([^/]+)\/categories(?:\/([^/]+))?$/u,
      );
      const entrantMatch: RegExpMatchArray | null = url.pathname.match(
        /^\/api\/v1\/catalog\/events\/([^/]+)\/entrants(?:\/([^/]+))?$/u,
      );

      if (sessionMatch) {
        const eventId: EventId = sessionMatch[1] as EventId;
        const sessionId: SessionId | undefined = sessionMatch[2] as
          SessionId | undefined;
        if (request.method === "POST" && !sessionId) {
          await this.eventCatalogService!.createSession(eventId);
        } else if (
          request.method === "POST" &&
          sessionId &&
          sessionMatch[3] === "activate"
        ) {
          await this.eventCatalogService!.activateSession(eventId, sessionId);
        } else if (request.method === "PATCH" && sessionId) {
          await this.eventCatalogService!.updateSession(
            sessionId,
            body.changes as never,
          );
        } else if (request.method === "DELETE" && sessionId) {
          await this.eventCatalogService!.deleteSession(eventId, sessionId);
        } else {
          throw new Error("Unsupported session command.");
        }
      } else if (categoryMatch) {
        const eventId: EventId = categoryMatch[1] as EventId;
        const categoryId: CategoryId | undefined = categoryMatch[2] as
          CategoryId | undefined;
        if (request.method === "POST" && !categoryId) {
          await this.eventCatalogService!.createCategory(eventId);
        } else if (request.method === "PATCH" && categoryId) {
          await this.eventCatalogService!.updateCategory(
            categoryId,
            body.changes as never,
          );
        } else if (request.method === "DELETE" && categoryId) {
          await this.eventCatalogService!.deleteCategory(eventId, categoryId);
        } else {
          throw new Error("Unsupported category command.");
        }
      } else if (entrantMatch) {
        const eventId: EventId = entrantMatch[1] as EventId;
        const entrantId: EventEntrantId | undefined = entrantMatch[2] as
          EventEntrantId | undefined;
        if (request.method === "POST" && !entrantId) {
          const entrantType: "rider" | "team" =
            body.entrantType === "team" ? "team" : "rider";
          await this.eventCatalogService!.createEntrant(eventId, entrantType);
        } else if (request.method === "PATCH" && entrantId) {
          await this.eventCatalogService!.updateEntrant(
            entrantId,
            body.changes as never,
          );
        } else if (request.method === "DELETE" && entrantId) {
          await this.eventCatalogService!.deleteEntrant(eventId, entrantId);
        } else if (
          request.method === "DELETE" &&
          Array.isArray(body.entrantIds) &&
          body.entrantIds.every((id) => typeof id === "string")
        ) {
          await this.eventCatalogService!.deleteEntrants(
            eventId,
            body.entrantIds as EventEntrantId[],
          );
        } else {
          throw new Error("Unsupported entrant command.");
        }
      } else if (eventMatch) {
        const eventId: EventId | undefined = eventMatch[1] as
          EventId | undefined;
        if (request.method === "POST" && !eventId) {
          await this.eventCatalogService!.createEvent();
        } else if (
          request.method === "POST" &&
          eventId &&
          eventMatch[2] === "activate"
        ) {
          await this.eventCatalogService!.activateEvent(eventId);
        } else if (request.method === "PATCH" && eventId) {
          await this.eventCatalogService!.updateEvent(
            eventId,
            body.changes as never,
          );
        } else if (request.method === "DELETE" && eventId) {
          await this.eventCatalogService!.deleteEvent(eventId);
        } else {
          throw new Error("Unsupported event command.");
        }
      } else {
        throw new Error("Catalog command resource not found.");
      }

      accepted = this.eventCatalogService!.mutations.slice(beforeCount);
      if (accepted.length > 0) {
        this.eventHub.publish(
          "catalog",
          "catalog.mutations-applied",
          jsonValue({ mutations: accepted }),
          commandId,
        );
      }
    });
    sendJson(response, 200, {
      catalog: this.eventCatalogService!.catalog,
      mutations: accepted,
      revision: this.eventHub.currentRevision,
    });
  };

  private handleSystemCommand = async (
    request: IncomingMessage,
    response: ServerResponse,
    url: URL,
  ): Promise<void> => {
    this.assertInitialized();
    if (url.pathname === "/api/v1/system/rfid-decoder-listeners") {
      if (!this.requireUser(request, response, "race:read")) return;
      if (request.method !== "GET") {
        sendProblem(response, 405, "Only GET is supported.");
        return;
      }
      sendJson(response, 200, { listeners: this.rfidDecoderListeners.activeListeners });
      return;
    }
    const rfidDecoderListenerMatch: RegExpMatchArray | null =
      url.pathname.match(
        /^\/api\/v1\/system\/rfid-decoder-listeners\/([^/]+)\/(start|stop)$/u,
      );
    if (rfidDecoderListenerMatch) {
      const user: AuthenticatedUser | undefined = this.requireUser(
        request,
        response,
        "race:write",
      );
      if (!user) {
        return;
      }
      if (request.method !== "POST") {
        sendProblem(response, 405, "Only POST is supported.");
        return;
      }
      const sourceId: string = rfidDecoderListenerMatch[1] || "";
      const shouldListen: boolean = rfidDecoderListenerMatch[2] === "start";
      let config: SystemConfiguration | undefined;
      await this.enqueueCommand(async (): Promise<void> => {
        const source: DataSourceConfig | undefined =
          this.systemConfigService!.state.dataSources.find(
            (candidate: DataSourceConfig): boolean => candidate.id === sourceId,
          );
        if (!source || source.type !== "timing-rfid-decoder") {
          throw new Error(`RFID decoder source "${sourceId}" was not found.`);
        }
        config = await this.systemConfigService!.updateSource(source.id, {
          rfidDecoderConfig: {
            ...source.rfidDecoderConfig,
            isListening: shouldListen,
          },
        });
        try {
          await this.rfidDecoderListeners.reload(config.dataSources);
        } catch (error: unknown) {
          if (shouldListen) {
            config = await this.systemConfigService!.updateSource(source.id, {
              rfidDecoderConfig: {
                ...source.rfidDecoderConfig,
                isListening: false,
              },
            });
            await this.rfidDecoderListeners.reload(config.dataSources);
          }
          throw error;
        }
        this.eventHub.publish(
          "system-config",
          "system-config.changed",
          jsonValue(safeConfiguration(config)),
        );
      });
      sendJson(response, 200, {
        config: sharedConfigurationForClient(config!),
        running: this.rfidDecoderListeners.isListening(sourceId),
        revision: this.eventHub.currentRevision,
      });
      return;
    }
    if (url.pathname === "/api/v1/system/configuration") {
      const requiredPermission: string =
        request.method === "GET" ? "race:read" : "race:write";
      const user: AuthenticatedUser | undefined = this.requireUser(
        request,
        response,
        requiredPermission,
      );
      if (!user) {
        return;
      }
      if (request.method === "GET") {
        sendJson(response, 200, {
          ...sharedConfigurationForClient(this.systemConfigService!.state),
          listenerServer: rolePermissions[user.role].includes("server:admin")
            ? this.activeListenerStatus()
            : undefined,
        });
        return;
      }
      if (request.method === "PUT") {
        const body: { commandId?: string; config: SystemConfiguration } =
          await readRequestBody<{
            commandId?: string;
            config: SystemConfiguration;
          }>(request);
        await this.enqueueCommand(async (): Promise<void> => {
          const config: SystemConfiguration =
            await this.systemConfigService!.replaceSharedConfiguration(
              body.config,
            );
          await this.rfidDecoderListeners.reload(config.dataSources);
          this.eventHub.publish(
            "system-config",
            "system-config.changed",
            jsonValue(safeConfiguration(config)),
            body.commandId,
          );
        });
        sendJson(response, 200, {
          config: safeConfiguration(this.systemConfigService!.state),
          revision: this.eventHub.currentRevision,
        });
        return;
      }
      sendProblem(response, 405, "Only GET and PUT are supported.");
      return;
    }
    if (url.pathname === "/api/v1/system/listener") {
      const user: AuthenticatedUser | undefined = this.requireUser(
        request,
        response,
        "server:admin",
      );
      if (!user) {
        return;
      }
      if (request.method === "GET") {
        sendJson(response, 200, {
          listenerServer: this.activeListenerStatus(),
        });
        return;
      }
      if (request.method !== "PUT") {
        sendProblem(response, 405, "Only GET and PUT are supported.");
        return;
      }
      const body: {
        changes: Partial<ListenerServerConfig>;
        commandId?: string;
      } = await readRequestBody<{
        changes: Partial<ListenerServerConfig>;
        commandId?: string;
      }>(request);
      await this.enqueueCommand(async (): Promise<void> => {
        const currentConfig: SystemConfiguration =
          this.systemConfigService!.state;
        const nextListenerConfig: ListenerServerConfig =
          normalizeSystemConfiguration({
            ...currentConfig,
            listenerServer: {
              enabled: false,
              ...currentConfig.listenerServer,
              ...body.changes,
            },
          }).listenerServer!;
        await this.reloadExternal(nextListenerConfig);
        const config: SystemConfiguration =
          await this.systemConfigService!.updateListenerServer(body.changes);
        const listenerStatus: ListenerServerConfig =
          this.activeListenerStatus();
        this.eventHub.publish(
          "server",
          "server.listener-updated",
          jsonValue({
            enabled: listenerStatus.enabled,
            httpPort: listenerStatus.httpPort || null,
            httpsPort: listenerStatus.httpsPort || null,
            insecureHttpWarning:
              listenerStatus.enabled && listenerStatus.httpPort !== undefined,
          }),
          body.commandId,
        );
      });
      sendJson(response, 200, {
        listenerServer: this.activeListenerStatus(),
        revision: this.eventHub.currentRevision,
      });
      return;
    }
    sendProblem(response, 404, "System command resource not found.");
  };

  private handleRaceAdmin = async (
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> => {
    const requiredPermission: string =
      request.method === "GET" ? "race:read" : "race:write";
    const user: AuthenticatedUser | undefined = this.requireUser(
      request,
      response,
      requiredPermission,
    );
    if (!user) {
      return;
    }
    if (request.method === "GET") {
      sendJson(response, 200, await this.raceAdminPersistence.load());
      return;
    }
    if (request.method === "PUT") {
      const body: { changes: AdministrativeChanges; commandId?: string } =
        await readRequestBody<{
          changes: AdministrativeChanges;
          commandId?: string;
        }>(request);
      await this.enqueueCommand(async (): Promise<void> => {
        await this.raceAdminPersistence.save(body.changes);
        this.eventHub.publish(
          "race-admin",
          "race-admin.changed",
          jsonValue(body.changes),
          body.commandId,
        );
      });
      sendJson(response, 200, {
        revision: this.eventHub.currentRevision,
      });
      return;
    }
    sendProblem(response, 405, "Only GET and PUT are supported.");
  };

  private handleUpload = async (
    request: IncomingMessage,
    response: ServerResponse,
    url: URL,
  ): Promise<void> => {
    const user: AuthenticatedUser | undefined = this.requireUser(
      request,
      response,
      "race:write",
    );
    if (!user) {
      return;
    }
    if (request.method !== "POST") {
      sendProblem(response, 405, "Only POST is supported for uploads.");
      return;
    }
    const name: string = url.searchParams.get("name") || "";
    const upload = await this.uploadStore.accept(request, {
      mediaType:
        url.searchParams.get("mediaType") ||
        request.headers["content-type"] ||
        "application/octet-stream",
      name,
      relativePath: url.searchParams.get("relativePath") || name,
    });
    this.eventHub.publish("source", "source.file-uploaded", jsonValue(upload));
    sendJson(response, 201, upload);
  };

  private enqueueCommand = async (
    command: () => Promise<void>,
  ): Promise<void> => {
    const result: Promise<void> = this.commandQueue.then(command);
    this.commandQueue = result.catch((): void => undefined);
    return result;
  };

  private serveSwaggerAsset = async (
    requestPath: string,
    response: ServerResponse,
  ): Promise<void> => {
    if (requestPath === "/api/swagger-ui/swagger-ui-init.js") {
      response
        .writeHead(200, {
          "content-type": "application/javascript; charset=utf-8",
        })
        .end(getSwaggerUiInit());
      return;
    }
    const assetName: string = path.basename(requestPath);
    if (!requiredSwaggerAssets.includes(assetName)) {
      sendProblem(response, 404, "Swagger UI asset not found.");
      return;
    }
    const assetPath: string = path.join(this.swaggerAssetDirectory, assetName);
    try {
      const asset: Buffer = await readFile(assetPath);
      response
        .writeHead(200, {
          "cache-control": "public, max-age=31536000, immutable",
          "content-type":
            staticContentTypes[path.extname(assetName).toLowerCase()] ||
            "application/octet-stream",
        })
        .end(asset);
    } catch {
      sendProblem(
        response,
        404,
        `Swagger UI asset "${assetName}" was not found. Reinstall dependencies or rebuild RaceSweet.`,
      );
    }
  };

  private serveSwaggerDocumentation = async (
    response: ServerResponse,
  ): Promise<void> => {
    try {
      await Promise.all(
        requiredSwaggerAssets.map((assetName: string): Promise<Buffer> =>
          readFile(path.join(this.swaggerAssetDirectory, assetName)),
        ),
      );
      sendHtml(response, 200, getSwaggerUiHtml());
    } catch {
      sendHtml(
        response,
        503,
        getUnavailablePage(
          "RaceSweet API documentation is unavailable",
          "The OpenAPI document is available, but the Swagger UI files required to display it were not found.",
          "Reinstall dependencies or rebuild RaceSweet, then reload this page. The raw specification remains available at <code>/api/openapi.json</code>.",
        ),
      );
    }
  };

  private sendApplicationUnavailable = (response: ServerResponse): void => {
    sendHtml(
      response,
      503,
      getUnavailablePage(
        "RaceSweet web application is not built",
        "The server is running, but the compiled HTML or JavaScript required by the browser application was not found.",
        "Run <code>npm run build:web</code>, restart the RaceSweet server, and reload this page. API documentation remains available at <code>/api</code>.",
      ),
    );
  };

  private fileAssetPath = (
    rootPath: string,
    requestPath: string,
  ): string | undefined => {
    const requestedRelativePath: string = requestPath.replace(/^\/+/u, "");
    const rootDirectoryPrefix: string = `${path.basename(rootPath)}/`;
    const assetRelativePath: string = requestedRelativePath.startsWith(
      rootDirectoryPrefix,
    )
      ? requestedRelativePath.slice(rootDirectoryPrefix.length)
      : requestedRelativePath;
    const requestedPath: string = path.resolve(rootPath, assetRelativePath);
    return requestedPath === rootPath ||
      requestedPath.startsWith(`${rootPath}${path.sep}`)
      ? requestedPath
      : undefined;
  };

  private fileApplicationHtml = async (
    rootPath: string,
    indexPath: string,
  ): Promise<Buffer | undefined> => {
    try {
      const html: Buffer = await readFile(indexPath);
      const scriptPaths: string[] = getLocalScriptPaths(html.toString("utf8"));
      if (scriptPaths.length === 0) {
        return undefined;
      }
      const scripts: Array<Promise<Buffer>> = scriptPaths.map(
        (scriptPath: string): Promise<Buffer> => {
          const assetPath: string | undefined = this.fileAssetPath(
            rootPath,
            scriptPath,
          );
          return assetPath
            ? readFile(assetPath)
            : Promise.reject(new Error("Invalid application script path."));
        },
      );
      await Promise.all(scripts);
      return html;
    } catch {
      return undefined;
    }
  };

  private developmentApplicationHtml = async (
    response: Response,
    baseUrl: URL,
  ): Promise<Buffer | undefined> => {
    if (!response.ok) {
      return undefined;
    }
    const html: Buffer = Buffer.from(await response.arrayBuffer());
    const scriptPaths: string[] = getLocalScriptPaths(html.toString("utf8"));
    if (scriptPaths.length === 0) {
      return undefined;
    }
    const scriptResponses: Response[] = await Promise.all(
      scriptPaths.map((scriptPath: string): Promise<Response> =>
        fetch(new URL(scriptPath, baseUrl.origin)),
      ),
    );
    return scriptResponses.every(
      (scriptResponse: Response): boolean => scriptResponse.ok,
    )
      ? html
      : undefined;
  };

  private serveApplication = async (
    requestPath: string,
    response: ServerResponse,
    assetSource: string | undefined,
  ): Promise<void> => {
    if (!assetSource) {
      this.sendApplicationUnavailable(response);
      return;
    }
    if (/^https?:/u.test(assetSource)) {
      const baseUrl: URL = new URL(assetSource);
      const assetUrl: URL = resolveDevelopmentAssetUrl(
        assetSource,
        requestPath,
      );
      let upstream: Response;
      try {
        upstream = await fetch(assetUrl);
      } catch {
        this.sendApplicationUnavailable(response);
        return;
      }
      if (upstream.ok) {
        if (!isStaticAssetRequest(requestPath)) {
          const html: Buffer | undefined =
            await this.developmentApplicationHtml(upstream, baseUrl);
          if (!html) {
            this.sendApplicationUnavailable(response);
            return;
          }
          response
            .writeHead(200, {
              "cache-control": "no-cache",
              "content-type": "text/html; charset=utf-8",
            })
            .end(html);
          return;
        }
        response
          .writeHead(200, {
            "cache-control": applicationAssetCacheControl(requestPath),
            "content-type":
              upstream.headers.get("content-type") ||
              "application/octet-stream",
          })
          .end(Buffer.from(await upstream.arrayBuffer()));
        return;
      }
      if (isStaticAssetRequest(requestPath)) {
        sendProblem(
          response,
          404,
          `Application asset "${requestPath}" was not found.`,
        );
        return;
      }
      let fallback: Response;
      try {
        fallback = await fetch(baseUrl);
      } catch {
        this.sendApplicationUnavailable(response);
        return;
      }
      const html: Buffer | undefined = await this.developmentApplicationHtml(
        fallback,
        baseUrl,
      );
      if (!html) {
        this.sendApplicationUnavailable(response);
        return;
      }
      response
        .writeHead(200, {
          "cache-control": "no-cache",
          "content-type": "text/html; charset=utf-8",
        })
        .end(html);
      return;
    }

    const sourceUrl: URL | undefined = assetSource.startsWith("file:")
      ? new URL(assetSource)
      : undefined;
    const sourcePath: string = sourceUrl
      ? decodeURIComponent(sourceUrl.pathname.replace(/^\/([A-Za-z]:)/u, "$1"))
      : path.resolve(assetSource);
    let sourceIsDirectory: boolean;
    try {
      sourceIsDirectory = (await stat(sourcePath)).isDirectory();
    } catch {
      this.sendApplicationUnavailable(response);
      return;
    }
    const rootPath: string = path.resolve(
      sourceIsDirectory ? sourcePath : path.dirname(sourcePath),
    );
    const requestedRelativePath: string =
      requestPath === "/"
        ? path.basename(sourcePath).endsWith(".html")
          ? path.basename(sourcePath)
          : "index.html"
        : requestPath.replace(/^\/+/u, "");
    const requestedPath: string | undefined = this.fileAssetPath(
      rootPath,
      requestedRelativePath,
    );
    if (!requestedPath) {
      sendProblem(response, 400, "Invalid static asset path.");
      return;
    }
    try {
      const asset: Buffer = await readFile(requestedPath);
      if (!isStaticAssetRequest(requestPath)) {
        const html: Buffer | undefined = await this.fileApplicationHtml(
          rootPath,
          requestedPath,
        );
        if (!html) {
          this.sendApplicationUnavailable(response);
          return;
        }
      }
      response
        .writeHead(200, {
          "cache-control": requestedRelativePath.endsWith(".html")
            ? "no-cache"
            : applicationAssetCacheControl(requestedRelativePath),
          "content-type":
            staticContentTypes[path.extname(requestedPath).toLowerCase()] ||
            "application/octet-stream",
        })
        .end(asset);
    } catch {
      if (isStaticAssetRequest(requestPath)) {
        sendProblem(
          response,
          404,
          `Application asset "${requestPath}" was not found.`,
        );
        return;
      }
      const fallbackPath: string = path.join(rootPath, "index.html");
      const html: Buffer | undefined = await this.fileApplicationHtml(
        rootPath,
        fallbackPath,
      );
      if (!html) {
        this.sendApplicationUnavailable(response);
        return;
      }
      response
        .writeHead(200, {
          "cache-control": "no-cache",
          "content-type": "text/html; charset=utf-8",
        })
        .end(html);
    }
  };
}

export { getSwaggerUiHtml, getSwaggerUiInit, resolveDevelopmentAssetUrl };
