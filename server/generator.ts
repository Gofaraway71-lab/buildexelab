import type { DesktopConfig, GeneratedFilePreview } from '../src/types/packager.js';

export function sanitizeExecutableName(name: string): string {
  const cleaned = (name || 'MyApp').replace(/[^a-zA-Z0-9._ -]/g, '').trim();
  return cleaned || 'MyApp';
}

export function generateElectronMainCjs(config: DesktopConfig): string {
  const safeTitle = JSON.stringify(config.windowTitle || config.productName || 'MyApp');
  const safeAppId = JSON.stringify(config.appId || 'com.winforge.myapp');
  const entryRel =
    config.outputDir === '.' ? '../index.html' : `../${config.outputDir.replace(/^\/+|\/+$/g, '')}/index.html`;

  return `'use strict';

const { app, BrowserWindow, Menu, shell, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');

const APP_TITLE = ${safeTitle};
const IS_DEV = Boolean(process.env.ELECTRON_START_URL);

let mainWindow = null;
${
  config.singleInstance
    ? `
// Enforce single application instance on Windows
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}
`
    : ''
}
function resolveAppIcon() {
  const candidates = [
    path.join(process.resourcesPath, 'icon.ico'),
    path.join(__dirname, '../build/icon.ico'),
    path.join(__dirname, 'icon.ico'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return undefined;
}

function buildApplicationMenu() {
  const template = [
    {
      label: 'File',
      submenu: [{ role: 'quit', label: 'Exit' }],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Window',
      submenu: [{ role: 'minimize' }, { role: 'close' }],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    title: APP_TITLE,
    width: ${Math.max(640, Number(config.width) || 1360)},
    height: ${Math.max(480, Number(config.height) || 860)},
    minWidth: ${Math.max(360, Number(config.minWidth) || 960)},
    minHeight: ${Math.max(320, Number(config.minHeight) || 640)},
    show: false,
    autoHideMenuBar: ${Boolean(config.autoHideMenuBar)},
    backgroundColor: '#F8FAFC',
    icon: resolveAppIcon(),
    resizable: ${Boolean(config.resizable)},
    minimizable: ${Boolean(config.minimizable)},
    maximizable: ${Boolean(config.maximizable)},
    closable: ${Boolean(config.closable)},
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: ${Boolean(config.contextIsolation)},
      nodeIntegration: ${Boolean(config.nodeIntegration)},
      sandbox: ${Boolean(config.sandbox)},
      webSecurity: ${Boolean(config.webSecurity)},
      allowRunningInsecureContent: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    if (mainWindow) mainWindow.show();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    const isLocalFile = targetUrl.startsWith('file://');
    const isDevTarget = IS_DEV && targetUrl.startsWith(process.env.ELECTRON_START_URL);
    if (!isLocalFile && !isDevTarget) {
      event.preventDefault();
      if (targetUrl.startsWith('https://') || targetUrl.startsWith('http://')) {
        shell.openExternal(targetUrl);
      }
    }
  });

  if (IS_DEV) {
    mainWindow.loadURL(process.env.ELECTRON_START_URL);
  } else {
    const indexPath = path.join(__dirname, ${JSON.stringify(entryRel)});
    mainWindow.loadFile(indexPath);
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

ipcMain.handle('desktop:get-info', () => ({
  name: app.getName(),
  version: app.getVersion(),
  platform: process.platform,
  arch: process.arch,
  electron: process.versions.electron,
  isPackaged: app.isPackaged,
}));

ipcMain.handle('desktop:window-action', (_event, action) => {
  if (!mainWindow) return false;
  if (action === 'minimize') mainWindow.minimize();
  else if (action === 'maximize') {
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  } else if (action === 'close') mainWindow.close();
  return mainWindow ? mainWindow.isMaximized() : false;
});

app.whenReady().then(() => {
  app.setAppUserModelId(${safeAppId});
  buildApplicationMenu();
  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
`;
}

export function generatePreloadCjs(): string {
  return `'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktopApp', {
  getInfo: () => ipcRenderer.invoke('desktop:get-info'),
  minimize: () => ipcRenderer.invoke('desktop:window-action', 'minimize'),
  toggleMaximize: () => ipcRenderer.invoke('desktop:window-action', 'maximize'),
  close: () => ipcRenderer.invoke('desktop:window-action', 'close'),
});
`;
}

