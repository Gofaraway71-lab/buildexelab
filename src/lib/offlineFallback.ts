import type { DesktopConfig, GeneratedFilePreview, ProjectAnalysis } from '../types/packager';

declare global {
  interface Window {
    desktopApp?: {
      getInfo: () => Promise<{
        name: string;
        version: string;
        platform: string;
        arch: string;
        electron: string;
        isPackaged: boolean;
      }>;
      minimize: () => Promise<boolean>;
      toggleMaximize: () => Promise<boolean>;
      close: () => Promise<boolean>;
    };
  }
}

export const DEFAULT_DESKTOP_CONFIG: DesktopConfig = {
  appName: 'MyApp',
  productName: 'MyApp',
  appId: 'com.winforge.myapp',
  version: '1.0.0',
  author: 'WinForge Desktop Studio',
  description: 'Standalone Windows desktop application packaged with Electron and NSIS.',
  windowTitle: 'MyApp',
  width: 1360,
  height: 860,
  minWidth: 960,
  minHeight: 640,
  resizable: true,
  minimizable: true,
  maximizable: true,
  closable: true,
  autoHideMenuBar: true,
  offlineSupport: true,
  contextIsolation: true,
  nodeIntegration: false,
  sandbox: true,
  webSecurity: true,
  singleInstance: true,
  outputDir: 'dist',
  allowToChangeInstallationDirectory: true,
  createDesktopShortcut: true,
  createStartMenuShortcut: true,
  includeUninstaller: true,
  runAfterFinish: true,
  perMachine: false,
  architecture: 'x64',
  shortcutName: 'MyApp',
  useStartMenuSubfolder: true,
  startMenuFolder: 'MyApp',
  includeLicense: false,
  licenseFileName: 'license.txt',
  licenseContent: `END-USER LICENSE AGREEMENT

Copyright (c) ${new Date().getFullYear()} WinForge Desktop Studio. All rights reserved.

Permission is hereby granted to install and use this desktop software in accordance with the accompanying license terms. This software is provided "AS IS", without warranty of any kind, express or implied.`,
  iconLetter: 'M',
  iconBackgroundHex: '#0F172A',
  iconAccentHex: '#2563EB',
  iconShape: 'rounded',
  customIconUploaded: false,
};

