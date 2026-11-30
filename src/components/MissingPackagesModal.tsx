import React, { useEffect, useRef, useState } from 'react';
import { Check, Loader2, PackagePlus, Plus, X, XCircle } from 'lucide-react';
import type { MissingPackageInfo, PackageInstallJobStatus } from '../types/packager';

interface MissingPackagesModalProps {
  open: boolean;
  context: 'analysis' | 'pre-build';
  missingPackages: MissingPackageInfo[];
  installJob: PackageInstallJobStatus | null;
  installing: boolean;
  onConfirmInstall: (
    selected: Array<{ name: string; version?: string; target: 'devDependencies' | 'dependencies' }>
  ) => void;
  onSkipAndBuild?: () => void;
  onClose: () => void;
}

export const MissingPackagesModal: React.FC<MissingPackagesModalProps> = ({
  open,
  context,
  missingPackages,
  installJob,
  installing,
  onConfirmInstall,
  onSkipAndBuild,
  onClose,
}) => {
  const [selectedNames, setSelectedNames] = useState<string[]>([]);
  const [customPackages, setCustomPackages] = useState<MissingPackageInfo[]>([]);
  const [newPkgName, setNewPkgName] = useState('');
  const [newPkgTarget, setNewPkgTarget] = useState<'devDependencies' | 'dependencies'>('devDependencies');
  const [inputError, setInputError] = useState<string | null>(null);
  const logsContainerRef = useRef<HTMLDivElement | null>(null);

  const allPackages = [...missingPackages, ...customPackages];

  useEffect(() => {
    if (open) {
      setSelectedNames(missingPackages.map((p) => p.name));
      setCustomPackages([]);
      setNewPkgName('');
      setInputError(null);
    }
  }, [open, missingPackages]);

  useEffect(() => {
    const container = logsContainerRef.current;
    if (container) {
      container.scrollTop = container.scrollHeight;
    }
  }, [installJob?.logs.length]);

  if (!open) return null;

  const togglePackage = (name: string) => {
    setSelectedNames((prev) =>
      prev.includes(name) ? prev.filter((item) => item !== name) : [...prev, name]
    );
  };

  const handleAddCustomPackage = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newPkgName.trim();
    if (!cleaned) return;
    if (!/^(?:@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/.test(cleaned)) {
      setInputError('Enter a valid lowercase npm package name (for example: electron-updater or @types/node).');
      return;
    }
    if (allPackages.some((p) => p.name === cleaned)) {
      setInputError(`"${cleaned}" is already in the list.`);
      return;
    }
    setInputError(null);
    const added: MissingPackageInfo = {
      name: cleaned,
      version: 'latest',
      target: newPkgTarget,
      reason: 'Added manually for installation.',
      requiredFor: newPkgTarget === 'devDependencies' ? 'electron' : 'project-build',
    };
    setCustomPackages((prev) => [...prev, added]);
    setSelectedNames((prev) => [...prev, cleaned]);
    setNewPkgName('');
  };

  const handleInstallClick = () => {
    const chosen = allPackages
      .filter((pkg) => selectedNames.includes(pkg.name))
      .map((pkg) => ({ name: pkg.name, version: pkg.version, target: pkg.target }));
    if (chosen.length === 0) return;
    onConfirmInstall(chosen);
  };

  const isCompleted = installJob?.status === 'completed';
  const isFailed = installJob?.status === 'failed';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50"
      role="dialog"
      aria-modal="true"
      aria-labelledby="missing-packages-title"
    >
      <div className="bg-white border border-slate-200 rounded-lg max-w-2xl w-full overflow-hidden shadow-lg flex flex-col max-h-[88vh]">
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <PackagePlus className="w-5 h-5 text-blue-600 shrink-0" />
            <div className="min-w-0">
              <h2 id="missing-packages-title" className="text-base font-semibold text-slate-900 truncate">
                {missingPackages.length > 0
                  ? 'Install Missing Required Packages?'
                  : 'Verify & Install Project Packages'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {context === 'pre-build'
                  ? 'Some required dependencies are missing before building the Windows .exe installer.'
                  : missingPackages.length > 0
                    ? `${missingPackages.length} required package${missingPackages.length === 1 ? '' : 's'} detected as missing. Confirm below to install automatically via npm.`
                    : 'All detected Electron and project dependencies are installed. You can also install additional npm packages below.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={installing}
            onClick={onClose}
            aria-label="Close package prompt"
            className="p-1.5 text-slate-400 hover:text-slate-700 disabled:opacity-40 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 overflow-y-auto space-y-5 flex-1">
          {/* Detected & Custom Package Selection Table */}
          {allPackages.length > 0 && (
            <div className="border border-slate-200 rounded-md overflow-hidden">
              <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
                <span className="font-medium text-slate-700 tabular-nums">
                  {selectedNames.length} of {allPackages.length} selected for automatic install
                </span>
                <button
                  type="button"
                  disabled={installing}
                  onClick={() =>
                    setSelectedNames(
                      selectedNames.length === allPackages.length ? [] : allPackages.map((p) => p.name)
                    )
                  }
                  className="text-blue-600 hover:text-blue-700 font-medium disabled:opacity-40"
                >
                  {selectedNames.length === allPackages.length ? 'Deselect All' : 'Select All'}
                </button>
              </div>

              <ul className="divide-y divide-slate-100 max-h-56 overflow-y-auto">
                {allPackages.map((pkg) => {
                  const checked = selectedNames.includes(pkg.name);
                  return (
                    <li key={pkg.name} className="px-4 py-3 hover:bg-slate-50/70 transition-colors">
                      <label className="flex items-start gap-3 cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={installing}
                          checked={checked}
                          onChange={() => togglePackage(pkg.name)}
                          className="mt-0.5 w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-sm font-mono font-medium text-slate-900">
                              {pkg.name}
                            </span>
                            <span className="text-xs font-mono text-slate-500">
                              {pkg.version} · {pkg.target}
                            </span>
                          </div>
                          <p className="text-xs text-slate-500 mt-0.5">{pkg.reason}</p>
                        </div>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {/* Optional Additional Package Input */}
          <form onSubmit={handleAddCustomPackage} className="space-y-2">
            <label className="block text-xs font-medium text-slate-700">
              Add an additional npm package to install (optional)
            </label>
            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
              <input
                type="text"
                disabled={installing}
                value={newPkgName}
                onChange={(e) => {
                  setNewPkgName(e.target.value);
                  if (inputError) setInputError(null);
                }}
                placeholder="e.g. electron-updater or cross-env"
                className="flex-1 min-w-[180px] px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-slate-50"
              />
              <select
                disabled={installing}
                value={newPkgTarget}
                onChange={(e) =>
                  setNewPkgTarget(e.target.value === 'dependencies' ? 'dependencies' : 'devDependencies')
                }
                className="px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-md text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="devDependencies">devDependencies</option>
                <option value="dependencies">dependencies</option>
              </select>
              <button
                type="submit"
                disabled={installing || !newPkgName.trim()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 disabled:opacity-40"
              >
                <Plus className="w-3.5 h-3.5" />
                Add
              </button>
            </div>
            {inputError && <p className="text-xs text-red-700">{inputError}</p>}
          </form>

          {/* Live npm install terminal output */}
          {installJob && (
            <div className="bg-[#0F172A] border border-slate-800 rounded-md overflow-hidden">
              <div className="px-3.5 py-2 border-b border-slate-800 flex items-center justify-between text-xs">
                <span className="font-medium text-slate-200">npm install output</span>
                <span
                  className={`font-mono ${
                    installing
                      ? 'text-sky-400'
                      : isCompleted
                        ? 'text-emerald-400'
                        : 'text-red-400'
                  }`}
                >
                  {installing ? 'Installing...' : isCompleted ? 'Completed' : 'Failed'}
                </span>
              </div>
              <div
                ref={logsContainerRef}
                className="p-3 max-h-44 overflow-y-auto font-mono text-[11px] text-slate-200 space-y-1 bg-[#0B1220]"
              >
                {installJob.logs.length === 0 ? (
                  <div className="text-slate-500">Starting npm installer...</div>
                ) : (
                  installJob.logs.map((line, i) => (
                    <div key={i} className="whitespace-pre-wrap break-all leading-relaxed">
                      {line}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {isCompleted && (
            <div className="flex items-center gap-2 text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-md px-3.5 py-2.5">
              <Check className="w-4 h-4 shrink-0" />
              <span>Packages installed successfully and project readiness has been updated.</span>
            </div>
          )}

          {isFailed && installJob?.error && (
            <div className="flex items-start gap-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded-md px-3.5 py-2.5">
              <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{installJob.error}</span>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-500">
            Packages are only installed after you confirm.
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {context === 'pre-build' && onSkipAndBuild && !installing && !isCompleted && (
              <button
                type="button"
                onClick={onSkipAndBuild}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
              >
                Skip &amp; Build Anyway
              </button>
            )}
            <button
              type="button"
              disabled={installing}
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0 disabled:opacity-40"
            >
              {isCompleted ? 'Done' : 'Cancel'}
            </button>
            {!isCompleted && (
              <button
                type="button"
                disabled={installing || selectedNames.length === 0}
                onClick={handleInstallClick}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 disabled:opacity-40"
              >
                {installing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {installing
                  ? 'Installing Packages...'
                  : context === 'pre-build'
                    ? `Install (${selectedNames.length}) & Continue Build`
                    : `Install Selected (${selectedNames.length})`}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