export function sanitizePathSegment(name: string, fallback: string): string {
  const cleaned = (name || fallback).replace(/[^a-zA-Z0-9._ -]/g, '').trim();
  return cleaned || fallback;
}

export function generateElectronBuilderYml(config: DesktopConfig, isLinuxHost = true): string {
  const arch = config.architecture === 'arm64' ? 'arm64' : 'x64';
  const productName = sanitizeExecutableName(config.productName || config.appName || 'MyApp');
  const shortcutName = sanitizePathSegment(config.shortcutName || productName, productName);
  const startMenuFolder = sanitizePathSegment(config.startMenuFolder || productName, productName);
  const licenseFile = sanitizePathSegment(config.licenseFileName || 'license.txt', 'license.txt');
  const outPattern =
    config.outputDir === '.'
      ? '  - "**/*"\n  - "!node_modules/**"\n  - "!release/**"\n  - "!src/**"\n  - "!server/**"\n  - "!server.ts"'
      : `  - ${config.outputDir.replace(/^\/+|\/+$/g, '')}/**/*\n  - electron/**/*\n  - build/icon.ico\n  - package.json\n  - "!**/node_modules/**"`;

  return `appId: ${config.appId || 'com.winforge.myapp'}
productName: ${productName}
copyright: Copyright © ${new Date().getFullYear()} ${config.author || productName}

directories:
  output: release
  buildResources: build

files:
${outPattern}

asar: true

win:
  target:
    - target: nsis
      arch:
        - ${arch}
  icon: build/icon.ico
  executableName: ${productName}
  artifactName: "${productName}-Setup.\${ext}"
  signAndEditExecutable: ${!isLinuxHost}

nsis:
  oneClick: false
  perMachine: ${Boolean(config.perMachine)}
  allowElevation: true
  allowToChangeInstallationDirectory: ${Boolean(config.allowToChangeInstallationDirectory)}
  createDesktopShortcut: ${Boolean(config.createDesktopShortcut)}
  createStartMenuShortcut: ${Boolean(config.createStartMenuShortcut)}
  menuCategory: ${config.useStartMenuSubfolder ? JSON.stringify(startMenuFolder) : 'false'}
  shortcutName: ${JSON.stringify(shortcutName)}
  uninstallDisplayName: ${JSON.stringify(productName)}${config.includeLicense ? `\n  license: build/${licenseFile}` : ''}
  installerIcon: build/icon.ico
  uninstallerIcon: build/icon.ico
  installerHeaderIcon: build/icon.ico
  script: build/installer.nsi
  warningsAsErrors: false
  deleteAppDataOnUninstall: false
  runAfterFinish: ${Boolean(config.runAfterFinish)}
`;
}

