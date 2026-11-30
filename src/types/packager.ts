export interface ProjectFileEntry {
  path: string;
  size: number;
  category: 'source' | 'config' | 'asset' | 'electron' | 'build';
}

export interface ReadinessItem {
  id: string;
  label: string;
  passed: boolean;
  detail: string;
}

export interface MissingPackageInfo {
  name: string;
  version: string;
  target: 'devDependencies' | 'dependencies';
  reason: string;
  requiredFor: 'electron' | 'project-build';
}

export type WindowsArchitecture = 'x64' | 'arm64';

export interface DetectedArchitectureInfo {
  architecture: WindowsArchitecture;
  source: 'electron-preload' | 'ua-client-hints' | 'user-agent' | 'host-os' | 'default';
  platform: string;
  detail: string;
}

export type ProjectSourceType = 'workspace' | 'uploaded' | 'folder' | 'github';

export interface ProjectAnalysis {
  projectId: string;
  sourceType: ProjectSourceType;
  sourceLocation?: string;
  projectName: string;
  version: string;
  description: string;
  framework: string;
  buildSystem: string;
  entryPoint: string;
  outputDir: string;
  hasBuildScript: boolean;
  buildScript: string | null;
  technologies: string[];
  totalFiles: number;
  totalBytes: number;
  assetCount: number;
  files: ProjectFileEntry[];
  readiness: ReadinessItem[];
  missingPackages: MissingPackageInfo[];
  detectedArchitecture: DetectedArchitectureInfo;
}

export interface DesktopConfig {
  appName: string;
  productName: string;
  appId: string;
  version: string;
  author: string;
  description: string;
  windowTitle: string;
  width: number;
  height: number;
  minWidth: number;
  minHeight: number;
  resizable: boolean;
  minimizable: boolean;
  maximizable: boolean;
  closable: boolean;
  autoHideMenuBar: boolean;
  offlineSupport: boolean;
  contextIsolation: boolean;
  nodeIntegration: boolean;
  sandbox: boolean;
  webSecurity: boolean;
  singleInstance: boolean;
  outputDir: string;
  // NSIS installer settings
  allowToChangeInstallationDirectory: boolean;
  createDesktopShortcut: boolean;
  createStartMenuShortcut: boolean;
  includeUninstaller: boolean;
  runAfterFinish: boolean;
  perMachine: boolean;
  architecture: WindowsArchitecture;
  // Advanced NSIS installer settings
  shortcutName: string;
  useStartMenuSubfolder: boolean;
  startMenuFolder: string;
  includeLicense: boolean;
  licenseFileName: string;
  licenseContent: string;
  // Icon settings
  iconLetter: string;
  iconBackgroundHex: string;
  iconAccentHex: string;
  iconShape: 'rounded' | 'square';
  customIconUploaded: boolean;
}

export interface GeneratedFilePreview {
  filename: string;
  language: 'javascript' | 'yaml' | 'json' | 'batch' | 'text';
  description: string;
  content: string;
}

export interface BuildArtifactInfo {
  name: string;
  relativePath: string;
  kind: 'installer' | 'executable' | 'asar' | 'config';
  sizeBytes: number;
  sha256: string;
  modifiedAt: string;
  validPeHeader: boolean | null;
  downloadUrl: string | null;
}

export interface BuildStepStatus {
  id: string;
  label: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  detail?: string;
  startedAt?: string;
  completedAt?: string;
  durationMs?: number;
}

export type ProjectSizeTier = 'small' | 'medium' | 'large' | 'enterprise';

export interface BuildHistoryEntry {
  buildId: string;
  completedAt: string;
  projectSizeTier: ProjectSizeTier;
  totalFiles: number;
  totalBytes: number;
  architecture: WindowsArchitecture;
  totalDurationMs: number;
  stepDurationsMs: Record<string, number>;
}

export interface HistoricalSizeEstimate {
  tier: ProjectSizeTier;
  tierLabel: string;
  tierCriteria: string;
  totalFiles: number;
  totalBytes: number;
  sampleCount: number;
  recordedRunsCount: number;
  averageTotalSeconds: number;
  averageStepSeconds: Record<string, number>;
  source: 'recorded-history' | 'blended-history' | 'baseline-benchmark';
}

export interface BuildJobStatus {
  buildId: string;
  projectId: string;
  status: 'idle' | 'running' | 'completed' | 'failed';
  startedAt: string;
  completedAt: string | null;
  durationMs: number | null;
  error: string | null;
  steps: BuildStepStatus[];
  logs: string[];
  artifacts: BuildArtifactInfo[];
}

export interface PackageInstallJobStatus {
  installId: string;
  projectId: string;
  packages: string[];
  status: 'running' | 'completed' | 'failed';
  startedAt: string;
  completedAt: string | null;
  error: string | null;
  logs: string[];
}
