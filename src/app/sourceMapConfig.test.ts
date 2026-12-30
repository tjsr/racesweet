import { readFile } from 'node:fs/promises';
import { matchesGlob } from 'node:path';

import { mainConfig } from '../../webpack.main.config.ts';
import { rendererConfig } from '../../webpack.renderer.config.ts';

describe('source map configuration', () => {
  it('installs source-map stack remapping in every Electron entry point', async () => {
    const [mainEntry, preloadEntry, rendererEntry] = await Promise.all([
      readFile('src/app/index.ts', 'utf-8'),
      readFile('src/app/preload.ts', 'utf-8'),
      readFile('src/app/renderer.ts', 'utf-8'),
    ]);

    expect(mainEntry).toMatch(/import ["']\.\/runtimeSourceMaps\.ts["'];/);
    expect(preloadEntry).toMatch(/import ["']\.\/runtimeSourceMaps\.ts["'];/);
    expect(rendererEntry).toMatch(/import ["']\.\/runtimeSourceMaps\.ts["'];/);
  });

  it('emits full source maps for Electron main and renderer bundles', () => {
    expect(mainConfig.devtool).toBe('source-map');
    expect(rendererConfig.devtool).toBe('source-map');
  });

  it('lets the Electron Main debugger discover Forge CommonJS and JavaScript bundles', async () => {
    const launch: {
      configurations: Array<{
        name: string;
        sourceMaps?: boolean;
        autoAttachChildProcesses?: boolean;
        outFiles?: string[];
      }>;
      compounds: Array<{ name: string; configurations: string[] }>;
    } = JSON.parse(await readFile('.vscode/launch.json', 'utf-8'));
    const main = launch.configurations.find((configuration) => configuration.name === 'Electron Main');
    const outputPatterns = main?.outFiles?.map((pattern) => pattern.replace('${workspaceFolder}/', '')) ?? [];

    expect(main?.sourceMaps).toBe(true);
    expect(main?.autoAttachChildProcesses).toBe(true);
    expect(outputPatterns.some((pattern) => matchesGlob('.webpack/main/index.cjs', pattern))).toBe(true);
    expect(outputPatterns.some((pattern) => matchesGlob('.webpack/renderer/main_window/index.js', pattern))).toBe(true);
    expect(launch.compounds.find((compound) => compound.name === 'Electron All')?.configurations).toContain('Electron Main');
  });

  it('resolves TypeScript files after NodeNext import extension rewriting', () => {
    expect(mainConfig.resolve?.extensionAlias).toEqual({
      '.js': ['.js', '.ts', '.tsx'],
      '.jsx': ['.jsx', '.tsx'],
    });
    expect(rendererConfig.resolve?.extensionAlias).toEqual({
      '.js': ['.js', '.ts', '.tsx'],
      '.jsx': ['.jsx', '.tsx'],
    });
  });

  it('keeps TypeScript source maps enabled for loader input', async () => {
    const tsconfig = await readFile('tsconfig.json', 'utf-8');

    expect(tsconfig).toContain('"sourceMap": true');
  });
});