export function generateNsisScript(config: DesktopConfig, licenseAbsPath?: string): string {
  const arch = config.architecture === 'arm64' ? 'arm64' : 'x64';
  const isAllUsers = Boolean(config.perMachine);
  const regRoot = isAllUsers ? 'HKLM' : 'HKCU';
  const shellCtx = isAllUsers ? 'all' : 'current';
  const execLevel = isAllUsers ? 'admin' : 'user';
  const productName = sanitizeExecutableName(config.productName || config.appName || 'MyApp');
  const shortcutName = sanitizePathSegment(config.shortcutName || productName, productName);
  const startMenuFolder = sanitizePathSegment(config.startMenuFolder || productName, productName);
  const useSubfolder = config.useStartMenuSubfolder !== false;
  const defaultDir = isAllUsers
    ? '$PROGRAMFILES64\\${PRODUCT_FILENAME}'
    : '$LOCALAPPDATA\\Programs\\${PRODUCT_FILENAME}';
  const licensePath = licenseAbsPath || `build/${sanitizePathSegment(config.licenseFileName || 'license.txt', 'license.txt')}`;

  const startMenuInstallLines = config.createStartMenuShortcut
    ? useSubfolder
      ? `CreateDirectory "$SMPROGRAMS\\${startMenuFolder}"\n  CreateShortCut "$SMPROGRAMS\\${startMenuFolder}\\${shortcutName}.lnk" "$INSTDIR\\\${PRODUCT_FILENAME}.exe" "" "$INSTDIR\\app-icon.ico" 0\n  CreateShortCut "$SMPROGRAMS\\${startMenuFolder}\\Uninstall ${shortcutName}.lnk" "$INSTDIR\\Uninstall \${PRODUCT_FILENAME}.exe" "" "$INSTDIR\\app-icon.ico" 0`
      : `CreateShortCut "$SMPROGRAMS\\${shortcutName}.lnk" "$INSTDIR\\\${PRODUCT_FILENAME}.exe" "" "$INSTDIR\\app-icon.ico" 0`
    : '; Start Menu shortcut disabled';

  const startMenuUninstallLines = useSubfolder
    ? `RMDir /r "$SMPROGRAMS\\${startMenuFolder}"`
    : `Delete "$SMPROGRAMS\\${shortcutName}.lnk"`;

  return `!include "MUI2.nsh"
!include "x64.nsh"
!include "LogicLib.nsh"

Unicode true
Name "\${PRODUCT_NAME} \${VERSION}"
InstallDir "${defaultDir}"
InstallDirRegKey ${regRoot} "Software\\\${PRODUCT_FILENAME}" "InstallLocation"
RequestExecutionLevel ${execLevel}
ShowInstDetails show
ShowUninstDetails show

!define MUI_ABORTWARNING
${
  config.runAfterFinish
    ? `!define MUI_FINISHPAGE_RUN "$INSTDIR\\\${PRODUCT_FILENAME}.exe"\n!define MUI_FINISHPAGE_RUN_TEXT "Launch \${PRODUCT_NAME}"`
    : ''
}

!insertmacro MUI_PAGE_WELCOME
${config.includeLicense ? `!insertmacro MUI_PAGE_LICENSE "${licensePath}"` : '; License agreement page disabled'}
${config.allowToChangeInstallationDirectory ? '!insertmacro MUI_PAGE_DIRECTORY' : '; Installation directory fixed to default'}
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "English"

Function .onInit
  \${IfNot} \${RunningX64}
    MessageBox MB_OK|MB_ICONSTOP "\${PRODUCT_NAME} requires 64-bit Windows 10 or Windows 11 (${arch})."
    Abort
  \${EndIf}
  SetRegView 64
FunctionEnd

Section "Install"
  SetShellVarContext ${shellCtx}
  SetOutPath "$INSTDIR"

  InitPluginsDir
  !ifdef APP_ARM64
    File "/oname=$PLUGINSDIR\\app-arm64.7z" "\${APP_ARM64}"
    Nsis7z::Extract "$PLUGINSDIR\\app-arm64.7z"
    Delete "$PLUGINSDIR\\app-arm64.7z"
  !else
    File "/oname=$PLUGINSDIR\\app-64.7z" "\${APP_64}"
    Nsis7z::Extract "$PLUGINSDIR\\app-64.7z"
    Delete "$PLUGINSDIR\\app-64.7z"
  !endif

  !ifdef MUI_ICON
    File "/oname=$INSTDIR\\app-icon.ico" "\${MUI_ICON}"
  !endif

  ${config.includeUninstaller ? 'WriteUninstaller "$INSTDIR\\Uninstall ${PRODUCT_FILENAME}.exe"' : '; Uninstaller disabled'}

  ${
    config.createDesktopShortcut
      ? `CreateShortCut "$DESKTOP\\${shortcutName}.lnk" "$INSTDIR\\\${PRODUCT_FILENAME}.exe" "" "$INSTDIR\\app-icon.ico" 0`
      : '; Desktop shortcut disabled'
  }

  ${startMenuInstallLines}

  WriteRegStr ${regRoot} "Software\\\${PRODUCT_FILENAME}" "InstallLocation" "$INSTDIR"
  WriteRegStr ${regRoot} "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\\${APP_GUID}" "DisplayName" "\${UNINSTALL_DISPLAY_NAME}"
  WriteRegStr ${regRoot} "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\\${APP_GUID}" "DisplayVersion" "\${VERSION}"
  WriteRegStr ${regRoot} "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\\${APP_GUID}" "Publisher" "\${COMPANY_NAME}"
  WriteRegStr ${regRoot} "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\\${APP_GUID}" "InstallLocation" "$INSTDIR"
  WriteRegStr ${regRoot} "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\\${APP_GUID}" "DisplayIcon" "$INSTDIR\\app-icon.ico"
  WriteRegStr ${regRoot} "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\\${APP_GUID}" "UninstallString" '"$INSTDIR\\Uninstall \${PRODUCT_FILENAME}.exe"'
  WriteRegDWORD ${regRoot} "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\\${APP_GUID}" "NoModify" 1
  WriteRegDWORD ${regRoot} "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\\${APP_GUID}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  SetShellVarContext ${shellCtx}
  SetRegView 64

  Delete "$DESKTOP\\${shortcutName}.lnk"
  ${startMenuUninstallLines}

  DeleteRegKey ${regRoot} "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\\${APP_GUID}"
  DeleteRegKey ${regRoot} "Software\\\${PRODUCT_FILENAME}"

  RMDir /r "$INSTDIR"
SectionEnd
`;
}

