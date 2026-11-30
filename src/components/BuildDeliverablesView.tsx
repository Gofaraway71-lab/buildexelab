import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Bell,
  BellOff,
  Check,
  Clock,
  Copy,
  Download,
  FileArchive,
  Loader2,
  Package,
  Play,
  Search,
  ShieldCheck,
  Terminal,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import type {
  BuildArtifactInfo,
  BuildHistoryEntry,
  BuildJobStatus,
  ProjectAnalysis,
  WindowsArchitecture,
} from '../types/packager';
import type { BrowserNotificationPermission } from '../lib/notifications';
import type { DesktopConfigValidationResult } from '../lib/validation';
import { formatBytes } from '../lib/offlineFallback';
import {
  calculateBuildProgress,
  computeHistoricalEstimateForProject,
  formatDurationShort,
} from '../lib/buildTimeEstimator';

interface BuildDeliverablesViewProps {
  projectId: string;
  productName: string;
  architecture: WindowsArchitecture;
  analysis: ProjectAnalysis | null;
  buildHistory: BuildHistoryEntry[];
  configValidation: DesktopConfigValidationResult;
  buildJob: BuildJobStatus | null;
  artifacts: BuildArtifactInfo[];
  building: boolean;
  streamConnected: boolean;
  offlineMode: boolean;
  notificationsEnabled: boolean;
  notificationPermission: BrowserNotificationPermission;
  recentBuildAlert: { status: 'completed' | 'failed'; message: string } | null;
  onToggleNotifications: () => void;
  onDismissBuildAlert: () => void;
  onFixConfigErrors: () => void;
  onStartBuild: () => void;
  onRefreshArtifacts: () => void;
  onClearLogs: () => void;
}

type LogSeverityFilter = 'all' | 'issues';

function classifyLogLine(line: string): 'error' | 'warning' | 'step' | 'success' | 'normal' {
  const lower = line.toLowerCase();
  if (lower.includes('error:') || lower.includes('⨯') || lower.includes('failed') || lower.includes('enoent')) {
    return 'error';
  }
  if (lower.includes('warning') || lower.includes('(!)') || lower.includes('missing optional')) {
    return 'warning';
  }
  if (/^\[\d+\/\d+\]/.test(line.trim())) {
    return 'step';
  }
  if (lower.includes('verified ') || lower.includes('✓ built') || lower.includes('building block map')) {
    return 'success';
  }
  return 'normal';
}

