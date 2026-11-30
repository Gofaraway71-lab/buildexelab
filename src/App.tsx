import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  FolderSearch,
  Monitor,
  AppWindow,
  FileCode2,
  HardDriveDownload,
  Loader2,
  Menu,
  X,
} from 'lucide-react';
import { AnalysisView } from './components/AnalysisView';
import { DesktopConfigView } from './components/DesktopConfigView';
import { InstallerIconView } from './components/InstallerIconView';
import { ConfigFilesView } from './components/ConfigFilesView';
import { BuildDeliverablesView } from './components/BuildDeliverablesView';
import { MissingPackagesModal } from './components/MissingPackagesModal';
import {
  buildClientSidePreviews,
  DEFAULT_DESKTOP_CONFIG,
  isOfflineDesktopRuntime,
  OFFLINE_PROJECT_ANALYSIS,
} from './lib/offlineFallback';
import {
  getNotificationPermission,
  notifyBuildResult,
  requestBrowserNotificationPermission,
  resetDocumentTitle,
  type BrowserNotificationPermission,
} from './lib/notifications';
import { detectWindowsArchitecture } from './lib/architecture';
import { validateDesktopConfig } from './lib/validation';
import {
  createBuildHistoryEntry,
  loadLocalBuildHistory,
  mergeBuildHistory,
  saveLocalBuildHistory,
} from './lib/buildTimeEstimator';
import type {
  BuildArtifactInfo,
  BuildHistoryEntry,
  BuildJobStatus,
  DesktopConfig,
  DetectedArchitectureInfo,
  GeneratedFilePreview,
  PackageInstallJobStatus,
  ProjectAnalysis,
} from './types/packager';

type NavSectionId = 'analysis' | 'desktop' | 'installer' | 'configs' | 'build';

const NAV_ITEMS: Array<{ id: NavSectionId; label: string; shortLabel: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'analysis', label: '01. Project Analysis', shortLabel: 'Project Analysis', icon: FolderSearch },
  { id: 'desktop', label: '02. Desktop & Window', shortLabel: 'Desktop & Window', icon: Monitor },
  { id: 'installer', label: '03. Icon & Installer', shortLabel: 'Icon & Installer', icon: AppWindow },
  { id: 'configs', label: '04. Config Files', shortLabel: 'Config Files', icon: FileCode2 },
  { id: 'build', label: '05. Build & Deliverables', shortLabel: 'Build & Deliverables', icon: HardDriveDownload },
];

