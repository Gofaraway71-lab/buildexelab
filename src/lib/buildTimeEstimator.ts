import type {
  BuildHistoryEntry,
  BuildJobStatus,
  BuildStepStatus,
  HistoricalSizeEstimate,
  ProjectAnalysis,
  ProjectSizeTier,
  WindowsArchitecture,
} from '../types/packager';

const STORAGE_KEY = 'winforge:build-history-v1';
const MAX_HISTORY_ENTRIES = 40;

export const BUILD_STEP_ORDER = ['configure', 'web-build', 'electron-package', 'verify'] as const;

export const STEP_SHORT_LABELS: Record<string, string> = {
  configure: '1. Configure',
  'web-build': '2. Web Build',
  'electron-package': '3. Electron NSIS',
  verify: '4. Verify PE',
};

interface TierBenchmark {
  tier: ProjectSizeTier;
  label: string;
  criteria: string;
  stepSeconds: Record<string, number>;
}

/**
 * Calibrated historical average step durations (in seconds) grouped by project size tier.
 * Used as the baseline prior and blended with real completed build runs for similar project sizes.
 */
export const SIZE_TIER_BENCHMARKS: Record<ProjectSizeTier, TierBenchmark> = {
  small: {
    tier: 'small',
    label: 'Small Project',
    criteria: '< 40 files · < 1 MB',
    stepSeconds: {
      configure: 2.0,
      'web-build': 7.5,
      'electron-package': 28.0,
      verify: 2.5,
    },
  },
  medium: {
    tier: 'medium',
    label: 'Medium Project',
    criteria: '40–150 files · 1–10 MB',
    stepSeconds: {
      configure: 2.8,
      'web-build': 14.0,
      'electron-package': 42.0,
      verify: 3.7,
    },
  },
  large: {
    tier: 'large',
    label: 'Large Project',
    criteria: '150–500 files · 10–40 MB',
    stepSeconds: {
      configure: 3.5,
      'web-build': 26.0,
      'electron-package': 62.0,
      verify: 5.5,
    },
  },
  enterprise: {
    tier: 'enterprise',
    label: 'Enterprise Project',
    criteria: '500+ files · 40+ MB',
    stepSeconds: {
      configure: 4.5,
      'web-build': 45.0,
      'electron-package': 92.0,
      verify: 8.0,
    },
  },
};

export function classifyProjectSize(totalFiles: number, totalBytes: number): ProjectSizeTier {
  const mb = totalBytes / (1024 * 1024);
  if (totalFiles >= 500 || mb >= 40) return 'enterprise';
  if (totalFiles >= 150 || mb >= 10) return 'large';
  if (totalFiles >= 40 || mb >= 1) return 'medium';
  return 'small';
}

export function loadLocalBuildHistory(): BuildHistoryEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is BuildHistoryEntry =>
        Boolean(item) &&
        typeof item.buildId === 'string' &&
        typeof item.totalDurationMs === 'number' &&
        item.totalDurationMs > 0 &&
        typeof item.stepDurationsMs === 'object' &&
        item.stepDurationsMs !== null
    );
  } catch {
    return [];
  }
}

