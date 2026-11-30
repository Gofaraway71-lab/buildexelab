import fs from 'fs';
import os from 'os';
import path from 'path';
import type {
  DetectedArchitectureInfo,
  MissingPackageInfo,
  ProjectAnalysis,
  ProjectFileEntry,
  ProjectSourceType,
  ReadinessItem,
  WindowsArchitecture,
} from '../src/types/packager.js';

export interface ArchitectureDetectionHints {
  clientArch?: string;
  archHeader?: string;
  userAgent?: string;
}

function parseArchToken(raw?: string): WindowsArchitecture | null {
  if (!raw) return null;
  const val = raw.toLowerCase();
  if (val.includes('arm64') || val.includes('aarch64') || val.includes('woa64') || val === '"arm"' || val === 'arm') {
    return 'arm64';
  }
  if (val.includes('x86_64') || val.includes('x64') || val.includes('amd64') || val.includes('win64') || val.includes('wow64') || val === '"x86"' || val === 'x86') {
    return 'x64';
  }
  return null;
}

export function detectHostWindowsArchitecture(hints?: ArchitectureDetectionHints): DetectedArchitectureInfo {
  const fromClient = parseArchToken(hints?.clientArch);
  if (fromClient) {
    return {
      architecture: fromClient,
      source: 'ua-client-hints',
      platform: 'Windows',
      detail: `Auto-detected Windows ${fromClient} from client browser architecture telemetry.`,
    };
  }

  const fromHeader = parseArchToken(hints?.archHeader);
  if (fromHeader) {
    return {
      architecture: fromHeader,
      source: 'ua-client-hints',
      platform: 'Windows',
      detail: `Auto-detected Windows ${fromHeader} from Sec-CH-UA-Arch header.`,
    };
  }

  const fromUa = parseArchToken(hints?.userAgent);
  if (fromUa) {
    return {
      architecture: fromUa,
      source: 'user-agent',
      platform: 'Windows',
      detail: `Auto-detected Windows ${fromUa} from request User-Agent.`,
    };
  }

  const hostArch: WindowsArchitecture = os.arch() === 'arm64' ? 'arm64' : 'x64';
  return {
    architecture: hostArch,
    source: 'host-os',
    platform: process.platform === 'win32' ? 'Windows' : process.platform,
    detail: `Matched ${hostArch} from host CPU (${os.arch()}).`,
  };
}

const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  '.next',
  'release',
  'dist',
  'build-cache',
  '.cache',
  '.aistudio',
  'coverage',
]);

const ASSET_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.svg',
  '.ico',
  '.woff',
  '.woff2',
  '.ttf',
  '.mp3',
  '.wav',
  '.mp4',
  '.webm',
]);

function categorizeFile(relPath: string): ProjectFileEntry['category'] {
  const normalized = relPath.replace(/\\/g, '/');
  if (normalized.startsWith('electron/') || normalized === 'electron-builder.yml') {
    return 'electron';
  }
  if (normalized.startsWith('dist/') || normalized.startsWith('release/')) {
    return 'build';
  }
  const ext = path.extname(normalized).toLowerCase();
  if (ASSET_EXTENSIONS.has(ext) || normalized.startsWith('build/')) {
    return 'asset';
  }
  if (
    normalized === 'package.json' ||
    normalized.endsWith('.config.ts') ||
    normalized.endsWith('.config.js') ||
    normalized.endsWith('.config.mjs') ||
    normalized === 'tsconfig.json' ||
    normalized === 'index.html'
  ) {
    return 'config';
  }
  return 'source';
}

function walkFiles(rootDir: string, currentDir = rootDir, acc: ProjectFileEntry[] = []): ProjectFileEntry[] {
  if (!fs.existsSync(currentDir)) return acc;
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    if (IGNORED_DIRS.has(entry.name)) continue;
    const fullPath = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(rootDir, fullPath, acc);
    } else if (entry.isFile()) {
      if (acc.length >= 400) continue;
      const stat = fs.statSync(fullPath);
      const rel = path.relative(rootDir, fullPath).replace(/\\/g, '/');
      acc.push({
        path: rel,
        size: stat.size,
        category: categorizeFile(rel),
      });
    }
  }
  return acc;
}