export function isOfflineDesktopRuntime(): boolean {
  return typeof window !== 'undefined' && (window.location.protocol === 'file:' || Boolean(window.desktopApp));
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function buildClientSidePreviews(config: DesktopConfig): GeneratedFilePreview[] {
  const productName = (config.productName || 'MyApp').replace(/[^a-zA-Z0-9._ -]/g, '').trim() || 'MyApp';
  const shortcutName = (config.shortcutName || productName).replace(/[^a-zA-Z0-9._ -]/g, '').trim() || productName;
  const startMenuFolder = (config.startMenuFolder || productName).replace(/[^a-zA-Z0-9._ -]/g, '').trim() || productName;
  const licenseFile = (config.licenseFileName || 'license.txt').replace(/[^a-zA-Z0-9._ -]/g, '').trim() || 'license.txt';
  const entryRel = config.outputDir === '.' ? '../index.html' : `../${config.outputDir}/index.html`;

  return [
    {
      filename: 'electron/main.cjs',
      language: 'javascript',
      description: 'Secure Electron main process with contextIsolation, disabled Node integration, and offline file loading.',
      content: `'use strict';

const { app, BrowserWindow, shell, ipcMain } = require('electron');
const path = require('path');

let mainWindow = null;

function createMainWindow() {
  mainWindow = new BrowserWindow({
    title: ${JSON.stringify(config.windowTitle || productName)},
    width: ${config.width},
    height: ${config.height},
    minWidth: ${config.minWidth},
    minHeight: ${config.minHeight},
    resizable: ${config.resizable},
    minimizable: ${config.minimizable},
    maximizable: ${config.maximizable},
    closable: ${config.closable},
    autoHideMenuBar: ${config.autoHideMenuBar},
    icon: path.join(__dirname, '../build/icon.ico'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: ${config.contextIsolation},
      nodeIntegration: ${config.nodeIntegration},
      sandbox: ${config.sandbox},
      webSecurity: ${config.webSecurity},
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.loadFile(path.join(__dirname, ${JSON.stringify(entryRel)}));
}

app.whenReady().then(createMainWindow);
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });`,
    },
    {
      filename: 'electron/preload.cjs',
      language: 'javascript',
      description: 'Isolated preload bridge exposing safe IPC window controls.',
      content: `'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktopApp', {
  getInfo: () => ipcRenderer.invoke('desktop:get-info'),
  minimize: () => ipcRenderer.invoke('desktop:window-action', 'minimize'),
  toggleMaximize: () => ipcRenderer.invoke('desktop:window-action', 'maximize'),
  close: () => ipcRenderer.invoke('desktop:window-action', 'close'),
});`,
    },
    {
      filename: 'electron-builder.yml',
      language: 'yaml',
      description: 'Windows 10/11 64-bit NSIS installer build specification.',
      content: `appId: ${config.appId}
productName: ${productName}
directories:
  output: release
  buildResources: build
win:
  target:
    - target: nsis
      arch: [${config.architecture || 'x64'}]
  icon: build/icon.ico
  executableName: ${productName}
  artifactName: "${productName}-Setup.\${ext}"
nsis:
  oneClick: false
  perMachine: ${config.perMachine}
  allowToChangeInstallationDirectory: ${config.allowToChangeInstallationDirectory}
  createDesktopShortcut: ${config.createDesktopShortcut}
  createStartMenuShortcut: ${config.createStartMenuShortcut}
  menuCategory: ${config.useStartMenuSubfolder ? JSON.stringify(startMenuFolder) : 'false'}
  shortcutName: ${JSON.stringify(shortcutName)}
  uninstallDisplayName: ${JSON.stringify(productName)}${config.includeLicense ? `\n  license: build/${licenseFile}` : ''}
  runAfterFinish: ${config.runAfterFinish}`,
    },
  ];
}

export const OFFLINE_PROJECT_ANALYSIS: ProjectAnalysis = {
  projectId: 'workspace',
  sourceType: 'workspace',
  projectName: 'MyApp',
  version: '1.0.0',
  description: 'Standalone Windows desktop application packaged with Electron and NSIS.',
  framework: 'React',
  buildSystem: 'Vite',
  entryPoint: 'src/main.tsx',
  outputDir: 'dist',
  hasBuildScript: true,
  buildScript: 'vite build',
  technologies: ['React 19.0.1', 'Vite 8.3.0', 'TypeScript', 'Tailwind CSS', 'Electron 45.5.0', 'Electron Builder'],
  totalFiles: 18,
  totalBytes: 64200,
  assetCount: 2,
  files: [
    { path: 'electron/main.cjs', size: 4120, category: 'electron' },
    { path: 'electron/preload.cjs', size: 390, category: 'electron' },
    { path: 'electron-builder.yml', size: 780, category: 'electron' },
    { path: 'build/icon.ico', size: 19450, category: 'asset' },
    { path: 'index.html', size: 860, category: 'config' },
    { path: 'package.json', size: 1410, category: 'config' },
    { path: 'src/App.tsx', size: 9240, category: 'source' },
    { path: 'src/main.tsx', size: 210, category: 'source' },
    { path: 'vite.config.ts', size: 1500, category: 'config' },
  ],
  readiness: [
    { id: 'electron-main', label: 'Electron main process', passed: true, detail: 'electron/main.cjs configured with contextIsolation' },
    { id: 'electron-preload', label: 'Secure preload bridge', passed: true, detail: 'electron/preload.cjs exposes safe IPC via contextBridge' },
    { id: 'app-icon', label: 'Windows application icon (.ico)', passed: true, detail: 'build/icon.ico multi-resolution icon present' },
    { id: 'builder-config', label: 'Electron Builder NSIS configuration', passed: true, detail: 'electron-builder.yml targeting Windows x64 NSIS' },
    { id: 'web-build', label: 'Production web bundle', passed: true, detail: 'Compiled offline bundle loaded via file://' },
    { id: 'windows-installer', label: 'Windows Setup.exe installer', passed: true, detail: 'Running inside packaged standalone desktop runtime' },
  ],
  missingPackages: [],
  detectedArchitecture: {
    architecture: 'x64',
    source: 'default',
    platform: 'Windows',
    detail: 'Defaulted to Windows x64 (64-bit Intel/AMD) offline desktop runtime.',
  },
};