export function generatePackageJsonSnippet(config: DesktopConfig): string {
  const arch = config.architecture === 'arm64' ? 'arm64' : 'x64';
  const safePkgName =
    (config.appName || 'my-desktop-app')
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'my-desktop-app';

  return JSON.stringify(
    {
      name: safePkgName,
      version: config.version || '1.0.0',
      description: config.description || 'Standalone Windows desktop application.',
      author: config.author || 'Desktop App Author',
      main: 'electron/main.cjs',
      scripts: {
        build: 'vite build',
        'electron:dev': 'electron .',
        'electron:pack': `vite build && electron-builder --win --${arch} --dir --config electron-builder.yml`,
        'dist:win': `vite build && electron-builder --win nsis --${arch} --config electron-builder.yml`,
      },
      devDependencies: {
        electron: '^45.5.0',
        'electron-builder': '^26.18.0',
      },
    },
    null,
    2
  );
}

export function generateWindowsBatchScript(config: DesktopConfig): string {
  const arch = config.architecture === 'arm64' ? 'arm64' : 'x64';
  const productName = sanitizeExecutableName(config.productName || config.appName || 'MyApp');
  return `@echo off
setlocal
echo ===================================================
echo Building ${productName} Windows (${arch}) Desktop Application
echo ===================================================
echo.
echo [1/3] Installing dependencies...
call npm install
if errorlevel 1 exit /b 1

echo.
echo [2/3] Building production web bundle...
call npm run build
if errorlevel 1 exit /b 1

echo.
echo [3/3] Packaging Windows ${arch} NSIS installer (.exe)...
call npx electron-builder --win nsis --${arch} --config electron-builder.yml
if errorlevel 1 exit /b 1

echo.
echo Build complete! Output written to release\\${productName}-Setup.exe
pause
`;
}

export function generateAllConfigPreviews(config: DesktopConfig): GeneratedFilePreview[] {
  const licenseFile = sanitizePathSegment(config.licenseFileName || 'license.txt', 'license.txt');
  const previews: GeneratedFilePreview[] = [
    {
      filename: 'electron/main.cjs',
      language: 'javascript',
      description:
        'Secure Electron main process with contextIsolation, disabled Node integration, offline file:// loading, and native window controls.',
      content: generateElectronMainCjs(config),
    },
    {
      filename: 'electron/preload.cjs',
      language: 'javascript',
      description:
        'Isolated preload script exposing safe window control and version IPC methods through contextBridge.',
      content: generatePreloadCjs(),
    },
    {
      filename: 'electron-builder.yml',
      language: 'yaml',
      description: `Windows 10/11 (${(config.architecture || 'x64').toUpperCase()}) NSIS installer configuration with custom install directory, Desktop & Start Menu shortcuts, license agreement, and uninstaller.`,
      content: generateElectronBuilderYml(config, false),
    },
    {
      filename: 'build/installer.nsi',
      language: 'text',
      description:
        'NSIS MUI2 installer script configuring custom shortcut names, Start Menu folder hierarchy, optional license page, and Windows uninstaller registration.',
      content: generateNsisScript(config),
    },
    {
      filename: 'package.json (Electron fields)',
      language: 'json',
      description:
        'Application metadata, main process entry point, Electron devDependencies, and Windows build scripts.',
      content: generatePackageJsonSnippet(config),
    },
    {
      filename: 'build-windows.bat',
      language: 'batch',
      description:
        'One-click Windows build script to reproduce or sign the installer locally on Windows 10 or Windows 11.',
      content: generateWindowsBatchScript(config),
    },
  ];

  if (config.includeLicense) {
    previews.splice(4, 0, {
      filename: `build/${licenseFile}`,
      language: 'text',
      description: 'End-user license agreement displayed inside the NSIS installer wizard before installation.',
      content: config.licenseContent || '',
    });
  }

  return previews;
}
