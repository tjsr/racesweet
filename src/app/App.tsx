import {
  Component,
  type ReactElement,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { validate as validateUuid } from "uuid";

import {
  type EventCatalogEntrant,
  type EventCatalogState,
  getCategoriesForEvent,
  getEntrantsForCategory,
  getEntrantsForEvent,
  getEntriesForEvent,
  getEventDisciplineLabels,
  getSessionsForEvent,
} from "../catalog/eventCatalog.ts";
import type { EventCatalogMutation } from "../ledger/eventCatalogLedger.ts";
import {
  type LoadingMetricsState,
  getLoadingMetricsSnapshot,
  incrementLoadingMetric,
  resetLoadingMetrics,
  subscribeLoadingMetrics,
} from "../loadingMetrics.ts";
import {
  type LoadingProgressCallback,
  type LoadingProgressState,
  completeLoadingProgressStage,
  createLoadingProgressState,
  updateLoadingProgressStage,
  waitForLoadingProgressPaint,
} from "../loadingProgress.ts";
import type { DisplayComponent } from '../model/displayScreen.js';
import { getParticipantEntryId } from "../model/entry.ts";
import { type EventCategory, EventCategoryId } from "../model/eventcategory.ts";
import {
  type EventParticipant,
  type EventParticipantId,
  type ParticipantTransponder,
} from "../model/eventparticipant.ts";
import type { EventTeam } from "../model/eventteam.ts";
import { createEventId } from "../model/ids.ts";
import { EventId, SessionId } from "../model/raceevent.ts";
import {
  type RaceState,
  RaceStateLookup,
  Session,
  getEffectiveParticipantCategoryId,
} from "../model/racestate.ts";
import type { DomainEventEnvelope } from "../model/serverApi.ts";
import {
  type EventTimeRecord,
  type TimeRecordId,
} from "../model/timerecord.ts";
import { loadDorianCtcSrtCatalogForSession } from "../parsers/ctc/srtCatalogImport.ts";
import { parseCtcTrackConfig } from "../parsers/ctc/trackConfig.ts";
import {
  type MrScatsCatalogImport,
  type MrScatsCatalogLoadProgress,
  loadMrScatsCatalogFromLocation,
} from "../parsers/mrScats/catalogImport.ts";
import { listMrScatsDataFiles } from "../parsers/mrScats/fileInventory.ts";
import {
  previewCtcRawCrossingBuffer,
  previewMrScatsDataFile,
} from "../parsers/mrScats/filePreview.ts";
import { ElectronJsonEventCatalogPersistence } from "../persistence/eventCatalogPersistence.ts";
import { JsonReplicaOutboxPersistence } from "../persistence/jsonReplicaOutboxPersistence.ts";
import { ElectronJsonRaceAdminPersistence } from "../persistence/raceAdminPersistence.ts";
import type { AdministrativeChanges } from "../persistence/raceAdminPersistence.ts";
import { ElectronJsonSystemConfigPersistence } from "../persistence/systemConfigPersistence.ts";
import { fetchApicalEvents } from "../processing/apical/getResultListJson.ts";
import { CategoryId } from "../processing/category.ts";
import { type DisplayProjection, buildDisplayProjection } from '../processing/displayProjection.js';
import { mergeManualCrossingsIntoRaceState } from '../processing/manualCrossings.js';
import { CatalogReplicaOutbox } from "../service/catalogReplicaOutbox.ts";
import { EventCatalogService } from "../service/eventCatalogService.ts";
import { HttpReplicaTransport } from "../service/httpReplicaTransport.ts";
import { RaceAdminService } from "../service/raceAdminService.ts";
import { HttpRaceSweetApiClient } from "../service/raceSweetApiClient.ts";
import { ReplicaLiveMutationSubscriber } from "../service/replicaLiveMutationSubscriber.ts";
import { ReplicaSyncController } from "../service/replicaSyncController.ts";
import { ReplicaSyncService } from "../service/replicaSyncService.ts";
import {
  type SessionSourceReloadMode,
  type SessionSourceReloadSummary,
  addSessionSourceReloadSummaries,
  createEmptySessionSourceReloadSummary,
  isMissingLinkedCategoryPlaceholder,
  mergePulledRaceStates,
  mergeRaceStateForReload,
  summarizeSessionSourceReload,
} from "../service/sessionSourceReload.ts";
import {
  applyPulledRaceStateToSession,
  getCategoryTimingStartCalculationsForSession,
  getMinimumLapTimeMillisecondsForSession,
  getSessionAssignedCategoryIds,
} from "../service/sourceApplication.ts";
import { SystemConfigService } from "../service/systemConfigService.ts";
import { SyncStore } from "../state/syncStore.ts";
import { ApicalElectronFile } from "../testdata/apicalElectronFile.ts";
import {
  type TestSession,
  type TestSessionLoadProgressCallback,
} from "../testdata/testsession.ts";
import { ResponsiveSectionNavigation } from '../views/admin/ResponsiveSectionNavigation.js';
import { AdminThemeProvider } from '../views/admin/adminPrimitives.js';
import { CategoriesContext } from "../views/context/Categories.tsx";
import { EntrantsContext } from "../views/context/Entrants.tsx";
import { EventsContext } from "../views/context/Events.tsx";
import { ReportsContext } from "../views/context/Reports.tsx";
import { ResultsContext } from "../views/context/Results.tsx";
import { SessionsContext } from "../views/context/Sessions.tsx";
import { SystemContext } from "../views/context/System.tsx";
import { TimingContext } from "../views/context/Timing.tsx";
import {
  type ReportsViewState,
  createDefaultReportsViewState,
} from "../views/display/raceAnalyticsViews.tsx";
import { ReloadSummaryDialog } from "../views/display/reloadSummaryDialog.tsx";
import { type UnsavedChangesGuard } from "../views/display/unsavedChangesWarning.tsx";
import { ContextualHelpOverlay } from "../views/help/ContextualHelpOverlay.js";
import { LoadingProgress } from "../views/panels/LoadingProgress.tsx";
import { ConnectedManualTimingPanel } from '../views/timing/ConnectedManualTimingPanel.js';
import {
  PulledApicalRaceState,
  createApicalCatalogEventId,
  createApicalCatalogSessionId,
  fetchApicalRaceStateNow,
  getConfiguredApicalEventId,
  pullApicalRaceState,
} from "./apicalDataSource.ts";
import {
  type ApicalRecentLapsMergeResult,
  type ApicalRecentLapsPollingDecision,
  type ApicalRecentLapsTarget,
  ensureApicalRecentLapsTarget,
  fetchApicalRecentLapsRaceState,
  getApicalRecentLapsPollingDecision,
  mergeApicalRecentLapsRaceState,
} from "./apicalRecentLapsDataSource.ts";
import { updateCategorySelectionsForChangedParticipant } from "./categoryChangeState.ts";
import {
  type DurtFileMakerLoadProgress,
  getBundledDurtFileMakerExtractorPath,
  loadDurtFileMakerRaceState,
} from "./durtFileMakerDataSource.ts";
import "./index.css";
import {
  type LivePollingContext,
  LivePollingScheduler,
  type LivePollingSource,
  type ScheduledLivePoll,
} from "./livePollingScheduler.ts";
import { useManualTimingOutbox } from './manualTimingOutbox.js';
import { formatErrorForDisplay } from "./stackTrace.ts";
import {
  type DataSourceConfig,
  type EventTimeDisplayZoneMode,
  type ListenerServerConfig,
  type SystemConfiguration,
  type TimingContextSelectionConfig,
  createDefaultSystemConfiguration,
  getFinishLineNumbersForSession,
  getMasterEntrantProfilesForEvent,
  getSessionAssignedSourceIds,
  normalizeOptionalSystemFilePath,
} from "./systemConfig.ts";
import { getSystemTimeZone } from "./utils/timeutils.ts";
import { type EventSessionOption } from "./views/results/resultsPage.tsx";

type AppSection =
  | "System"
  | "Events"
  | "Participants"
  | "Categories"
  | "Sessions"
  | "Timing"
  | "Results"
  | "Reports";
type TimingSessionSelection = "active" | "session";

const isLivePollableSource = (source: DataSourceConfig): boolean => {
  return (
    source.enabled &&
    source.apiConfig?.live === true &&
    (source.type === "api-apical-data-file" ||
      source.type === "api-apical-excel-file" ||
      source.type === "api-apical-recent-laps")
  );
};

const SEED_FIXTURE_EVENT_ID: EventId = createEventId(
  "event-2026-racesweet-round-1",
);

interface RemoteRaceAdminTarget {
  raceState: (Session & RaceStateLookup) | undefined;
  sessionId: SessionId | undefined;
}

const createStartupLoadingProgress = (): LoadingProgressState =>
  createLoadingProgressState("Loading RaceSweet", [
    { id: "services", label: "Loading generated data files", total: 3 },
    { id: "test-session", label: "Loading startup race data", total: 1 },
    { id: "admin-changes", label: "Applying administrative changes", total: 1 },
    { id: "catalog-load", label: "Rebuilding event catalog", total: 1 },
    {
      id: "system-config",
      label: "Normalising system configuration",
      total: 1,
    },
    { id: "source-metadata", label: "Restoring source metadata", total: 1 },
    {
      id: "catalog-validation",
      label: "Checking event catalog links",
      total: 1,
    },
    { id: "session-state", label: "Preparing active session state", total: 1 },
    { id: "scaffold", label: "Synchronising event scaffold", total: 1 },
    { id: "publish", label: "Displaying application", total: 1 },
  ]);

interface PageErrorFallbackProps {
  error: unknown;
  onDismiss?: () => void;
  title?: string;
}

interface PageErrorBoundaryProps {
  children: ReactNode;
  fallbackTitle?: string;
  onError?: (error: Error) => void;
  resetKey: string;
}

interface PageErrorBoundaryState {
  error?: Error;
}

const appSections: Array<{ icon: string; id: AppSection; label: string }> = [
  { icon: "SYS", id: "System", label: "System" },
  { icon: "EVT", id: "Events", label: "Events" },
  { icon: "PER", id: "Participants", label: "Participants" },
  { icon: "CAT", id: "Categories", label: "Categories" },
  { icon: "SES", id: "Sessions", label: "Sessions" },
  { icon: "TIM", id: "Timing", label: "Timing" },
  { icon: "RES", id: "Results", label: "Results" },
  { icon: "RPT", id: "Reports", label: "Reports" },
];

interface DisplayedErrorLogEntry {
  details: string;
  id: string;
  source: string;
  timestamp: string;
}

const PageErrorFallback = ({
  error,
  onDismiss,
  title = "Error loading content",
}: PageErrorFallbackProps): ReactElement => (
  <>
    <h1>{title}</h1>
    <div className="error" role="alert">
      <p>There was an error loading the content:</p>
      <pre>{formatErrorForDisplay(error)}</pre>
      {onDismiss ? (
        <button type="button" onClick={onDismiss}>
          Dismiss
        </button>
      ) : null}
    </div>
  </>
);

const createEmptySessionState = (): Session & RaceStateLookup => {
  return new Session({
    categories: [],
    participants: [],
    records: [],
    teams: [],
  }) as Session & RaceStateLookup;
};

class PageErrorBoundary extends Component<
  PageErrorBoundaryProps,
  PageErrorBoundaryState
> {
  public state: PageErrorBoundaryState = {};

  public static getDerivedStateFromError(error: Error): PageErrorBoundaryState {
    return { error };
  }

  public componentDidCatch(error: Error): void {
    this.props.onError?.(error);
  }

  public componentDidUpdate(previousProps: PageErrorBoundaryProps): void {
    if (previousProps.resetKey !== this.props.resetKey && this.state.error) {
      this.setState({ error: undefined });
    }
  }

  public render(): ReactNode {
    if (this.state.error) {
      return (
        <PageErrorFallback
          error={this.state.error}
          title={this.props.fallbackTitle}
        />
      );
    }

    return this.props.children;
  }
}

const loadAdminService = async (
  onError?: (error: unknown) => void,
  onSessionProgress?: TestSessionLoadProgressCallback,
  onAdminProgress?: LoadingProgressCallback,
): Promise<RaceAdminService> => {
  incrementLoadingMetric("Create admin service");
  const persistence = new ElectronJsonRaceAdminPersistence(
    "../../src/generated/admin-overrides.json",
    onError,
  );

  return RaceAdminService.create(
    async () => {
      if (window.api.persistenceMode === "server") {
        incrementLoadingMetric("Create empty server-backed startup race state");
        return createEmptySessionState();
      }
      const eventSession: TestSession = new ApicalElectronFile();
      incrementLoadingMetric("Load startup test data");
      await eventSession.loadTestData(false, onSessionProgress);
      console.log("Test data loaded successfully.");
      return eventSession as Session & RaceStateLookup;
    },
    persistence,
    undefined,
    { onProgress: onAdminProgress },
  );
};

const loadEventCatalogService = async (
  onError?: (error: unknown) => void,
  onProgress?: LoadingProgressCallback,
): Promise<EventCatalogService> => {
  incrementLoadingMetric("Create event catalog service");
  const persistence = new ElectronJsonEventCatalogPersistence(
    "../../src/generated/event-catalog.json",
    onError,
  );
  return EventCatalogService.create(persistence, {
    onProgress,
    persistAppliedRemoteMutations: false,
    reconcileEntrantIndividualsOnLoad: true,
  });
};

const loadSystemConfigService = async (
  onError?: (error: unknown) => void,
  onProgress?: LoadingProgressCallback,
): Promise<SystemConfigService> => {
  incrementLoadingMetric("Create system config service");
  const persistence = new ElectronJsonSystemConfigPersistence(
    "../../src/generated/system-config.json",
    onError,
  );
  return SystemConfigService.create(persistence, { onProgress });
};

const getImportedApicalDataFilePath = (
  config: SystemConfiguration,
  eventCatalogService: EventCatalogService,
  source: DataSourceConfig,
): string | undefined => {
  const candidateEventIds = new Set<string>();
  const candidateSessionIds = new Set<string>();
  const apicalEventId =
    source.apiConfig?.selectedEventIds[0] || source.apiConfig?.apicalEventId;

  Object.entries(config.eventSourceAssignments).forEach(
    ([eventId, sourceIds]) => {
      if (sourceIds.includes(source.id)) {
        candidateEventIds.add(eventId);
      }
    },
  );

  Object.entries(config.sessionSourceAssignments).forEach(
    ([sessionId, assignment]) => {
      if (assignment.sourceIds.includes(source.id)) {
        candidateSessionIds.add(sessionId);
      }
    },
  );

  if (apicalEventId) {
    candidateEventIds.add(createApicalCatalogEventId(apicalEventId));
    candidateSessionIds.add(createApicalCatalogSessionId(apicalEventId));
  }

  for (const eventId of candidateEventIds) {
    for (const sessionId of candidateSessionIds) {
      const apicalDataFilePath =
        eventCatalogService.getImportedRaceStateMetadata(
          eventId,
          sessionId,
        )?.apicalDataFilePath;
      if (apicalDataFilePath) {
        return apicalDataFilePath;
      }
    }
  }

  return undefined;
};

const loadSystemConfigWithImportedApicalPaths = async (
  systemConfigService: SystemConfigService,
  eventCatalogService: EventCatalogService,
  onProgress?: LoadingProgressCallback,
): Promise<SystemConfiguration> => {
  const sourceFilePaths: Record<string, string | undefined> = {};
  const sources = systemConfigService.state.dataSources;
  const total = Math.max(1, sources.length);
  let completed = 0;

  await onProgress?.({
    completed,
    currentTask: "Preparing source metadata",
    total,
  });
  for (const source of sources) {
    if (
      (source.type !== "api-apical-data-file" &&
        source.type !== "api-apical-excel-file") ||
      source.apicalDataFilePath ||
      !source.dataLastRetrieved
    ) {
      completed += 1;
      await onProgress?.({
        completed,
        currentTask: `Check source metadata ${source.name || source.id}`,
        total,
      });
      continue;
    }

    sourceFilePaths[source.id] = getImportedApicalDataFilePath(
      systemConfigService.state,
      eventCatalogService,
      source,
    );
    completed += 1;
    await onProgress?.({
      completed,
      currentTask: `Restore source metadata ${source.name || source.id}`,
      total,
    });
  }

  return systemConfigService.persistApicalDataFilePaths(sourceFilePaths);
};

const raceStateSnapshot = (raceState: RaceState): RaceState => ({
  categories: [...raceState.categories],
  entries: [...(raceState.entries || [])],
  eventStartTime: raceState.eventStartTime,
  participants: [...raceState.participants],
  records: [...raceState.records],
  teams: [...raceState.teams],
  timeRecordSources: [...(raceState.timeRecordSources || [])],
});

const sessionFromPartialRaceState = (raceState: Partial<RaceState>): Session =>
  new Session({
    categories: raceState.categories || [],
    entries: raceState.entries || [],
    eventStartTime: raceState.eventStartTime,
    participants: raceState.participants || [],
    records: raceState.records || [],
    teams: raceState.teams || [],
    timeRecordSources: raceState.timeRecordSources || [],
  });

const cloneSessionState = (
  raceState: Session & RaceStateLookup,
): Session & RaceStateLookup => {
  return Object.assign(
    sessionFromPartialRaceState(raceState),
    raceState,
  ) as Session & RaceStateLookup;
};

const applyCatalogSessionScopeToRaceState = (
  raceState: (Session & RaceStateLookup) | undefined,
  catalog: EventCatalogState,
  eventId: EventId | undefined,
  sessionId: SessionId | undefined,
): void => {
  if (!raceState || !eventId || !sessionId) {
    return;
  }

  const assignedCategoryIds =
    getSessionAssignedCategoryIds(catalog, eventId, sessionId) ||
    new Set<EventCategoryId>();
  raceState.ensureCategories?.(getCategoriesForEvent(catalog, eventId));
  raceState.setMinimumLapTimeMilliseconds?.(
    getMinimumLapTimeMillisecondsForSession(catalog, eventId, sessionId),
  );
  raceState.setCategoryTimingStartCalculations?.(
    getCategoryTimingStartCalculationsForSession(catalog, eventId, sessionId),
  );
  raceState.setSessionValidCategoryIds?.(assignedCategoryIds);
};

const filterMrScatsRaceStateForSession = (
  raceState: Partial<RaceState>,
  sessionId: SessionId,
  categoryIds: string[],
): Partial<RaceState> => {
  const categoryIdSet = new Set(categoryIds);
  const entriesById = new Map(
    (raceState.entries || []).map((entry) => [entry.id.toString(), entry]),
  );
  return {
    ...raceState,
    categories: (raceState.categories || []).filter((category) =>
      categoryIdSet.has(category.id.toString()),
    ),
    participants: (raceState.participants || []).filter((participant) => {
      const categoryId =
        participant.categoryId ||
        entriesById.get(getParticipantEntryId(participant).toString())
          ?.categoryId;
      return (
        categoryId !== undefined && categoryIdSet.has(categoryId.toString())
      );
    }),
    records: (raceState.records || []).filter((record) => {
      const recordSessionId = (record as EventTimeRecord).sessionId?.toString();
      return !recordSessionId || recordSessionId === sessionId.toString();
    }),
    teams: raceState.teams || [],
    timeRecordSources: raceState.timeRecordSources || [],
  };
};

const createParticipantFromEntrant = (
  entrant: EventCatalogEntrant,
  participantId: EventParticipantId,
): EventParticipant => ({
  categoryId: entrant.categoryId || entrant.categoryIds[0] || "",
  currentResult: undefined,
  entrantId: entrant.id,
  firstname: entrant.firstName || entrant.name,
  id: participantId,
  identifiers: [...(entrant.identifiers || [])],
  lastRecordTime: null,
  resultDuration: null,
  surname: entrant.lastName || "",
});

const sortSessionsByScheduledStart = (
  sessions: EventCatalogState["sessions"],
): EventCatalogState["sessions"] => {
  return [...sessions].sort((left, right) => {
    const leftTime = Date.parse(left.scheduledStart);
    const rightTime = Date.parse(right.scheduledStart);
    const leftHasValidTime = Number.isFinite(leftTime);
    const rightHasValidTime = Number.isFinite(rightTime);

    if (leftHasValidTime && rightHasValidTime && leftTime !== rightTime) {
      return leftTime - rightTime;
    }

    if (leftHasValidTime !== rightHasValidTime) {
      return leftHasValidTime ? -1 : 1;
    }

    return left.name.localeCompare(right.name);
  });
};

const resolveTimingContextSelection = (
  catalog: EventCatalogState,
  savedSelection: TimingContextSelectionConfig | undefined,
): {
  eventId: EventId | undefined;
  selectionMode: TimingSessionSelection;
  sessionId: SessionId | undefined;
} => {
  if (savedSelection?.selectionMode === "session" && savedSelection.eventId) {
    const savedEvent = catalog.events.find(
      (event) => event.id === savedSelection.eventId,
    );
    if (savedEvent) {
      const sessions = sortSessionsByScheduledStart(
        getSessionsForEvent(catalog, savedEvent.id),
      );
      const sessionId =
        sessions.find((session) => session.id === savedSelection.sessionId)
          ?.id ?? sessions[0]?.id;
      return {
        eventId: savedEvent.id,
        selectionMode: "session",
        sessionId,
      };
    }
  }

  return {
    eventId: catalog.activeEventId || catalog.events[0]?.id,
    selectionMode: "active",
    sessionId: catalog.activeSessionId,
  };
};

export const RaceSweetMainApp = () => {
  const [activeSection, setActiveSection] = useState<AppSection>("System");
  const [adminService, setAdminService] = useState<
    RaceAdminService | undefined
  >(undefined);
  const [eventCatalogService, setEventCatalogService] = useState<
    EventCatalogService | undefined
  >(undefined);
  const [eventCatalogState, setEventCatalogState] = useState<
    EventCatalogState | undefined
  >(undefined);
  const [systemConfigService, setSystemConfigService] = useState<
    SystemConfigService | undefined
  >(undefined);
  const [systemConfigState, setSystemConfigState] =
    useState<SystemConfiguration>(createDefaultSystemConfiguration());
  const [sessionState, setSessionState] = useState<
    (Session & RaceStateLookup) | undefined
  >(undefined);
  const [, setRenderTick] = useState(0);
  const [errorState, setErrorState] = useState<unknown>(undefined);
  const [displayedErrorLogEntries, setDisplayedErrorLogEntries] = useState<
    DisplayedErrorLogEntry[]
  >([]);
  const [rfidDecoderOutput, setRfidDecoderOutput] = useState<
    Record<string, string>
  >({});
  const [rfidDecoderListeners, setRfidDecoderListeners] = useState<
    Array<{ port: number; requestedPort: number; sourceId: string }>
  >([]);

  useEffect(() => {
    if (!systemConfigService || !systemConfigState.dataSources.some(
      (source: DataSourceConfig): boolean =>
        source.type === "timing-rfid-decoder" &&
        source.enabled && source.rfidDecoderConfig?.isListening === true,
    )) {
      setRfidDecoderListeners([]);
      return undefined;
    }
    let cancelled: boolean = false;
    fetch("/api/v1/system/rfid-decoder-listeners", { credentials: "include" })
      .then((response: Response) => {
        if (!response.ok) throw new Error("Unable to load RFID listener status.");
        return response.json() as Promise<{
          listeners: Array<{ port: number; requestedPort: number; sourceId: string }>;
        }>;
      })
      .then((result: { listeners: Array<{ port: number; requestedPort: number; sourceId: string }> }): void => {
        if (!cancelled) setRfidDecoderListeners(result.listeners);
      })
      .catch((error: Error) => {
        if (!cancelled) console.info(error.message);
      });
    return () => {
      cancelled = true;
    };
  }, [systemConfigService, systemConfigState.dataSources]);
  const [loadingMetrics, setLoadingMetrics] = useState<LoadingMetricsState>(
    getLoadingMetricsSnapshot,
  );
  const [loadingProgress, setLoadingProgress] = useState<LoadingProgressState>(
    createStartupLoadingProgress,
  );
  const [loadWarnings, setLoadWarnings] = useState<string[]>([]);
  const [selectedCategories, setCategorySelected] = useState<
    Set<EventCategoryId>
  >(new Set<EventCategoryId>());
  const [selectedCategoryId, setSelectedCategoryId] = useState<
    string | undefined
  >(undefined);
  const [reportsViewState, setReportsViewState] = useState<ReportsViewState>(
    createDefaultReportsViewState,
  );
  const [selectedCategoriesEventId, setSelectedCategoriesEventId] = useState<
    string | undefined
  >(undefined);
  const [selectedEventId, setSelectedEventId] = useState<string | undefined>(
    undefined,
  );
  const [selectedEntrantId, setSelectedEntrantId] = useState<
    string | undefined
  >(undefined);
  const [selectedEntrantsEventId, setSelectedEntrantsEventId] = useState<
    string | undefined
  >(undefined);
  const [recordSelectedCategories, setRecordSelectedCategories] = useState<
    Set<EventCategoryId>
  >(new Set<EventCategoryId>());
  const [recordSelectedParticipants, setRecordSelectedParticipants] = useState<
    Set<EventParticipantId>
  >(new Set<EventParticipantId>());
  const [selectedSessionsEventId, setSelectedSessionsEventId] = useState<
    string | undefined
  >(undefined);
  const [selectedSessionId, setSelectedSessionId] = useState<
    string | undefined
  >(undefined);
  const [selectedTimingEventId, setSelectedTimingEventId] = useState<
    string | undefined
  >(undefined);
  const [selectedTimingSessionId, setSelectedTimingSessionId] = useState<
    string | undefined
  >(undefined);
  const [timingRaceState, setTimingRaceState] = useState<
    (Session & RaceStateLookup) | undefined
  >(undefined);
  const [timingSessionSelection, setTimingSessionSelection] =
    useState<TimingSessionSelection>("active");
  const [timingSelectionLoading, setTimingSelectionLoading] =
    useState<boolean>(false);
  const [timingErrorState, setTimingErrorState] = useState<unknown>(undefined);
  const [scheduledLivePolls, setScheduledLivePolls] = useState<
    ScheduledLivePoll[]
  >([]);
  const [reloadSummary, setReloadSummary] = useState<
    SessionSourceReloadSummary | undefined
  >(undefined);
  const initialTimingSelectionHydrated = useRef<boolean>(false);
  const livePollingScheduler = useRef<LivePollingScheduler | undefined>(
    undefined,
  );
  const reloadLivePollingSource = useRef<
    (sourceId: string, target: { eventId: EventId; sessionId: SessionId }) => Promise<void>
  >(() => Promise.resolve());
  if (!livePollingScheduler.current) {
    livePollingScheduler.current = new LivePollingScheduler({
      onScheduleChanged: (scheduledPolls: ScheduledLivePoll[]): void => {
        setScheduledLivePolls(scheduledPolls);
      },
      onSourceError: (error: Error): void => setErrorState(error),
    });
  }
  const unsavedChangesGuards = useRef<
    Partial<Record<AppSection, UnsavedChangesGuard>>
  >({});
  const remoteRaceAdminTarget = useRef<RemoteRaceAdminTarget>({
    raceState: undefined,
    sessionId: undefined,
  });
  const catalogReplicaOutbox = useRef<CatalogReplicaOutbox | undefined>(
    undefined,
  );
  remoteRaceAdminTarget.current = {
    raceState: timingRaceState || sessionState,
    sessionId: selectedTimingSessionId as SessionId | undefined,
  };

  const manualTimingConnection = useManualTimingOutbox({
    onCatalog: (catalog, command): void => {
      setEventCatalogState(catalog);
      if (command.crossing.eventId !== (selectedTimingEventId || catalog.activeEventId) ||
        command.crossing.sessionId !== (selectedTimingSessionId || catalog.activeSessionId)) return;
      setTimingRaceState((current) => sessionFromPartialRaceState(mergeManualCrossingsIntoRaceState(
        current || sessionState || {}, (catalog.manualCrossings || []).filter((crossing) =>
          crossing.eventId === command.crossing.eventId && crossing.sessionId === command.crossing.sessionId),
      )));
    },
    serverUrl: window.api.persistenceMode === 'native' ? systemConfigState.remoteServer?.baseUrl : undefined,
    service: eventCatalogService,
    storageDirectory: systemConfigState.localStorageDirectoryPath,
  });

  useEffect(() => {
    const remoteServerUrl = systemConfigState.remoteServer?.baseUrl?.trim();
    if (
      !eventCatalogService ||
      window.api.persistenceMode !== "native" ||
      !remoteServerUrl
    ) {
      catalogReplicaOutbox.current = undefined;
      return undefined;
    }
    const outboxPath = `${systemConfigState.localStorageDirectoryPath.replace(/[\\/]$/u, "")}/replica-outbox.json`;
    const outboxPersistence = new JsonReplicaOutboxPersistence(outboxPath, {
      readFile: (filePath) =>
        window.api.requestFileContent<string>(filePath, "utf8"),
      writeFile: (filePath, contents) =>
        window.api.writeFileContent(filePath, contents, "utf8"),
    });
    const syncService = new ReplicaSyncService(
      {
        applyRemoteMutations: (mutations) =>
          eventCatalogService
            .applyRemoteMutations(mutations)
            .then((): void => undefined),
      },
      outboxPersistence,
      new SyncStore(),
      new HttpReplicaTransport(remoteServerUrl),
    );
    const controller = new ReplicaSyncController(syncService);
    const outbox = new CatalogReplicaOutbox(syncService);
    outbox.initialize({
      mutations: eventCatalogService.mutations,
      schemaVersion: 1,
    });
    catalogReplicaOutbox.current = outbox;
    eventCatalogService.setOnPersistedLedger((ledger) =>
      outbox
        .enqueueNewPersistedMutations(ledger)
        .then(() => controller.syncNow()),
    );
    const subscriber = new ReplicaLiveMutationSubscriber(
      new HttpRaceSweetApiClient(remoteServerUrl),
      {
        applyRemoteMutations: (mutations) =>
          eventCatalogService
            .applyRemoteMutations(mutations)
            .then((): void => undefined),
      },
    );
    subscriber.start(() => {
      void controller.syncNow();
    });
    void controller.start();
    return () => {
      subscriber.stop();
      controller.stop();
      catalogReplicaOutbox.current = undefined;
      eventCatalogService.setOnPersistedLedger(undefined);
    };
  }, [
    eventCatalogService,
    systemConfigState.localStorageDirectoryPath,
    systemConfigState.remoteServer?.baseUrl,
  ]);

  useEffect(() => {
    if (
      !eventCatalogService ||
      !systemConfigService ||
      typeof EventSource === "undefined"
    ) {
      return undefined;
    }
    const client = new HttpRaceSweetApiClient();
    const applyRemoteAdminChanges = (
      changes: AdministrativeChanges,
    ): Promise<void> => {
      if (!adminService) {
        return Promise.resolve();
      }
      const target = remoteRaceAdminTarget.current;
      return adminService.applyRemoteChanges(
        changes,
        target.raceState,
        target.sessionId,
      );
    };
    const applyRemoteEvent = (event: DomainEventEnvelope): void => {
      if (
        event.type === "source.rfid-decoder-data" &&
        typeof event.payload === "object" &&
        !Array.isArray(event.payload) &&
        event.payload !== null
      ) {
        const payload = event.payload as { data?: unknown; sourceId?: unknown };
        if (
          typeof payload.data === "string" &&
          typeof payload.sourceId === "string"
        ) {
          const data: string = payload.data;
          const sourceId: string = payload.sourceId;
          setRfidDecoderOutput(
            (current: Record<string, string>): Record<string, string> => ({
              ...current,
              [sourceId]: `${current[sourceId] || ""}${data}`.slice(-100_000),
            }),
          );
        }
        return;
      }
      if (
        event.type !== "catalog.mutations-applied" ||
        typeof event.payload !== "object" ||
        Array.isArray(event.payload) ||
        event.payload === null
      ) {
        if (event.type === "system-config.changed") {
          fetch("/api/v1/system/configuration", { credentials: "include" })
            .then((response: Response) => {
              if (!response.ok) {
                throw new Error(
                  `RaceSweet API returned HTTP ${response.status} while refreshing configuration.`,
                );
              }
              return response.json() as Promise<SystemConfiguration>;
            })
            .then((config: SystemConfiguration) => {
              updateSystemConfigState(
                systemConfigService.applyRemoteConfiguration(config),
              );
            })
            .catch((error: unknown) => setErrorState(error as Error));
        }
        if (event.type === "race-admin.changed" && adminService) {
          applyRemoteAdminChanges(
            event.payload as unknown as AdministrativeChanges,
          )
            .then(() => setRenderTick((tick: number): number => tick + 1))
            .catch((error: unknown) => setErrorState(error as Error));
        }
        return;
      }
      const mutations =
        (event.payload as { mutations?: EventCatalogMutation[] }).mutations ||
        [];
      eventCatalogService
        .applyRemoteMutations(mutations)
        .then(setEventCatalogState)
        .catch((error: unknown) => setErrorState(error as Error));
    };
    const resync = (): void => {
      const catalogRequest: Promise<{ mutations: EventCatalogMutation[] }> =
        fetch("/api/v1/mutations", { credentials: "include" }).then(
          (response: Response) => {
            if (!response.ok) {
              throw new Error(
                `RaceSweet API returned HTTP ${response.status} while resynchronising.`,
              );
            }
            return response.json() as Promise<{
              mutations: EventCatalogMutation[];
            }>;
          },
        );
      const raceAdminRequest: Promise<AdministrativeChanges | undefined> =
        adminService
          ? fetch("/api/v1/race-admin", { credentials: "include" }).then(
            (response: Response) => {
              if (!response.ok) {
                throw new Error(
                  `RaceSweet API returned HTTP ${response.status} while resynchronising race changes.`,
                );
              }
              return response.json() as Promise<AdministrativeChanges>;
            },
          )
          : Promise.resolve(undefined);
      Promise.all([catalogRequest, raceAdminRequest])
        .then(
          ([catalogResult, raceAdminChanges]: [
            { mutations: EventCatalogMutation[] },
            AdministrativeChanges | undefined,
          ]) =>
            Promise.all([
              eventCatalogService.applyRemoteMutations(catalogResult.mutations),
              raceAdminChanges
                ? applyRemoteAdminChanges(raceAdminChanges)
                : Promise.resolve(),
            ]),
        )
        .then(([catalogState, _adminResult]: [EventCatalogState, void]) => {
          setEventCatalogState(catalogState);
          setRenderTick((tick: number): number => tick + 1);
        })
        .catch((error: unknown) => setErrorState(error as Error));
    };
    return client.subscribe(applyRemoteEvent, resync);
  }, [adminService, eventCatalogService, systemConfigService]);
  const setUnsavedChangesGuard = useCallback(
    (section: AppSection, guard: UnsavedChangesGuard | undefined): void => {
      unsavedChangesGuards.current[section] = guard;
    },
    [],
  );

  const logDisplayedError = useCallback(
    (source: string, error: unknown): void => {
      const timestamp = new Date().toISOString();
      setDisplayedErrorLogEntries((current) => [
        ...current,
        {
          details: formatErrorForDisplay(error),
          id: `${timestamp}-${current.length}`,
          source,
          timestamp,
        },
      ]);
    },
    [],
  );

  const persistTimingContextSelection = useCallback(
    (selection: TimingContextSelectionConfig): void => {
      if (!systemConfigService) {
        return;
      }

      systemConfigService
        .updateTimingContextSelection(selection)
        .then(setSystemConfigState)
        .catch((error: unknown) => setErrorState(error as Error));
    },
    [systemConfigService],
  );

  useEffect(() => {
    return subscribeLoadingMetrics(() => {
      setLoadingMetrics(getLoadingMetricsSnapshot());
    });
  }, []);

  const dismissDisplayedErrors = useCallback((): void => {
    setErrorState(undefined);
    setTimingErrorState(undefined);
  }, []);

  const displayedErrorLogText = useMemo((): string => {
    return displayedErrorLogEntries
      .map((entry) => {
        return `[${entry.timestamp}] ${entry.source}\n${entry.details}`;
      })
      .join("\n\n");
  }, [displayedErrorLogEntries]);

  const changeActiveSection = (section: AppSection): void => {
    const activateSection = (): void => {
      dismissDisplayedErrors();
      setActiveSection(section);
    };
    const activeGuard = unsavedChangesGuards.current[activeSection];
    if (section !== activeSection && activeGuard) {
      activeGuard(activateSection);
      return;
    }

    activateSection();
  };

  useEffect(() => {
    if (errorState) {
      logDisplayedError("Application", errorState);
    }
  }, [errorState, logDisplayedError]);

  useEffect(() => {
    if (timingErrorState) {
      logDisplayedError("Timing", timingErrorState);
    }
  }, [timingErrorState, logDisplayedError]);

  useEffect(() => {
    if (!sessionState && !eventCatalogState && !errorState) {
      const onLoadError = (error: unknown): void => {
        const message: string = formatErrorForDisplay(error);
        setLoadWarnings((existing) =>
          existing.includes(message) ? existing : [...existing, message],
        );
      };

      resetLoadingMetrics();
      setLoadingProgress(createStartupLoadingProgress());
      let loadedServiceCount = 0;
      const updateProgressStage = (
        stageId: string,
        total: number,
        completed: number,
        active: boolean = true,
        trackMetric: boolean = true,
      ): void => {
        if (trackMetric) {
          incrementLoadingMetric(
            `Startup stage: ${stageId}`,
            `${completed}/${total}`,
          );
        }
        setLoadingProgress((current) =>
          updateLoadingProgressStage(current, stageId, {
            active,
            completed,
            total,
          }),
        );
      };
      const progressCompletedByStage = new Map<string, number>();
      const progressPaintTimes = new Map<string, number>();
      const reportWorkProgress =
        (stageId: string): LoadingProgressCallback =>
          async (update): Promise<void> => {
            const previousCompleted = progressCompletedByStage.get(stageId) || 0;
            const completed = Math.min(
              update.total,
              Math.max(previousCompleted, update.completed),
            );
            progressCompletedByStage.set(stageId, completed);
            const now = Date.now();
            const lastPaintAt = progressPaintTimes.get(stageId) || 0;
            const shouldPaint =
              completed === 0 ||
            completed >= update.total ||
            now - lastPaintAt >= 32;
            if (shouldPaint) {
              progressPaintTimes.set(stageId, now);
              updateProgressStage(stageId, update.total, completed, true, false);
              await waitForLoadingProgressPaint();
            }
          };
      const reportSessionProgress: TestSessionLoadProgressCallback = async (
        update,
      ): Promise<void> => {
        await reportWorkProgress("test-session")({
          completed: update.completed,
          currentTask: update.currentTask,
          total: update.total,
        });
      };
      const completeProgressStage = (stageId: string): void => {
        incrementLoadingMetric(`Complete startup stage: ${stageId}`);
        setLoadingProgress((current) =>
          completeLoadingProgressStage(current, stageId),
        );
      };
      const markServiceLoaded = (): void => {
        loadedServiceCount += 1;
        incrementLoadingMetric(
          "Startup service loaded",
          `${loadedServiceCount}/3`,
        );
        updateProgressStage("services", 3, loadedServiceCount);
      };
      const adminServicePromise = loadAdminService(
        onLoadError,
        reportSessionProgress,
        reportWorkProgress("admin-changes"),
      ).then((service) => {
        completeProgressStage("test-session");
        completeProgressStage("admin-changes");
        markServiceLoaded();
        return service;
      });
      const catalogServicePromise = loadEventCatalogService(
        onLoadError,
        reportWorkProgress("catalog-load"),
      ).then((service) => {
        completeProgressStage("catalog-load");
        markServiceLoaded();
        return service;
      });
      const systemServicePromise = loadSystemConfigService(
        onLoadError,
        reportWorkProgress("system-config"),
      ).then((service) => {
        completeProgressStage("system-config");
        markServiceLoaded();
        return service;
      });

      Promise.all([
        adminServicePromise,
        catalogServicePromise,
        systemServicePromise,
      ])
        .then(async ([raceService, catalogService, systemService]) => {
          completeProgressStage("services");
          const initialCatalog = catalogService.catalog;
          updateProgressStage(
            "source-metadata",
            Math.max(1, systemService.state.dataSources.length),
            0,
          );
          const initialSystemConfig =
            await loadSystemConfigWithImportedApicalPaths(
              systemService,
              catalogService,
              reportWorkProgress("source-metadata"),
            );
          completeProgressStage("source-metadata");
          const initialEventId: EventId =
            initialCatalog.activeEventId || initialCatalog.events[0]?.id;
          if (!validateUuid(initialEventId)) {
            throw new Error(
              `Invalid initial event ID in catalog: ${initialEventId}`,
            );
          }
          const initialSessionId =
            getSessionsForEvent(initialCatalog, initialEventId).find(
              (session) => session.id === initialCatalog.activeSessionId,
            )?.id || getSessionsForEvent(initialCatalog, initialEventId)[0]?.id;
          const persistedInitialRaceState = initialSessionId
            ? catalogService.getImportedRaceState(
              initialEventId,
              initialSessionId,
            )
            : undefined;
          const session = persistedInitialRaceState
            ? sessionFromPartialRaceState(persistedInitialRaceState)
            : initialEventId === SEED_FIXTURE_EVENT_ID
              ? raceService.raceState
              : createEmptySessionState();
          const catalogValidationTotal = Math.max(
            1,
            initialCatalog.events.length + session.participants.length + 4,
          );
          let catalogValidationCompleted = 0;
          for (const event of initialCatalog.events) {
            incrementLoadingMetric("Validate catalog event", event.name);
            if (!validateUuid(event.id)) {
              throw new Error(`Invalid event ID in catalog: ${event.id}`);
            }
            catalogValidationCompleted += 1;
            await reportWorkProgress("catalog-validation")({
              completed: catalogValidationCompleted,
              currentTask: `Validate catalog event ${event.name}`,
              total: catalogValidationTotal,
            });
          }
          const participantCategoryIds = new Set(
            session.participants.flatMap((participant) =>
              participant.categoryId ? [participant.categoryId.toString()] : [],
            ),
          );
          for (const participant of session.participants) {
            incrementLoadingMetric(
              "Read startup participant category",
              participant.id.toString(),
            );
            catalogValidationCompleted += 1;
            await reportWorkProgress("catalog-validation")({
              completed: catalogValidationCompleted,
              currentTask: `Read participant category ${participant.id}`,
              total: catalogValidationTotal,
            });
          }
          const participantEntrantIds = new Set(
            session.participants.map((participant) =>
              participant.entrantId.toString(),
            ),
          );
          const catalogCategoryIds = new Set(
            getCategoriesForEvent(initialCatalog, initialEventId).map(
              (category) => category.id.toString(),
            ),
          );
          catalogValidationCompleted += 1;
          await reportWorkProgress("catalog-validation")({
            completed: catalogValidationCompleted,
            currentTask: "Collect catalog categories",
            total: catalogValidationTotal,
          });
          const catalogEntrantIds = new Set(
            getEntrantsForEvent(initialCatalog, initialEventId).map((entrant) =>
              entrant.id.toString(),
            ),
          );
          catalogValidationCompleted += 1;
          await reportWorkProgress("catalog-validation")({
            completed: catalogValidationCompleted,
            currentTask: "Collect catalog entrants",
            total: catalogValidationTotal,
          });
          const expectedCategoryCount = Math.max(
            session.categories.length,
            participantCategoryIds.size,
            catalogCategoryIds.size,
          );
          const missingCategoryIds = Array.from(participantCategoryIds).filter(
            (categoryId) => !catalogCategoryIds.has(categoryId),
          );
          catalogValidationCompleted += 1;
          await reportWorkProgress("catalog-validation")({
            completed: catalogValidationCompleted,
            currentTask: "Compare catalog categories",
            total: catalogValidationTotal,
          });
          const missingEntrantIds = Array.from(participantEntrantIds).filter(
            (entrantId) => !catalogEntrantIds.has(entrantId),
          );
          catalogValidationCompleted += 1;
          await reportWorkProgress("catalog-validation")({
            completed: catalogValidationCompleted,
            currentTask: "Compare catalog entrants",
            total: catalogValidationTotal,
          });
          const shouldSyncScaffold =
            !persistedInitialRaceState &&
            !!initialEventId &&
            (getCategoriesForEvent(initialCatalog, initialEventId).length !==
              expectedCategoryCount ||
              (initialCatalog.events.find(
                (event) => event.id === initialEventId,
              )?.entrantIds.length || 0) !== participantEntrantIds.size ||
              missingCategoryIds.length > 0 ||
              missingEntrantIds.length > 0);

          const finalizeLoad = async (
            catalog: EventCatalogState,
          ): Promise<void> => {
            incrementLoadingMetric("Finalize startup catalog");
            const sessionList = getSessionsForEvent(catalog, initialEventId);
            const categoryList = getCategoriesForEvent(catalog, initialEventId);
            const entrantList = getEntrantsForEvent(catalog, initialEventId);
            const selectedInitialSessionId =
              sessionList.find(
                (session) => session.id === catalog.activeSessionId,
              )?.id || sessionList[0]?.id;

            const sessionPreparationTotal = Math.max(
              1,
              session.categories.length +
                session.participants.length +
                session.records.length,
            );
            updateProgressStage("session-state", sessionPreparationTotal, 0);
            if (selectedInitialSessionId) {
              incrementLoadingMetric(
                "Apply admin changes to startup session",
                selectedInitialSessionId,
              );
              await raceService.applyChangesToSessionById(
                session,
                selectedInitialSessionId,
                reportWorkProgress("admin-changes"),
              );
            }
            let sessionPreparationCompleted = 0;
            for (const category of session.categories) {
              sessionPreparationCompleted += 1;
              await reportWorkProgress("session-state")({
                completed: sessionPreparationCompleted,
                currentTask: `Prepare category ${category.name || category.id}`,
                total: sessionPreparationTotal,
              });
            }
            for (const participant of session.participants) {
              sessionPreparationCompleted += 1;
              await reportWorkProgress("session-state")({
                completed: sessionPreparationCompleted,
                currentTask: `Prepare participant ${participant.id}`,
                total: sessionPreparationTotal,
              });
            }
            for (const record of session.records) {
              sessionPreparationCompleted += 1;
              await reportWorkProgress("session-state")({
                completed: sessionPreparationCompleted,
                currentTask: `Prepare record ${record.id}`,
                total: sessionPreparationTotal,
              });
            }
            completeProgressStage("admin-changes");
            completeProgressStage("session-state");
            updateProgressStage("publish", 1, 0);
            setAdminService(raceService);
            setEventCatalogService(catalogService);
            setSystemConfigService(systemService);
            setSystemConfigState(initialSystemConfig);
            setSessionState(session);
            setEventCatalogState(catalog);
            setSelectedCategoriesEventId(initialEventId);
            setSelectedCategoryId(categoryList[0]?.id.toString());
            setSelectedEventId(initialEventId);
            setSelectedEntrantsEventId(initialEventId);
            setSelectedEntrantId(entrantList[0]?.id);
            setSelectedSessionsEventId(initialEventId);
            setSelectedSessionId(selectedInitialSessionId);
            const restoredTimingSelection = resolveTimingContextSelection(
              catalog,
              initialSystemConfig.timingContextSelection,
            );
            setTimingSessionSelection(restoredTimingSelection.selectionMode);
            setSelectedTimingEventId(restoredTimingSelection.eventId);
            setSelectedTimingSessionId(restoredTimingSelection.sessionId);
            setTimingRaceState(
              restoredTimingSelection.selectionMode === "active"
                ? session
                : createEmptySessionState(),
            );
            initialTimingSelectionHydrated.current =
              restoredTimingSelection.selectionMode === "active";
            setErrorState(undefined);
            updateProgressStage("publish", 1, 1);
          };

          if (shouldSyncScaffold) {
            const masterProfiles = getMasterEntrantProfilesForEvent(
              initialSystemConfig,
              initialEventId!,
            );
            const scaffoldTotal = Math.max(
              1,
              session.categories.length +
                session.participants.length +
                masterProfiles.length,
            );
            updateProgressStage("scaffold", scaffoldTotal, 0);
            let scaffoldCompleted = 0;
            const onScaffoldStep = async (
              currentTask: string,
            ): Promise<void> => {
              scaffoldCompleted = Math.min(
                scaffoldTotal,
                scaffoldCompleted + 1,
              );
              await reportWorkProgress("scaffold")({
                completed: scaffoldCompleted,
                currentTask,
                total: scaffoldTotal,
              });
            };

            catalogService
              .syncEventScaffold(
                initialEventId!,
                session.categories,
                session.participants,
                masterProfiles,
                [],
                undefined,
                onScaffoldStep,
              )
              .then(async (catalog) => {
                incrementLoadingMetric(
                  "Startup scaffold synced",
                  initialEventId,
                );
                updateProgressStage("scaffold", scaffoldTotal, scaffoldTotal);
                await finalizeLoad(catalog);
              })
              .catch((error: unknown) => {
                setErrorState(error as Error);
              });
            return;
          }

          updateProgressStage("scaffold", 1, 1);
          await finalizeLoad(initialCatalog);
        })
        .catch((error: unknown) => {
          setErrorState(error as Error);
        });
    }
  }, [sessionState, eventCatalogState, errorState]);

  const selectEvent = (eventId: EventId) => {
    if (!eventCatalogState) {
      return;
    }
    setSelectedEventId(eventId);
    const nextSessions = getSessionsForEvent(eventCatalogState, eventId);
    setSelectedSessionId(
      (current) =>
        nextSessions.find((session) => session.id === current)?.id ||
        nextSessions[0]?.id,
    );
    const nextEntrants = getEntrantsForEvent(eventCatalogState, eventId);
    setSelectedEntrantId(
      (current) =>
        nextEntrants.find((entrant) => entrant.id === current)?.id ||
        nextEntrants[0]?.id,
    );
  };

  const selectSessionsEvent = (eventId: EventId) => {
    if (!eventCatalogState) {
      return;
    }
    setSelectedSessionsEventId(eventId);
    const nextSessions = getSessionsForEvent(eventCatalogState, eventId);
    setSelectedSessionId(nextSessions[0]?.id);
  };

  const selectCategoriesEvent = (eventId: EventId) => {
    if (!eventCatalogState) {
      return;
    }
    setSelectedCategoriesEventId(eventId);
    const nextCategories = getCategoriesForEvent(eventCatalogState, eventId);
    setSelectedCategoryId(nextCategories[0]?.id.toString());
  };

  const selectEntrantsEvent = (eventId: EventId) => {
    if (!eventCatalogState) {
      return;
    }
    setSelectedEntrantsEventId(eventId);
    const nextEntrants = getEntrantsForEvent(eventCatalogState, eventId);
    setSelectedEntrantId(nextEntrants[0]?.id);
  };

  const updateEventCatalogState = (
    catalog: EventCatalogState,
    preferredEventId?: EventId,
    preferredSessionId?: SessionId,
    preferredCategoryId?: CategoryId,
  ) => {
    setEventCatalogState(catalog);
    const nextEventId =
      preferredEventId || catalog.activeEventId || catalog.events[0]?.id;
    const nextSessions = getSessionsForEvent(catalog, nextEventId);
    const nextCategories = getCategoriesForEvent(catalog, nextEventId);
    const activeSessionId = nextSessions.find(
      (session) => session.id === catalog.activeSessionId,
    )?.id;
    const nextSessionId =
      preferredSessionId ||
      activeSessionId ||
      nextSessions.find((session) => session.id === selectedSessionId)?.id ||
      nextSessions[0]?.id;
    const nextCategoryId =
      preferredCategoryId ||
      nextCategories
        .find((category) => category.id.toString() === selectedCategoryId)
        ?.id?.toString() ||
      nextCategories[0]?.id?.toString();
    const nextEntrants = getEntrantsForEvent(catalog, nextEventId);
    const nextEntrantId =
      nextEntrants.find((entrant) => entrant.id === selectedEntrantId)?.id ||
      nextEntrants[0]?.id;
    setSelectedEventId(nextEventId);
    setSelectedEntrantsEventId(nextEventId);
    setSelectedEntrantId(nextEntrantId);
    setSelectedSessionsEventId(nextEventId);
    setSelectedSessionId(nextSessionId);
    setSelectedCategoriesEventId(nextEventId);
    setSelectedCategoryId(nextCategoryId);
    if (sessionState) {
      const nextSessionState = cloneSessionState(sessionState);
      applyCatalogSessionScopeToRaceState(
        nextSessionState,
        catalog,
        catalog.activeEventId,
        catalog.activeSessionId,
      );
      setSessionState(nextSessionState);
    }
    if (timingRaceState) {
      const nextTimingRaceState = cloneSessionState(timingRaceState);
      applyCatalogSessionScopeToRaceState(
        nextTimingRaceState,
        catalog,
        selectedTimingEventId,
        selectedTimingSessionId,
      );
      setTimingRaceState(nextTimingRaceState);
    }
  };

  const updateSystemConfigState = (config: SystemConfiguration) => {
    setSystemConfigState(config);
  };

  const syncRfidDecoderSources = async (
    config: SystemConfiguration,
  ): Promise<void> => {
    const response: Response = await fetch("/api/v1/system/configuration", {
      body: JSON.stringify({ config }),
      credentials: "include",
      headers: { "content-type": "application/json" },
      method: "PUT",
    });
    if (!response.ok) {
      const problem: { error?: string } = (await response.json()) as {
        error?: string;
      };
      throw new Error(
        problem.error ||
          `RaceSweet API returned HTTP ${response.status} while updating RFID decoder listeners.`,
      );
    }
  };

  const controlRfidDecoderListener = async (
    sourceId: string,
    action: "start" | "stop",
  ): Promise<void> => {
    if (!systemConfigService) {
      return;
    }
    const response: Response = await fetch(
      `/api/v1/system/rfid-decoder-listeners/${sourceId}/${action}`,
      {
        credentials: "include",
        method: "POST",
      },
    );
    if (!response.ok) {
      const problem: { error?: string } = (await response.json()) as {
        error?: string;
      };
      throw new Error(
        problem.error ||
          `RaceSweet API returned HTTP ${response.status} while trying to ${action} the RFID decoder listener.`,
      );
    }
    const result: { config: SystemConfiguration } = (await response.json()) as {
      config: SystemConfiguration;
    };
    updateSystemConfigState(
      systemConfigService.applyRemoteConfiguration(result.config),
    );
  };

  const getEventTimeZone = (eventId: EventId | undefined): string => {
    const event = eventCatalogState?.events.find((item) => item.id === eventId);
    return event?.timeZone || getSystemTimeZone();
  };

  const apicalRecentLapsPollsInFlight = useRef<Set<string>>(new Set<string>());

  const pollApicalRecentLapsSource = useCallback(
    async (
      source: DataSourceConfig,
      eventId: EventId,
      sessionId: SessionId,
    ): Promise<void> => {
      if (
        !eventCatalogService ||
        !systemConfigService ||
        apicalRecentLapsPollsInFlight.current.has(source.id)
      ) {
        return;
      }

      const event = eventCatalogService.catalog.events.find(
        (candidate): boolean => candidate.id === eventId,
      );
      const session = eventCatalogService.catalog.sessions.find(
        (candidate): boolean => candidate.id === sessionId,
      );
      if (!event || !session || session.eventId !== eventId) {
        return;
      }

      apicalRecentLapsPollsInFlight.current.add(source.id);
      try {
        const incomingRaceState: Partial<RaceState> =
          await fetchApicalRecentLapsRaceState(
            source,
            eventId,
            event.date,
            event.timeZone || getSystemTimeZone(),
          );
        const existingRaceState: Partial<RaceState> | undefined =
          eventCatalogService.getImportedRaceState(eventId, sessionId);
        const mergeResult: ApicalRecentLapsMergeResult =
          mergeApicalRecentLapsRaceState(existingRaceState, incomingRaceState);
        let catalog: EventCatalogState = eventCatalogService.catalog;

        if (mergeResult.summary.changed) {
          catalog = await eventCatalogService.updateImportedRaceState(
            eventId,
            sessionId,
            mergeResult.raceState,
          );
          updateEventCatalogState(catalog, eventId, sessionId);
          if (
            catalog.activeEventId === eventId &&
            catalog.activeSessionId === sessionId
          ) {
            const importedSessionState = sessionFromPartialRaceState(
              mergeResult.raceState,
            );
            applyCatalogSessionScopeToRaceState(
              importedSessionState,
              catalog,
              eventId,
              sessionId,
            );
            setSessionState(importedSessionState);
            setRenderTick((tick: number): number => tick + 1);
          }
        }

        const decision: ApicalRecentLapsPollingDecision =
          getApicalRecentLapsPollingDecision(
            mergeResult.raceState,
            session.status,
            new Date(),
            source.apiConfig?.pollingResumedAt,
          );
        if (mergeResult.summary.changed || decision.shouldStop) {
          const retrievedAt: string = new Date().toISOString();
          const config: SystemConfiguration =
            await systemConfigService.updateSource(source.id, {
              apiConfig: source.apiConfig
                ? {
                  ...source.apiConfig,
                  live: decision.shouldStop ? false : source.apiConfig.live,
                  pollingStopReason: decision.reason,
                  pollingStoppedAt: decision.shouldStop
                    ? retrievedAt
                    : undefined,
                }
                : undefined,
              dataLastRetrieved: retrievedAt,
            });
          updateSystemConfigState(config);
        }
      } finally {
        apicalRecentLapsPollsInFlight.current.delete(source.id);
      }
    },
    [eventCatalogService, systemConfigService],
  );

  const applySourceToSessionState = async (
    eventId: EventId,
    source: DataSourceConfig,
    targetSessionState?: Session & RaceStateLookup,
    options: {
      cachedSpreadsheetOnly?: boolean;
      preferCachedSpreadsheet?: boolean;
      sessionId?: SessionId;
    } = {},
  ): Promise<void> => {
    if (!validateUuid(eventId)) {
      throw new Error(`Invalid eventId provided: ${eventId}`);
    }
    const sessionTarget = targetSessionState || sessionState;

    if (
      (source.type !== "api-apical-data-file" &&
        source.type !== "api-apical-excel-file") ||
      !sessionTarget
    ) {
      return;
    }

    const raceState = await pullApicalRaceState(source, eventId, {
      cachedSpreadsheetOnly: options.cachedSpreadsheetOnly,
      localStorageDirectoryPath: systemConfigState.localStorageDirectoryPath,
      preferCachedSpreadsheet: options.preferCachedSpreadsheet,
      timeZone: getEventTimeZone(eventId),
    });
    await applyPulledRaceStateToSession(sessionTarget, raceState, {
      catalog: eventCatalogService?.catalog || eventCatalogState,
      eventId,
      finishLineNumbers: options.sessionId
        ? getFinishLineNumbersForSession(
          systemConfigState,
          eventId,
          options.sessionId,
        )
        : undefined,
      sessionId: options.sessionId,
    });
    if (!targetSessionState) {
      setRenderTick((tick) => tick + 1);
    }
  };

  reloadLivePollingSource.current = (
    sourceId: string,
    target: { eventId: EventId; sessionId: SessionId },
  ): Promise<void> => {
    const source: DataSourceConfig | undefined = systemConfigState.dataSources.find(
      (candidate: DataSourceConfig): boolean => candidate.id === sourceId,
    );
    const activeSourceIds: string[] = getSessionAssignedSourceIds(
      systemConfigState,
      target.eventId,
      target.sessionId,
    );
    if (
      !source ||
      !sessionState ||
      eventCatalogState?.activeEventId !== target.eventId ||
      eventCatalogState.activeSessionId !== target.sessionId ||
      !activeSourceIds.includes(source.id) ||
      !isLivePollableSource(source)
    ) {
      return Promise.resolve();
    }

    if (source.type === "api-apical-recent-laps") {
      return pollApicalRecentLapsSource(
        source,
        target.eventId,
        target.sessionId,
      );
    }

    return applySourceToSessionState(target.eventId, source, undefined, {
      sessionId: target.sessionId,
    })
      .then(() =>
        adminService?.applyChangesToSessionById(sessionState, target.sessionId),
      )
      .then((): void => setRenderTick((tick: number): number => tick + 1));
  };

  const applyPersistedRaceStateToSession = async (
    eventId: EventId,
    sessionId: SessionId,
    targetSessionState: Session & RaceStateLookup,
  ): Promise<boolean> => {
    const raceState = eventCatalogService?.getImportedRaceState(
      eventId,
      sessionId,
    );
    if (!raceState) {
      return false;
    }

    await applyPulledRaceStateToSession(targetSessionState, raceState, {
      catalog: eventCatalogService?.catalog || eventCatalogState,
      eventId,
      finishLineNumbers: getFinishLineNumbersForSession(
        systemConfigState,
        eventId,
        sessionId,
      ),
      sessionId,
    });
    return true;
  };

  const applyPersistedRaceStateForSourceToSession = async (
    source: DataSourceConfig,
    targetSessionState: Session & RaceStateLookup,
  ): Promise<boolean> => {
    if (
      source.type !== "api-apical-data-file" &&
      source.type !== "api-apical-excel-file"
    ) {
      return false;
    }

    const apicalEventId = getConfiguredApicalEventId(source);
    if (!apicalEventId) {
      return false;
    }

    return applyPersistedRaceStateToSession(
      createApicalCatalogEventId(apicalEventId),
      createApicalCatalogSessionId(apicalEventId),
      targetSessionState,
    );
  };

  const applySessionSources = async (
    eventId: EventId,
    sessionId: SessionId,
    options?: {
      cachedSpreadsheetOnly?: boolean;
      clearSelections?: boolean;
      preferCachedSpreadsheet?: boolean;
      preferPersistedRaceState?: boolean;
      replaceSessionState?: boolean;
      targetSessionState?: Session & RaceStateLookup;
    },
  ): Promise<(Session & RaceStateLookup) | undefined> => {
    if (!validateUuid(eventId)) {
      throw new Error(`Invalid eventId provided: ${eventId}`);
    }
    if (!validateUuid(sessionId)) {
      throw new Error(`Invalid sessionId provided: ${sessionId}`);
    }
    let targetSessionState = options?.targetSessionState || sessionState;
    if (options?.replaceSessionState) {
      targetSessionState = createEmptySessionState();
    }

    if (options?.clearSelections || options?.replaceSessionState) {
      setRecordSelectedParticipants(new Set<EventParticipantId>());
      setCategorySelected(new Set<EventCategoryId>());
      setRecordSelectedCategories(new Set<EventCategoryId>());
    }

    const sourceIds = getSessionAssignedSourceIds(
      systemConfigState,
      eventId,
      sessionId,
    );
    const sources = systemConfigState.dataSources.filter(
      (source) => source.enabled && sourceIds.includes(source.id),
    );

    if (targetSessionState && options?.preferPersistedRaceState) {
      const loadedPersistedState = await applyPersistedRaceStateToSession(
        eventId,
        sessionId,
        targetSessionState,
      );
      if (loadedPersistedState) {
        if (adminService) {
          await adminService.applyChangesToSessionById(
            targetSessionState,
            sessionId,
          );
        }
        if (options?.replaceSessionState) {
          setSessionState(targetSessionState);
        }
        return targetSessionState;
      }

      for (const source of sources) {
        const loadedSourcePersistedState =
          await applyPersistedRaceStateForSourceToSession(
            source,
            targetSessionState,
          );
        if (loadedSourcePersistedState) {
          if (adminService) {
            await adminService.applyChangesToSessionById(
              targetSessionState,
              sessionId,
            );
          }
          if (options?.replaceSessionState) {
            setSessionState(targetSessionState);
          }
          return targetSessionState;
        }
      }
    }

    for (const source of sources) {
      await applySourceToSessionState(eventId, source, targetSessionState, {
        cachedSpreadsheetOnly: options?.cachedSpreadsheetOnly,
        preferCachedSpreadsheet: options?.preferCachedSpreadsheet,
        sessionId,
      });
    }

    if (targetSessionState && adminService) {
      await adminService.applyChangesToSessionById(
        targetSessionState,
        sessionId,
      );
    }

    if (targetSessionState && options?.replaceSessionState) {
      setSessionState(targetSessionState);
    }

    return targetSessionState;
  };

  const pullAssignedSessionSourceRaceState = async (
    eventId: EventId,
    sessionId: SessionId,
  ): Promise<{ loadedSourceIds: string[]; raceState: Partial<RaceState> }> => {
    const sourceIds = getSessionAssignedSourceIds(
      systemConfigState,
      eventId,
      sessionId,
    );
    const sources = systemConfigState.dataSources.filter(
      (source) => source.enabled && sourceIds.includes(source.id),
    );
    const pulledRaceStates: Partial<RaceState>[] = [];
    const loadedSourceIds: string[] = [];

    for (const source of sources) {
      switch (source.type) {
        case "file-mr-scats-data": {
          const locationPath = source.mrScatsConfig?.dataLocationPath;
          if (!locationPath) {
            throw new Error(
              `Assigned MR-SCATS source "${source.name}" has no data location configured.`,
            );
          }

          const mrScatsImport = await loadMrScatsCatalogFromLocation(
            locationPath,
            {
              ignoreLineOneNo1CrossingsWhenDbfPresent:
                source.mrScatsConfig?.ignoreLineOneNo1CrossingsWhenDbfPresent,
            },
          );
          const importedSession = mrScatsImport.sessions.find(
            (session) => session.id === sessionId,
          );
          if (importedSession) {
            pulledRaceStates.push(
              filterMrScatsRaceStateForSession(
                mrScatsImport.raceState,
                sessionId,
                importedSession.categoryIds,
              ),
            );
          }
          break;
        }

        case "file-durt-filemaker": {
          const databaseFilePath = source.durtFileMakerConfig?.databaseFilePath;
          if (!databaseFilePath) {
            throw new Error(
              `Assigned DURT FileMaker source "${source.name}" has no database file configured.`,
            );
          }

          pulledRaceStates.push(
            await loadDurtFileMakerRaceState({
              eventId,
              executablePath:
                source.durtFileMakerConfig?.extractorPath ||
                getBundledDurtFileMakerExtractorPath(),
              sessionId,
              sourceFilePath: databaseFilePath,
              timeZone: getEventTimeZone(eventId),
            }),
          );
          break;
        }

        case "api-apical-data-file":
        case "api-apical-excel-file":
          pulledRaceStates.push(
            await pullApicalRaceState(source, eventId, {
              localStorageDirectoryPath:
                systemConfigState.localStorageDirectoryPath,
              timeZone: getEventTimeZone(eventId),
            }),
          );
          break;

        case "api-apical-recent-laps": {
          const event = eventCatalogService?.catalog.events.find(
            (candidate): boolean => candidate.id === eventId,
          );
          if (!event) {
            throw new Error(
              `Assigned Apical Recent Laps source "${source.name}" requires an existing event.`,
            );
          }
          pulledRaceStates.push(
            await fetchApicalRecentLapsRaceState(
              source,
              eventId,
              event.date,
              event.timeZone || getSystemTimeZone(),
            ),
          );
          break;
        }

        case "file-dorian-ctc-srt": {
          const filePath = source.fileConfig?.filePath;
          const catalog = eventCatalogService?.catalog;
          const event = catalog?.events.find((item) => item.id === eventId);
          if (!filePath || !catalog || !event) {
            throw new Error(
              `Assigned Dorian CTC SRT / ERF source "${source.name}" requires a configured file and event.`,
            );
          }

          const existingRaceState =
            eventCatalogService?.getImportedRaceState(eventId, sessionId) || {};
          const knownTransmitterNumbers = [
            ...getEntrantsForEvent(catalog, eventId).flatMap((entrant) =>
              entrant.isPlaceholder === true ||
              entrant.name
                .trim()
                .toLowerCase()
                .startsWith("unknown participant")
                ? []
                : (entrant.identifiers || [])
                  .filter((identifier) => "txNo" in identifier)
                  .map(
                    (identifier) =>
                      (identifier as ParticipantTransponder).txNo,
                  ),
            ),
            ...(existingRaceState.participants || []).flatMap((participant) =>
              participant.isPlaceholder === true ||
              (!participant.firstname.trim() && !participant.surname.trim())
                ? []
                : participant.identifiers
                  .filter((identifier) => "txNo" in identifier)
                  .map(
                    (identifier) =>
                      (identifier as ParticipantTransponder).txNo,
                  ),
            ),
          ];
          const trackConfigFilePath = source.fileConfig?.trackConfigFilePath;
          const trackConfig = trackConfigFilePath
            ? await window.api
              .requestBuffer(trackConfigFilePath)
              .then((buffer) =>
                parseCtcTrackConfig(buffer, trackConfigFilePath),
              )
            : source.fileConfig?.ctcTrackConfig;
          const importedRaceState = await window.api
            .requestBuffer(filePath)
            .then((buffer) =>
              loadDorianCtcSrtCatalogForSession(filePath, buffer, {
                eventDate: event.date,
                eventId,
                importPlaceholderEntrantsForUnknownTransmitters:
                  source.fileConfig
                    ?.importPlaceholderEntrantsForUnknownTransmitters === true,
                knownTransmitterNumbers,
                sessionId,
                timeZone: event.timeZone,
                trackConfig,
              }),
            );
          pulledRaceStates.push(importedRaceState);
          break;
        }

        case "api-aws-sqs":
        case "api-http-request":
        case "file-apical-data-file":
        case "file-racesweet-ledger":
        case "file-rfid-timing-csv":
        case "master-entrant-profiles":
        case "timing-dorian-data1-supernode":
        case "timing-iracing-agent":
        case "timing-mylaps-decoder":
        case "timing-rfid-decoder":
          throw new Error(
            `Re-loading assigned source "${source.name}" (${source.type}) is not implemented.`,
          );

        default: {
          const unsupportedSourceType: never = source.type;
          throw new Error(
            `Re-loading assigned source "${source.name}" (${unsupportedSourceType}) is not implemented.`,
          );
        }
      }
      loadedSourceIds.push(source.id);
    }

    return {
      loadedSourceIds,
      raceState: mergePulledRaceStates(pulledRaceStates),
    };
  };

  const markDataSourcesLoaded = async (
    eventId: EventId,
    sourceIds: string[],
    requestedAt: string,
  ): Promise<EventCatalogState | undefined> => {
    if (!eventCatalogService || sourceIds.length === 0) {
      return undefined;
    }
    const event = eventCatalogService.catalog.events.find(
      (item) => item.id === eventId,
    );
    if (!event) {
      return undefined;
    }
    const dataSourceLastLoadedAt: Record<string, string> = {
      ...event.dataSourceLastLoadedAt,
      ...Object.fromEntries(
        sourceIds.map((sourceId: string) => [sourceId, requestedAt]),
      ),
    };
    return eventCatalogService.updateEvent(eventId, { dataSourceLastLoadedAt });
  };

  const reloadSessionSources = async (
    eventId: EventId,
    sessionId: SessionId,
    mode: SessionSourceReloadMode,
    requestedAt: string = new Date().toISOString(),
  ): Promise<SessionSourceReloadSummary | undefined> => {
    if (!validateUuid(eventId)) {
      throw new Error(`Invalid eventId provided: ${eventId}`);
    }
    if (!validateUuid(sessionId)) {
      throw new Error(`Invalid sessionId provided: ${sessionId}`);
    }
    if (!eventCatalogService) {
      return undefined;
    }

    const pulledSourceResult = await pullAssignedSessionSourceRaceState(
      eventId,
      sessionId,
    );
    const pulledRaceState = pulledSourceResult.raceState;
    const existingRaceState = eventCatalogService.getImportedRaceState(
      eventId,
      sessionId,
    );
    const eventCategories = getCategoriesForEvent(
      eventCatalogService.catalog,
      eventId,
    );
    const eventSessions = getSessionsForEvent(
      eventCatalogService.catalog,
      eventId,
    );
    const eventCategoryIds = new Set(
      eventCategories.map((category) => category.id.toString()),
    );
    const categoryIdsAssignedToSessions = new Set(
      eventSessions
        .flatMap((session) => session.categoryIds || [])
        .filter((categoryId) => eventCategoryIds.has(categoryId.toString()))
        .map((categoryId) => categoryId.toString()),
    );
    const nextRaceState = mergeRaceStateForReload(
      existingRaceState,
      pulledRaceState,
      mode,
      {
        categoryIdsAssignedToSessions,
        pruneEmptyReloadEntities: true,
      },
    );
    const reloadSummary = summarizeSessionSourceReload(
      existingRaceState,
      nextRaceState,
      mode,
    );
    const missingCategoryWarnings = (nextRaceState.categories || [])
      .filter((category) => isMissingLinkedCategoryPlaceholder(category))
      .map(
        (category) =>
          category.description || `${category.name} could not be found.`,
      );
    const event = eventCatalogService.catalog.events.find(
      (item): boolean => item.id === eventId,
    );
    const dataSourceLastLoadedAt: Record<string, string> = {
      ...event?.dataSourceLastLoadedAt,
      ...Object.fromEntries(
        pulledSourceResult.loadedSourceIds.map((sourceId: string) => [
          sourceId,
          requestedAt,
        ]),
      ),
    };
    const catalog = await eventCatalogService.reloadImportedRaceState(
      eventId,
      sessionId,
      nextRaceState,
      eventCatalogService.getImportedRaceStateMetadata(eventId, sessionId)
        ?.apicalDataFilePath,
      getMasterEntrantProfilesForEvent(systemConfigState, eventId),
      undefined,
      dataSourceLastLoadedAt,
    );
    const targetSessionState = createEmptySessionState();
    await applyPulledRaceStateToSession(targetSessionState, nextRaceState, {
      catalog: eventCatalogService.catalog,
      eventId,
      finishLineNumbers: getFinishLineNumbersForSession(
        systemConfigState,
        eventId,
        sessionId,
      ),
      sessionId,
    });
    await adminService?.applyChangesToSessionById(
      targetSessionState,
      sessionId,
    );
    updateEventCatalogState(catalog, eventId, sessionId, selectedCategoryId);

    if (
      eventCatalogState?.activeEventId === eventId &&
      eventCatalogState.activeSessionId === sessionId
    ) {
      setSessionState(targetSessionState);
    }
    if (
      selectedTimingEventId === eventId &&
      selectedTimingSessionId === sessionId
    ) {
      setTimingRaceState(targetSessionState);
    }
    setRecordSelectedParticipants(new Set<EventParticipantId>());
    setCategorySelected(new Set<EventCategoryId>());
    setRecordSelectedCategories(new Set<EventCategoryId>());
    if (missingCategoryWarnings.length > 0) {
      setLoadWarnings((warnings) =>
        Array.from(new Set([...warnings, ...missingCategoryWarnings])),
      );
    }
    setRenderTick((tick) => tick + 1);
    return reloadSummary;
  };

  const reloadSessionsLinkedToSource = async (
    sourceId: string,
  ): Promise<SessionSourceReloadSummary | undefined> => {
    if (!eventCatalogState) {
      return undefined;
    }

    const linkedSessions = eventCatalogState.sessions.filter((session) => {
      return getSessionAssignedSourceIds(
        systemConfigState,
        session.eventId,
        session.id,
      ).includes(sourceId);
    });
    let summary = createEmptySessionSourceReloadSummary();

    const requestedAt: string = new Date().toISOString();
    for (const session of linkedSessions) {
      const sessionSummary = await reloadSessionSources(
        session.eventId,
        session.id,
        "all",
        requestedAt,
      );
      if (sessionSummary) {
        summary = addSessionSourceReloadSummaries(summary, sessionSummary);
      }
    }

    return summary;
  };

  const summarizeMrScatsImport = (
    importData: MrScatsCatalogImport,
    onCompleteStep: (currentTask: string, index: number) => Promise<void>,
  ): SessionSourceReloadSummary => {
    const summary = createEmptySessionSourceReloadSummary();
    if (!eventCatalogService) {
      return summary;
    }

    const existingEvent = eventCatalogService.catalog.events.find(
      (event) => event.id === importData.eventId,
    );
    summary.events = existingEvent
      ? { created: 0, deleted: 0, updated: 1 }
      : { created: 1, deleted: 0, updated: 0 };

    importData.sessions.forEach((session) => {
      const existingSession = eventCatalogService.catalog.sessions.find(
        (item) => item.id === session.id,
      );
      summary.sessions[existingSession ? "updated" : "created"] += 1;

      const existingRaceState = eventCatalogService.getImportedRaceState(
        importData.eventId,
        session.id,
      );
      const nextRaceState = filterMrScatsRaceStateForSession(
        importData.raceState,
        session.id,
        session.categoryIds,
      );
      const sessionSummary = summarizeSessionSourceReload(
        existingRaceState,
        nextRaceState,
        "all",
      );
      const accumulatedSummary = addSessionSourceReloadSummaries(
        summary,
        sessionSummary,
      );
      summary.categories = accumulatedSummary.categories;
      summary.crossings = accumulatedSummary.crossings;
      summary.flags = accumulatedSummary.flags;
      summary.participants = accumulatedSummary.participants;
      summary.teams = accumulatedSummary.teams;
      onCompleteStep(`Summarizing session ${session.name}`, 0).catch(
        (error: unknown) => {
          setErrorState(error as Error);
        },
      );
    });

    return summary;
  };

  const loadTimingSession = async (
    eventId: EventId,
    sessionId: SessionId,
  ): Promise<void> => {
    if (!validateUuid(eventId)) {
      throw new Error(`Invalid eventId provided: ${eventId}`);
    }
    if (!validateUuid(sessionId)) {
      throw new Error(`Invalid sessionId provided: ${sessionId}`);
    }
    const targetSessionState = createEmptySessionState();
    const loadedState = await applySessionSources(eventId, sessionId, {
      cachedSpreadsheetOnly: true,
      clearSelections: true,
      preferCachedSpreadsheet: true,
      preferPersistedRaceState: true,
      targetSessionState,
    });
    setTimingRaceState(loadedState || targetSessionState);
    setTimingErrorState(undefined);
    setRenderTick((tick) => tick + 1);
  };

  const runAfterTimingLoadingPaint = (operation: () => void): void => {
    if (
      typeof window === "undefined" ||
      typeof window.requestAnimationFrame !== "function"
    ) {
      setTimeout(operation, 0);
      return;
    }

    window.requestAnimationFrame(() => {
      window.setTimeout(operation, 0);
    });
  };

  const selectTimingEventSession = (
    eventId: EventId,
    sessionId: SessionId,
  ): void => {
    if (!validateUuid(eventId)) {
      throw new Error(`Invalid eventId provided: ${eventId}`);
    }
    if (!validateUuid(sessionId)) {
      throw new Error(`Invalid sessionId provided: ${sessionId}`);
    }

    setTimingSessionSelection("session");
    setSelectedTimingEventId(eventId);
    setSelectedTimingSessionId(sessionId);
    persistTimingContextSelection({
      eventId,
      selectionMode: "session",
      sessionId,
    });
    setTimingSelectionLoading(true);
    setTimingRaceState(createEmptySessionState());
    runAfterTimingLoadingPaint(() => {
      loadTimingSession(eventId, sessionId)
        .catch((error: unknown) => {
          setTimingErrorState(error as Error);
        })
        .finally(() => {
          setTimingSelectionLoading(false);
        });
    });
  };

  const selectTimingEvent = (eventId: EventId): void => {
    if (!validateUuid(eventId)) {
      throw new Error(`Invalid eventId provided: ${eventId}`);
    }
    if (!eventCatalogState) {
      return;
    }

    const nextSessions = sortSessionsByScheduledStart(
      getSessionsForEvent(eventCatalogState, eventId),
    );
    const nextSessionId =
      nextSessions.find((session) => session.id === selectedTimingSessionId)
        ?.id || nextSessions[0]?.id;
    if (!nextSessionId) {
      setTimingSessionSelection("session");
      setSelectedTimingEventId(eventId);
      setSelectedTimingSessionId(undefined);
      persistTimingContextSelection({
        eventId,
        selectionMode: "session",
      });
      setTimingRaceState(createEmptySessionState());
      setTimingSelectionLoading(false);
      return;
    }

    selectTimingEventSession(eventId, nextSessionId);
  };

  const selectTimingSession = (sessionId: SessionId): void => {
    setTimingSelectionLoading(true);
    if (sessionId === "active") {
      runAfterTimingLoadingPaint(() => {
        setTimingSessionSelection("active");
        setSelectedTimingEventId(eventCatalogState?.activeEventId);
        setSelectedTimingSessionId(eventCatalogState?.activeSessionId);
        persistTimingContextSelection({
          selectionMode: "active",
        });
        setTimingRaceState(sessionState);
        setTimingErrorState(undefined);
        setTimingSelectionLoading(false);
      });
      return;
    }

    const eventId = selectedTimingEventId || eventCatalogState?.activeEventId;
    if (!eventId) {
      setTimingSelectionLoading(false);
      return;
    }

    selectTimingEventSession(eventId, sessionId);
  };

  const encodeEventSessionValue = (
    eventId: EventId,
    sessionId?: SessionId,
  ): string => {
    return sessionId ? `session:${eventId}:${sessionId}` : `event:${eventId}`;
  };

  const selectAnalyticsEventSession = (value: string): void => {
    if (!eventCatalogState) {
      return;
    }

    const [kind, eventId, sessionId] = value.split(":");
    if (kind !== "session" || !eventId || !sessionId) {
      return;
    }

    const nextEventId = eventId;
    const eventSessions = getSessionsForEvent(eventCatalogState, nextEventId);
    const nextSessionId = eventSessions.find(
      (session) => session.id === sessionId,
    )?.id;

    if (!nextSessionId) {
      return;
    }

    selectTimingEventSession(nextEventId, nextSessionId);
  };

  useEffect(() => {
    if (timingSessionSelection !== "active") {
      return;
    }

    setSelectedTimingEventId(eventCatalogState?.activeEventId);
    setSelectedTimingSessionId(eventCatalogState?.activeSessionId);
    setTimingRaceState(sessionState);
    setTimingErrorState(undefined);
    setTimingSelectionLoading(false);
  }, [
    eventCatalogState?.activeEventId,
    eventCatalogState?.activeSessionId,
    sessionState,
    timingSessionSelection,
  ]);

  useEffect(() => {
    if (
      initialTimingSelectionHydrated.current ||
      timingSessionSelection !== "session" ||
      !selectedTimingEventId ||
      !selectedTimingSessionId
    ) {
      return;
    }

    initialTimingSelectionHydrated.current = true;
    setTimingSelectionLoading(true);
    loadTimingSession(selectedTimingEventId, selectedTimingSessionId)
      .catch((error: unknown) => {
        setTimingErrorState(error as Error);
      })
      .finally(() => {
        setTimingSelectionLoading(false);
      });
  }, [
    loadTimingSession,
    selectedTimingEventId,
    selectedTimingSessionId,
    timingSessionSelection,
  ]);

  const livePollingConfigurationKey = useMemo((): string => {
    const activeEventId: EventId | undefined = eventCatalogState?.activeEventId;
    const activeSessionId: SessionId | undefined =
      eventCatalogState?.activeSessionId;
    if (!activeEventId || !activeSessionId) {
      return "";
    }
    const assignedSourceIds: string[] = getSessionAssignedSourceIds(
      systemConfigState,
      activeEventId,
      activeSessionId,
    );
    return JSON.stringify({
      assignedSourceIds: [...assignedSourceIds].sort(),
      sources: systemConfigState.dataSources
        .filter((source: DataSourceConfig): boolean =>
          assignedSourceIds.includes(source.id),
        )
        .map((source: DataSourceConfig) => ({
          enabled: source.enabled,
          id: source.id,
          live: source.apiConfig?.live,
          name: source.name,
          pollIntervalSeconds: source.apiConfig?.pollIntervalSeconds,
          type: source.type,
        })),
    });
  }, [
    eventCatalogState?.activeEventId,
    eventCatalogState?.activeSessionId,
    systemConfigState.dataSources,
    systemConfigState.eventSourceAssignments,
    systemConfigState.sessionSourceAssignments,
  ]);

  useEffect(() => {
    const activeEventId: EventId | undefined = eventCatalogState?.activeEventId;
    const activeSessionId: SessionId | undefined =
      eventCatalogState?.activeSessionId;
    const assignedSourceIds: string[] = activeEventId && activeSessionId
      ? getSessionAssignedSourceIds(
        systemConfigState,
        activeEventId,
        activeSessionId,
      )
      : [];
    const liveSources: LivePollingSource[] = systemConfigState.dataSources
      .filter(
        (source: DataSourceConfig): boolean =>
          assignedSourceIds.includes(source.id) && isLivePollableSource(source),
      )
      .map((source: DataSourceConfig): LivePollingSource => ({
        id: source.id,
        name: source.name,
        pollIntervalSeconds: source.apiConfig!.pollIntervalSeconds,
      }));
    const context: LivePollingContext | undefined = activeEventId && activeSessionId
      ? {
        eventId: activeEventId,
        getLiveSource: (sourceId: string): LivePollingSource | undefined =>
          liveSources.find(
            (source: LivePollingSource): boolean => source.id === sourceId,
          ),
        loadSource: (source: LivePollingSource): Promise<void> =>
          reloadLivePollingSource.current(source.id, {
            eventId: activeEventId,
            sessionId: activeSessionId,
          }),
        sessionId: activeSessionId,
        sources: liveSources,
      }
      : undefined;
    livePollingScheduler.current!.synchronize(context);
  }, [
    livePollingConfigurationKey,
  ]);

  useEffect((): (() => void) => {
    return (): void => livePollingScheduler.current?.dispose();
  }, []);

  const renderShell = (content: ReactElement): ReactElement => (
    <AdminThemeProvider><div className="app-shell">
      <ResponsiveSectionNavigation items={appSections} onSelect={changeActiveSection} selectedId={activeSection} />
      <main className="section-content">
        {loadWarnings.length > 0 && (
          <div
            className="load-warnings"
            role="alert"
            aria-label="Load warnings"
          >
            <strong>Warnings:</strong>
            <ul>
              {loadWarnings.map((warning, index) => (
                <li key={index}>{warning}</li>
              ))}
            </ul>
            <button type="button" onClick={() => setLoadWarnings([])}>
              Dismiss
            </button>
          </div>
        )}
        <ContextualHelpOverlay section={activeSection}>{content}</ContextualHelpOverlay>
      </main>
      {reloadSummary ? (
        <ReloadSummaryDialog
          onClose={() => setReloadSummary(undefined)}
          summary={reloadSummary}
        />
      ) : null}
    </div></AdminThemeProvider>
  );

  const displayedTimingRaceState = timingRaceState || sessionState;
  const timingRaceStateLookup: RaceStateLookup & {
    categories: EventCategory[];
    participants: EventParticipant[];
    records: EventTimeRecord[];
    teams: EventTeam[];
    timeRecordSources: Session["timeRecordSources"] | undefined;
  } = (() => {
    if (!displayedTimingRaceState || !eventCatalogState) {
      return {
        categories: [],
        countTransponderCrossings: () => 0,
        excludeCrossing: () => undefined,
        getCategoryById: () => undefined,
        getEntrantIdForParticipant: () => undefined,
        getFinishLineNumbers: () => undefined,
        getParticipantById: () => undefined,
        getParticipantLaps: () => undefined,
        getTimeRecordSourceById: () => undefined,
        getTransponderCrossings: () => [],
        participants: [],
        records: [],
        teams: [],
        timeRecordSources: undefined,
        updateCategoryDetails: () => undefined,
        updateEntrantCategory: () => undefined,
        updateParticipantCategory: () => undefined,
      };
    }

    const timingEventId =
      timingSessionSelection === "active"
        ? eventCatalogState.activeEventId
        : selectedTimingEventId || eventCatalogState.activeEventId;
    const participantById = new Map<EventParticipantId, EventParticipant>(
      displayedTimingRaceState.participants.map((participant) => [
        participant.id,
        participant,
      ]),
    );

    getEntrantsForEvent(eventCatalogState, timingEventId).forEach((entrant) => {
      if (entrant.entrantType !== "rider") {
        return;
      }

      const fallbackParticipantId =
        entrant.memberParticipantIds[0] || entrant.id;
      if (!participantById.has(fallbackParticipantId)) {
        participantById.set(
          fallbackParticipantId,
          createParticipantFromEntrant(entrant, fallbackParticipantId),
        );
      }
    });

    const eventCategories = getCategoriesForEvent(
      eventCatalogState,
      timingEventId,
    );
    const categoriesById = new Map<EventCategoryId, EventCategory>(
      eventCategories.map((category) => [category.id, category]),
    );

    return {
      canAssignFlagCategory: (flagId, categoryId) =>
        displayedTimingRaceState.canAssignFlagCategory(flagId, categoryId),
      categories: Array.from(categoriesById.values()),
      countTransponderCrossings: (txNo, untilTime) =>
        displayedTimingRaceState.countTransponderCrossings(txNo, untilTime),
      excludeCrossing: (crossingId, exclude) =>
        displayedTimingRaceState.excludeCrossing(crossingId, exclude),
      getCategoryById: (categoryId) => categoriesById.get(categoryId),
      getCategoryIdForParticipant: (participantId) =>
        displayedTimingRaceState.getCategoryIdForParticipant(participantId),
      getEntrantIdForParticipant: (participantId) =>
        participantById.get(participantId)?.entrantId ||
        displayedTimingRaceState.getEntrantIdForParticipant(participantId),
      getFinishLineNumbers: () =>
        displayedTimingRaceState.getFinishLineNumbers?.(),
      getParticipantById: (participantId) => participantById.get(participantId),
      getParticipantLaps: (participantId) =>
        displayedTimingRaceState.getParticipantLaps(participantId),
      getTimeRecordSourceById: (sourceId) =>
        displayedTimingRaceState.getTimeRecordSourceById?.(sourceId),
      getTransponderCrossings: (txNo, untilTime) =>
        displayedTimingRaceState.getTransponderCrossings(txNo, untilTime),
      participants: Array.from(participantById.values()),
      records: displayedTimingRaceState.records as EventTimeRecord[],
      teams: displayedTimingRaceState.teams || [],
      timeRecordSources: displayedTimingRaceState.timeRecordSources,
      updateCategoryDetails: (categoryId, changes) =>
        displayedTimingRaceState.updateCategoryDetails(categoryId, changes),
      updateEntrantCategory: (entrantId, categoryId) =>
        displayedTimingRaceState.updateEntrantCategory(entrantId, categoryId),
      updateParticipantCategory: (participantId, categoryId) =>
        displayedTimingRaceState.updateParticipantCategory(
          participantId,
          categoryId,
        ),
      updateParticipantIdentifiers:
        displayedTimingRaceState.updateParticipantIdentifiers
          ? (participantId, identifierType, values) =>
            displayedTimingRaceState.updateParticipantIdentifiers?.(
              participantId,
              identifierType,
              values,
            )
          : undefined,
      updateRecord: displayedTimingRaceState.updateRecord
        ? (record) => displayedTimingRaceState.updateRecord?.(record)
        : undefined,
    };
  })();

  if (errorState) {
    return renderShell(
      <PageErrorFallback
        error={errorState}
        onDismiss={() => setErrorState(undefined)}
      />,
    );
  }
  if (!sessionState || !eventCatalogState) {
    return renderShell(
      <LoadingProgress metrics={loadingMetrics} progress={loadingProgress} />,
    );
  }

  const handleExcludeCrossing = (
    crossingId: TimeRecordId,
    exclude: boolean,
  ) => {
    if (!adminService) {
      return;
    }
    const targetRaceState = timingRaceState || sessionState;
    adminService
      .excludeCrossingForSession(targetRaceState, crossingId, exclude)
      .then(() => setRenderTick((tick) => tick + 1))
      .catch((error: unknown) => setTimingErrorState(error as Error));
  };

  const handleMarkFlagDeleted = (flagId: TimeRecordId, deleted: boolean) => {
    if (!adminService) {
      return;
    }
    const targetRaceState = timingRaceState || sessionState;
    adminService
      .markFlagDeletedForSession(targetRaceState, flagId, deleted)
      .then(() => setRenderTick((tick) => tick + 1))
      .catch((error: unknown) => setTimingErrorState(error as Error));
  };

  const handleRemoveFlagCategory = (
    flagId: TimeRecordId,
    categoryId: EventCategoryId,
  ) => {
    if (!adminService) {
      return;
    }
    const targetRaceState = timingRaceState || sessionState;
    adminService
      .removeFlagCategoryForSession(targetRaceState, flagId, categoryId)
      .then(() => setRenderTick((tick) => tick + 1))
      .catch((error: unknown) => setTimingErrorState(error as Error));
  };

  const handleAssignFlagCategory = (
    flagId: TimeRecordId,
    categoryId: EventCategoryId,
  ) => {
    if (!adminService) {
      return;
    }
    const targetRaceState = timingRaceState || sessionState;
    adminService
      .assignFlagCategoryForSession(targetRaceState, flagId, categoryId)
      .then(() => setRenderTick((tick) => tick + 1))
      .catch((error: unknown) => setTimingErrorState(error as Error));
  };

  const handleAddTimingRecord = (record: EventTimeRecord): Promise<void> => {
    if (!adminService || !record.sessionId) {
      return Promise.reject(
        new Error(
          "A timing record must belong to a loaded session before it can be saved.",
        ),
      );
    }
    const targetRaceState = timingRaceState || sessionState;
    return adminService
      .addRecordForSession(targetRaceState, record.sessionId, record)
      .then(() => {
        setRenderTick((tick) => tick + 1);
      })
      .catch((error: unknown) => {
        setTimingErrorState(error as Error);
        throw error;
      });
  };

  const handleEditTimingRecord = (record: EventTimeRecord): Promise<void> => {
    if (!adminService || !record.sessionId) {
      return Promise.reject(
        new Error(
          "A timing record must belong to a loaded session before it can be saved.",
        ),
      );
    }
    const targetRaceState = timingRaceState || sessionState;
    return adminService
      .updateRecordForSession(targetRaceState, record.sessionId, record)
      .then(() => {
        setRenderTick((tick) => tick + 1);
      })
      .catch((error: unknown) => {
        setTimingErrorState(error as Error);
        throw error;
      });
  };

  const handleUpdateSourceOffset = (
    sourceId: string,
    previousTime: Date,
    nextTime: Date,
  ): void => {
    if (!adminService) {
      return;
    }

    const targetRaceState = timingRaceState || sessionState;
    const offsetMilliseconds = nextTime.getTime() - previousTime.getTime();
    if (offsetMilliseconds === 0) {
      return;
    }

    const recordsToUpdate = targetRaceState.records
      .filter(
        (record): record is EventTimeRecord =>
          record.source.toString() === sourceId && record.time !== undefined,
      )
      .map((record) => ({
        ...record,
        time: new Date(record.time!.getTime() + offsetMilliseconds),
      }));

    Promise.all(
      recordsToUpdate.map((record) => {
        const sessionId = record.sessionId || timingSessionId;
        return sessionId
          ? adminService.updateRecordForSession(
            targetRaceState,
            sessionId,
            record,
          )
          : Promise.resolve();
      }),
    )
      .then(() => setRenderTick((tick) => tick + 1))
      .catch((error: unknown) => setTimingErrorState(error as Error));
  };

  const handleChangeCategory = (
    participantId: EventParticipantId,
    categoryId: EventCategoryId,
  ) => {
    if (!adminService) {
      return;
    }

    const targetRaceState = timingRaceState || sessionState;
    const entrantId = targetRaceState.getEntrantIdForParticipant(participantId);
    if (!entrantId) {
      return;
    }

    adminService
      .updateEntrantCategoryForSession(targetRaceState, entrantId, categoryId)
      .catch((error: unknown) => {
        setTimingErrorState(error as Error);
      });

    const updatedSelections = updateCategorySelectionsForChangedParticipant({
      categoryId,
      participantId,
      recordSelectedCategories,
      recordSelectedParticipants,
      selectedCategories,
    });
    setCategorySelected(updatedSelections.selectedCategories);
    setRecordSelectedCategories(updatedSelections.recordSelectedCategories);
    setRecordSelectedParticipants(updatedSelections.recordSelectedParticipants);

    setRenderTick((tick) => tick + 1);
  };

  const handleParticipantSelected = (
    participantIds: Set<EventParticipantId>,
  ) => {
    const targetRaceState = timingRaceState || sessionState;
    const participantCategories = new Set(
      Array.from(participantIds).flatMap((participantId) => {
        const categoryId = getEffectiveParticipantCategoryId(
          targetRaceState,
          targetRaceState.getParticipantById(participantId),
        );
        return categoryId ? [categoryId] : [];
      }),
    );

    setRecordSelectedParticipants(participantIds);
    setCategorySelected(participantCategories);
    setRecordSelectedCategories(participantCategories);
  };

  const handleCategoryListSelected = (categoryIds: Set<EventCategoryId>) => {
    setCategorySelected(categoryIds);
    setRecordSelectedParticipants(new Set());
    setRecordSelectedCategories(new Set());
  };

  const hilightCategories = new Set<EventCategoryId>();
  if (recordSelectedCategories && recordSelectedCategories.size > 0) {
    recordSelectedCategories.forEach((categoryId: EventCategoryId) => {
      hilightCategories.add(categoryId);
    });
  }
  if (selectedCategories && selectedCategories.size > 0) {
    selectedCategories.forEach((categoryId: EventCategoryId) => {
      hilightCategories.add(categoryId);
    });
  }

  const timingEventId =
    timingSessionSelection === "active"
      ? eventCatalogState.activeEventId
      : selectedTimingEventId || eventCatalogState.activeEventId;
  const timingEvent =
    eventCatalogState.events.find((event) => event.id === timingEventId) ??
    eventCatalogState.events.find(
      (event) => event.id === eventCatalogState.activeEventId,
    ) ??
    eventCatalogState.events[0];
  const timingSessions = sortSessionsByScheduledStart(
    getSessionsForEvent(eventCatalogState, timingEvent?.id),
  );
  const activeSession = eventCatalogState.sessions.find(
    (session) => session.id === eventCatalogState.activeSessionId,
  );
  const timingSessionValue =
    timingSessionSelection === "active"
      ? activeSession?.id || timingSessions[0]?.id || ""
      : selectedTimingSessionId || timingSessions[0]?.id || "";
  const timingSessionId = timingSessionValue || undefined;
  const timingSessionValidCategoryIds = getSessionAssignedCategoryIds(
    eventCatalogState,
    timingEvent?.id,
    timingSessionId,
  ) as Set<EventCategoryId> | undefined;
  const timingTimeDisplayZoneMode =
    (timingEvent?.id
      ? systemConfigState.eventOptions[timingEvent.id]?.timeDisplayZoneMode
      : undefined) || "event";
  const updateTimingTimeDisplayZoneMode = (
    mode: EventTimeDisplayZoneMode,
  ): void => {
    if (!timingEvent?.id || !systemConfigService) {
      return;
    }

    systemConfigService
      .updateEventOptions(timingEvent.id, { timeDisplayZoneMode: mode })
      .then(updateSystemConfigState)
      .catch((error: unknown) => setTimingErrorState(error as Error));
  };

  const timingPage = (
    <PageErrorBoundary
      fallbackTitle="Timing"
      onError={(error) => logDisplayedError("Timing render", error)}
      resetKey={`${activeSection}:${timingEvent?.id || ""}:${timingSessionValue}`}
    >
      {timingErrorState ? (
        <PageErrorFallback
          error={timingErrorState}
          onDismiss={() => setTimingErrorState(undefined)}
          title="Timing"
        />
      ) : (
        <TimingContext
          activeSession={activeSession}
          manualTiming={eventCatalogService && timingEvent && timingSessionValue && <ConnectedManualTimingPanel
            catalog={eventCatalogState}
            checkpoints={timingEvent.trackMap?.timingLines?.length ? timingEvent.trackMap.timingLines
              : (getFinishLineNumbersForSession(systemConfigState, timingEvent.id, timingSessionValue) || []).map((lineNumber: number) => ({ lineNumber, progress: 1 }))}
            eventId={timingEvent.id}
            connection={manualTimingConnection}
            sessionId={timingSessionValue}
          />}
          categoryListSelected={handleCategoryListSelected}
          eventTimeZone={timingEvent?.timeZone || getSystemTimeZone()}
          events={eventCatalogState.events}
          onAddRecord={handleAddTimingRecord}
          onEditRecord={handleEditTimingRecord}
          onAssignFlagCategory={handleAssignFlagCategory}
          onChangeCategory={handleChangeCategory}
          onExclude={handleExcludeCrossing}
          onMarkFlagDeleted={handleMarkFlagDeleted}
          onRemoveFlagCategory={handleRemoveFlagCategory}
          onSelectEvent={selectTimingEvent}
          onSelectSession={selectTimingSession}
          onTimeDisplayZoneModeChange={updateTimingTimeDisplayZoneMode}
          onUpdateSourceOffset={handleUpdateSourceOffset}
          participantSelected={handleParticipantSelected}
          raceState={timingRaceStateLookup}
          selectedCategories={hilightCategories}
          selectedParticipants={recordSelectedParticipants}
          sessions={timingSessions}
          fastestTimeIndicatorColors={
            systemConfigState.fastestTimeIndicatorColors
          }
          timeDisplayZoneMode={timingTimeDisplayZoneMode}
          timingEvent={timingEvent}
          scheduledLivePolls={scheduledLivePolls}
          timingSelectionLoading={timingSelectionLoading}
          timingSessionValidCategoryIds={timingSessionValidCategoryIds}
          timingSessionValue={timingSessionValue}
        />
      )}
    </PageErrorBoundary>
  );

  const activeEvent =
    eventCatalogState.events.find(
      (event) => event.id === eventCatalogState.activeEventId,
    ) ??
    eventCatalogState.events.find((event) => event.id === selectedEventId) ??
    eventCatalogState.events[0];
  const activeEventSessions = getSessionsForEvent(
    eventCatalogState,
    activeEvent?.id,
  );
  const selectedCategoryEventId =
    selectedCategoriesEventId ||
    eventCatalogState.activeEventId ||
    eventCatalogState.events[0]?.id;
  const selectedCategoryEventCategories = getCategoriesForEvent(
    eventCatalogState,
    selectedCategoryEventId,
  );
  const resolvedSelectedCategoryId =
    selectedCategoryEventCategories
      .find((category) => category.id.toString() === selectedCategoryId)
      ?.id.toString() ?? selectedCategoryEventCategories[0]?.id.toString();
  const selectedCategoryEntrants = getEntrantsForCategory(
    eventCatalogState,
    selectedCategoryEventId,
    resolvedSelectedCategoryId,
  );
  const selectedEntrantsResolvedEventId =
    selectedEntrantsEventId ||
    eventCatalogState.activeEventId ||
    eventCatalogState.events[0]?.id;
  const selectedEntrantsResolvedSessionId = selectedEntrantsResolvedEventId
    ? eventCatalogState.activeEventId === selectedEntrantsResolvedEventId
      ? eventCatalogState.activeSessionId ||
        getSessionsForEvent(
          eventCatalogState,
          selectedEntrantsResolvedEventId,
        )[0]?.id
      : getSessionsForEvent(
        eventCatalogState,
        selectedEntrantsResolvedEventId,
      )[0]?.id
    : undefined;
  const selectedEntrantsImportedRaceState =
    eventCatalogService &&
    selectedEntrantsResolvedEventId &&
    selectedEntrantsResolvedSessionId
      ? eventCatalogService.getImportedRaceState(
        selectedEntrantsResolvedEventId,
        selectedEntrantsResolvedSessionId,
      )
      : undefined;
  const displayedEntrantsRaceState =
    selectedEntrantsResolvedEventId === eventCatalogState.activeEventId &&
    selectedEntrantsResolvedSessionId === eventCatalogState.activeSessionId
      ? sessionState
      : selectedEntrantsImportedRaceState;
  const selectedResultsEventId =
    timingEvent?.id ||
    eventCatalogState.activeEventId ||
    eventCatalogState.events[0]?.id;
  const selectedResultsSessionId =
    timingSessionId ||
    eventCatalogState.activeSessionId ||
    getSessionsForEvent(eventCatalogState, selectedResultsEventId)[0]?.id;
  const selectedResultsSession = eventCatalogState.sessions.find(
    (session) =>
      session.id === selectedResultsSessionId &&
      session.eventId === selectedResultsEventId,
  );
  const displayedAnalyticsRaceState = timingRaceStateLookup;
  const selectedEventSessionValue = selectedResultsEventId
    ? encodeEventSessionValue(selectedResultsEventId, selectedResultsSessionId)
    : "";
  const eventSessionOptions = eventCatalogState.events.flatMap(
    (event): EventSessionOption[] => {
      const eventOption = {
        eventId: event.id,
        eventName: event.name,
        value: encodeEventSessionValue(event.id),
      };
      const sessionOptions = getSessionsForEvent(
        eventCatalogState,
        event.id,
      ).map((session) => ({
        eventId: event.id,
        eventName: event.name,
        sessionId: session.id,
        sessionName: session.name,
        value: encodeEventSessionValue(event.id, session.id),
      }));
      return [eventOption, ...sessionOptions];
    },
  );
  const sessionScopedCategories = (() => {
    return getCategoriesForEvent(eventCatalogState, selectedResultsEventId).map(
      (category) => ({ id: category.id.toString(), name: category.name }),
    );
  })();

  const sectionContent = (): ReactElement => {
    if (activeSection === "Timing") {
      return timingPage;
    }

    if (activeSection === "System") {
      return (
        <SystemContext
          config={systemConfigState}
          displayedErrorLog={displayedErrorLogText}
          rfidDecoderOutput={rfidDecoderOutput}
          rfidDecoderListeners={rfidDecoderListeners}
          onDisplayError={logDisplayedError}
          onCreateSource={(type) => {
            if (!systemConfigService) {
              return;
            }
            systemConfigService
              .createSource(type)
              .then((config: SystemConfiguration): Promise<void> => {
                updateSystemConfigState(config);
                return type === "timing-rfid-decoder"
                  ? syncRfidDecoderSources(config)
                  : Promise.resolve();
              })
              .catch((error: unknown) => setErrorState(error as Error));
          }}
          onCreateApicalSourceFrom={(sourceId, apicalEventId) => {
            if (!systemConfigService) {
              return;
            }
            systemConfigService
              .cloneApicalSourceForEvent(sourceId, apicalEventId)
              .then((config: SystemConfiguration): void =>
                updateSystemConfigState(config),
              )
              .catch((error: unknown) => setErrorState(error as Error));
          }}
          onDeleteSource={(sourceId) => {
            if (!systemConfigService) {
              return;
            }
            const deletedSource = systemConfigState.dataSources.find(
              (source) => source.id === sourceId,
            );
            systemConfigService
              .deleteSource(sourceId)
              .then((config: SystemConfiguration): Promise<void> => {
                updateSystemConfigState(config);
                return deletedSource?.type === "timing-rfid-decoder"
                  ? syncRfidDecoderSources(config)
                  : Promise.resolve();
              })
              .catch((error: unknown) => setErrorState(error as Error));
          }}
          onFetchApicalDataNow={(sourceId) => {
            if (!eventCatalogService || !systemConfigService) {
              return;
            }
            const source = systemConfigState.dataSources.find(
              (item) => item.id === sourceId,
            );
            if (!source) {
              return;
            }
            const requestedAt: string = new Date().toISOString();

            if (source.type === "api-apical-recent-laps") {
              if (!source.apiConfig) {
                throw new Error(
                  "Configure an Apical event id before loading it.",
                );
              }
              const resumedSource: DataSourceConfig = {
                ...source,
                apiConfig: {
                  ...source.apiConfig,
                  live: true,
                  pollingResumedAt: requestedAt,
                  pollingStopReason: undefined,
                  pollingStoppedAt: undefined,
                },
              };
              return ensureApicalRecentLapsTarget(
                eventCatalogService,
                systemConfigService,
                systemConfigState,
                resumedSource,
              ).then(async (target: ApicalRecentLapsTarget): Promise<void> => {
                if (target.sessionCreated) {
                  updateEventCatalogState(
                    target.catalog,
                    target.eventId,
                    target.session.id,
                  );
                }
                const config: SystemConfiguration =
                  await systemConfigService.updateSource(
                    source.id,
                    resumedSource,
                  );
                updateSystemConfigState(config);
                return pollApicalRecentLapsSource(
                  resumedSource,
                  target.eventId,
                  target.session.id,
                );
              });
            }

            const apicalEventId =
              source.apiConfig?.selectedEventIds[0] ||
              source.apiConfig?.apicalEventId;
            const importEventId = apicalEventId
              ? createApicalCatalogEventId(apicalEventId)
              : undefined;
            return fetchApicalRaceStateNow(source, {
              localStorageDirectoryPath:
                systemConfigState.localStorageDirectoryPath,
              timeZone: getEventTimeZone(importEventId),
            })
              .then(async (importData: PulledApicalRaceState) => {
                const catalog =
                  await eventCatalogService.importApicalRaceState(importData);
                const catalogWithLoadTime =
                  (await markDataSourcesLoaded(
                    importData.eventId,
                    [sourceId],
                    requestedAt,
                  )) || catalog;
                updateEventCatalogState(
                  catalogWithLoadTime,
                  importData.eventId,
                  importData.sessionId,
                );
                return systemConfigService.persistApicalDataFetch(
                  sourceId,
                  importData.eventId,
                  importData.sessionId,
                  importData.retrievedAt,
                  importData.apicalDataFilePath,
                  importData.eventName,
                );
              })
              .then(updateSystemConfigState);
          }}
          onReprocessApicalData={(sourceId) => {
            if (!eventCatalogService || !systemConfigService) {
              return;
            }
            const source = systemConfigState.dataSources.find(
              (item) => item.id === sourceId,
            );
            if (!source || !source.apicalDataFilePath) {
              return;
            }

            return reloadSessionsLinkedToSource(sourceId).then((summary) => {
              setReloadSummary(summary);
            });
          }}
          onLoadApicalEvents={(sourceId) => {
            if (!systemConfigService) {
              return;
            }
            const source = systemConfigState.dataSources.find(
              (item) => item.id === sourceId,
            );
            if (!source) {
              return;
            }
            return fetchApicalEvents(source)
              .then((events) =>
                systemConfigService.persistListedApicalEvents(sourceId, events),
              )
              .then(updateSystemConfigState);
          }}
          onLoadMrScatsEvent={(sourceId, onProgress) => {
            if (!eventCatalogService || !systemConfigService) {
              return;
            }

            const source = systemConfigState.dataSources.find(
              (item) => item.id === sourceId,
            );
            const locationPath = source?.mrScatsConfig?.dataLocationPath;
            if (
              !source ||
              source.type !== "file-mr-scats-data" ||
              !locationPath
            ) {
              throw new Error(
                "MR-SCATS data files location must be selected before loading the event.",
              );
            }
            const requestedAt: string = new Date().toISOString();

            const postParseStepCount = 5;
            let latestProgress: MrScatsCatalogLoadProgress | undefined;
            const publishProgress = async (
              progress: MrScatsCatalogLoadProgress,
            ): Promise<void> => {
              latestProgress = progress;
              await onProgress?.(progress);
            };
            const completeImportStep = async (
              currentTask: string,
              index: number,
            ): Promise<void> => {
              if (!latestProgress) {
                return;
              }
              latestProgress = {
                ...latestProgress,
                callerName: `${currentTask}:${index}`,
                completed: Math.min(
                  latestProgress.total,
                  latestProgress.completed + 1,
                ),
                currentFile: undefined,
                currentTask,
              };
              await onProgress?.(latestProgress);
            };

            return loadMrScatsCatalogFromLocation(locationPath, {
              extraSteps: postParseStepCount,
              ignoreLineOneNo1CrossingsWhenDbfPresent:
                source.mrScatsConfig?.ignoreLineOneNo1CrossingsWhenDbfPresent,
              onProgress: publishProgress,
            })
              .then(async (importData) => {
                const validationMessages = importData.validationMessages || [];
                if (validationMessages.length > 0) {
                  logDisplayedError(
                    "MR-SCATS import validation",
                    new Error(validationMessages.join("\n")),
                  );
                }
                await completeImportStep("Summarising MR-SCATS import", 1);
                const importSummary = summarizeMrScatsImport(
                  importData,
                  completeImportStep,
                );
                await completeImportStep("Writing MR-SCATS event catalog", 2);
                const catalog = await eventCatalogService.importMrScatsCatalog(
                  importData,
                  completeImportStep,
                );
                const catalogWithLoadTime =
                  (await markDataSourcesLoaded(
                    importData.eventId,
                    [sourceId],
                    requestedAt,
                  )) || catalog;
                await completeImportStep("Updating event display", 3);
                updateEventCatalogState(
                  catalogWithLoadTime,
                  importData.eventId,
                  importData.sessions[0]?.id,
                );
                await completeImportStep("Assigning MR-SCATS source", 4);
                let config = await systemConfigService.assignSourcesToEvent(
                  importData.eventId,
                  [sourceId],
                );
                for (const session of importData.sessions) {
                  config = await systemConfigService.assignSourcesToSession(
                    session.id,
                    {
                      mode: "specific",
                      sourceIds: [sourceId],
                    },
                  );
                }
                await completeImportStep("Showing MR-SCATS import summary", 5);
                updateSystemConfigState(config);
                setReloadSummary(importSummary);
              })
              .catch((error: unknown) => {
                setErrorState(error as Error);
                throw error;
              });
          }}
          onLoadDorianCtcSrtFile={(sourceId, onProgress) => {
            if (!eventCatalogService || !systemConfigService) {
              return;
            }
            const requestedAt: string = new Date().toISOString();

            const source = systemConfigState.dataSources.find(
              (item) => item.id === sourceId,
            );
            const filePath = source?.fileConfig?.filePath;
            if (!source || source.type !== "file-dorian-ctc-srt" || !filePath) {
              throw new Error(
                "A Dorian CTC SRT or ERF file must be selected before importing.",
              );
            }

            const eventId = selectedEventId;
            const sessionId = selectedSessionId;
            const event = eventCatalogState.events.find(
              (item) => item.id === eventId,
            );
            const session = eventCatalogState.sessions.find(
              (item) => item.id === sessionId && item.eventId === eventId,
            );
            if (!eventId || !sessionId || !event || !session) {
              throw new Error(
                "Select an event and session before importing a Dorian CTC SRT or ERF file.",
              );
            }

            const isActiveSession =
              eventId === eventCatalogState.activeEventId &&
              sessionId === eventCatalogState.activeSessionId;
            const importMode = source.fileConfig?.importMode || "import";
            const existingRaceState = isActiveSession
              ? raceStateSnapshot(sessionState)
              : eventCatalogService.getImportedRaceState(eventId, sessionId) ||
                {};
            const targetSessionState = sessionFromPartialRaceState(
              importMode === "import" ? {} : existingRaceState,
            );
            const knownTransmitterNumbers = [
              ...getEntrantsForEvent(eventCatalogState, eventId).flatMap(
                (entrant) =>
                  entrant.isPlaceholder === true ||
                  entrant.name
                    .trim()
                    .toLowerCase()
                    .startsWith("unknown participant")
                    ? []
                    : (entrant.identifiers || [])
                      .filter((identifier) => "txNo" in identifier)
                      .map(
                        (identifier) =>
                          (identifier as ParticipantTransponder).txNo,
                      ),
              ),
              ...(existingRaceState.participants || []).flatMap(
                (participant) =>
                  participant.isPlaceholder === true ||
                  (!participant.firstname.trim() && !participant.surname.trim())
                    ? []
                    : participant.identifiers
                      .filter((identifier) => "txNo" in identifier)
                      .map(
                        (identifier) =>
                          (identifier as ParticipantTransponder).txNo,
                      ),
              ),
            ];

            const trackConfigFilePath = source.fileConfig?.trackConfigFilePath;
            const trackConfigPromise = trackConfigFilePath
              ? window.api
                .requestBuffer(trackConfigFilePath)
                .then((trackConfigBuffer) =>
                  parseCtcTrackConfig(trackConfigBuffer, trackConfigFilePath),
                )
              : Promise.resolve(source.fileConfig?.ctcTrackConfig);

            return Promise.all([
              window.api.requestBuffer(filePath),
              trackConfigPromise,
            ])
              .then(async ([buffer, trackConfig]) => {
                if (trackConfigFilePath && trackConfig) {
                  const updatedConfig = await systemConfigService.updateSource(
                    sourceId,
                    {
                      fileConfig: {
                        ...source.fileConfig,
                        ctcTrackConfig: trackConfig,
                      },
                    },
                  );
                  updateSystemConfigState(updatedConfig);
                }

                return loadDorianCtcSrtCatalogForSession(filePath, buffer, {
                  eventDate: event.date,
                  eventId,
                  importPlaceholderEntrantsForUnknownTransmitters:
                    source.fileConfig
                      ?.importPlaceholderEntrantsForUnknownTransmitters ===
                    true,
                  knownTransmitterNumbers,
                  onProgress,
                  sessionId,
                  timeZone: event.timeZone,
                  trackConfig,
                });
              })
              .then(async (importedRaceState) => {
                const scaffoldCatalog =
                  await eventCatalogService.syncEventScaffold(
                    eventId,
                    importedRaceState.categories || [],
                    importedRaceState.participants || [],
                    [],
                    importedRaceState.teams || [],
                    sessionId,
                  );
                await applyPulledRaceStateToSession(
                  targetSessionState,
                  importedRaceState,
                  {
                    catalog: scaffoldCatalog,
                    eventId,
                    finishLineNumbers: getFinishLineNumbersForSession(
                      systemConfigState,
                      eventId,
                      sessionId,
                    ),
                    sessionId,
                  },
                );
                const catalog =
                  importMode === "import"
                    ? await eventCatalogService.replaceImportedRaceState(
                      eventId,
                      sessionId,
                      raceStateSnapshot(targetSessionState),
                    )
                    : await eventCatalogService.updateImportedRaceState(
                      eventId,
                      sessionId,
                      raceStateSnapshot(targetSessionState),
                    );
                const catalogWithLoadTime =
                  (await markDataSourcesLoaded(
                    eventId,
                    [sourceId],
                    requestedAt,
                  )) || catalog;
                updateEventCatalogState(
                  catalogWithLoadTime,
                  eventId,
                  sessionId,
                );
                if (isActiveSession) {
                  setSessionState(targetSessionState);
                  setRenderTick((tick) => tick + 1);
                }
                setTimingSessionSelection(
                  isActiveSession ? "active" : "session",
                );
                setSelectedTimingEventId(eventId);
                setSelectedTimingSessionId(sessionId);
                setTimingRaceState(targetSessionState);
                await systemConfigService.assignSourcesToEvent(eventId, [
                  sourceId,
                ]);
                await systemConfigService.assignSourcesToSession(sessionId, {
                  mode: "specific",
                  sourceIds: [sourceId],
                });
                const selectedConfig =
                  await systemConfigService.updateTimingContextSelection(
                    isActiveSession
                      ? { selectionMode: "active" }
                      : {
                        eventId,
                        selectionMode: "session",
                        sessionId,
                      },
                  );
                updateSystemConfigState(selectedConfig);
              })
              .catch((error: unknown) => {
                setErrorState(error as Error);
                throw error;
              });
          }}
          onOpenLocalFile={(filePath) => window.api.openLocalFile(filePath)}
          onOpenExternalUrl={(url) => window.api.openExternalUrl(url)}
          onSaveLocalStorageDirectoryPath={(directoryPath) => {
            if (!systemConfigService) {
              return;
            }
            systemConfigService
              .updateLocalStorageDirectoryPath(directoryPath)
              .then(updateSystemConfigState)
              .catch((error: unknown) => setErrorState(error as Error));
          }}
          onSaveFastestTimeIndicatorColors={(changes) => {
            if (!systemConfigService) {
              return;
            }
            systemConfigService
              .updateFastestTimeIndicatorColors(changes)
              .then(updateSystemConfigState)
              .catch((error: unknown) => setErrorState(error as Error));
          }}
          onSaveSource={(sourceId, changes) => {
            if (!systemConfigService) {
              return;
            }
            const saveSource = async (): Promise<void> => {
              const source = systemConfigState.dataSources.find(
                (item) => item.id === sourceId,
              );
              const trackConfigFilePath = normalizeOptionalSystemFilePath(
                changes.fileConfig?.trackConfigFilePath,
              );
              const nextChanges =
                source?.type === "file-dorian-ctc-srt" && trackConfigFilePath
                  ? {
                    ...changes,
                    fileConfig: {
                      ...source.fileConfig,
                      ...changes.fileConfig,
                      ctcTrackConfig: parseCtcTrackConfig(
                        await window.api.requestBuffer(trackConfigFilePath),
                        trackConfigFilePath,
                      ),
                      trackConfigFilePath,
                    },
                  }
                  : changes;

              const config = await systemConfigService.updateSource(
                sourceId,
                nextChanges,
              );
              updateSystemConfigState(config);
              if (source?.type === "timing-rfid-decoder") {
                await syncRfidDecoderSources(config);
              }
            };

            saveSource().catch((error: unknown) =>
              setErrorState(error as Error),
            );
          }}
          onStartRfidDecoderListener={(sourceId) => {
            controlRfidDecoderListener(sourceId, "start").catch(
              (error: unknown) => setErrorState(error as Error),
            );
          }}
          onStopRfidDecoderListener={(sourceId) => {
            controlRfidDecoderListener(sourceId, "stop").catch(
              (error: unknown) => setErrorState(error as Error),
            );
          }}
          onSaveListenerServer={(changes) => {
            if (!systemConfigService) {
              return;
            }
            fetch("/api/v1/system/listener", {
              body: JSON.stringify({ changes }),
              credentials: "include",
              headers: { "content-type": "application/json" },
              method: "PUT",
            })
              .then(
                (
                  response: Response,
                ): Promise<{ listenerServer: ListenerServerConfig }> => {
                  if (!response.ok) {
                    return response
                      .json()
                      .then((problem: { error?: string }) => {
                        throw new Error(
                          problem.error ||
                            `RaceSweet API returned HTTP ${response.status}.`,
                        );
                      });
                  }
                  return response.json() as Promise<{
                    listenerServer: ListenerServerConfig;
                  }>;
                },
              )
              .then(
                (result: { listenerServer: ListenerServerConfig }): void => {
                  updateSystemConfigState(
                    systemConfigService.applyRemoteConfiguration({
                      ...systemConfigService.state,
                      listenerServer: result.listenerServer,
                    }),
                  );
                },
              )
              .catch((error: unknown) => setErrorState(error));
          }}
          onSaveRemoteServer={(changes) => {
            if (!systemConfigService) {
              return;
            }
            systemConfigService
              .updateRemoteServer(changes)
              .then(updateSystemConfigState)
              .catch((error: unknown) => setErrorState(error as Error));
          }}
          onLoadDurtFileMakerDatabase={(sourceId, onProgress) => {
            if (!eventCatalogService || !systemConfigService) {
              return;
            }
            const requestedAt: string = new Date().toISOString();
            const source = systemConfigState.dataSources.find(
              (item) => item.id === sourceId,
            );
            const databaseFilePath =
              source?.durtFileMakerConfig?.databaseFilePath;
            const extractorPath =
              source?.durtFileMakerConfig?.extractorPath ||
              getBundledDurtFileMakerExtractorPath();
            const eventId = selectedEventId;
            const sessionId = selectedSessionId;
            if (
              !source ||
              source.type !== "file-durt-filemaker" ||
              !databaseFilePath ||
              !eventId ||
              !sessionId
            ) {
              throw new Error(
                "Select an event and session, then select a DURT FileMaker database.",
              );
            }
            const importMode =
              source.durtFileMakerConfig?.importMode || "import";
            const isActiveSession =
              eventId === eventCatalogState.activeEventId &&
              sessionId === eventCatalogState.activeSessionId;
            const existingRaceState = isActiveSession
              ? raceStateSnapshot(sessionState)
              : eventCatalogService.getImportedRaceState(eventId, sessionId) ||
                {};
            const targetSessionState = sessionFromPartialRaceState(
              importMode === "import" ? {} : existingRaceState,
            );
            let latestProgress: DurtFileMakerLoadProgress = {
              completed: 0,
              total: 1,
            };
            const completeImportStep = (currentTask: string): Promise<void> => {
              latestProgress = {
                ...latestProgress,
                completed: Math.min(
                  latestProgress.completed + 1,
                  latestProgress.total,
                ),
                currentFile: undefined,
                currentTask,
              };
              return onProgress
                ? Promise.resolve(onProgress(latestProgress))
                : Promise.resolve();
            };

            return loadDurtFileMakerRaceState({
              additionalProgressSteps: 5,
              eventId,
              executablePath: extractorPath,
              onProgress: (progress) => {
                latestProgress = progress;
                return onProgress?.(progress);
              },
              sessionId,
              sourceFilePath: databaseFilePath,
              timeZone: getEventTimeZone(eventId),
            })
              .then(async (raceState) => {
                await completeImportStep(
                  "Synchronising DURT entrants and categories",
                );
                const scaffoldCatalog =
                  await eventCatalogService.syncEventScaffold(
                    eventId,
                    raceState.categories || [],
                    raceState.participants || [],
                    raceState.entries || [],
                    raceState.teams || [],
                    sessionId,
                  );
                await completeImportStep(
                  "Applying DURT crossings to the timing session",
                );
                await applyPulledRaceStateToSession(
                  targetSessionState,
                  raceState,
                  {
                    catalog: scaffoldCatalog,
                    eventId,
                    finishLineNumbers: getFinishLineNumbersForSession(
                      systemConfigState,
                      eventId,
                      sessionId,
                    ),
                    sessionId,
                  },
                );
                const importedSessionRaceState =
                  raceStateSnapshot(targetSessionState);
                const importSummary = summarizeSessionSourceReload(
                  existingRaceState,
                  importedSessionRaceState,
                  "all",
                );
                await completeImportStep("Writing DURT timing records");
                const catalog =
                  importMode === "update"
                    ? await eventCatalogService.updateImportedRaceState(
                      eventId,
                      sessionId,
                      importedSessionRaceState,
                    )
                    : await eventCatalogService.replaceImportedRaceState(
                      eventId,
                      sessionId,
                      importedSessionRaceState,
                    );
                const catalogWithLoadTime =
                  (await markDataSourcesLoaded(
                    eventId,
                    [sourceId],
                    requestedAt,
                  )) || catalog;
                updateEventCatalogState(
                  catalogWithLoadTime,
                  eventId,
                  sessionId,
                );
                if (isActiveSession) {
                  setSessionState(targetSessionState);
                  setRenderTick((tick) => tick + 1);
                }
                setTimingSessionSelection(
                  isActiveSession ? "active" : "session",
                );
                setSelectedTimingEventId(eventId);
                setSelectedTimingSessionId(sessionId);
                setTimingRaceState(targetSessionState);
                await completeImportStep("Refreshing imported DURT data");
                await systemConfigService.assignSourcesToEvent(eventId, [
                  sourceId,
                ]);
                await systemConfigService.assignSourcesToSession(sessionId, {
                  mode: "specific",
                  sourceIds: [sourceId],
                });
                const config =
                  await systemConfigService.updateTimingContextSelection(
                    isActiveSession
                      ? { selectionMode: "active" }
                      : {
                        eventId,
                        selectionMode: "session",
                        sessionId,
                      },
                  );
                updateSystemConfigState(config);
                await completeImportStep("Assigning DURT source to session");
                await completeImportStep("Showing DURT import summary");
                setReloadSummary(importSummary);
              })
              .catch((error: unknown) => {
                setErrorState(error as Error);
                throw error;
              });
          }}
          onPreviewMrScatsDataFile={(sourceId, file) => {
            const source = systemConfigState.dataSources.find(
              (item) => item.id === sourceId,
            );
            const locationPath = source?.mrScatsConfig?.dataLocationPath;
            if (!locationPath) {
              throw new Error(
                "MR-SCATS data files location must be selected before previewing files.",
              );
            }

            return previewMrScatsDataFile(
              locationPath,
              file.relativePath,
              file.kind,
            );
          }}
          onPreviewDorianCtcSrtFile={(sourceId) => {
            const source = systemConfigState.dataSources.find(
              (item) => item.id === sourceId,
            );
            const filePath = source?.fileConfig?.filePath;
            if (!filePath) {
              throw new Error(
                "A Dorian CTC SRT or ERF file must be selected before previewing.",
              );
            }

            return window.api
              .requestBuffer(filePath)
              .then((buffer) => previewCtcRawCrossingBuffer(filePath, buffer));
          }}
          onSelectLocalFile={() => {
            return window.api.selectLocalFile({
              filters: [{ extensions: ["csv"], name: "CSV files" }],
              title: "Select RFID Timing CSV file",
            });
          }}
          onSelectDorianCtcSrtFile={() => {
            return window.api.selectLocalFile({
              filters: [
                {
                  extensions: ["srt", "erf"],
                  name: "Dorian CTC SRT or ERF files",
                },
              ],
              title: "Select Dorian CTC SRT or ERF file",
            });
          }}
          onSelectCertificateFile={() =>
            window.api.selectLocalFile({
              filters: [
                {
                  extensions: ["cer", "crt", "pem"],
                  name: "SSL certificate files",
                },
              ],
              title: "Select SSL certificate file",
            })
          }
          onSelectDorianCtcTrackConfigFile={() => {
            return window.api.selectLocalFile({
              filters: [{ extensions: ["cfg"], name: "CTC TRACK.CFG files" }],
              title: "Select CTC TRACK.CFG file",
            });
          }}
          onSelectDurtFileMakerDatabase={() =>
            window.api.selectLocalFile({
              filters: [
                {
                  extensions: ["fp7", "fmp12"],
                  name: "FileMaker database files",
                },
              ],
              title: "Select DURT FileMaker database",
            })
          }
          onSelectDurtFileMakerExtractor={() =>
            window.api.selectLocalFile({
              filters: [{ extensions: ["exe"], name: "fmp2json executable" }],
              title: "Select fmp2json extractor",
            })
          }
          onSelectPrivateKeyFile={() =>
            window.api.selectLocalFile({
              filters: [
                { extensions: ["key", "pem"], name: "SSL private key files" },
              ],
              title: "Select SSL private key file",
            })
          }
          onSelectMrScatsDataArchive={() => {
            return window.api
              .selectLocalFile({
                filters: [
                  {
                    extensions: ["zip", "arj"],
                    name: "MR-SCATS archive files",
                  },
                ],
                properties: ["openFile"],
                title: "Select MR-SCATS archive file",
              })
              .then((locationPath) => {
                return locationPath
                  ? listMrScatsDataFiles(locationPath)
                  : undefined;
              });
          }}
          onSelectMrScatsDataDirectory={() => {
            return window.api
              .selectLocalDirectory("Select MR-SCATS data directory")
              .then((locationPath) => {
                return locationPath
                  ? listMrScatsDataFiles(locationPath)
                  : undefined;
              });
          }}
        />
      );
    }

    if (activeSection === "Events") {
      return (
        <EventsContext
          catalog={eventCatalogState}
          config={systemConfigState}
          onActivateEvent={(eventId) => {
            if (!eventCatalogService) {
              return;
            }
            eventCatalogService
              .activateEvent(eventId)
              .then((catalog) => {
                updateEventCatalogState(catalog, eventId);
              })
              .catch((error: unknown) => setErrorState(error as Error));
          }}
          onCreateEvent={() => {
            if (!eventCatalogService) {
              return;
            }

            const existingEventIds = new Set(
              eventCatalogState.events.map((event) => event.id),
            );
            eventCatalogService
              .createEvent()
              .then((catalog) => {
                const createdEvent = catalog.events.find(
                  (event) => !existingEventIds.has(event.id),
                );
                updateEventCatalogState(catalog, createdEvent?.id);
              })
              .catch((error: unknown) => setErrorState(error as Error));
          }}
          onCreateSession={(eventId: EventId) => {
            if (!validateUuid(eventId)) {
              throw new Error(`Invalid eventId provided: ${eventId}`);
            }
            if (!eventCatalogService) {
              return;
            }
            eventCatalogService
              .createSession(eventId)
              .then((catalog) => {
                const session = getSessionsForEvent(catalog, eventId).find(
                  (item) => item.name === "New Session",
                );
                updateEventCatalogState(
                  catalog,
                  eventId,
                  session?.id,
                  selectedCategoryId,
                );
              })
              .catch((error: unknown) => setErrorState(error as Error));
          }}
          onDeleteEvent={(eventId) => {
            if (!eventCatalogService) {
              return;
            }

            eventCatalogService
              .deleteEvent(eventId)
              .then((catalog) => {
                updateEventCatalogState(catalog);
              })
              .catch((error: unknown) => setErrorState(error as Error));
          }}
          onMakeSessionActive={(eventId: EventId, sessionId: SessionId) => {
            if (!eventCatalogService) {
              return;
            }
            eventCatalogService
              .activateSession(eventId, sessionId)
              .then((catalog) => {
                updateEventCatalogState(
                  catalog,
                  eventId,
                  sessionId,
                  selectedCategoryId,
                );
              })
              .catch((error: unknown) => setErrorState(error as Error));
          }}
          onSelectEvent={selectEvent}
          onSelectSession={setSelectedSessionId}
          onSaveEventAssignment={(eventId, sourceIds) => {
            if (!systemConfigService) {
              return;
            }
            systemConfigService
              .assignSourcesToEvent(eventId, sourceIds)
              .then((config: SystemConfiguration): Promise<void> => {
                updateSystemConfigState(config);
                return config.dataSources.some(
                  (source) => source.type === "timing-rfid-decoder",
                )
                  ? syncRfidDecoderSources(config)
                  : Promise.resolve();
              })
              .catch((error: unknown) => setErrorState(error as Error));
          }}
          onReloadEventSources={(eventId) => {
            if (!eventCatalogState) {
              return;
            }

            const requestedAt: string = new Date().toISOString();
            const eventSessions = getSessionsForEvent(
              eventCatalogState,
              eventId,
            );
            Promise.all(
              eventSessions.map((session) =>
                reloadSessionSources(eventId, session.id, "all", requestedAt),
              ),
            )
              .then((summaries) => {
                const summary = summaries.reduce<SessionSourceReloadSummary>(
                  (current, item) =>
                    item
                      ? addSessionSourceReloadSummaries(current, item)
                      : current,
                  createEmptySessionSourceReloadSummary(),
                );
                setReloadSummary(summary);
              })
              .catch((error: unknown) => setErrorState(error as Error));
          }}
          onSaveTrackMap={(eventId, trackMap) => {
            if (!eventCatalogService) {
              return;
            }
            return eventCatalogService
              .updateEvent(eventId, { trackMap })
              .then((catalog) => {
                updateEventCatalogState(catalog, eventId);
                setRenderTick((tick) => tick + 1);
              });
          }}
          onUnsavedChangesGuardChange={(guard) =>
            setUnsavedChangesGuard("Events", guard)
          }
          onUpdateEvent={(eventId, changes) => {
            if (!eventCatalogService) {
              return;
            }
            return eventCatalogService
              .updateEvent(eventId, changes)
              .then((catalog) => {
                updateEventCatalogState(catalog, eventId);
                setRenderTick((tick) => tick + 1);
              });
          }}
          selectedEventId={selectedEventId}
          selectedSessionId={selectedSessionId}
        />
      );
    }

    if (activeSection === "Sessions") {
      return (
        <SessionsContext
          catalog={eventCatalogState}
          config={systemConfigState}
          onApplySessionSources={(eventId: EventId, sessionId: SessionId) => {
            applySessionSources(eventId, sessionId).catch((error: unknown) => {
              setErrorState(error as Error);
            });
          }}
          onCreateSession={(eventId: EventId) => {
            if (!validateUuid(eventId)) {
              throw new Error(`Invalid eventId provided: ${eventId}`);
            }
            if (!eventCatalogService) {
              return;
            }
            eventCatalogService
              .createSession(eventId)
              .then((catalog) => {
                const session = getSessionsForEvent(catalog, eventId).find(
                  (item) => item.name === "New Session",
                );
                updateEventCatalogState(
                  catalog,
                  eventId,
                  session?.id,
                  selectedCategoryId,
                );
              })
              .catch((error: unknown) => setErrorState(error as Error));
          }}
          onDeleteSession={(eventId, sessionId) => {
            if (!eventCatalogService) {
              return;
            }
            eventCatalogService
              .deleteSession(eventId, sessionId)
              .then((catalog) => {
                const nextSessionId = getSessionsForEvent(catalog, eventId)[0]
                  ?.id;
                updateEventCatalogState(
                  catalog,
                  eventId,
                  nextSessionId,
                  selectedCategoryId,
                );
              })
              .catch((error: unknown) => setErrorState(error as Error));
          }}
          onMakeSessionActive={(eventId: EventId, sessionId: SessionId) => {
            if (!validateUuid(eventId)) {
              throw new Error(`Invalid eventId provided: ${eventId}`);
            }
            if (!validateUuid(sessionId)) {
              throw new Error(`Invalid sessionId provided: ${sessionId}`);
            }
            const activate = async (): Promise<void> => {
              setSelectedSessionsEventId(eventId);
              setSelectedSessionId(sessionId);
              setSelectedEventId(eventId);

              if (eventCatalogService) {
                const catalog = await eventCatalogService.activateSession(
                  eventId,
                  sessionId,
                );
                updateEventCatalogState(
                  catalog,
                  eventId,
                  sessionId,
                  selectedCategoryId,
                );
              }

              await applySessionSources(eventId, sessionId, {
                cachedSpreadsheetOnly: true,
                preferCachedSpreadsheet: true,
                preferPersistedRaceState: true,
                replaceSessionState: true,
              });
            };

            activate().catch((error: unknown) => {
              setErrorState(error as Error);
            });
          }}
          onMoveSessionToEvent={(sessionId, eventId) => {
            if (!eventCatalogService) {
              return;
            }
            eventCatalogService
              .moveSessionToEvent(sessionId, eventId)
              .then((catalog) => {
                updateEventCatalogState(
                  catalog,
                  eventId,
                  sessionId,
                  selectedCategoryId,
                );
              })
              .catch((error: unknown) => setErrorState(error as Error));
          }}
          onReloadSessionSources={(eventId, sessionId, mode) => {
            reloadSessionSources(eventId, sessionId, mode)
              .then((summary) => {
                setReloadSummary(summary);
              })
              .catch((error: unknown) => {
                setErrorState(error as Error);
              });
          }}
          onSelectEvent={selectSessionsEvent}
          onSaveSessionAssignment={(sessionId, mode, sourceIds) => {
            if (!systemConfigService) {
              return;
            }
            systemConfigService
              .assignSourcesToSession(sessionId, { mode, sourceIds })
              .then((config: SystemConfiguration): Promise<void> => {
                updateSystemConfigState(config);
                return config.dataSources.some(
                  (source) => source.type === "timing-rfid-decoder",
                )
                  ? syncRfidDecoderSources(config)
                  : Promise.resolve();
              })
              .catch((error: unknown) => setErrorState(error as Error));
          }}
          onSaveSessionCategoryAssignment={(
            sessionId,
            categoryId,
            assigned,
          ) => {
            if (!eventCatalogService) {
              return;
            }

            const session = eventCatalogState.sessions.find(
              (item) => item.id === sessionId,
            );
            if (!session) {
              return;
            }

            const existingCategoryIds = session.categoryIds || [];
            const nextCategoryIds = assigned
              ? Array.from(new Set([...existingCategoryIds, categoryId]))
              : existingCategoryIds.filter((id) => id !== categoryId);

            return eventCatalogService
              .updateSession(sessionId, { categoryIds: nextCategoryIds })
              .then((catalog) => {
                updateEventCatalogState(
                  catalog,
                  selectedSessionsEventId,
                  sessionId,
                  categoryId,
                );
              })
              .catch((error: unknown) => {
                setErrorState(error as Error);
                throw error;
              });
          }}
          onSelectSession={setSelectedSessionId}
          onUnsavedChangesGuardChange={(guard) =>
            setUnsavedChangesGuard("Sessions", guard)
          }
          onUpdateSession={(sessionId, changes) => {
            if (!eventCatalogService) {
              return;
            }
            return eventCatalogService
              .updateSession(sessionId, changes)
              .then((catalog) => {
                updateEventCatalogState(
                  catalog,
                  selectedSessionsEventId,
                  sessionId,
                  selectedCategoryId,
                );
              })
              .catch((error: unknown) => {
                setErrorState(error as Error);
                throw error;
              });
          }}
          selectedEventId={selectedSessionsEventId}
          selectedSessionId={selectedSessionId}
        />
      );
    }

    if (activeSection === "Categories") {
      return (
        <CategoriesContext
          catalog={eventCatalogState}
          entrants={selectedCategoryEntrants}
          onCreateCategory={(eventId) => {
            if (!eventCatalogService) {
              return;
            }
            eventCatalogService
              .createCategory(eventId)
              .then((catalog) => {
                const category = getCategoriesForEvent(catalog, eventId).find(
                  (item) => item.name === "New Category",
                );
                updateEventCatalogState(
                  catalog,
                  eventId,
                  selectedSessionId,
                  category?.id.toString(),
                );
              })
              .catch((error: unknown) => setErrorState(error as Error));
          }}
          onDeleteCategory={(eventId, categoryId): Promise<void> => {
            if (!eventCatalogService) {
              return Promise.reject(
                new Error("The event catalog service is not available."),
              );
            }
            if (window.api.persistenceMode === "server") {
              const categoryPath = `/api/v1/catalog/events/${encodeURIComponent(eventId)}/categories/${encodeURIComponent(categoryId)}`;
              return fetch(categoryPath, {
                credentials: "include",
                method: "DELETE",
              })
                .then(
                  async (
                    response: Response,
                  ): Promise<{ mutations: EventCatalogMutation[] }> => {
                    if (!response.ok) {
                      const problem = (await response
                        .json()
                        .catch((): { error?: string } => ({}))) as {
                        error?: string;
                      };
                      throw new Error(
                        problem.error ||
                          `RaceSweet API returned HTTP ${response.status} while deleting the category.`,
                      );
                    }
                    return response.json() as Promise<{
                      mutations: EventCatalogMutation[];
                    }>;
                  },
                )
                .then((result) =>
                  eventCatalogService.applyRemoteMutations(result.mutations),
                )
                .then((catalog) => {
                  const nextCategoryId = getCategoriesForEvent(
                    catalog,
                    eventId,
                  )[0]?.id.toString();
                  updateEventCatalogState(
                    catalog,
                    eventId,
                    selectedSessionId,
                    nextCategoryId,
                  );
                });
            }
            return eventCatalogService
              .deleteCategory(eventId, categoryId)
              .then((catalog) => {
                const nextCategoryId = getCategoriesForEvent(
                  catalog,
                  eventId,
                )[0]?.id.toString();
                updateEventCatalogState(
                  catalog,
                  eventId,
                  selectedSessionId,
                  nextCategoryId,
                );
              });
          }}
          onDisplayError={logDisplayedError}
          onSelectCategory={setSelectedCategoryId}
          onSelectEvent={selectCategoriesEvent}
          onUnsavedChangesGuardChange={(guard) =>
            setUnsavedChangesGuard("Categories", guard)
          }
          onUpdateCategory={(categoryId: EventCategoryId, changes) => {
            if (!eventCatalogService) {
              return;
            }

            return eventCatalogService
              .updateCategory(categoryId, changes)
              .then((catalog) => {
                const activeEventId = eventCatalogState.activeEventId;
                if (
                  selectedCategoryEventId &&
                  selectedCategoryEventId === activeEventId &&
                  sessionState.categories.some(
                    (category) => category.id === categoryId,
                  )
                ) {
                  sessionState.updateCategoryDetails(categoryId, {
                    code: changes.code,
                    description: changes.description,
                    excludeFromResults: changes.excludeFromResults,
                    name: changes.name,
                  });
                  setRenderTick((tick) => tick + 1);
                }
                updateEventCatalogState(
                  catalog,
                  selectedCategoryEventId,
                  selectedSessionId,
                  categoryId,
                );
              });
          }}
          onUpdateCategorySessionAssignments={(categoryId, sessionIds) => {
            if (!eventCatalogService) {
              return;
            }
            const category = eventCatalogService.catalog.categories.find(
              (candidate) => candidate.id === categoryId,
            );
            return eventCatalogService
              .updateCategorySessionAssignments(categoryId, sessionIds)
              .then((catalog) => {
                updateEventCatalogState(
                  catalog,
                  category?.eventId,
                  selectedSessionId,
                  categoryId,
                );
              });
          }}
          selectedCategoryId={resolvedSelectedCategoryId}
          selectedEventId={selectedCategoryEventId}
        />
      );
    }

    if (activeSection === "Participants") {
      const saveOfficialState = (operation: (service: EventCatalogService) => Promise<EventCatalogState>): Promise<void> =>
        eventCatalogService
          ? operation(eventCatalogService).then((catalog: EventCatalogState): void => setEventCatalogState(catalog))
          : Promise.reject(new Error('Event Catalog is still loading.'));
      const createIndividualWithId = (
        operation: (service: EventCatalogService) => Promise<EventCatalogState>,
        getId: (catalog: EventCatalogState) => string | undefined,
      ): Promise<string> => eventCatalogService
        ? operation(eventCatalogService).then((catalog: EventCatalogState): string => {
          setEventCatalogState(catalog);
          const individualId: string | undefined = getId(catalog);
          if (!individualId) throw new Error('Created individual was not found.');
          return individualId;
        })
        : Promise.reject(new Error('Event Catalog is still loading.'));
      return (
        <EntrantsContext
          catalog={eventCatalogState}
          officials={{
            onArchiveProfile: (officialId: string, archived: boolean): Promise<void> =>
              saveOfficialState((service: EventCatalogService) => service.archiveOfficialProfile(officialId, archived)),
            onCreateAssignment: (input): Promise<void> =>
              saveOfficialState((service: EventCatalogService) => service.createOfficialAssignment(input)),
            onCreateFromEntrant: (target): Promise<string> => createIndividualWithId(
              (service: EventCatalogService) => service.createIndividualFromEntrant(target),
              (catalog: EventCatalogState): string | undefined => catalog.individualLinks?.at(-1)?.individualId,
            ),
            onCreateProfile: (input): Promise<string> => createIndividualWithId(
              (service: EventCatalogService) => service.createOfficialProfile(input),
              (catalog: EventCatalogState): string | undefined => catalog.officials?.at(-1)?.id,
            ),
            onLinkIndividual: (input): Promise<void> =>
              saveOfficialState((service: EventCatalogService) => service.linkIndividualToEntrant(input)),
            onRemoveAssignment: (assignmentId: string): Promise<void> =>
              saveOfficialState((service: EventCatalogService) => service.removeOfficialAssignment(assignmentId)),
            onUnlinkIndividual: (linkId: string): Promise<void> =>
              saveOfficialState((service: EventCatalogService) => service.unlinkIndividualFromEntrant(linkId)),
            onUpdateAssignment: (assignmentId: string, input): Promise<void> =>
              saveOfficialState((service: EventCatalogService) => service.updateOfficialAssignment(assignmentId, input)),
            onUpdateProfile: (officialId: string, input): Promise<void> =>
              saveOfficialState((service: EventCatalogService) => service.updateOfficialProfile(officialId, input)),
          }}
          onCreateEntrant={(eventId, entrantType) => {
            if (!eventCatalogService) {
              return;
            }
            eventCatalogService
              .createEntrant(eventId, entrantType)
              .then((catalog) => {
                const event = catalog.events.find(
                  (item) => item.id === eventId,
                );
                const entrantLabels = getEventDisciplineLabels(
                  event?.discipline,
                );
                const entrantName =
                  entrantType === "team"
                    ? event?.discipline === "motorsport"
                      ? "New Entrant"
                      : "New Team"
                    : `New ${entrantLabels.singular}`;
                const entrant = getEntrantsForEvent(catalog, eventId).find(
                  (item) => item.name === entrantName,
                );
                updateEventCatalogState(
                  catalog,
                  eventId,
                  selectedSessionId,
                  selectedCategoryId,
                );
                setSelectedEntrantId(entrant?.id);
              })
              .catch((error: unknown) => setErrorState(error as Error));
          }}
          onDeleteEntrant={(eventId, entrantId): Promise<void> => {
            if (!eventCatalogService) {
              return Promise.reject(
                new Error("The event catalog service is not available."),
              );
            }
            if (window.api.persistenceMode === "server") {
              const entrantPath = `/api/v1/catalog/events/${encodeURIComponent(eventId)}/entrants/${encodeURIComponent(entrantId)}`;
              return fetch(entrantPath, {
                credentials: "include",
                method: "DELETE",
              })
                .then(
                  async (
                    response: Response,
                  ): Promise<{ mutations: EventCatalogMutation[] }> => {
                    if (!response.ok) {
                      const problem = (await response
                        .json()
                        .catch((): { error?: string } => ({}))) as {
                        error?: string;
                      };
                      throw new Error(
                        problem.error ||
                          `RaceSweet API returned HTTP ${response.status} while deleting the entrant.`,
                      );
                    }
                    return response.json() as Promise<{
                      mutations: EventCatalogMutation[];
                    }>;
                  },
                )
                .then((result) =>
                  eventCatalogService.applyRemoteMutations(result.mutations),
                )
                .then((catalog) => {
                  const nextEntrantId = getEntrantsForEvent(catalog, eventId)[0]
                    ?.id;
                  updateEventCatalogState(
                    catalog,
                    eventId,
                    selectedSessionId,
                    selectedCategoryId,
                  );
                  setSelectedEntrantId(nextEntrantId);
                });
            }
            return eventCatalogService
              .deleteEntrant(eventId, entrantId)
              .then((catalog) => {
                const nextEntrantId = getEntrantsForEvent(catalog, eventId)[0]
                  ?.id;
                updateEventCatalogState(
                  catalog,
                  eventId,
                  selectedSessionId,
                  selectedCategoryId,
                );
                setSelectedEntrantId(nextEntrantId);
              });
          }}
          onDeleteEntrants={(eventId, entrantIds): Promise<void> => {
            if (!eventCatalogService) {
              return Promise.reject(
                new Error("The event catalog service is not available."),
              );
            }
            if (window.api.persistenceMode === "server") {
              const entrantPath = `/api/v1/catalog/events/${encodeURIComponent(eventId)}/entrants`;
              return fetch(entrantPath, {
                body: JSON.stringify({ entrantIds }),
                credentials: "include",
                headers: { "content-type": "application/json" },
                method: "DELETE",
              })
                .then(
                  async (
                    response: Response,
                  ): Promise<{ mutations: EventCatalogMutation[] }> => {
                    if (!response.ok) {
                      const problem = (await response
                        .json()
                        .catch((): { error?: string } => ({}))) as {
                        error?: string;
                      };
                      throw new Error(
                        problem.error ||
                          `RaceSweet API returned HTTP ${response.status} while deleting entrants.`,
                      );
                    }
                    return response.json() as Promise<{
                      mutations: EventCatalogMutation[];
                    }>;
                  },
                )
                .then((result) =>
                  eventCatalogService.applyRemoteMutations(result.mutations),
                )
                .then((catalog) => {
                  const nextEntrantId = getEntrantsForEvent(catalog, eventId)[0]
                    ?.id;
                  updateEventCatalogState(
                    catalog,
                    eventId,
                    selectedSessionId,
                    selectedCategoryId,
                  );
                  setSelectedEntrantId(nextEntrantId);
                });
            }
            return eventCatalogService
              .deleteEntrants(eventId, entrantIds)
              .then((catalog) => {
                const nextEntrantId = getEntrantsForEvent(catalog, eventId)[0]
                  ?.id;
                updateEventCatalogState(
                  catalog,
                  eventId,
                  selectedSessionId,
                  selectedCategoryId,
                );
                setSelectedEntrantId(nextEntrantId);
              });
          }}
          onImportEntrants={(
            eventId,
            records,
            _fileName,
            defaultCategoryId,
          ) => {
            if (!eventCatalogService) {
              return;
            }
            return eventCatalogService
              .importEntrants(eventId, records, defaultCategoryId)
              .then((catalog) => {
                const sessionId =
                  selectedEntrantsResolvedEventId === eventId
                    ? selectedEntrantsResolvedSessionId
                    : getSessionsForEvent(catalog, eventId)[0]?.id;
                const importedRaceState = sessionId
                  ? eventCatalogService.getImportedRaceState(eventId, sessionId)
                  : undefined;
                updateEventCatalogState(
                  catalog,
                  eventId,
                  sessionId,
                  selectedCategoryId,
                );
                if (sessionId && importedRaceState) {
                  const importedSessionState =
                    sessionFromPartialRaceState(importedRaceState);
                  applyCatalogSessionScopeToRaceState(
                    importedSessionState,
                    catalog,
                    eventId,
                    sessionId,
                  );
                  if (
                    eventId === catalog.activeEventId &&
                    sessionId === catalog.activeSessionId
                  ) {
                    setSessionState(importedSessionState);
                  }
                  const timingShowsImportedSession =
                    (timingSessionSelection === "active" &&
                      eventId === catalog.activeEventId &&
                      sessionId === catalog.activeSessionId) ||
                    (selectedTimingEventId === eventId &&
                      selectedTimingSessionId === sessionId);
                  if (timingShowsImportedSession) {
                    setTimingRaceState(importedSessionState);
                  }
                }
                setSelectedEntrantId(
                  getEntrantsForEvent(catalog, eventId).find(
                    (entrant) => entrant.entrantType === "rider",
                  )?.id,
                );
                setRenderTick((tick) => tick + 1);
              })
              .catch((error: unknown) => {
                setErrorState(error as Error);
                throw error;
              });
          }}
          onSelectEntrant={setSelectedEntrantId}
          onSelectEvent={selectEntrantsEvent}
          onUnsavedChangesGuardChange={(guard) =>
            setUnsavedChangesGuard("Participants", guard)
          }
          onUpdateParticipantIdentifiers={(
            participantId,
            identifierType,
            values,
          ) => {
            if (
              !eventCatalogService ||
              !selectedEntrantsResolvedEventId ||
              !selectedEntrantsResolvedSessionId
            ) {
              return;
            }

            const isActiveSession =
              selectedEntrantsResolvedEventId ===
                eventCatalogState.activeEventId &&
              selectedEntrantsResolvedSessionId ===
                eventCatalogState.activeSessionId;
            const raceStateForUpdate =
              isActiveSession && sessionState
                ? sessionState
                : selectedEntrantsImportedRaceState
                  ? sessionFromPartialRaceState(
                    selectedEntrantsImportedRaceState,
                  )
                  : undefined;
            if (!raceStateForUpdate) {
              return;
            }

            if (!raceStateForUpdate.getParticipantById(participantId)) {
              const selectedEntrant = getEntrantsForEvent(
                eventCatalogState,
                selectedEntrantsResolvedEventId,
              ).find(
                (entrant) =>
                  entrant.id === selectedEntrantId ||
                  entrant.memberParticipantIds.includes(participantId),
              );
              if (!selectedEntrant || selectedEntrant.entrantType !== "rider") {
                return;
              }

              raceStateForUpdate.addParticipants([
                createParticipantFromEntrant(selectedEntrant, participantId),
              ]);
            }
            raceStateForUpdate.updateParticipantIdentifiers(
              participantId,
              identifierType,
              values,
            );
            const nextRaceState = raceStateSnapshot(raceStateForUpdate);

            return eventCatalogService
              .updateImportedRaceState(
                selectedEntrantsResolvedEventId,
                selectedEntrantsResolvedSessionId,
                nextRaceState,
              )
              .then((catalog) => {
                if (isActiveSession) {
                  setSessionState(raceStateForUpdate);
                }
                updateEventCatalogState(
                  catalog,
                  selectedEntrantsResolvedEventId,
                  selectedEntrantsResolvedSessionId,
                  selectedCategoryId,
                );
                setRenderTick((tick) => tick + 1);
              })
              .catch((error: unknown) => {
                setErrorState(error as Error);
                throw error;
              });
          }}
          onUpdateEntrant={(entrantId, changes) => {
            if (!eventCatalogService) {
              return;
            }
            return eventCatalogService
              .updateEntrant(entrantId, changes)
              .then((catalog) => {
                updateEventCatalogState(
                  catalog,
                  selectedEntrantsEventId,
                  selectedSessionId,
                  selectedCategoryId,
                );
                setSelectedEntrantId(entrantId);
              })
              .catch((error: unknown) => {
                setErrorState(error as Error);
                throw error;
              });
          }}
          onUpdateEntry={(entryId, changes) => {
            if (!eventCatalogService) {
              return;
            }
            return eventCatalogService
              .updateEntry(entryId, changes)
              .then((catalog) => {
                updateEventCatalogState(
                  catalog,
                  selectedEntrantsEventId,
                  selectedSessionId,
                  selectedCategoryId,
                );
              })
              .catch((error: unknown) => {
                setErrorState(error as Error);
                throw error;
              });
          }}
          raceState={displayedEntrantsRaceState}
          selectedCategoryId={
            selectedCategoryEventId === selectedEntrantsResolvedEventId
              ? resolvedSelectedCategoryId
              : undefined
          }
          selectedEntrantId={selectedEntrantId}
          selectedEventId={selectedEntrantsResolvedEventId}
        />
      );
    }

    if (activeSection === "Results") {
      return (
        <ResultsContext
          categories={sessionScopedCategories}
          catalogEntries={getEntriesForEvent(
            eventCatalogState,
            selectedResultsEventId,
          )}
          eventSessionOptions={eventSessionOptions}
          catalogEntrants={getEntrantsForEvent(
            eventCatalogState,
            selectedResultsEventId,
          )}
          event={timingEvent}
          session={selectedResultsSession}
          onSelectEventSession={selectAnalyticsEventSession}
          raceState={displayedAnalyticsRaceState}
          selectedCategoryId={selectedCategoryId}
          selectedEventSessionValue={selectedEventSessionValue}
        />
      );
    }

    if (activeSection === "Reports") {
      const displayService: EventCatalogService | undefined = eventCatalogService;
      const displayProjection: DisplayProjection | undefined = displayService && selectedResultsEventId &&
        eventCatalogState.events.some((event) => event.id === selectedResultsEventId)
        ? buildDisplayProjection(
          eventCatalogState,
          selectedResultsEventId,
          selectedResultsSessionId,
          (eventId: EventId, sessionId: SessionId): Partial<RaceState> | undefined =>
            eventId === selectedResultsEventId && sessionId === selectedResultsSessionId
              ? displayedAnalyticsRaceState
              : displayService.getImportedRaceState(eventId, sessionId),
        )
        : undefined;
      const saveDisplayState = (operation: (service: EventCatalogService) => Promise<EventCatalogState>): Promise<void> =>
        displayService ? operation(displayService).then((catalog: EventCatalogState): void => setEventCatalogState(catalog))
          : Promise.reject(new Error('Display catalog is unavailable.'));
      const shareBaseUrl: string = systemConfigState.remoteServer?.baseUrl?.trim() ||
        (systemConfigState.listenerServer?.httpPort
          ? `http://localhost:${systemConfigState.listenerServer.httpPort}`
          : window.location.origin === 'null' ? '' : window.location.origin);
      return (
        <ReportsContext
          catalog={eventCatalogState}
          categories={sessionScopedCategories}
          catalogEntries={getEntriesForEvent(
            eventCatalogState,
            selectedResultsEventId,
          )}
          eventSessionOptions={eventSessionOptions}
          catalogEntrants={getEntrantsForEvent(
            eventCatalogState,
            selectedResultsEventId,
          )}
          event={timingEvent}
          session={selectedResultsSession}
          onSelectEventSession={selectAnalyticsEventSession}
          displayScreens={displayService ? {
            categories: getCategoriesForEvent(eventCatalogState, selectedResultsEventId)
              .map((category): { id: string; name: string } => ({ id: category.id, name: category.name })),
            eventId: selectedResultsEventId,
            eventSessionOptions,
            links: eventCatalogState.displayShareLinks || [],
            onArchive: (templateId: string): Promise<void> => saveDisplayState((service: EventCatalogService) =>
              service.archiveDisplayTemplate(templateId)),
            onCreate: (name: string): Promise<string> => displayService.createDisplayTemplate(name)
              .then((catalog: EventCatalogState): string => {
                setEventCatalogState(catalog);
                return catalog.displayScreenTemplates!.at(-1)!.id;
              }),
            onCreateLink: (templateId: string, eventId: EventId, sessionId?: SessionId, expiresAt?: string): Promise<string> =>
              displayService.createDisplayShareLink(templateId, eventId, sessionId, expiresAt)
                .then((result): string => {
                  setEventCatalogState(result.catalog);
                  return result.token;
                }),
            onPublish: (templateId: string): Promise<void> => saveDisplayState((service: EventCatalogService) =>
              service.publishDisplayTemplate(templateId)),
            onRevokeLink: (linkId: string): Promise<void> => saveDisplayState((service: EventCatalogService) =>
              service.revokeDisplayShareLink(linkId)),
            onRotateLink: (linkId: string): Promise<string> => displayService.rotateDisplayShareLink(linkId)
              .then((result): string => {
                setEventCatalogState(result.catalog);
                return result.token;
              }),
            onSave: (templateId: string, name: string, items: DisplayComponent[]): Promise<void> =>
              saveDisplayState((service: EventCatalogService) => service.saveDisplayDraft(templateId, name, items)),
            onSelectEventSession: selectAnalyticsEventSession,
            onUnpublish: (templateId: string): Promise<void> => saveDisplayState((service: EventCatalogService) =>
              service.unpublishDisplayTemplate(templateId)),
            projection: displayProjection,
            selectedEventSessionValue,
            sessionId: selectedResultsSessionId,
            shareBaseUrl,
            templates: eventCatalogState.displayScreenTemplates || [],
          } : undefined}
          raceState={displayedAnalyticsRaceState}
          selectedCategoryId={selectedCategoryId}
          selectedEventSessionValue={selectedEventSessionValue}
          onViewStateChange={(changes: Partial<ReportsViewState>): void =>
            setReportsViewState(
              (currentState: ReportsViewState): ReportsViewState => ({
                ...currentState,
                ...changes,
              }),
            )
          }
          viewState={reportsViewState}
        />
      );
    }

    return (
      <section className="section-panel" aria-live="polite">
        <h1>{activeSection}</h1>
        <p>This section is currently unavailable.</p>
        <h2>Active Event</h2>
        {activeEvent ? (
          <>
            <p>
              {activeEvent.name} Â· {activeEvent.format} Â· {activeEvent.date}
            </p>
            <p>
              {activeEvent.categoryIds.length} categories,{" "}
              {activeEvent.entrantIds.length} entrants,{" "}
              {activeEventSessions.length} sessions in scope.
            </p>
          </>
        ) : (
          <p>No active event is defined.</p>
        )}
      </section>
    );
  };

  return renderShell(sectionContent());
};