export default function App() {
  const [activeSection, setActiveSection] = useState<NavSectionId>('analysis');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [offlineMode, setOfflineMode] = useState<boolean>(() => isOfflineDesktopRuntime());
  const [desktopRuntimeInfo, setDesktopRuntimeInfo] = useState<{
    name: string;
    version: string;
    platform: string;
    arch: string;
    electron: string;
  } | null>(null);

  const [projectId, setProjectId] = useState<string>('workspace');
  const [analysis, setAnalysis] = useState<ProjectAnalysis | null>(null);
  const [loadingAnalysis, setLoadingAnalysis] = useState<boolean>(true);
  const [importingProject, setImportingProject] = useState<boolean>(false);
  const [importStatusLabel, setImportStatusLabel] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [config, setConfig] = useState<DesktopConfig>(DEFAULT_DESKTOP_CONFIG);
  const [configPreviews, setConfigPreviews] = useState<GeneratedFilePreview[]>(() =>
    buildClientSidePreviews(DEFAULT_DESKTOP_CONFIG)
  );

  const [iconVersion, setIconVersion] = useState<number>(Date.now());
  const [iconDataUrl, setIconDataUrl] = useState<string | null>(null);
  const [iconBusy, setIconBusy] = useState<boolean>(false);
  const [iconMessage, setIconMessage] = useState<string | null>(null);

  const [licenseBusy, setLicenseBusy] = useState<boolean>(false);
  const [licenseMessage, setLicenseMessage] = useState<string | null>(null);

  const [artifacts, setArtifacts] = useState<BuildArtifactInfo[]>([]);
  const [buildJob, setBuildJob] = useState<BuildJobStatus | null>(null);
  const [buildHistory, setBuildHistory] = useState<BuildHistoryEntry[]>(() => loadLocalBuildHistory());
  const [building, setBuilding] = useState<boolean>(false);
  const [streamConnected, setStreamConnected] = useState<boolean>(false);

  const [notificationPermission, setNotificationPermission] = useState<BrowserNotificationPermission>(() =>
    getNotificationPermission()
  );
  const [notificationsEnabled, setNotificationsEnabled] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem('winforge:build-notifications-enabled');
      if (saved !== null) return saved === 'true';
    } catch {
      // Ignore storage access errors
    }
    return getNotificationPermission() === 'granted';
  });
  const [recentBuildAlert, setRecentBuildAlert] = useState<{
    status: 'completed' | 'failed';
    message: string;
  } | null>(null);
  const [packageModalOpen, setPackageModalOpen] = useState<boolean>(false);
  const [packageModalContext, setPackageModalContext] = useState<'analysis' | 'pre-build'>('analysis');
  const [installJob, setInstallJob] = useState<PackageInstallJobStatus | null>(null);
  const [installingPackages, setInstallingPackages] = useState<boolean>(false);

  const lastNotifiedBuildIdRef = useRef<string | null>(null);
  const notificationsEnabledRef = useRef<boolean>(notificationsEnabled);
  const productNameRef = useRef<string>(config.productName);
  const pendingBuildAfterInstallRef = useRef<boolean>(false);
  const promptedProjectIdsRef = useRef<Set<string>>(new Set());
  const archManuallyOverriddenRef = useRef<boolean>(false);
  const configRef = useRef<DesktopConfig>(config);
  const analysisRef = useRef<ProjectAnalysis | null>(analysis);
  const executeBuildRef = useRef<(overrideProjectId?: string, overrideConfig?: DesktopConfig) => Promise<void>>(
    async () => {}
  );

  useEffect(() => {
    configRef.current = config;
  }, [config]);

  useEffect(() => {
    analysisRef.current = analysis;
  }, [analysis]);

  useEffect(() => {
    notificationsEnabledRef.current = notificationsEnabled;
  }, [notificationsEnabled]);

  useEffect(() => {
    productNameRef.current = config.productName;
  }, [config.productName]);

  // Restore default browser tab title whenever the user returns to the tab
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (!document.hidden) {
        resetDocumentTitle();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, []);

  // Detect Electron desktop preload bridge if running as packaged Windows app
  useEffect(() => {
    if (window.desktopApp?.getInfo) {
      window.desktopApp
        .getInfo()
        .then((info) => {
          setDesktopRuntimeInfo(info);
          setOfflineMode(true);
        })
        .catch(() => {});
    }
  }, []);

  const loadProjectAnalysis = useCallback(async (targetProjectId: string) => {
    setLoadingAnalysis(true);
    const detectedArch = await detectWindowsArchitecture();

    if (isOfflineDesktopRuntime()) {
      setOfflineMode(true);
      setAnalysis({
        ...OFFLINE_PROJECT_ANALYSIS,
        detectedArchitecture: detectedArch,
      });
      if (!archManuallyOverriddenRef.current) {
        setConfig((prev) => ({ ...prev, architecture: detectedArch.architecture }));
      }
      setLoadingAnalysis(false);
      return;
    }

    try {
      const res = await fetch(
        `/api/project/analyze?projectId=${encodeURIComponent(targetProjectId)}&clientArch=${encodeURIComponent(detectedArch.architecture)}`
      );
      if (!res.ok) throw new Error('Unable to inspect project');
      const serverData: ProjectAnalysis = await res.json();
      const effectiveArch = detectedArch.source !== 'default' ? detectedArch : serverData.detectedArchitecture || detectedArch;
      const mergedAnalysis: ProjectAnalysis = {
        ...serverData,
        detectedArchitecture: effectiveArch,
      };
      setAnalysis(mergedAnalysis);
      if (mergedAnalysis.missingPackages?.length > 0 && !promptedProjectIdsRef.current.has(targetProjectId)) {
        promptedProjectIdsRef.current.add(targetProjectId);
        setPackageModalContext('analysis');
        setInstallJob(null);
        setPackageModalOpen(true);
      }
      setConfig((prev) => ({
        ...prev,
        appName: mergedAnalysis.projectName,
        productName: mergedAnalysis.projectName,
        windowTitle: mergedAnalysis.projectName,
        shortcutName: prev.shortcutName === prev.productName ? mergedAnalysis.projectName : prev.shortcutName,
        startMenuFolder: prev.startMenuFolder === prev.productName ? mergedAnalysis.projectName : prev.startMenuFolder,
        version: mergedAnalysis.version,
        description: mergedAnalysis.description,
        outputDir: mergedAnalysis.outputDir,
        iconLetter: (mergedAnalysis.projectName.slice(0, 1) || 'M').toUpperCase(),
        architecture: archManuallyOverriddenRef.current ? prev.architecture : effectiveArch.architecture,
      }));
    } catch {
      setOfflineMode(true);
      setAnalysis({
        ...OFFLINE_PROJECT_ANALYSIS,
        detectedArchitecture: detectedArch,
      });
      if (!archManuallyOverriddenRef.current) {
        setConfig((prev) => ({ ...prev, architecture: detectedArch.architecture }));
      }
    } finally {
      setLoadingAnalysis(false);
    }
  }, []);

  const loadArtifacts = useCallback(async (targetProjectId: string) => {
    if (isOfflineDesktopRuntime()) return;
    try {
      const res = await fetch(`/api/artifacts?projectId=${encodeURIComponent(targetProjectId)}`);
      if (!res.ok) return;
      const data = await res.json();
      setArtifacts(data.artifacts || []);
      if (data.latestBuild && data.latestBuild.status === 'running') {
        setBuildJob(data.latestBuild);
        setBuilding(true);
      }
    } catch {
      // Offline or unreachable
    }
  }, []);

  useEffect(() => {
    loadProjectAnalysis(projectId);
    loadArtifacts(projectId);
  }, [projectId, loadProjectAnalysis, loadArtifacts]);

  // Synchronize recorded historical build timings from server and browser localStorage
  useEffect(() => {
    if (offlineMode) return;
    let cancelled = false;
    fetch('/api/build/history')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data || !Array.isArray(data.history)) return;
        setBuildHistory((prev) => {
          const merged = mergeBuildHistory(data.history, prev);
          saveLocalBuildHistory(merged);
          return merged;
        });
      })
      .catch(() => {
        // Offline or unreachable; keep local build history
      });
    return () => {
      cancelled = true;
    };
  }, [offlineMode]);

  // Refresh generated config previews whenever desktop config changes
  useEffect(() => {
    if (offlineMode) {
      setConfigPreviews(buildClientSidePreviews(config));
      return;
    }

    const timer = setTimeout(async () => {
      try {
        const res = await fetch('/api/config/preview', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(config),
        });
        if (res.ok) {
          const data = await res.json();
          setConfigPreviews(data.files || []);
        }
      } catch {
        setConfigPreviews(buildClientSidePreviews(config));
      }
    }, 120);

    return () => clearTimeout(timer);
  }, [config, offlineMode]);

  // Subscribe to real-time SSE terminal log stream for active build job
  useEffect(() => {
    const activeBuildId = buildJob?.buildId;
    if (!building || !activeBuildId || offlineMode) {
      setStreamConnected(false);
      return;
    }

    const streamUrl = `/api/build/${encodeURIComponent(activeBuildId)}/stream`;
    const eventSource = new EventSource(streamUrl);
    let closed = false;

    const finalizeJob = (finalJob: BuildJobStatus) => {
      if (closed) return;
      closed = true;
      setBuildJob(finalJob);
      setBuilding(false);
      setStreamConnected(false);
      eventSource.close();
      if (finalJob.artifacts?.length) {
        setArtifacts(finalJob.artifacts);
      } else {
        loadArtifacts(projectId);
      }
      loadProjectAnalysis(projectId);

      if (
        (finalJob.status === 'completed' || finalJob.status === 'failed') &&
        lastNotifiedBuildIdRef.current !== finalJob.buildId
      ) {
        lastNotifiedBuildIdRef.current = finalJob.buildId;

        if (finalJob.status === 'completed') {
          const entry = createBuildHistoryEntry(
            finalJob,
            analysisRef.current,
            configRef.current.architecture
          );
          if (entry) {
            setBuildHistory((prev) => {
              const next = mergeBuildHistory([entry], prev);
              saveLocalBuildHistory(next);
              return next;
            });
          }
        }

        const installer = finalJob.artifacts?.find((a) => a.kind === 'installer');
        const durationSec = finalJob.durationMs !== null ? `${(finalJob.durationMs / 1000).toFixed(1)}s` : null;
        const currentProductName = productNameRef.current || 'MyApp';
        const alertMessage =
          finalJob.status === 'completed'
            ? `${installer?.name || `${currentProductName}-Setup.exe`} built successfully${durationSec ? ` in ${durationSec}` : ''}.`
            : finalJob.error || 'Windows installer build failed. Inspect the terminal log for details.';

        setRecentBuildAlert({ status: finalJob.status, message: alertMessage });

        if (notificationsEnabledRef.current) {
          notifyBuildResult({
            buildId: finalJob.buildId,
            status: finalJob.status,
            productName: currentProductName,
            durationMs: finalJob.durationMs,
            installerName: installer?.name,
            error: finalJob.error,
            iconUrl: `/api/icon/preview?projectId=${encodeURIComponent(projectId)}`,
          });
        }
      }
    };

    eventSource.onopen = () => {
      if (!closed) setStreamConnected(true);
    };

    eventSource.addEventListener('init', (event) => {
      try {
        const snapshot: BuildJobStatus = JSON.parse((event as MessageEvent).data);
        setBuildJob(snapshot);
        setStreamConnected(true);
        if (snapshot.status === 'completed' || snapshot.status === 'failed') {
          finalizeJob(snapshot);
        }
      } catch {
        // Ignore malformed frame
      }
    });

    eventSource.addEventListener('log', (event) => {
      try {
        const payload: { line: string } = JSON.parse((event as MessageEvent).data);
        setBuildJob((prev) => {
          if (!prev || prev.buildId !== activeBuildId) return prev;
          const nextLogs = [...prev.logs, payload.line];
          if (nextLogs.length > 1000) nextLogs.splice(0, nextLogs.length - 1000);
          return { ...prev, logs: nextLogs };
        });
      } catch {
        // Ignore malformed frame
      }
    });

    eventSource.addEventListener('step', (event) => {
      try {
        const payload: { steps: BuildJobStatus['steps'] } = JSON.parse((event as MessageEvent).data);
        setBuildJob((prev) => (prev && prev.buildId === activeBuildId ? { ...prev, steps: payload.steps } : prev));
      } catch {
        // Ignore malformed frame
      }
    });

    eventSource.addEventListener('done', (event) => {
      try {
        const finalJob: BuildJobStatus = JSON.parse((event as MessageEvent).data);
        finalizeJob(finalJob);
      } catch {
        setBuilding(false);
        setStreamConnected(false);
        eventSource.close();
      }
    });

    eventSource.onerror = async () => {
      if (closed) return;
      setStreamConnected(false);
      try {
        const res = await fetch(`/api/build/${encodeURIComponent(activeBuildId)}`);
        if (res.ok) {
          const snapshot: BuildJobStatus = await res.json();
          if (snapshot.status === 'completed' || snapshot.status === 'failed') {
            finalizeJob(snapshot);
          }
        }
      } catch {
        // EventSource will automatically retry while running
      }
    };

    return () => {
      closed = true;
      setStreamConnected(false);
      eventSource.close();
    };
  }, [building, buildJob?.buildId, offlineMode, projectId, loadArtifacts, loadProjectAnalysis]);

  // Subscribe to real-time SSE log stream for automatic missing-package installation
  useEffect(() => {
    const activeInstallId = installJob?.installId;
    if (!installingPackages || !activeInstallId || offlineMode) {
      return;
    }

    const streamUrl = `/api/packages/install/${encodeURIComponent(activeInstallId)}/stream`;
    const eventSource = new EventSource(streamUrl);
    let closed = false;

    const finalizeInstall = (finalJob: PackageInstallJobStatus) => {
      if (closed) return;
      closed = true;
      setInstallJob(finalJob);
      setInstallingPackages(false);
      eventSource.close();

      loadProjectAnalysis(projectId).then(() => {
        if (finalJob.status === 'completed' && pendingBuildAfterInstallRef.current) {
          pendingBuildAfterInstallRef.current = false;
          setPackageModalOpen(false);
          executeBuildRef.current();
        } else if (finalJob.status === 'failed') {
          pendingBuildAfterInstallRef.current = false;
        }
      });
    };

    eventSource.addEventListener('init', (event) => {
      try {
        const snapshot: PackageInstallJobStatus = JSON.parse((event as MessageEvent).data);
        setInstallJob(snapshot);
        if (snapshot.status === 'completed' || snapshot.status === 'failed') {
          finalizeInstall(snapshot);
        }
      } catch {
        // Ignore malformed frame
      }
    });

    eventSource.addEventListener('log', (event) => {
      try {
        const payload: { line: string } = JSON.parse((event as MessageEvent).data);
        setInstallJob((prev) => {
          if (!prev || prev.installId !== activeInstallId) return prev;
          const nextLogs = [...prev.logs, payload.line];
          if (nextLogs.length > 600) nextLogs.splice(0, nextLogs.length - 600);
          return { ...prev, logs: nextLogs };
        });
      } catch {
        // Ignore malformed frame
      }
    });

    eventSource.addEventListener('done', (event) => {
      try {
        const finalJob: PackageInstallJobStatus = JSON.parse((event as MessageEvent).data);
        finalizeInstall(finalJob);
      } catch {
        setInstallingPackages(false);
        pendingBuildAfterInstallRef.current = false;
        eventSource.close();
      }
    });

    eventSource.onerror = async () => {
      if (closed) return;
      try {
        const res = await fetch(`/api/packages/install/${encodeURIComponent(activeInstallId)}`);
        if (res.ok) {
          const snapshot: PackageInstallJobStatus = await res.json();
          if (snapshot.status === 'completed' || snapshot.status === 'failed') {
            finalizeInstall(snapshot);
          }
        }
      } catch {
        // EventSource will automatically retry while running
      }
    };

    return () => {
      closed = true;
      eventSource.close();
    };
  }, [installingPackages, installJob?.installId, offlineMode, projectId, loadProjectAnalysis]);

  const applyImportedProjectAnalysis = (
    serverData: ProjectAnalysis,
    detectedArch: DetectedArchitectureInfo,
    autoBuild: boolean
  ) => {
    const effectiveArch =
      detectedArch.source !== 'default' ? detectedArch : serverData.detectedArchitecture || detectedArch;
    const data: ProjectAnalysis = {
      ...serverData,
      detectedArchitecture: effectiveArch,
    };

    const prev = configRef.current;
    const nextConfig: DesktopConfig = {
      ...prev,
      appName: data.projectName,
      productName: data.projectName,
      windowTitle: data.projectName,
      shortcutName: data.projectName,
      startMenuFolder: data.projectName,
      version: data.version,
      description: data.description,
      outputDir: data.outputDir,
      iconLetter: (data.projectName.slice(0, 1) || 'M').toUpperCase(),
      architecture: archManuallyOverriddenRef.current ? prev.architecture : effectiveArch.architecture,
    };

    setProjectId(data.projectId);
    setAnalysis(data);
    setConfig(nextConfig);
    configRef.current = nextConfig;
    setArtifacts([]);
    setBuildJob(null);

    if (autoBuild) {
      const validation = validateDesktopConfig(nextConfig);
      if (!validation.isValid) {
        setActiveSection('desktop');
        return;
      }
      if (data.missingPackages?.length > 0) {
        promptedProjectIdsRef.current.add(data.projectId);
        setPackageModalContext('pre-build');
        setInstallJob(null);
        setPackageModalOpen(true);
        return;
      }
      void executeBuildRef.current(data.projectId, nextConfig);
      return;
    }

    if (data.missingPackages?.length > 0) {
      promptedProjectIdsRef.current.add(data.projectId);
      setPackageModalContext('analysis');
      setInstallJob(null);
      setPackageModalOpen(true);
    }
  };

  const handleUploadZip = async (file: File) => {
    setImportingProject(true);
    setImportStatusLabel('Extracting & inspecting .ZIP archive...');
    setUploadError(null);
    try {
      const detectedArch = await detectWindowsArchitecture();
      const formData = new FormData();
      formData.append('archive', file);
      formData.append('clientArch', detectedArch.architecture);
      const res = await fetch('/api/project/upload', {
        method: 'POST',
        body: formData,
      });
      const serverData: ProjectAnalysis = await res.json();
      if (!res.ok) {
        throw new Error((serverData as any).error || 'Failed to inspect uploaded ZIP');
      }
      applyImportedProjectAnalysis(serverData, detectedArch, false);
    } catch (err: any) {
      setUploadError(err?.message || 'Unable to inspect uploaded ZIP file.');
    } finally {
      setImportingProject(false);
      setImportStatusLabel(null);
    }
  };

  const handleUploadFolder = async (fileList: FileList, autoBuild: boolean) => {
    setImportingProject(true);
    setImportStatusLabel('Scanning selected local folder...');
    setUploadError(null);
    try {
      const ignoredSegments = new Set(['node_modules', '.git', 'release', '__MACOSX', '.next', '.cache', 'coverage']);
      const selectedFiles: File[] = [];
      const relativePaths: string[] = [];
      let totalBytes = 0;
      let rootFolderName = 'Local Folder';

      for (let i = 0; i < fileList.length; i++) {
        const file = fileList[i];
        const rel = ((file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name)
          .replace(/\\/g, '/')
          .replace(/^\/+/, '');
        const segments = rel.split('/').filter(Boolean);
        if (segments.length === 0) continue;
        if (i === 0 && segments.length > 1) {
          rootFolderName = segments[0];
        }
        if (segments.some((seg) => ignoredSegments.has(seg) || seg === '..' || seg === '.')) {
          continue;
        }
        totalBytes += file.size;
        if (totalBytes > 100 * 1024 * 1024) {
          throw new Error('Selected local folder source files exceed the 100 MB import limit.');
        }
        if (selectedFiles.length >= 2000) {
          throw new Error('Selected local folder contains more than 2,000 source files (excluding node_modules).');
        }
        selectedFiles.push(file);
        relativePaths.push(rel);
      }

      if (selectedFiles.length === 0) {
        throw new Error('No source files found in the selected folder.');
      }

      setImportStatusLabel(`Uploading ${selectedFiles.length} source files from "${rootFolderName}"...`);
      const detectedArch = await detectWindowsArchitecture();
      const formData = new FormData();
      formData.append('folderName', rootFolderName);
      formData.append('relativePaths', JSON.stringify(relativePaths));
      formData.append('clientArch', detectedArch.architecture);
      for (const file of selectedFiles) {
        formData.append('files', file, file.name);
      }

      const res = await fetch('/api/project/upload-folder', {
        method: 'POST',
        body: formData,
      });
      const serverData: ProjectAnalysis = await res.json();
      if (!res.ok) {
        throw new Error((serverData as any).error || 'Failed to import selected local folder.');
      }
      applyImportedProjectAnalysis(serverData, detectedArch, autoBuild);
    } catch (err: any) {
      setUploadError(err?.message || 'Unable to import selected local project folder.');
    } finally {
      setImportingProject(false);
      setImportStatusLabel(null);
    }
  };

  const handleImportGitHub = async (repoUrl: string, branch: string, autoBuild: boolean) => {
    setImportingProject(true);
    setImportStatusLabel('Downloading repository from GitHub...');
    setUploadError(null);
    try {
      const detectedArch = await detectWindowsArchitecture();
      const res = await fetch('/api/project/import-github', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          repoUrl,
          branch: branch || undefined,
          clientArch: detectedArch.architecture,
        }),
      });
      const serverData: ProjectAnalysis = await res.json();
      if (!res.ok) {
        throw new Error((serverData as any).error || 'Failed to import GitHub repository.');
      }
      applyImportedProjectAnalysis(serverData, detectedArch, autoBuild);
    } catch (err: any) {
      setUploadError(err?.message || 'Unable to import repository from GitHub URL.');
    } finally {
      setImportingProject(false);
      setImportStatusLabel(null);
    }
  };

  const handleRegenerateIcon = async (opts: {
    letter: string;
    backgroundHex: string;
    accentHex: string;
    shape: 'rounded' | 'square';
  }) => {
    if (offlineMode) return;
    setIconBusy(true);
    setIconMessage(null);
    try {
      const res = await fetch('/api/icon/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, ...opts }),
      });
      const data = await res.json();
      if (res.ok) {
        setIconDataUrl(data.previewDataUrl);
        setIconVersion(Date.now());
        setIconMessage(`Generated build/icon.ico (${(data.sizeBytes / 1024).toFixed(1)} KB · 16/32/48/256 px)`);
      }
    } finally {
      setIconBusy(false);
    }
  };

  const handleUploadIconPng = async (file: File) => {
    if (offlineMode) return;
    setIconBusy(true);
    setIconMessage(null);
    try {
      const formData = new FormData();
      formData.append('icon', file);
      formData.append('projectId', projectId);
      const res = await fetch('/api/icon/upload', {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      if (res.ok) {
        setIconDataUrl(data.previewDataUrl);
        setIconVersion(Date.now());
        setConfig((prev) => ({ ...prev, customIconUploaded: true }));
        setIconMessage(`Converted PNG to build/icon.ico (${(data.sizeBytes / 1024).toFixed(1)} KB)`);
      } else {
        setIconMessage(data.error || 'Failed to convert PNG');
      }
    } finally {
      setIconBusy(false);
    }
  };

  const handleUploadLicenseFile = async (file: File) => {
    setLicenseBusy(true);
    setLicenseMessage(null);
    try {
      if (offlineMode) {
        const text = await file.text();
        setConfig((prev) => ({
          ...prev,
          includeLicense: true,
          licenseFileName: file.name || 'license.txt',
          licenseContent: text,
        }));
        setLicenseMessage(`Loaded ${file.name} (${(file.size / 1024).toFixed(1)} KB)`);
        return;
      }
      const formData = new FormData();
      formData.append('license', file);
      formData.append('projectId', projectId);
      const res = await fetch('/api/license/upload', {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to upload license file');
      }
      setConfig((prev) => ({
        ...prev,
        includeLicense: true,
        licenseFileName: data.filename,
        licenseContent: data.content,
      }));
      setLicenseMessage(`Saved ${data.path} (${(data.sizeBytes / 1024).toFixed(1)} KB)`);
    } catch (err: any) {
      setLicenseMessage(err?.message || 'Unable to load license file.');
    } finally {
      setLicenseBusy(false);
    }
  };

  const handleToggleNotifications = async () => {
    if (notificationsEnabled) {
      setNotificationsEnabled(false);
      try {
        window.localStorage.setItem('winforge:build-notifications-enabled', 'false');
      } catch {
        // Ignore storage errors
      }
      return;
    }

    let currentPerm = getNotificationPermission();
    if (currentPerm === 'default') {
      currentPerm = await requestBrowserNotificationPermission();
    }
    setNotificationPermission(currentPerm);
    setNotificationsEnabled(true);
    try {
      window.localStorage.setItem('winforge:build-notifications-enabled', 'true');
    } catch {
      // Ignore storage errors
    }
  };

  const handleClearBuildLogs = () => {
    setBuildJob((prev) => (prev ? { ...prev, logs: [] } : null));
  };

  const configValidation = validateDesktopConfig(config);

  const executeBuild = async (overrideProjectId?: string, overrideConfig?: DesktopConfig) => {
    if (offlineMode || building) return;
    const activeProjectId = overrideProjectId ?? projectId;
    const activeConfig = overrideConfig ?? configRef.current;
    const validation = validateDesktopConfig(activeConfig);
    if (!validation.isValid) {
      setActiveSection('desktop');
      return;
    }

    setActiveSection('build');
    setRecentBuildAlert(null);
    setBuilding(true);
    setBuildJob(null);
    try {
      const res = await fetch('/api/build/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId: activeProjectId, config: activeConfig }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to start Windows build');
      }
      setBuildJob({
        buildId: data.buildId,
        projectId: activeProjectId,
        status: 'running',
        startedAt: new Date().toISOString(),
        completedAt: null,
        durationMs: null,
        error: null,
        steps: [
          { id: 'configure', label: 'Write Electron main, preload, icon, and NSIS configuration', status: 'running' },
          { id: 'web-build', label: 'Compile production web application bundle', status: 'pending' },
          { id: 'electron-package', label: `Package Windows ${activeConfig.architecture} Electron app & NSIS Setup.exe`, status: 'pending' },
          { id: 'verify', label: 'Verify PE executable headers, app.asar, and SHA-256 checksums', status: 'pending' },
        ],
        logs: [],
        artifacts: [],
      });
    } catch (err: any) {
      setBuilding(false);
      setRecentBuildAlert({
        status: 'failed',
        message: err?.message || 'Failed to start Windows build.',
      });
    }
  };

  executeBuildRef.current = executeBuild;

  const handleStartBuild = async () => {
    if (offlineMode || building) return;
    const validation = validateDesktopConfig(config);
    if (!validation.isValid) {
      setActiveSection('desktop');
      return;
    }
    if ((analysis?.missingPackages?.length ?? 0) > 0) {
      setPackageModalContext('pre-build');
      setInstallJob(null);
      setPackageModalOpen(true);
      return;
    }
    await executeBuild();
  };

  const handleConfirmInstallPackages = async (
    selected: Array<{ name: string; version?: string; target: 'devDependencies' | 'dependencies' }>
  ) => {
    if (offlineMode || installingPackages || selected.length === 0) return;
    pendingBuildAfterInstallRef.current = packageModalContext === 'pre-build';
    setInstallingPackages(true);
    setInstallJob(null);
    try {
      const res = await fetch('/api/packages/install', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, packages: selected }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to start package installation');
      }
      setInstallJob({
        installId: data.installId,
        projectId,
        packages: selected.map((p) => p.name),
        status: 'running',
        startedAt: new Date().toISOString(),
        completedAt: null,
        error: null,
        logs: [],
      });
    } catch (err: any) {
      pendingBuildAfterInstallRef.current = false;
      setInstallingPackages(false);
      setInstallJob({
        installId: 'install-error',
        projectId,
        packages: selected.map((p) => p.name),
        status: 'failed',
        startedAt: new Date().toISOString(),
        completedAt: new Date().toISOString(),
        error: err?.message || 'Unable to start automatic package installation.',
        logs: [],
      });
    }
  };

  const updateConfig = (patch: Partial<DesktopConfig>) => {
    if ('architecture' in patch) {
      archManuallyOverriddenRef.current = true;
    }
    setConfig((prev) => ({ ...prev, ...patch }));
  };

  const handleRedetectArchitecture = async () => {
    const detected = await detectWindowsArchitecture();
    archManuallyOverriddenRef.current = false;
    setAnalysis((prev) => (prev ? { ...prev, detectedArchitecture: detected } : prev));
    setConfig((prev) => ({ ...prev, architecture: detected.architecture }));
  };

  const iconPreviewUrl =
    iconDataUrl ||
    (offlineMode
      ? 'data:image/svg+xml,' +
        encodeURIComponent(
          `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="${config.iconBackgroundHex}"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="#ffffff" font-family="sans-serif" font-weight="700" font-size="34">${config.iconLetter}</text></svg>`
        )
      : `/api/icon/preview?projectId=${encodeURIComponent(projectId)}&v=${iconVersion}`);

  const currentNavMeta = NAV_ITEMS.find((n) => n.id === activeSection) || NAV_ITEMS[0];

  return (
    <div className="min-h-screen flex bg-[#F8FAFC] text-[#0F172A]">
      {/* Desktop Left Sidebar (256px) */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 bg-white border-r border-slate-200">
        <div className="h-16 px-6 flex items-center border-b border-slate-200">
          <button
            type="button"
            onClick={() => setActiveSection('analysis')}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            WinForge
          </button>
        </div>

        <nav className="flex-1 px-3 py-5 space-y-1" aria-label="Packaging workflow">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveSection(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-md transition-colors text-left whitespace-nowrap ${
                  active
                    ? 'bg-blue-50 text-blue-700'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-blue-600' : 'text-slate-400'}`} />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-5 border-t border-slate-200 text-xs text-slate-500 space-y-1">
          <div className="font-medium text-slate-800 truncate">
            {config.productName || 'MyApp'} · v{config.version}
          </div>
          <div className="font-mono">
            {desktopRuntimeInfo
              ? `Electron ${desktopRuntimeInfo.electron} · ${desktopRuntimeInfo.platform}`
              : `Electron 45 · NSIS ${config.architecture}`}
          </div>
        </div>
      </aside>

      {/* Mobile Drawer Navigation */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-900/40" onClick={() => setMobileNavOpen(false)} />
          <div className="relative z-50 w-64 max-w-xs bg-white h-full border-r border-slate-200 flex flex-col">
            <div className="h-14 px-5 flex items-center justify-between border-b border-slate-200">
              <span className="text-base font-bold tracking-tight text-slate-900">WinForge</span>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900"
                aria-label="Close navigation"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="p-3 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveSection(item.id);
                      setMobileNavOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-md transition-colors text-left ${
                      active ? 'bg-blue-50 text-blue-700' : 'text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar Contract: Breadcrumb on left + Single primary CTA on right */}
        <header className="h-16 bg-white border-b border-slate-200 px-6 lg:px-8 flex items-center justify-between gap-6 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-1.5 -ml-1.5 text-slate-600 hover:text-slate-900"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-sm min-w-0 truncate">
              <span className="text-slate-500 whitespace-nowrap">
                {analysis?.sourceType === 'folder'
                  ? 'Local Folder'
                  : analysis?.sourceType === 'github'
                    ? 'GitHub Repo'
                    : analysis?.sourceType === 'uploaded'
                      ? 'Uploaded ZIP'
                      : 'Workspace'}
              </span>
              <span className="text-slate-300" aria-hidden="true">/</span>
              <span className="text-slate-700 font-medium truncate">
                {config.productName || 'MyApp'}
              </span>
              <span className="text-slate-300 hidden sm:inline" aria-hidden="true">/</span>
              <span className="text-slate-900 font-semibold hidden sm:inline whitespace-nowrap">
                {currentNavMeta.shortLabel}
              </span>
            </nav>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              disabled={building || offlineMode || !configValidation.isValid}
              title={!configValidation.isValid && configValidation.summary ? configValidation.summary : undefined}
              onClick={handleStartBuild}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              {building && <Loader2 className="w-4 h-4 animate-spin" />}
              {building ? 'Building .EXE...' : 'Build Windows .EXE'}
            </button>
          </div>
        </header>

        {/* Scrollable Workspace Viewport */}
        <main className="flex-1 px-6 lg:px-8 py-8 max-w-6xl w-full mx-auto">
          {activeSection === 'analysis' && (
            <AnalysisView
              analysis={analysis}
              selectedArchitecture={config.architecture}
              loading={loadingAnalysis}
              importing={importingProject}
              importStatusLabel={importStatusLabel}
              uploadError={uploadError}
              offlineMode={offlineMode}
              building={building}
              canStartBuild={configValidation.isValid}
              buildDisabledReason={configValidation.summary}
              onRefresh={() => loadProjectAnalysis(projectId)}
              onUploadZip={handleUploadZip}
              onUploadFolder={handleUploadFolder}
              onImportGitHub={handleImportGitHub}
              onSwitchWorkspace={() => setProjectId('workspace')}
              onOpenPackagePrompt={() => {
                setPackageModalContext('analysis');
                setInstallJob(null);
                setPackageModalOpen(true);
              }}
              onStartBuild={handleStartBuild}
              onProceedNext={() => setActiveSection('desktop')}
            />
          )}

          {activeSection === 'desktop' && (
            <DesktopConfigView
              config={config}
              validation={configValidation}
              detectedArchitecture={analysis?.detectedArchitecture ?? null}
              iconPreviewUrl={iconPreviewUrl}
              licenseBusy={licenseBusy}
              licenseMessage={licenseMessage}
              onChange={updateConfig}
              onRedetectArchitecture={handleRedetectArchitecture}
              onUploadLicenseFile={handleUploadLicenseFile}
              onProceedNext={() => setActiveSection('installer')}
            />
          )}

          {activeSection === 'installer' && (
            <InstallerIconView
              config={config}
              iconPreviewUrl={iconPreviewUrl}
              iconBusy={iconBusy}
              iconMessage={iconMessage}
              offlineMode={offlineMode}
              onChange={updateConfig}
              onRegenerateIcon={handleRegenerateIcon}
              onUploadIconPng={handleUploadIconPng}
              onProceedNext={() => setActiveSection('configs')}
            />
          )}

          {activeSection === 'configs' && (
            <ConfigFilesView
              files={configPreviews}
              configValidation={configValidation}
              onFixConfigErrors={() => setActiveSection('desktop')}
              onStartBuild={handleStartBuild}
              building={building}
            />
          )}

          {activeSection === 'build' && (
            <BuildDeliverablesView
              projectId={projectId}
              productName={config.productName || 'MyApp'}
              architecture={config.architecture}
              analysis={analysis}
              buildHistory={buildHistory}
              configValidation={configValidation}
              buildJob={buildJob}
              artifacts={artifacts}
              building={building}
              streamConnected={streamConnected}
              offlineMode={offlineMode}
              notificationsEnabled={notificationsEnabled}
              notificationPermission={notificationPermission}
              recentBuildAlert={recentBuildAlert}
              onToggleNotifications={handleToggleNotifications}
              onDismissBuildAlert={() => setRecentBuildAlert(null)}
              onFixConfigErrors={() => setActiveSection('desktop')}
              onStartBuild={handleStartBuild}
              onRefreshArtifacts={() => loadArtifacts(projectId)}
              onClearLogs={handleClearBuildLogs}
            />
          )}
        </main>
      </div>

      <MissingPackagesModal
        open={packageModalOpen}
        context={packageModalContext}
        missingPackages={analysis?.missingPackages ?? []}
        installJob={installJob}
        installing={installingPackages}
        onConfirmInstall={handleConfirmInstallPackages}
        onSkipAndBuild={() => {
          pendingBuildAfterInstallRef.current = false;
          setPackageModalOpen(false);
          executeBuild();
        }}
        onClose={() => {
          if (installingPackages) return;
          pendingBuildAfterInstallRef.current = false;
          setPackageModalOpen(false);
        }}
      />
    </div>
  );
}
