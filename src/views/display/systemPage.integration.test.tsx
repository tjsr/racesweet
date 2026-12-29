// @vitest-environment jsdom

import { act } from 'react';

import path from 'node:path';
import { Root, createRoot } from 'react-dom/client';

import type { SystemConfiguration } from '../../app/systemConfig.js';
import { createDefaultSystemConfiguration } from '../../app/systemConfig.js';
import { chooseMuiOption } from '../../testing/muiSelect.js';
import { useUiConsoleGuards } from '../../testing/uiConsoleGuards.js';
import { SystemPage } from './systemPage.js';

vi.mock('../../app/stackTrace.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../app/stackTrace.js')>();

  return {
    ...actual,
    formatErrorForDisplay: (error: unknown): string => {
      if (!(error instanceof Error)) {
        return String(error);
      }

      return `Error: ${error.message}\n    at mapped (webpack://racesweet/./src/app/apicalDataSource.ts:225:13)`;
    },
  };
});

const config: SystemConfiguration = {
  ...createDefaultSystemConfiguration(),
  dataSources: [
    {
      apiConfig: {
        apicalEventId: 1001,
        authHeaderName: 'Authorization',
        authHeaderValue: 'Bearer token',
        baseUrl: 'https://apicalracetiming.com.au',
        companyId: 2,
        httpTimeoutSeconds: 10,
        live: true,
        pollIntervalSeconds: 30,
        selectedEventIds: [1001],
      },
      enabled: true,
      id: 'source-apical',
      listedEvents: [
        { id: 1001, name: 'Round 1' },
        { id: 1002, name: 'Round 2' },
      ],
      name: 'Apical Source',
      type: 'api-apical-excel-file',
    },
    {
      enabled: true,
      fileConfig: {
        filePath: '',
      },
      id: 'source-rfid-csv',
      name: 'RFID CSV Source',
      type: 'file-rfid-timing-csv',
    },
    {
      enabled: true,
      id: 'source-mr-scats',
      mrScatsConfig: {
        files: [],
      },
      name: 'MR-SCATS Source',
      type: 'file-mr-scats-data',
    },
  ],
  eventSourceAssignments: {
    'event-1': ['source-apical'],
  },
  sessionSourceAssignments: {
    'session-1': {
      mode: 'default',
      sourceIds: [],
    },
  },
};

const insertTextAtCursor = (input: HTMLInputElement, text: string): void => {
  input.setRangeText(text, input.selectionStart || 0, input.selectionEnd || 0, 'end');
  input.dispatchEvent(new Event('input', { bubbles: true }));
};

const setInputValue = (input: HTMLInputElement, value: string): void => {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
};