export function saveLocalBuildHistory(entries: BuildHistoryEntry[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(entries.slice(-MAX_HISTORY_ENTRIES)));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export function mergeBuildHistory(
  primary: BuildHistoryEntry[],
  secondary: BuildHistoryEntry[]
): BuildHistoryEntry[] {
  const byId = new Map<string, BuildHistoryEntry>();
  for (const item of [...secondary, ...primary]) {
    if (item && item.buildId && item.totalDurationMs > 0) {
      byId.set(item.buildId, item);
    }
  }
  return Array.from(byId.values())
    .sort((a, b) => Date.parse(a.completedAt) - Date.parse(b.completedAt))
    .slice(-MAX_HISTORY_ENTRIES);
}

export function createBuildHistoryEntry(
  job: BuildJobStatus,
  analysis: ProjectAnalysis | null,
  architecture: WindowsArchitecture
): BuildHistoryEntry | null {
  if (job.status !== 'completed' || !job.durationMs || job.durationMs <= 0) {
    return null;
  }

  const totalFiles = Math.max(1, analysis?.totalFiles ?? 25);
  const totalBytes = Math.max(1024, analysis?.totalBytes ?? 250 * 1024);
  const tier = classifyProjectSize(totalFiles, totalBytes);
  const benchmark = SIZE_TIER_BENCHMARKS[tier];
  const benchmarkTotalSec = Object.values(benchmark.stepSeconds).reduce((a, b) => a + b, 0);

  const stepDurationsMs: Record<string, number> = {};
  let knownSumMs = 0;

  for (const step of job.steps) {
    if (typeof step.durationMs === 'number' && step.durationMs > 0) {
      stepDurationsMs[step.id] = Math.round(step.durationMs);
      knownSumMs += stepDurationsMs[step.id];
    }
  }

  // If any steps lack explicit durationMs (e.g. from older snapshots), distribute remainder proportionally
  if (Object.keys(stepDurationsMs).length < job.steps.length) {
    const remainingMs = Math.max(500, job.durationMs - knownSumMs);
    const missingSteps = job.steps.filter((s) => !(s.id in stepDurationsMs));
    const missingWeight = missingSteps.reduce(
      (sum, s) => sum + (benchmark.stepSeconds[s.id] ?? 10),
      0
    );
    for (const s of missingSteps) {
      const share = (benchmark.stepSeconds[s.id] ?? 10) / Math.max(1, missingWeight);
      stepDurationsMs[s.id] = Math.max(250, Math.round(remainingMs * share));
    }
  }

  // Ensure every standard step key exists
  for (const stepId of BUILD_STEP_ORDER) {
    if (!(stepId in stepDurationsMs)) {
      const ratio = (benchmark.stepSeconds[stepId] ?? 5) / Math.max(1, benchmarkTotalSec);
      stepDurationsMs[stepId] = Math.max(250, Math.round(job.durationMs * ratio));
    }
  }

  return {
    buildId: job.buildId,
    completedAt: job.completedAt || new Date().toISOString(),
    projectSizeTier: tier,
    totalFiles,
    totalBytes,
    architecture,
    totalDurationMs: Math.round(job.durationMs),
    stepDurationsMs,
  };
}

/**
 * Computes similarity weight (0..1) between a historical build's project size and the current project.
 * Builds in the same size tier or within close log-distance of file count & byte size receive highest weight.
 */
function computeProjectSimilarityWeight(
  entry: BuildHistoryEntry,
  targetFiles: number,
  targetBytes: number,
  targetTier: ProjectSizeTier
): number {
  const fileRatio = Math.abs(Math.log2(Math.max(1, entry.totalFiles) / Math.max(1, targetFiles)));
  const byteRatio = Math.abs(Math.log2(Math.max(1024, entry.totalBytes) / Math.max(1024, targetBytes)));
  const distance = fileRatio * 0.55 + byteRatio * 0.45;

  if (entry.projectSizeTier === targetTier) {
    return Math.max(0.45, Math.exp(-distance * 0.4));
  }
  // Allow adjacent-size projects near tier boundaries to contribute gently if close in size
  if (distance <= 1.35) {
    return Math.exp(-distance * 0.85) * 0.55;
  }
  return 0;
}

/**
 * Produces historical average step durations for the current project's size profile by comparing
 * against recorded builds of similar project sizes, anchored by calibrated size-tier benchmarks.
 */
export function computeHistoricalEstimateForProject(
  analysis: ProjectAnalysis | null,
  architecture: WindowsArchitecture,
  history: BuildHistoryEntry[]
): HistoricalSizeEstimate {
  const totalFiles = Math.max(1, analysis?.totalFiles ?? 25);
  const totalBytes = Math.max(1024, analysis?.totalBytes ?? 320 * 1024);
  const tier = classifyProjectSize(totalFiles, totalBytes);
  const benchmark = SIZE_TIER_BENCHMARKS[tier];

  // Architecture adjustment on benchmark prior (arm64 cross-build slightly slower than x64)
  const archMultiplier = architecture === 'arm64' ? 1.08 : 1.0;

  // Weight matching historical runs by size similarity and recency
  const weightedMatches = history
    .map((entry, idx) => {
      const sizeWeight = computeProjectSimilarityWeight(entry, totalFiles, totalBytes, tier);
      if (sizeWeight <= 0) return null;
      const recencyBoost = 0.75 + 0.25 * ((idx + 1) / Math.max(1, history.length));
      const archBoost = entry.architecture === architecture ? 1.1 : 0.95;
      return {
        entry,
        weight: sizeWeight * recencyBoost * archBoost,
      };
    })
    .filter((item): item is { entry: BuildHistoryEntry; weight: number } => item !== null);

  const recordedRunsCount = weightedMatches.length;
  const totalObservedWeight = weightedMatches.reduce((sum, m) => sum + m.weight, 0);
  // Prior weight fades out cleanly as more real builds of similar size are recorded
  const priorWeight = recordedRunsCount === 0 ? 1 : recordedRunsCount < 3 ? 1.0 : 0.25;

  const averageStepSeconds: Record<string, number> = {};
  let averageTotalSeconds = 0;

  for (const stepId of BUILD_STEP_ORDER) {
    const baseSec =
      (benchmark.stepSeconds[stepId] ?? 10) *
      (stepId === 'electron-package' ? archMultiplier : 1);

    let weightedSecSum = baseSec * priorWeight;
    let weightSum = priorWeight;

    for (const match of weightedMatches) {
      const recordedMs = match.entry.stepDurationsMs[stepId];
      if (typeof recordedMs === 'number' && recordedMs > 0) {
        weightedSecSum += (recordedMs / 1000) * match.weight;
        weightSum += match.weight;
      }
    }

    const avgSec = Math.max(0.5, weightedSecSum / Math.max(0.001, weightSum));
    averageStepSeconds[stepId] = Number(avgSec.toFixed(1));
    averageTotalSeconds += avgSec;
  }

  const source: HistoricalSizeEstimate['source'] =
    recordedRunsCount >= 3
      ? 'recorded-history'
      : recordedRunsCount > 0 && totalObservedWeight > 0
        ? 'blended-history'
        : 'baseline-benchmark';

  return {
    tier,
    tierLabel: benchmark.label,
    tierCriteria: benchmark.criteria,
    totalFiles,
    totalBytes,
    sampleCount: recordedRunsCount,
    recordedRunsCount,
    averageTotalSeconds: Number(averageTotalSeconds.toFixed(1)),
    averageStepSeconds,
    source,
  };
}

export function formatEtaSeconds(seconds: number): string {
  const clamped = Math.max(1, Math.round(seconds));
  if (clamped < 60) return `~${clamped}s remaining`;
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return secs > 0 ? `~${mins}m ${secs}s remaining` : `~${mins}m remaining`;
}

export function formatDurationShort(seconds: number): string {
  if (seconds < 10) return `${seconds.toFixed(1)}s`;
  if (seconds < 60) return `${Math.round(seconds)}s`;
  const mins = Math.floor(seconds / 60);
  const secs = Math.round(seconds % 60);
  return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
}

export function formatElapsedClock(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function estimateElectronPackageLogProgress(logs: string[]): number {
  let hint = 0;
  for (let i = logs.length - 1; i >= Math.max(0, logs.length - 45); i--) {
    const line = logs[i].toLowerCase();
    if (line.includes('building block map')) {
      hint = Math.max(hint, 0.9);
    } else if (line.includes('building') && line.includes('nsis')) {
      hint = Math.max(hint, 0.62);
    } else if (line.includes('packaging')) {
      hint = Math.max(hint, 0.3);
    } else if (line.includes('electron-builder')) {
      hint = Math.max(hint, 0.12);
    }
  }
  return hint;
}

export interface StepProgressBreakdown {
  id: string;
  shortLabel: string;
  status: BuildStepStatus['status'];
  historicalAvgSec: number;
  weightPercent: number;
  actualSec: number | null;
}

export interface BuildProgressMetrics {
  percent: number;
  status: 'idle' | 'running' | 'completed' | 'failed';
  headline: string;
  etaLabel: string;
  elapsedLabel: string | null;
  paceNote: string | null;
  remainingSeconds: number | null;
  estimate: HistoricalSizeEstimate;
  stepBreakdown: StepProgressBreakdown[];
}

export function calculateBuildProgress(params: {
  displaySteps: BuildStepStatus[];
  buildJob: BuildJobStatus | null;
  building: boolean;
  nowMs: number;
  rawLogs: string[];
  architecture: WindowsArchitecture;
  estimate: HistoricalSizeEstimate;
  clientStepStartTimes: Record<string, number>;
}): BuildProgressMetrics {
  const {
    displaySteps,
    buildJob,
    building,
    nowMs,
    rawLogs,
    architecture,
    estimate,
    clientStepStartTimes,
  } = params;

  const totalHistoricalSec = displaySteps.reduce(
    (sum, step) => sum + (estimate.averageStepSeconds[step.id] ?? 10),
    0
  );

  const getStepActualSec = (step: BuildStepStatus): number | null => {
    if (typeof step.durationMs === 'number' && step.durationMs > 0) {
      return step.durationMs / 1000;
    }
    if (step.status === 'running' && buildJob) {
      const serverStart = step.startedAt ? Date.parse(step.startedAt) : NaN;
      const clientStart = clientStepStartTimes[`${buildJob.buildId}:${step.id}`];
      const fallbackStart = Date.parse(buildJob.startedAt);
      const startMs = Number.isFinite(serverStart)
        ? serverStart
        : clientStart ?? (Number.isFinite(fallbackStart) ? fallbackStart : nowMs);
      return Math.max(0, (nowMs - startMs) / 1000);
    }
    return null;
  };

  const stepBreakdown: StepProgressBreakdown[] = displaySteps.map((step, idx) => {
    const histSec = estimate.averageStepSeconds[step.id] ?? 10;
    return {
      id: step.id,
      shortLabel: STEP_SHORT_LABELS[step.id] || `${idx + 1}. ${step.id}`,
      status: step.status,
      historicalAvgSec: histSec,
      weightPercent: (histSec / Math.max(1, totalHistoricalSec)) * 100,
      actualSec: getStepActualSec(step),
    };
  });

  const completedCount = displaySteps.filter((s) => s.status === 'completed').length;
  const runningIndex = displaySteps.findIndex((s) => s.status === 'running');
  const failedIndex = displaySteps.findIndex((s) => s.status === 'failed');

  if (buildJob?.status === 'completed') {
    const totalSec = buildJob.durationMs !== null ? buildJob.durationMs / 1000 : null;
    let paceNote: string | null = null;
    if (totalSec !== null && totalHistoricalSec > 0) {
      const deltaPct = Math.round(((totalSec - totalHistoricalSec) / totalHistoricalSec) * 100);
      if (deltaPct <= -5) {
        paceNote = `${Math.abs(deltaPct)}% faster than ${estimate.tierLabel.toLowerCase()} avg`;
      } else if (deltaPct >= 5) {
        paceNote = `${deltaPct}% slower than ${estimate.tierLabel.toLowerCase()} avg`;
      } else {
        paceNote = `Matched ${estimate.tierLabel.toLowerCase()} historical avg`;
      }
    }
    return {
      percent: 100,
      status: 'completed',
      headline: `All ${displaySteps.length} build stages completed`,
      etaLabel: totalSec !== null ? `Completed in ${totalSec.toFixed(1)}s` : 'Build complete',
      elapsedLabel: buildJob.durationMs !== null ? `Elapsed ${formatElapsedClock(buildJob.durationMs)}` : null,
      paceNote,
      remainingSeconds: 0,
      estimate,
      stepBreakdown,
    };
  }

  if (buildJob?.status === 'failed') {
    const completedWeight = displaySteps.reduce(
      (sum, step) =>
        sum + (step.status === 'completed' ? estimate.averageStepSeconds[step.id] ?? 10 : 0),
      0
    );
    const pct = Math.min(95, Math.round((completedWeight / Math.max(1, totalHistoricalSec)) * 100));
    const failedStep = failedIndex >= 0 ? displaySteps[failedIndex] : null;
    return {
      percent: pct,
      status: 'failed',
      headline: failedStep
        ? `Failed on Step ${failedIndex + 1} of ${displaySteps.length} · ${failedStep.label}`
        : 'Build process halted with an error',
      etaLabel: 'Stopped',
      elapsedLabel: buildJob.durationMs !== null ? `Elapsed ${formatElapsedClock(buildJob.durationMs)}` : null,
      paceNote: null,
      remainingSeconds: null,
      estimate,
      stepBreakdown,
    };
  }

  if (building && buildJob) {
    // Compare completed steps against their historical averages to calibrate the remaining pace
    let completedActualSec = 0;
    let completedHistSec = 0;

    for (const step of displaySteps) {
      if (step.status === 'completed' && typeof step.durationMs === 'number' && step.durationMs > 0) {
        completedActualSec += step.durationMs / 1000;
        completedHistSec += estimate.averageStepSeconds[step.id] ?? 10;
      }
    }

    // Damped pace ratio so early short steps don't cause extreme swings
    const rawPaceRatio =
      completedHistSec >= 2 ? completedActualSec / completedHistSec : 1.0;
    const paceFactor =
      completedHistSec >= 2
        ? Math.min(1.55, Math.max(0.7, 1 + (rawPaceRatio - 1) * 0.55))
        : 1.0;

    let paceNote: string | null = null;
    if (completedHistSec >= 2) {
      const diffPct = Math.round((paceFactor - 1) * 100);
      if (diffPct <= -5) {
        paceNote = `~${Math.abs(diffPct)}% faster than ${estimate.tierLabel.toLowerCase()} avg`;
      } else if (diffPct >= 5) {
        paceNote = `~${diffPct}% slower than ${estimate.tierLabel.toLowerCase()} avg`;
      } else {
        paceNote = `On pace with ${estimate.tierLabel.toLowerCase()} avg`;
      }
    }

    let weightedDone = 0;
    let remainingSeconds = 0;

    for (const step of displaySteps) {
      const histSec = estimate.averageStepSeconds[step.id] ?? 10;
      const adjustedEstSec = Math.max(1, histSec * paceFactor);

      if (step.status === 'completed') {
        weightedDone += histSec;
      } else if (step.status === 'running') {
        const stepElapsedSec = getStepActualSec(step) ?? 0;
        let stepFraction = 1 - Math.exp((-stepElapsedSec / adjustedEstSec) * 1.45);
        if (step.id === 'electron-package') {
          stepFraction = Math.max(stepFraction, estimateElectronPackageLogProgress(rawLogs));
        }
        stepFraction = Math.min(0.95, Math.max(0.06, stepFraction));
        weightedDone += histSec * stepFraction;

        const stepRemaining =
          stepElapsedSec < adjustedEstSec * 0.9
            ? adjustedEstSec - stepElapsedSec
            : Math.max(2, adjustedEstSec * (1 - stepFraction));
        remainingSeconds += stepRemaining;
      } else if (step.status === 'pending') {
        remainingSeconds += adjustedEstSec;
      }
    }

    const percent = Math.min(
      98,
      Math.max(3, Math.round((weightedDone / Math.max(1, totalHistoricalSec)) * 100))
    );
    const activeStep = runningIndex >= 0 ? displaySteps[runningIndex] : null;
    const startedMs = Date.parse(buildJob.startedAt);
    const elapsedMs = Number.isFinite(startedMs) ? Math.max(0, nowMs - startedMs) : 0;

    return {
      percent,
      status: 'running',
      headline: activeStep
        ? `Step ${runningIndex + 1} of ${displaySteps.length} · ${activeStep.label}`
        : `Running build (${completedCount} of ${displaySteps.length} steps completed)`,
      etaLabel: remainingSeconds <= 2.5 ? 'Finalizing...' : formatEtaSeconds(remainingSeconds),
      elapsedLabel: `Elapsed ${formatElapsedClock(elapsedMs)}`,
      paceNote,
      remainingSeconds,
      estimate,
      stepBreakdown,
    };
  }

  return {
    percent: 0,
    status: 'idle',
    headline: `Ready to build Windows ${architecture} NSIS installer`,
    etaLabel: `Est. ~${formatDurationShort(totalHistoricalSec)}`,
    elapsedLabel: null,
    paceNote: null,
    remainingSeconds: totalHistoricalSec,
    estimate,
    stepBreakdown,
  };
}