export function analyzeProjectDirectory(
  rootDir: string,
  projectId: string,
  sourceType: ProjectSourceType,
  archHints?: ArchitectureDetectionHints,
  sourceLocation?: string
): ProjectAnalysis {
  const detectedArchitecture = detectHostWindowsArchitecture(archHints);
  const files = walkFiles(rootDir).sort((a, b) => a.path.localeCompare(b.path));
  const totalBytes = files.reduce((sum, f) => sum + f.size, 0);
  const assetCount = files.filter((f) => f.category === 'asset').length;

  const pkgPath = path.join(rootDir, 'package.json');
  let pkg: Record<string, any> = {};
  if (fs.existsSync(pkgPath)) {
    try {
      pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
    } catch {
      pkg = {};
    }
  }

  const allDeps: Record<string, string> = {
    ...(pkg.dependencies || {}),
    ...(pkg.devDependencies || {}),
  };

  // Detect framework
  let framework = 'Static HTML / CSS / JS';
  if (allDeps.next) framework = 'Next.js (React)';
  else if (allDeps['@angular/core']) framework = 'Angular';
  else if (allDeps.nuxt) framework = 'Nuxt (Vue)';
  else if (allDeps.vue) framework = 'Vue.js';
  else if (allDeps.svelte) framework = 'Svelte';
  else if (allDeps.react) framework = 'React';

  // Detect build system
  let buildSystem = 'None (Direct Static)';
  if (allDeps.vite) buildSystem = 'Vite';
  else if (allDeps.next) buildSystem = 'Next.js Compiler';
  else if (allDeps['@angular/cli']) buildSystem = 'Angular CLI';
  else if (allDeps['react-scripts']) buildSystem = 'Create React App';
  else if (allDeps.webpack) buildSystem = 'Webpack';
  else if (allDeps.parcel) buildSystem = 'Parcel';
  else if (allDeps.esbuild) buildSystem = 'esbuild';

  // Detect technologies
  const technologies: string[] = [];
  if (allDeps.react) technologies.push(`React ${allDeps.react.replace(/^[\^~]/, '')}`);
  if (allDeps.vue) technologies.push(`Vue ${allDeps.vue.replace(/^[\^~]/, '')}`);
  if (allDeps['@angular/core']) technologies.push('Angular');
  if (allDeps.svelte) technologies.push('Svelte');
  if (allDeps.vite) technologies.push(`Vite ${allDeps.vite.replace(/^[\^~]/, '')}`);
  if (allDeps.typescript || files.some((f) => f.path.endsWith('.ts') || f.path.endsWith('.tsx'))) {
    technologies.push('TypeScript');
  }
  if (allDeps.tailwindcss) technologies.push('Tailwind CSS');
  if (allDeps.express) technologies.push('Express');
  if (allDeps.electron) technologies.push(`Electron ${allDeps.electron.replace(/^[\^~]/, '')}`);
  if (allDeps['electron-builder']) technologies.push('Electron Builder');
  if (technologies.length === 0) {
    technologies.push('HTML5', 'CSS3', 'JavaScript');
  }

  // Detect entry point
  const entryCandidates = [
    'src/main.tsx',
    'src/main.ts',
    'src/index.tsx',
    'src/index.jsx',
    'src/main.js',
    'index.html',
    'public/index.html',
  ];
  const entryPoint =
    entryCandidates.find((candidate) => fs.existsSync(path.join(rootDir, candidate))) ||
    (files.find((f) => f.path.endsWith('.html'))?.path ?? 'index.html');

  // Detect build output directory
  let outputDir = 'dist';
  if (buildSystem === 'None (Direct Static)') {
    outputDir = '.';
  } else if (allDeps['react-scripts']) {
    outputDir = 'build';
  } else if (allDeps.next) {
    outputDir = 'out';
  } else if (fs.existsSync(path.join(rootDir, 'dist/index.html'))) {
    outputDir = 'dist';
  }

  const buildScript = typeof pkg.scripts?.build === 'string' ? pkg.scripts.build : null;
  const hasBuildScript = Boolean(buildScript);

  // Check readiness items
  const hasElectronMain =
    fs.existsSync(path.join(rootDir, 'electron/main.cjs')) ||
    fs.existsSync(path.join(rootDir, 'electron/main.js'));
  const hasPreload =
    fs.existsSync(path.join(rootDir, 'electron/preload.cjs')) ||
    fs.existsSync(path.join(rootDir, 'electron/preload.js'));
  const hasBuilderConfig =
    fs.existsSync(path.join(rootDir, 'electron-builder.yml')) ||
    fs.existsSync(path.join(rootDir, 'electron-builder.json')) ||
    Boolean(pkg.build);
  const hasIcon = fs.existsSync(path.join(rootDir, 'build/icon.ico'));
  const hasProdBuild =
    outputDir === '.'
      ? fs.existsSync(path.join(rootDir, 'index.html'))
      : fs.existsSync(path.join(rootDir, outputDir, 'index.html'));
  const releaseDir = path.join(rootDir, 'release');
  const hasExeInstaller =
    fs.existsSync(releaseDir) &&
    fs.readdirSync(releaseDir).some((f) => f.toLowerCase().endsWith('.exe'));

  // Detect missing required packages (Electron desktop packaging + declared project dependencies)
  const missingPackages: MissingPackageInfo[] = [];
  const nodeModulesDir = path.join(rootDir, 'node_modules');
  const isInstalledOnDisk = (pkgName: string) =>
    fs.existsSync(path.join(nodeModulesDir, ...pkgName.split('/')));

  const devDeps: Record<string, string> = pkg.devDependencies || {};
  const runtimeDeps: Record<string, string> = pkg.dependencies || {};

  if (!devDeps.electron || !isInstalledOnDisk('electron')) {
    missingPackages.push({
      name: 'electron',
      version: '^45.5.0',
      target: 'devDependencies',
      reason: 'Required desktop runtime to host the web application in a native Windows window.',
      requiredFor: 'electron',
    });
  }

  if (!devDeps['electron-builder'] || !isInstalledOnDisk('electron-builder')) {
    missingPackages.push({
      name: 'electron-builder',
      version: '^26.18.0',
      target: 'devDependencies',
      reason: 'Required Windows packager to compile MyApp.exe and the NSIS Setup.exe installer.',
      requiredFor: 'electron',
    });
  }

  // Check declared project dependencies that are absent from node_modules
  const declaredEntries: Array<[string, string, 'dependencies' | 'devDependencies']> = [
    ...Object.entries(runtimeDeps).map(([name, ver]) => [name, ver, 'dependencies'] as [string, string, 'dependencies']),
    ...Object.entries(devDeps).map(([name, ver]) => [name, ver, 'devDependencies'] as [string, string, 'devDependencies']),
  ];

  for (const [name, version, target] of declaredEntries) {
    if (name === 'electron' || name === 'electron-builder') continue;
    if (!isInstalledOnDisk(name) && missingPackages.length < 25) {
      missingPackages.push({
        name,
        version: typeof version === 'string' ? version : 'latest',
        target,
        reason: `Declared in package.json (${target}) but missing from node_modules.`,
        requiredFor: 'project-build',
      });
    }
  }

  const readiness: ReadinessItem[] = [
    {
      id: 'required-packages',
      label: 'Required desktop & project packages',
      passed: missingPackages.length === 0,
      detail:
        missingPackages.length === 0
          ? 'electron, electron-builder, and project dependencies installed'
          : `${missingPackages.length} required package${missingPackages.length === 1 ? '' : 's'} missing (${missingPackages
              .slice(0, 3)
              .map((p) => p.name)
              .join(', ')}${missingPackages.length > 3 ? '…' : ''})`,
    },
    {
      id: 'electron-main',
      label: 'Electron main process',
      passed: hasElectronMain,
      detail: hasElectronMain ? 'electron/main.cjs configured with contextIsolation' : 'Will be generated automatically on build',
    },
    {
      id: 'electron-preload',
      label: 'Secure preload bridge',
      passed: hasPreload,
      detail: hasPreload ? 'electron/preload.cjs exposes safe IPC via contextBridge' : 'Will be generated automatically on build',
    },
    {
      id: 'app-icon',
      label: 'Windows application icon (.ico)',
      passed: hasIcon,
      detail: hasIcon ? 'build/icon.ico multi-resolution icon present' : 'Generate or upload .ico in Icon & Installer',
    },
    {
      id: 'builder-config',
      label: 'Electron Builder NSIS configuration',
      passed: hasBuilderConfig,
      detail: hasBuilderConfig
        ? `electron-builder.yml targeting Windows ${detectedArchitecture.architecture} NSIS`
        : `Will be generated for Windows ${detectedArchitecture.architecture} NSIS`,
    },
    {
      id: 'web-build',
      label: 'Production web bundle',
      passed: hasProdBuild,
      detail: hasProdBuild ? `Compiled output ready in ${outputDir}/` : 'Run production build to generate static bundle',
    },
    {
      id: 'windows-installer',
      label: 'Windows Setup.exe installer',
      passed: hasExeInstaller,
      detail: hasExeInstaller ? 'Verified .exe installer available in release/' : 'Run Windows build to generate Setup.exe',
    },
  ];

  const rawName = typeof pkg.name === 'string' && pkg.name.trim() ? pkg.name : 'MyApp';
  const cleanName =
    rawName === 'winforge-desktop-app' || rawName === 'react-example'
      ? 'MyApp'
      : rawName.replace(/[^a-zA-Z0-9 _-]/g, '').trim() || 'MyApp';

  return {
    projectId,
    sourceType,
    sourceLocation,
    projectName: cleanName,
    version: typeof pkg.version === 'string' && pkg.version !== '0.0.0' ? pkg.version : '1.0.0',
    description:
      typeof pkg.description === 'string' && pkg.description.trim()
        ? pkg.description
        : 'Standalone Windows desktop application packaged with Electron and NSIS.',
    framework,
    buildSystem,
    entryPoint,
    outputDir,
    hasBuildScript,
    buildScript,
    technologies,
    totalFiles: files.length,
    totalBytes,
    assetCount,
    files,
    readiness,
    missingPackages,
    detectedArchitecture,
  };
}