describe('SystemPage integration', () => {
  let container: HTMLDivElement;
  let root: Root;

  useUiConsoleGuards({
    allowErrorPatterns: [/Error loading Apical events for source/, /Failed to fetch Apical events for source/],
  });

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it('renders source controls and dispatches dropdown add and source config actions', async () => {
    const onCreateSource = vi.fn();
    const onDeleteSource = vi.fn();
    const onLoadApicalEvents = vi.fn();
    const onSaveLocalStorageDirectoryPath = vi.fn();
    const onSaveSource = vi.fn();

    await act(async () => {
      root.render(
        <SystemPage
          config={config}
          onCreateSource={onCreateSource}
          onDeleteSource={onDeleteSource}
          onFetchApicalDataNow={vi.fn()}
          onLoadApicalEvents={onLoadApicalEvents}
          onReprocessApicalData={vi.fn()}
          onSaveLocalStorageDirectoryPath={onSaveLocalStorageDirectoryPath}
          onSaveSource={onSaveSource}
        />,
      );
    });

    expect(container.textContent).toContain('System');
    expect(container.querySelector('img[alt="RaceSweet"]')).toBeTruthy();
    expect(container.textContent).toContain('Apical Source');
    const sourceTypeSelect: HTMLElement = container.querySelector('[role="combobox"][aria-label="New Data Source Type"]')!;
    expect(sourceTypeSelect).toBeDefined();
    const configuredSourcesTable = container.querySelector('[role="list"][aria-label="Configured data sources"]');
    expect(configuredSourcesTable).toBeTruthy();
    expect(sourceTypeSelect.compareDocumentPosition(configuredSourcesTable!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    await chooseMuiOption(sourceTypeSelect, 'MyLaps Decoder');

    const addSourceButton = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Add Data Source');
    expect(addSourceButton).toBeDefined();

    await act(async () => {
      addSourceButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(onCreateSource).toHaveBeenCalledWith('timing-mylaps-decoder');

    const fetchEventsButton = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Fetch Apical Events');
    expect(fetchEventsButton).toBeDefined();
    await act(async () => {
      fetchEventsButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(onLoadApicalEvents).toHaveBeenCalledWith('source-apical');

    expect(Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Fetch event data now')).toBeUndefined();
    expect(Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Reprocess data')).toBeUndefined();

    expect(container.textContent).toContain('Local storage location');
    expect(container.textContent).toContain('Storage Directory');
    const localStorageDirectoryInput = container.querySelector('input[aria-label="Local Storage Directory"]') as HTMLInputElement;
    expect(localStorageDirectoryInput).toBeDefined();
    expect(path.isAbsolute(localStorageDirectoryInput.value)).toBe(true);
    await act(async () => {
      localStorageDirectoryInput.focus();
      localStorageDirectoryInput.setSelectionRange(localStorageDirectoryInput.value.length, localStorageDirectoryInput.value.length);
    });

    await act(async () => {
      insertTextAtCursor(localStorageDirectoryInput, '-local');
    });

    await act(async () => {
      localStorageDirectoryInput.blur();
    });

    expect(onSaveLocalStorageDirectoryPath).toHaveBeenCalledWith(`${config.localStorageDirectoryPath}-local`);
  });

  it('enables the applicable RFID decoder listener control and shows received TCP output', async () => {
    const onStartRfidDecoderListener = vi.fn();
    const onStopRfidDecoderListener = vi.fn();
    const listenerConfig: SystemConfiguration = {
      ...config,
      dataSources: [...config.dataSources, {
        enabled: true,
        id: 'source-rfid-listener',
        name: 'RFID Listener',
        rfidDecoderConfig: { isListening: false, listenPort: 11113 },
        type: 'timing-rfid-decoder',
      }],
    };

    await act(async () => {
      root.render(
        <SystemPage
          config={listenerConfig}
          onCreateSource={vi.fn()}
          onDeleteSource={vi.fn()}
          onFetchApicalDataNow={vi.fn()}
          onLoadApicalEvents={vi.fn()}
          onReprocessApicalData={vi.fn()}
          onSaveLocalStorageDirectoryPath={vi.fn()}
          onSaveSource={vi.fn()}
          onStartRfidDecoderListener={onStartRfidDecoderListener}
          onStopRfidDecoderListener={onStopRfidDecoderListener}
          rfidDecoderOutput={{ 'source-rfid-listener': '1,123,7B,"09:00:01.250"\n' }}
          rfidDecoderListeners={[{ port: 11114, requestedPort: 11113, sourceId: 'source-rfid-listener' }]}
        />,
      );
    });
    const listenerRow = Array.from(container.querySelectorAll("[data-source-id]")).find(
      (row) => row.textContent?.includes('RFID Listener'),
    );
    expect(listenerRow).toBeDefined();
    await act(async () => {
      listenerRow!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    const startButton = Array.from(container.querySelectorAll('button')).find(
      (button) => button.textContent === 'Start',
    );
    const stopButton = Array.from(container.querySelectorAll('button')).find(
      (button) => button.textContent === 'Stop',
    );
    expect(startButton?.disabled).toBe(false);
    expect(stopButton?.disabled).toBe(true);
    expect((container.querySelector('[aria-label="RFID Decoder Received Data source-rfid-listener"]') as HTMLTextAreaElement).value).toContain('1,123,7B');
    expect(container.textContent).toContain('Port 11113 is already in use. Listening on port 11114 instead.');

    await act(async () => {
      startButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(onStartRfidDecoderListener).toHaveBeenCalledWith('source-rfid-listener');

    const runningListenerConfig: SystemConfiguration = {
      ...listenerConfig,
      dataSources: listenerConfig.dataSources.map((source) => source.id === 'source-rfid-listener'
        ? {
          ...source,
          rfidDecoderConfig: {
            ...source.rfidDecoderConfig,
            isListening: true,
          },
        }
        : source),
    };
    await act(async () => {
      root.render(
        <SystemPage
          config={runningListenerConfig}
          onCreateSource={vi.fn()}
          onDeleteSource={vi.fn()}
          onFetchApicalDataNow={vi.fn()}
          onLoadApicalEvents={vi.fn()}
          onReprocessApicalData={vi.fn()}
          onSaveLocalStorageDirectoryPath={vi.fn()}
          onSaveSource={vi.fn()}
          onStartRfidDecoderListener={onStartRfidDecoderListener}
          onStopRfidDecoderListener={onStopRfidDecoderListener}
        />,
      );
    });
    const runningStartButton = Array.from(container.querySelectorAll('button')).find(
      (button) => button.textContent === 'Start',
    );
    const runningStopButton = Array.from(container.querySelectorAll('button')).find(
      (button) => button.textContent === 'Stop',
    );
    expect(runningStartButton?.disabled).toBe(true);
    expect(runningStopButton?.disabled).toBe(false);
    await act(async () => {
      runningStopButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(onStopRfidDecoderListener).toHaveBeenCalledWith('source-rfid-listener');
  });

  it('saves fastest time indicator colors from the system panel', async () => {
    const onSaveFastestTimeIndicatorColors = vi.fn();

    await act(async () => {
      root.render(
        <SystemPage
          config={config}
          onCreateSource={vi.fn()}
          onDeleteSource={vi.fn()}
          onFetchApicalDataNow={vi.fn()}
          onLoadApicalEvents={vi.fn()}
          onReprocessApicalData={vi.fn()}
          onSaveFastestTimeIndicatorColors={onSaveFastestTimeIndicatorColors}
          onSaveLocalStorageDirectoryPath={vi.fn()}
          onSaveSource={vi.fn()}
        />,
      );
    });

    expect(container.textContent).toContain('Fastest time indicators');

    const sessionFastestInput = container.querySelector('input[aria-label="Session fastest time"]') as HTMLInputElement;
    const entrantFastestInput = container.querySelector('input[aria-label="Entrant fastest time"]') as HTMLInputElement;
    const entrantFasterInput = container.querySelector('input[aria-label="Entrant faster time"]') as HTMLInputElement;
    expect(sessionFastestInput.value).toBe(config.fastestTimeIndicatorColors.sessionFastestTime);
    expect(entrantFastestInput.value).toBe(config.fastestTimeIndicatorColors.entrantFastestTime);
    expect(entrantFasterInput.value).toBe(config.fastestTimeIndicatorColors.entrantFasterTime);

    await act(async () => {
      setInputValue(sessionFastestInput, '#123456');
    });

    expect(onSaveFastestTimeIndicatorColors).toHaveBeenCalledWith({ sessionFastestTime: '#123456' });
  });

  it('groups system configuration panels into the requested column layout', async () => {
    await act(async () => {
      root.render(
        <SystemPage
          config={config}
          onCreateSource={vi.fn()}
          onDeleteSource={vi.fn()}
          onFetchApicalDataNow={vi.fn()}
          onLoadApicalEvents={vi.fn()}
          onReprocessApicalData={vi.fn()}
          onSaveLocalStorageDirectoryPath={vi.fn()}
          onSaveSource={vi.fn()}
        />,
      );
    });

    const systemConfigurationGrid = container.querySelector('.system-configuration-grid');
    expect(systemConfigurationGrid).toBeTruthy();
    expect(systemConfigurationGrid?.querySelector('.system-configuration-grid__server [aria-label="RaceSweet server"]')).toBeTruthy();
    expect(systemConfigurationGrid?.querySelector('.system-configuration-grid__storage')?.textContent).toContain('Local storage location');
    expect(systemConfigurationGrid?.querySelector('.system-configuration-grid__fastest-time-indicators')?.textContent).toContain('Fastest time indicators');
  });

  it('shows the application error log in a read-only textarea below configured data sources', async () => {
    const displayedErrorLog = [
      '[2026-06-23T01:02:03.004Z] Application',
      'Error: Catalog ledger could not be written',
      '    at mapped (webpack://racesweet/./src/persistence/eventCatalogPersistence.ts:84:7)',
    ].join('\n');

    await act(async () => {
      root.render(
        <SystemPage
          config={config}
          displayedErrorLog={displayedErrorLog}
          onCreateSource={vi.fn()}
          onDeleteSource={vi.fn()}
          onFetchApicalDataNow={vi.fn()}
          onLoadApicalEvents={vi.fn()}
          onReprocessApicalData={vi.fn()}
          onSaveLocalStorageDirectoryPath={vi.fn()}
          onSaveSource={vi.fn()}
        />,
      );
    });

    const configuredDataSourcesHeading = Array.from(container.querySelectorAll('h2')).find((heading) => {
      return heading.textContent === 'Configured Data Sources';
    });
    const logHeading = Array.from(container.querySelectorAll('h2')).find((heading) => {
      return heading.textContent === 'Log';
    });
    const errorLog = container.querySelector('textarea[aria-label="Application Error Log"]') as HTMLTextAreaElement;

    expect(configuredDataSourcesHeading).toBeTruthy();
    expect(logHeading).toBeTruthy();
    expect(configuredDataSourcesHeading!.compareDocumentPosition(logHeading!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(errorLog).toBeTruthy();
    expect(errorLog.readOnly).toBe(true);
    expect(errorLog.value).toBe(displayedErrorLog);
  });

  it('shows persisted Apical retrieval metadata without loading event data from System', async () => {
    const onCreateSource = vi.fn();
    const onDeleteSource = vi.fn();
    const onFetchApicalDataNow = vi.fn();
    const onLoadApicalEvents = vi.fn();
    const onOpenLocalFile = vi.fn();
    const onReprocessApicalData = vi.fn();
    const onSaveSource = vi.fn();
    const retrievedConfig: SystemConfiguration = {
      ...config,
      dataSources: [
        {
          ...config.dataSources[0]!,
          apicalDataFilePath: '../../src/generated/apical-excel-cache/apical-event-1001.xlsx',
          dataLastRetrieved: '2026-06-08T09:10:11.123Z',
        },
        config.dataSources[1]!,
      ],
    };

    await act(async () => {
      root.render(
        <SystemPage
          config={retrievedConfig}
          onCreateSource={onCreateSource}
          onDeleteSource={onDeleteSource}
          onFetchApicalDataNow={onFetchApicalDataNow}
          onLoadApicalEvents={onLoadApicalEvents}
          onOpenLocalFile={onOpenLocalFile}
          onReprocessApicalData={onReprocessApicalData}
          onSaveLocalStorageDirectoryPath={vi.fn()}
          onSaveSource={onSaveSource}
        />,
      );
    });

    expect(container.textContent).toContain('Data last retrieved: 2026-06-08T09:10:11.123Z');
    expect(container.textContent).toContain('../../src/generated/apical-excel-cache/apical-event-1001.xlsx');

    const apicalFileLink = Array.from(container.querySelectorAll('a')).find((link) => link.textContent === 'Open downloaded Apical Excel file');
    expect(apicalFileLink).toBeDefined();

    await act(async () => {
      apicalFileLink!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(onOpenLocalFile).toHaveBeenCalledWith('../../src/generated/apical-excel-cache/apical-event-1001.xlsx');

    expect(Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Fetch event data now')).toBeUndefined();
    expect(Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Reprocess data')).toBeUndefined();
    expect(onFetchApicalDataNow).not.toHaveBeenCalled();
    expect(onReprocessApicalData).not.toHaveBeenCalled();
  });

  it('shows fetched Apical events in dropdown and saves selected event id', async () => {
    const onCreateSource = vi.fn();
    const onDeleteSource = vi.fn();
    const onLoadApicalEvents = vi.fn();
    const onSaveSource = vi.fn();

    await act(async () => {
      root.render(
        <SystemPage
          config={config}
          onCreateSource={onCreateSource}
          onDeleteSource={onDeleteSource}
          onFetchApicalDataNow={vi.fn()}
          onLoadApicalEvents={onLoadApicalEvents}
          onReprocessApicalData={vi.fn()}
          onSaveLocalStorageDirectoryPath={vi.fn()}
          onSaveSource={onSaveSource}
        />,
      );
    });

    const eventSelect: HTMLElement = container.querySelector('[role="combobox"][aria-label="Apical Selected Event source-apical"]')!;
    expect(eventSelect).toBeDefined();
    expect(eventSelect.textContent).toContain('Round 1 (1001)');
    expect(container.querySelector('input[aria-label="Apical Event Id source-apical"]')).toBeNull();

    await chooseMuiOption(eventSelect, 'Round 2 (1002)');

    expect(onSaveSource).toHaveBeenCalledWith('source-apical', expect.objectContaining({
      apiConfig: expect.objectContaining({
        apicalEventId: 1002,
        selectedEventIds: [1002],
      }),
    }));
  });

  it('shows inline error details when fetching Apical events fails', async () => {
    const onCreateSource = vi.fn();
    const onDeleteSource = vi.fn();
    const onLoadApicalEvents = vi.fn(async () => {
      throw new Error([
        'Apical event list request returned HTTP 401 Unauthorized.',
        'URL: https://apicalracetiming.com.au/raceresult/event/getall?companyId=2&_=1780000000000',
        'HTTP status: 401 Unauthorized',
        'Request headers:',
        '  accept: application/json',
        '  authorization: [redacted, 12 chars]',
        'Response headers:',
        '  content-type: text/plain',
        'Response body: Session authentication failed',
      ].join('\n'));
    });
    const onSaveSource = vi.fn();
    const onDisplayError = vi.fn();

    await act(async () => {
      root.render(
        <SystemPage
          config={config}
          onCreateSource={onCreateSource}
          onDeleteSource={onDeleteSource}
          onDisplayError={onDisplayError}
          onFetchApicalDataNow={vi.fn()}
          onLoadApicalEvents={onLoadApicalEvents}
          onReprocessApicalData={vi.fn()}
          onSaveLocalStorageDirectoryPath={vi.fn()}
          onSaveSource={onSaveSource}
        />,
      );
    });

    const fetchEventsButton = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Fetch Apical Events');
    expect(fetchEventsButton).toBeDefined();

    await act(async () => {
      fetchEventsButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(container.textContent).toContain('Failed to fetch Apical events:');
    expect(container.textContent).toContain('Apical event list request returned HTTP 401 Unauthorized.');
    expect(container.textContent).toContain('URL: https://apicalracetiming.com.au/raceresult/event/getall?companyId=2&_=1780000000000');
    expect(container.textContent).toContain('HTTP status: 401 Unauthorized');
    expect(container.textContent).toContain('Request headers:');
    expect(container.textContent).toContain('accept: application/json');
    expect(container.textContent).toContain('authorization: [redacted, 12 chars]');
    expect(container.textContent).toContain('Response headers:');
    expect(container.textContent).toContain('content-type: text/plain');
    expect(container.textContent).toContain('Response body: Session authentication failed');
    expect(container.textContent).toContain('webpack://racesweet/./src/app/apicalDataSource.ts:225:13');
    const inlineError = container.querySelector('.inline-error pre');
    expect(inlineError).toBeTruthy();
    expect(inlineError?.textContent?.match(/Apical event list request returned HTTP 401 Unauthorized\./g)).toHaveLength(1);
    expect(onDisplayError).toHaveBeenCalledWith('System', expect.any(Error));

    const dismissButton = Array.from(container.querySelectorAll('.inline-error button')).find((button) => {
      return button.textContent === 'Dismiss';
    });
    expect(dismissButton).toBeTruthy();

    await act(async () => {
      dismissButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(container.textContent).not.toContain('Failed to fetch Apical events:');
    expect(container.querySelector('.inline-error')).toBeNull();
  });

  it('allows data source fields to be edited from the middle without committing or moving the cursor until blur', async () => {
    const onCreateSource = vi.fn();
    const onDeleteSource = vi.fn();
    const onLoadApicalEvents = vi.fn();
    const onSaveSource = vi.fn();

    await act(async () => {
      root.render(
        <SystemPage
          config={config}
          onCreateSource={onCreateSource}
          onDeleteSource={onDeleteSource}
          onFetchApicalDataNow={vi.fn()}
          onLoadApicalEvents={onLoadApicalEvents}
          onReprocessApicalData={vi.fn()}
          onSaveLocalStorageDirectoryPath={vi.fn()}
          onSaveSource={onSaveSource}
        />,
      );
    });

    // Open the responsive detail pane before editing: hidden fields cannot receive focus.
    const sourceButton: HTMLButtonElement = container.querySelector<HTMLButtonElement>('[data-source-id="source-apical"]')!;
    await act(async (): Promise<void> => {
      sourceButton.click();
    });

    const sourceNameInput = container.querySelector('input[aria-label="Source Name source-apical"]') as HTMLInputElement;
    expect(sourceNameInput.closest('[hidden]')).toBeNull();
    expect(sourceNameInput).toBeDefined();
    await act(async () => {
      sourceNameInput.focus();
      sourceNameInput.setSelectionRange(7, 7);
    });

    await act(async () => {
      insertTextAtCursor(sourceNameInput, 'Live ');
    });

    expect(sourceNameInput.value).toBe('Apical Live Source');
    expect(sourceNameInput.selectionStart).toBe(12);
    expect(document.activeElement).toBe(sourceNameInput);
    expect(onSaveSource).not.toHaveBeenCalled();

    await act(async () => {
      sourceNameInput.blur();
    });

    expect(onSaveSource).toHaveBeenCalledWith('source-apical', { name: 'Apical Live Source' });

    onSaveSource.mockClear();
    const baseUrlInput = container.querySelector('input[aria-label="Apical Base URL source-apical"]') as HTMLInputElement;
    expect(baseUrlInput).toBeDefined();
    await act(async () => {
      baseUrlInput.focus();
      baseUrlInput.setSelectionRange(8, 8);
    });

    await act(async () => {
      insertTextAtCursor(baseUrlInput, 'www.');
    });

    expect(baseUrlInput.value).toBe('https://www.apicalracetiming.com.au');
    expect(baseUrlInput.selectionStart).toBe(12);
    expect(document.activeElement).toBe(baseUrlInput);
    expect(onSaveSource).not.toHaveBeenCalled();

    await act(async () => {
      baseUrlInput.blur();
    });

    expect(onSaveSource).toHaveBeenCalledWith('source-apical', {
      apiConfig: expect.objectContaining({
        baseUrl: 'https://www.apicalracetiming.com.au',
      }),
    });
  });

  it('opens a local file picker and saves the RFID Timing CSV file path', async () => {
    const sampleFilePath = path.join(process.cwd(), 'src', 'testdata', '2026-05-30.csv');
    const onCreateSource = vi.fn();
    const onDeleteSource = vi.fn();
    const onLoadApicalEvents = vi.fn();
    const onSaveSource = vi.fn();
    const onSelectLocalFile = vi.fn(async () => sampleFilePath);

    await act(async () => {
      root.render(
        <SystemPage
          config={config}
          onCreateSource={onCreateSource}
          onDeleteSource={onDeleteSource}
          onFetchApicalDataNow={vi.fn()}
          onLoadApicalEvents={onLoadApicalEvents}
          onReprocessApicalData={vi.fn()}
          onSaveLocalStorageDirectoryPath={vi.fn()}
          onSaveSource={onSaveSource}
          onSelectLocalFile={onSelectLocalFile}
        />,
      );
    });

    const rfidRow = Array.from(container.querySelectorAll("[data-source-id]")).find((row) => row.textContent?.includes('RFID CSV Source'));
    expect(rfidRow).toBeDefined();

    await act(async () => {
      rfidRow!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(container.textContent).toContain('RFID Timing CSV File');
    const filePathInput = container.querySelector('input[aria-label="RFID Timing CSV File Path source-rfid-csv"]') as HTMLInputElement;
    expect(filePathInput).toBeDefined();
    expect(filePathInput.placeholder).toBe('No file selected');

    const editFileButton = container.querySelector('button[aria-label="RFID Timing CSV File Path source-rfid-csv Select File"]');
    expect(editFileButton).toBeDefined();

    await act(async () => {
      editFileButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(onSelectLocalFile).toHaveBeenCalled();
    expect(onSaveSource).toHaveBeenCalledWith('source-rfid-csv', {
      fileConfig: {
        filePath: sampleFilePath,
      },
    });
  });

  it('opens a local directory picker and saves the MR-SCATS data inventory', async () => {
    const onCreateSource = vi.fn();
    const onDeleteSource = vi.fn();
    const onLoadApicalEvents = vi.fn();
    const onSaveSource = vi.fn();
    const onSelectMrScatsDataDirectory = vi.fn(async () => ({
      files: [
        {
          dbf: {
            fields: [{ decimals: 0, length: 4, name: 'CARNUMBER', type: 'N' }],
            headerLength: 226,
            recordCount: 228,
            recordLength: 30,
            version: 3,
          },
          extension: '.dbf',
          kind: 'dbf-table' as const,
          meetingCode: 'W9721',
          name: 'W9721Q01.DBF',
          relativePath: 'W9721Q01.DBF',
          sessionCode: 'Q',
          sessionNumber: 1,
          size: 7067,
        },
      ],
      locationPath: 'C:/RaceTime/timing-data/W9721',
      sourceKind: 'directory' as const,
    }));

    await act(async () => {
      root.render(
        <SystemPage
          config={config}
          onCreateSource={onCreateSource}
          onDeleteSource={onDeleteSource}
          onFetchApicalDataNow={vi.fn()}
          onLoadApicalEvents={onLoadApicalEvents}
          onReprocessApicalData={vi.fn()}
          onSaveLocalStorageDirectoryPath={vi.fn()}
          onSaveSource={onSaveSource}
          onSelectMrScatsDataDirectory={onSelectMrScatsDataDirectory}
        />,
      );
    });

    const sourceTypeSelect: HTMLElement = container.querySelector('[role="combobox"][aria-label="New Data Source Type"]')!;
    expect(sourceTypeSelect).toBeTruthy();

    const mrScatsRow = Array.from(container.querySelectorAll("[data-source-id]")).find((row) => row.textContent?.includes('MR-SCATS Source'));
    expect(mrScatsRow).toBeDefined();

    await act(async () => {
      mrScatsRow!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(container.textContent).toContain('MR-SCATS Data');
    const locationInput = container.querySelector('input[aria-label="MR-SCATS Data Files Location source-mr-scats"]') as HTMLInputElement;
    expect(locationInput).toBeDefined();
    expect(locationInput.placeholder).toBe('No file or directory selected');

    const selectDirectoryButton = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Select Directory');
    const selectArchiveButton = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Select Archive');
    expect(selectDirectoryButton).toBeDefined();
    expect(selectArchiveButton).toBeDefined();

    await act(async () => {
      selectDirectoryButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(onSelectMrScatsDataDirectory).toHaveBeenCalled();
    expect(onSaveSource).toHaveBeenCalledWith('source-mr-scats', {
      mrScatsConfig: {
        dataLocationPath: 'C:/RaceTime/timing-data/W9721',
        files: [
          expect.objectContaining({
            dbf: expect.objectContaining({ recordCount: 228 }),
            relativePath: 'W9721Q01.DBF',
          }),
        ],
        ignoreLineOneNo1CrossingsWhenDbfPresent: true,
        sourceKind: 'directory',
      },
    });
  });

  it('keeps RFID output at the bottom only when it was already being followed', async () => {
    const listenerConfig: SystemConfiguration = {
      ...config,
      dataSources: [{
        enabled: true,
        id: 'source-rfid-listener',
        name: 'RFID Listener',
        rfidDecoderConfig: { isListening: true, listenPort: 11113 },
        type: 'timing-rfid-decoder',
      }],
    };
    const renderWithOutput = async (output: string): Promise<void> => {
      await act(async () => {
        root.render(
          <SystemPage
            config={listenerConfig}
            onCreateSource={vi.fn()}
            onDeleteSource={vi.fn()}
            onFetchApicalDataNow={vi.fn()}
            onLoadApicalEvents={vi.fn()}
            onReprocessApicalData={vi.fn()}
            onSaveLocalStorageDirectoryPath={vi.fn()}
            onSaveSource={vi.fn()}
            rfidDecoderOutput={{ 'source-rfid-listener': output }}
          />,
        );
      });
    };

    await renderWithOutput('initial output');
    const output: HTMLTextAreaElement = container.querySelector('[aria-label="RFID Decoder Received Data source-rfid-listener"]') as HTMLTextAreaElement;
    let scrollHeight: number = 300;
    Object.defineProperties(output, {
      clientHeight: { configurable: true, value: 100 },
      scrollHeight: { configurable: true, get: (): number => scrollHeight },
      scrollTop: { configurable: true, value: 200, writable: true },
    });

    scrollHeight = 400;
    await renderWithOutput('initial output\nnext output');
    expect(output.scrollTop).toBe(400);

    output.scrollTop = 80;
    await act(async () => {
      output.dispatchEvent(new Event('scroll', { bubbles: true }));
    });
    scrollHeight = 500;
    await renderWithOutput('initial output\nnext output\nlatest output');
    expect(output.scrollTop).toBe(80);
  });
});