export const BuildDeliverablesView: React.FC<BuildDeliverablesViewProps> = ({
  projectId,
  productName,
  architecture,
  analysis,
  buildHistory,
  configValidation,
  buildJob,
  artifacts,
  building,
  streamConnected,
  offlineMode,
  notificationsEnabled,
  notificationPermission,
  recentBuildAlert,
  onToggleNotifications,
  onDismissBuildAlert,
  onFixConfigErrors,
  onStartBuild,
  onRefreshArtifacts,
  onClearLogs,
}) => {
  const logContainerRef = useRef<HTMLDivElement | null>(null);
  const stepStartTimesRef = useRef<Record<string, number>>({});
  const [autoScroll, setAutoScroll] = useState(true);
  const [logSearch, setLogSearch] = useState('');
  const [severityFilter, setSeverityFilter] = useState<LogSeverityFilter>('all');
  const [copiedLogs, setCopiedLogs] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const rawLogs = buildJob?.logs ?? [];

  useEffect(() => {
    if (!building) return;
    setNowMs(Date.now());
    const interval = setInterval(() => {
      setNowMs(Date.now());
    }, 500);
    return () => clearInterval(interval);
  }, [building, buildJob?.buildId]);

  const filteredLogs = useMemo(() => {
    const query = logSearch.trim().toLowerCase();
    return rawLogs
      .map((line, index) => ({ line, lineNumber: index + 1, level: classifyLogLine(line) }))
      .filter((entry) => {
        if (severityFilter === 'issues' && entry.level !== 'error' && entry.level !== 'warning') {
          return false;
        }
        if (query && !entry.line.toLowerCase().includes(query)) {
          return false;
        }
        return true;
      });
  }, [rawLogs, logSearch, severityFilter]);

  useEffect(() => {
    if (!autoScroll) return;
    const container = logContainerRef.current;
    if (container) {
      container.scrollTop = container.scrollHeight;
    }
  }, [filteredLogs.length, autoScroll]);

  const handleCopyLogs = async () => {
    if (!rawLogs.length) return;
    try {
      await navigator.clipboard.writeText(rawLogs.join('\n'));
      setCopiedLogs(true);
      setTimeout(() => setCopiedLogs(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleDownloadLogs = () => {
    if (!rawLogs.length) return;
    const blob = new Blob([rawLogs.join('\n') + '\n'], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${productName}-electron-builder.log`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const installerArtifact = artifacts.find((a) => a.kind === 'installer');
  const executableArtifact = artifacts.find((a) => a.kind === 'executable');

  const defaultSteps: BuildJobStatus['steps'] = [
    { id: 'configure', label: 'Write Electron main, preload, icon, and NSIS configuration', status: 'pending' },
    { id: 'web-build', label: 'Compile production web application bundle', status: 'pending' },
    { id: 'electron-package', label: `Package Windows ${architecture} Electron app & NSIS Setup.exe`, status: 'pending' },
    { id: 'verify', label: 'Verify PE executable headers, app.asar, and SHA-256 checksums', status: 'pending' },
  ];
  const displaySteps = buildJob?.steps ?? defaultSteps;

  // Track start timestamps for each step within the active build job
  useEffect(() => {
    if (!buildJob?.buildId) return;
    const now = Date.now();
    for (const step of displaySteps) {
      const key = `${buildJob.buildId}:${step.id}`;
      if (step.status === 'running' && !stepStartTimesRef.current[key]) {
        stepStartTimesRef.current[key] = now;
      }
    }
  }, [buildJob?.buildId, displaySteps]);

  const historicalEstimate = useMemo(
    () => computeHistoricalEstimateForProject(analysis, architecture, buildHistory),
    [analysis, architecture, buildHistory]
  );

  const progressMetrics = useMemo(
    () =>
      calculateBuildProgress({
        displaySteps,
        buildJob,
        building,
        nowMs,
        rawLogs,
        architecture,
        estimate: historicalEstimate,
        clientStepStartTimes: stepStartTimesRef.current,
      }),
    [displaySteps, buildJob, building, nowMs, rawLogs, architecture, historicalEstimate]
  );

  // Cumulative proportional marker positions (%) for step boundaries along the progress bar
  const stepBoundaryMarkers = useMemo(() => {
    const markers: number[] = [];
    let cumulative = 0;
    for (let i = 0; i < progressMetrics.stepBreakdown.length - 1; i++) {
      cumulative += progressMetrics.stepBreakdown[i].weightPercent;
      markers.push(cumulative);
    }
    return markers;
  }, [progressMetrics.stepBreakdown]);

  const streamStatusLabel = building
    ? streamConnected
      ? 'SSE Live Stream Connected'
      : 'Connecting to Build Stream...'
    : buildJob?.status === 'completed'
      ? `Completed in ${((buildJob.durationMs ?? 0) / 1000).toFixed(1)}s`
      : buildJob?.status === 'failed'
        ? 'Build Failed'
        : 'Ready for Build';

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            05. Build &amp; Windows Deliverables
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Compile the production web app, stream live Electron-Builder terminal output in real time, and download the verified Windows NSIS Setup.exe.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onToggleNotifications}
            title={
              notificationPermission === 'denied'
                ? 'Browser notifications are blocked in browser settings; tab title and sound alerts will still trigger'
                : notificationsEnabled
                  ? 'Browser alerts active — click to mute'
                  : 'Enable browser notification when build completes or fails'
            }
            className={`inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium border rounded-md transition-colors whitespace-nowrap shrink-0 ${
              notificationsEnabled
                ? 'text-blue-700 bg-blue-50 border-blue-200 hover:bg-blue-100/70'
                : 'text-slate-700 bg-white border-slate-300 hover:bg-slate-50'
            }`}
          >
            {notificationsEnabled ? <Bell className="w-4 h-4" /> : <BellOff className="w-4 h-4 text-slate-500" />}
            {notificationsEnabled ? 'Alerts On' : 'Notify on Finish'}
          </button>

          <button
            type="button"
            onClick={onRefreshArtifacts}
            disabled={offlineMode}
            className="px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            Refresh Artifacts
          </button>
          <button
            type="button"
            disabled={building || offlineMode || !configValidation.isValid}
            title={!configValidation.isValid && configValidation.summary ? configValidation.summary : undefined}
            onClick={onStartBuild}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            {building ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Packaging .EXE...
              </>
            ) : (
              <>
                <Play className="w-4 h-4" />
                Build Windows .EXE
              </>
            )}
          </button>
        </div>
      </div>

      {!configValidation.isValid && (
        <div
          role="alert"
          className="px-4 py-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-900 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
        >
          <div className="flex items-start sm:items-center gap-2">
            <AlertCircle className="w-4 h-4 text-red-700 shrink-0" />
            <span>{configValidation.summary}</span>
          </div>
          <button
            type="button"
            onClick={onFixConfigErrors}
            className="px-3 py-1.5 text-xs font-medium text-red-900 bg-white border border-red-300 rounded-md hover:bg-red-100/60 transition-colors whitespace-nowrap shrink-0"
          >
            Fix Desktop Config
          </button>
        </div>
      )}

      {/* Browser Notification Permission Notice or Recent Build Completion Banner */}
      {notificationsEnabled && (notificationPermission === 'denied' || notificationPermission === 'unsupported') && (
        <div className="px-4 py-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 flex items-center justify-between gap-4">
          <span>
            {notificationPermission === 'denied'
              ? 'Browser desktop notifications are blocked in site settings. Tab title updates and sound alerts remain active while minimized.'
              : 'Native desktop notifications are not supported in this browser context. Tab title updates and sound alerts remain active.'}
          </span>
        </div>
      )}

      {recentBuildAlert && (
        <div
          role="status"
          className={`px-4 py-3 border rounded-lg text-sm flex items-center justify-between gap-4 ${
            recentBuildAlert.status === 'completed'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {recentBuildAlert.status === 'completed' ? (
              <Check className="w-4 h-4 text-emerald-700 shrink-0" />
            ) : (
              <XCircle className="w-4 h-4 text-red-700 shrink-0" />
            )}
            <span className="truncate">{recentBuildAlert.message}</span>
          </div>
          <button
            type="button"
            onClick={onDismissBuildAlert}
            aria-label="Dismiss build notification"
            className="p-1 text-slate-500 hover:text-slate-900 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Primary Deliverables Download Strip */}
      <div className="bg-white border border-slate-200 rounded-lg p-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-5 border-b border-slate-200">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Ready-to-Distribute Windows Outputs</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {installerArtifact
                ? `Verified Windows 10/11 64-bit NSIS installer compiled at ${new Date(installerArtifact.modifiedAt).toLocaleString()}`
                : 'Trigger a Windows build to compile Setup.exe and win-unpacked deliverables.'}
            </p>
          </div>
          {installerArtifact?.validPeHeader && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 shrink-0">
              <ShieldCheck className="w-4 h-4" />
              PE/MZ Executable Verified
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-5">
          {/* Installer .EXE */}
          <div className="border border-slate-200 rounded-md p-4 flex flex-col justify-between bg-slate-50/50">
            <div>
              <div className="text-xs font-medium text-slate-500">NSIS Windows Installer</div>
              <div className="mt-1 text-sm font-semibold font-mono text-slate-900 truncate">
                {installerArtifact ? installerArtifact.name : `${productName}-Setup.exe`}
              </div>
              <div className="mt-1 text-xs font-mono tabular-nums text-slate-500">
                {installerArtifact ? formatBytes(installerArtifact.sizeBytes) : 'Not built yet'} · {architecture} NSIS
              </div>
            </div>
            <div className="mt-4">
              {installerArtifact && !offlineMode ? (
                <a
                  href={`/api/artifacts/download/installer?projectId=${encodeURIComponent(projectId)}`}
                  download={installerArtifact.name}
                  className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download Setup.exe
                </a>
              ) : (
                <button
                  type="button"
                  disabled
                  className="w-full px-3.5 py-2 text-xs font-medium text-slate-400 bg-slate-100 border border-slate-200 rounded-md cursor-not-allowed"
                >
                  {offlineMode ? 'Installed Desktop Runtime' : 'Build to Generate .exe'}
                </button>
              )}
            </div>
          </div>

          {/* Unpacked Portable Folder */}
          <div className="border border-slate-200 rounded-md p-4 flex flex-col justify-between bg-slate-50/50">
            <div>
              <div className="text-xs font-medium text-slate-500">Packaged Desktop App Folder</div>
              <div className="mt-1 text-sm font-semibold font-mono text-slate-900 truncate">
                {executableArtifact ? executableArtifact.name : `${productName}.exe`}
              </div>
              <div className="mt-1 text-xs font-mono tabular-nums text-slate-500">
                {executableArtifact ? formatBytes(executableArtifact.sizeBytes) : 'Not built yet'} · win-unpacked/
              </div>
            </div>
            <div className="mt-4">
              {executableArtifact && !offlineMode ? (
                <a
                  href={`/api/artifacts/download/unpacked?projectId=${encodeURIComponent(projectId)}`}
                  download="win-unpacked.zip"
                  className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors"
                >
                  <Package className="w-3.5 h-3.5" />
                  Download win-unpacked.zip
                </a>
              ) : (
                <button
                  type="button"
                  disabled
                  className="w-full px-3.5 py-2 text-xs font-medium text-slate-400 bg-slate-100 border border-slate-200 rounded-md cursor-not-allowed"
                >
                  {offlineMode ? 'Local Executable Active' : 'Build to Generate Folder'}
                </button>
              )}
            </div>
          </div>

          {/* Electron Project Config Bundle */}
          <div className="border border-slate-200 rounded-md p-4 flex flex-col justify-between bg-slate-50/50">
            <div>
              <div className="text-xs font-medium text-slate-500">Complete Source &amp; Config Pack</div>
              <div className="mt-1 text-sm font-semibold font-mono text-slate-900 truncate">
                electron-source.zip
              </div>
              <div className="mt-1 text-xs text-slate-500">
                main.cjs · preload.cjs · icon.ico · yml · .bat
              </div>
            </div>
            <div className="mt-4">
              {!offlineMode ? (
                <a
                  href={`/api/artifacts/download/bundle?projectId=${encodeURIComponent(projectId)}`}
                  download={`${productName}-electron-source.zip`}
                  className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors"
                >
                  <FileArchive className="w-3.5 h-3.5" />
                  Download Electron Config Pack
                </a>
              ) : (
                <button
                  type="button"
                  disabled
                  className="w-full px-3.5 py-2 text-xs font-medium text-slate-400 bg-slate-100 border border-slate-200 rounded-md cursor-not-allowed"
                >
                  Offline Desktop Mode
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Visual Build Progress Bar & Historical Build-Time Estimate */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              {progressMetrics.status === 'running' && (
                <Loader2 className="w-4 h-4 text-blue-600 animate-spin shrink-0" />
              )}
              {progressMetrics.status === 'completed' && (
                <Check className="w-4 h-4 text-emerald-600 shrink-0" />
              )}
              {progressMetrics.status === 'failed' && (
                <XCircle className="w-4 h-4 text-red-600 shrink-0" />
              )}
              {progressMetrics.status === 'idle' && (
                <Clock className="w-4 h-4 text-slate-400 shrink-0" />
              )}
              <span className="text-sm font-semibold text-slate-900 truncate">
                {progressMetrics.headline}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 text-xs font-mono tabular-nums shrink-0">
            {progressMetrics.elapsedLabel && (
              <span className="text-slate-500">{progressMetrics.elapsedLabel}</span>
            )}
            <span
              className={
                progressMetrics.status === 'running'
                  ? 'text-blue-700 font-medium'
                  : progressMetrics.status === 'completed'
                    ? 'text-emerald-700 font-medium'
                    : progressMetrics.status === 'failed'
                      ? 'text-red-700 font-medium'
                      : 'text-slate-600'
              }
            >
              {progressMetrics.etaLabel}
            </span>
            <span className="text-slate-900 font-semibold w-10 text-right">
              {progressMetrics.percent}%
            </span>
          </div>
        </div>

        {/* Proportional Progress Track with Historical Step Weight Markers */}
        <div
          role="progressbar"
          aria-label="Electron-Builder build progress"
          aria-valuenow={progressMetrics.percent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuetext={`${progressMetrics.percent}% — ${progressMetrics.etaLabel}`}
          className="relative h-2.5 w-full bg-slate-100 rounded-full overflow-hidden"
        >
          <div
            className={`h-full rounded-full transition-all duration-500 ease-out ${
              progressMetrics.status === 'completed'
                ? 'bg-emerald-600'
                : progressMetrics.status === 'failed'
                  ? 'bg-red-600'
                  : 'bg-blue-600'
            }`}
            style={{ width: `${progressMetrics.percent}%` }}
          />
          {stepBoundaryMarkers.map((pos, idx) => (
            <span
              key={idx}
              aria-hidden="true"
              className="absolute top-0 bottom-0 w-px bg-white/80 pointer-events-none"
              style={{ left: `${pos.toFixed(1)}%` }}
            />
          ))}
        </div>

        {/* Step-by-Step Progress vs Historical Average */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-0.5">
          {progressMetrics.stepBreakdown.map((step) => (
            <div key={step.id} className="min-w-0">
              <div
                className={`text-[11px] font-mono truncate ${
                  step.status === 'completed'
                    ? 'text-emerald-700 font-medium'
                    : step.status === 'running'
                      ? 'text-blue-700 font-semibold'
                      : step.status === 'failed'
                        ? 'text-red-700 font-semibold'
                        : 'text-slate-500'
                }`}
              >
                {step.shortLabel}
              </div>
              <div className="text-[11px] font-mono tabular-nums text-slate-400 truncate mt-0.5">
                {step.status === 'completed' && step.actualSec !== null
                  ? `${formatDurationShort(step.actualSec)} / ${formatDurationShort(step.historicalAvgSec)} avg`
                  : step.status === 'running' && step.actualSec !== null
                    ? `${formatDurationShort(step.actualSec)} / ~${formatDurationShort(step.historicalAvgSec)} avg`
                    : `~${formatDurationShort(step.historicalAvgSec)} avg`}
              </div>
            </div>
          ))}
        </div>

        {/* Historical Size-Tier Estimation Basis (unboxed metadata) */}
        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-slate-500">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-medium text-slate-700">
              {progressMetrics.estimate.tierLabel}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {progressMetrics.estimate.totalFiles} files ({formatBytes(progressMetrics.estimate.totalBytes)})
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              Historical avg ~{formatDurationShort(progressMetrics.estimate.averageTotalSeconds)}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {progressMetrics.estimate.recordedRunsCount > 0
                ? `${progressMetrics.estimate.recordedRunsCount} similar ${
                    progressMetrics.estimate.recordedRunsCount === 1 ? 'build' : 'builds'
                  } recorded`
                : `Size-tier baseline (${progressMetrics.estimate.tierCriteria})`}
            </span>
          </div>
          {progressMetrics.paceNote && (
            <span className="font-mono tabular-nums text-slate-600">
              {progressMetrics.paceNote}
            </span>
          )}
        </div>
      </div>

      {/* Build Pipeline Steps + Real-Time Streaming Terminal Log Window */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <h2 className="text-base font-semibold text-slate-900">Build Pipeline Steps</h2>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                {buildJob?.durationMs !== null && buildJob?.durationMs !== undefined
                  ? `${(buildJob.durationMs / 1000).toFixed(1)}s`
                  : building
                    ? 'Running'
                    : 'Idle'}
              </span>
            </div>

            <ol className="divide-y divide-slate-100 mt-2">
              {displaySteps.map((step, index) => (
                <li key={step.id} className="py-3.5 flex items-start gap-3">
                  <div className="mt-0.5 shrink-0">
                    {step.status === 'completed' && <Check className="w-4 h-4 text-emerald-600" />}
                    {step.status === 'running' && <Loader2 className="w-4 h-4 text-blue-600 animate-spin" />}
                    {step.status === 'failed' && <XCircle className="w-4 h-4 text-red-600" />}
                    {step.status === 'pending' && (
                      <span className="inline-block w-4 text-center text-xs font-mono tabular-nums text-slate-400">
                        {index + 1}
                      </span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-sm font-medium text-slate-900">{step.label}</span>
                      {typeof step.durationMs === 'number' && step.durationMs > 0 && (
                        <span className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0">
                          {formatDurationShort(step.durationMs / 1000)}
                        </span>
                      )}
                    </div>
                    {step.detail && <div className="text-xs text-slate-500 mt-0.5">{step.detail}</div>}
                  </div>
                </li>
              ))}
            </ol>
          </div>

          {buildJob?.error && (
            <div className="mt-4 p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-700 font-mono">
              {buildJob.error}
            </div>
          )}
        </div>

        {/* Real-Time Streaming Electron-Builder Terminal Window */}
        <div className="lg:col-span-8 bg-[#0F172A] border border-slate-800 rounded-lg overflow-hidden flex flex-col">
          {/* Terminal Title & Live Stream Status Bar */}
          <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-slate-950/60">
            <div className="flex items-center gap-2.5 min-w-0">
              <Terminal className="w-4 h-4 text-slate-400 shrink-0" />
              <span className="text-xs font-semibold text-slate-100 whitespace-nowrap">
                Electron-Builder Terminal Output
              </span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span
                className={`text-xs font-mono whitespace-nowrap ${
                  building
                    ? 'text-sky-400'
                    : buildJob?.status === 'completed'
                      ? 'text-emerald-400'
                      : buildJob?.status === 'failed'
                        ? 'text-red-400'
                        : 'text-slate-400'
                }`}
              >
                {streamStatusLabel}
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer select-none pr-1">
                <input
                  type="checkbox"
                  checked={autoScroll}
                  onChange={(e) => setAutoScroll(e.target.checked)}
                  className="w-3.5 h-3.5 rounded border-slate-600 bg-slate-800 text-blue-500 focus:ring-blue-500"
                />
                <span>Auto-scroll</span>
              </label>

              <button
                type="button"
                disabled={!rawLogs.length}
                onClick={handleCopyLogs}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs text-slate-300 bg-slate-800/90 hover:bg-slate-700 rounded transition-colors disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                {copiedLogs ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedLogs ? 'Copied' : 'Copy'}
              </button>

              <button
                type="button"
                disabled={!rawLogs.length}
                onClick={handleDownloadLogs}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs text-slate-300 bg-slate-800/90 hover:bg-slate-700 rounded transition-colors disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Save .log
              </button>

              <button
                type="button"
                disabled={!rawLogs.length || building}
                onClick={onClearLogs}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs text-slate-300 bg-slate-800/90 hover:bg-slate-700 rounded transition-colors disabled:opacity-40 whitespace-nowrap shrink-0"
                title="Clear terminal output"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear
              </button>
            </div>
          </div>

          {/* Terminal Filter & Search Toolbar */}
          <div className="px-4 py-2 border-b border-slate-800/90 bg-slate-900/80 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-0.5 bg-slate-800 rounded">
              {(
                [
                  { id: 'all', label: 'All Output' },
                  { id: 'issues', label: 'Warnings & Errors' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSeverityFilter(tab.id)}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    severityFilter === tab.id
                      ? 'bg-slate-700 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-3">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={logSearch}
                  onChange={(e) => setLogSearch(e.target.value)}
                  placeholder="Filter terminal lines..."
                  className="pl-8 pr-2.5 py-1 text-xs bg-slate-950 border border-slate-700 rounded text-slate-200 placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-blue-500 w-48"
                />
              </div>
              <span className="text-[11px] font-mono tabular-nums text-slate-400 whitespace-nowrap">
                {filteredLogs.length} / {rawLogs.length} lines
              </span>
            </div>
          </div>

          {/* Streaming Terminal Output Body */}
          <div
            ref={logContainerRef}
            className="p-4 h-96 overflow-y-auto font-mono text-xs space-y-1 bg-[#0B1220]"
          >
            {rawLogs.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-6">
                <p className="text-slate-300 font-medium text-xs">
                  Electron-Builder terminal stream is ready
                </p>
                <p className="mt-1.5 text-slate-500 text-xs max-w-md leading-relaxed">
                  Click &ldquo;Build Windows .EXE&rdquo; to compile your production web bundle and stream live stdout and stderr output from Vite and Electron Builder line by line.
                </p>
              </div>
            ) : filteredLogs.length === 0 ? (
              <div className="py-12 text-center text-slate-500">
                No terminal lines match your current filter.
              </div>
            ) : (
              filteredLogs.map((entry) => {
                const lineColor =
                  entry.level === 'error'
                    ? 'text-red-400'
                    : entry.level === 'warning'
                      ? 'text-amber-300'
                      : entry.level === 'step'
                        ? 'text-sky-300 font-medium'
                        : entry.level === 'success'
                          ? 'text-emerald-400'
                          : 'text-slate-200';
                return (
                  <div key={entry.lineNumber} className="flex items-start gap-3 leading-relaxed">
                    <span className="w-9 shrink-0 text-right select-none text-slate-600 tabular-nums">
                      {String(entry.lineNumber).padStart(3, '0')}
                    </span>
                    <span className={`whitespace-pre-wrap break-all ${lineColor}`}>
                      {entry.line}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Verified Binary Artifacts Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900">Verified Output Artifacts on Disk</h2>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            {artifacts.length} file{artifacts.length === 1 ? '' : 's'}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
              <tr>
                <th className="py-2.5 px-6">Output Path</th>
                <th className="py-2.5 px-6">Type</th>
                <th className="py-2.5 px-6">Binary Check</th>
                <th className="py-2.5 px-6">SHA-256 Checksum</th>
                <th className="py-2.5 px-6 text-right">Size</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {artifacts.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 px-6 text-center text-slate-500">
                    No Windows build artifacts exist yet. Click &ldquo;Build Windows .EXE&rdquo; to compile and verify your installer.
                  </td>
                </tr>
              ) : (
                artifacts.map((art) => (
                  <tr key={art.relativePath} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3 px-6 font-mono text-slate-900 font-medium">{art.relativePath}</td>
                    <td className="py-3 px-6 text-slate-600 capitalize">{art.kind}</td>
                    <td className="py-3 px-6">
                      {art.validPeHeader === true && (
                        <span className="text-emerald-700 font-medium">Valid Windows PE (MZ)</span>
                      )}
                      {art.validPeHeader === false && (
                        <span className="text-red-700 font-medium">Invalid PE Header</span>
                      )}
                      {art.validPeHeader === null && <span className="text-slate-500">ASAR Archive</span>}
                    </td>
                    <td className="py-3 px-6 font-mono text-slate-500" title={art.sha256}>
                      {art.sha256.slice(0, 18)}…
                    </td>
                    <td className="py-3 px-6 text-right font-mono tabular-nums text-slate-900">
                      {formatBytes(art.sizeBytes)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
