import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  Cpu,
  FolderOpen,
  FolderUp,
  GitBranch,
  Globe,
  Loader2,
  PackagePlus,
  Play,
  RefreshCw,
  Search,
  AlertCircle,
} from 'lucide-react';
import type { ProjectAnalysis, ProjectFileEntry, WindowsArchitecture } from '../types/packager';
import { formatBytes } from '../lib/offlineFallback';

interface AnalysisViewProps {
  analysis: ProjectAnalysis | null;
  selectedArchitecture: WindowsArchitecture;
  loading: boolean;
  importing: boolean;
  importStatusLabel: string | null;
  uploadError: string | null;
  offlineMode: boolean;
  building: boolean;
  canStartBuild: boolean;
  buildDisabledReason: string | null;
  onRefresh: () => void;
  onUploadZip: (file: File) => void;
  onUploadFolder: (files: FileList, autoBuild: boolean) => void;
  onImportGitHub: (repoUrl: string, branch: string, autoBuild: boolean) => void;
  onSwitchWorkspace: () => void;
  onOpenPackagePrompt: () => void;
  onStartBuild: () => void;
  onProceedNext: () => void;
}

type CategoryFilter = 'all' | ProjectFileEntry['category'];
type ImportSourceTab = 'folder' | 'github' | 'zip';

export const AnalysisView: React.FC<AnalysisViewProps> = ({
  analysis,
  selectedArchitecture,
  loading,
  importing,
  importStatusLabel,
  uploadError,
  offlineMode,
  building,
  canStartBuild,
  buildDisabledReason,
  onRefresh,
  onUploadZip,
  onUploadFolder,
  onImportGitHub,
  onSwitchWorkspace,
  onOpenPackagePrompt,
  onStartBuild,
  onProceedNext,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [importTab, setImportTab] = useState<ImportSourceTab>('folder');
  const [githubUrl, setGithubUrl] = useState('');
  const [githubBranch, setGithubBranch] = useState('');
  const [autoBuildOnFolderSelect, setAutoBuildOnFolderSelect] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  const filteredFiles = useMemo(() => {
    if (!analysis) return [];
    return analysis.files.filter((file) => {
      const matchesCat = categoryFilter === 'all' || file.category === categoryFilter;
      const matchesQuery =
        !searchQuery.trim() || file.path.toLowerCase().includes(searchQuery.trim().toLowerCase());
      return matchesCat && matchesQuery;
    });
  }, [analysis, categoryFilter, searchQuery]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onUploadZip(file);
      e.target.value = '';
    }
  };

  const handleFolderChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      onUploadFolder(files, autoBuildOnFolderSelect);
      e.target.value = '';
    }
  };

  const handleGitHubSubmit = (autoBuild: boolean) => {
    const trimmed = githubUrl.trim();
    if (!trimmed) return;
    onImportGitHub(trimmed, githubBranch.trim(), autoBuild);
  };

  if (loading && !analysis) {
    return (
      <div className="space-y-6">
        <div className="h-24 bg-white border border-slate-200 rounded-lg animate-pulse" />
        <div className="h-64 bg-white border border-slate-200 rounded-lg animate-pulse" />
      </div>
    );
  }

  if (!analysis) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-8 text-center">
        <p className="text-sm text-slate-600 mb-4">No project data loaded yet.</p>
        <button
          type="button"
          onClick={onRefresh}
          className="px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 transition-colors"
        >
          Analyze Project
        </button>
      </div>
    );
  }

  const passedCount = analysis.readiness.filter((r) => r.passed).length;

  return (
    <div className="space-y-8">
      {/* Section Header */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            01. Project Analysis
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Detected framework, build pipeline, source files, and Windows desktop packaging readiness.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {analysis.sourceType !== 'workspace' && (
            <button
              type="button"
              onClick={onSwitchWorkspace}
              className="px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              Use Current Workspace
            </button>
          )}
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Rescan
          </button>
          <button
            type="button"
            onClick={onProceedNext}
            className="px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
          >
            Configure Desktop Window
          </button>
        </div>
      </div>

      {/* Detected Stack Summary Strip */}
      <div className="bg-white border border-slate-200 rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-slate-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">Detected Framework</div>
          <div className="mt-1.5 text-lg font-semibold text-slate-900">{analysis.framework}</div>
          <div className="mt-1 text-xs text-slate-500">{analysis.buildSystem}</div>
        </div>
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">Entry Point &amp; Output</div>
          <div className="mt-1.5 text-lg font-semibold font-mono text-slate-900 truncate" title={analysis.entryPoint}>
            {analysis.entryPoint}
          </div>
          <div className="mt-1 text-xs font-mono text-slate-500">
            Output: {analysis.outputDir}/
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">Source Footprint</div>
          <div className="mt-1.5 text-lg font-semibold font-mono tabular-nums text-slate-900">
            {analysis.totalFiles} files
          </div>
          <div className="mt-1 text-xs font-mono tabular-nums text-slate-500">
            {formatBytes(analysis.totalBytes)} · {analysis.assetCount} assets
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">Conversion Readiness</div>
          <div className="mt-1.5 text-lg font-semibold font-mono tabular-nums text-slate-900">
            {passedCount} / {analysis.readiness.length} ready
          </div>
          <div
            className="mt-1 text-xs text-slate-500 truncate"
            title={analysis.sourceLocation || undefined}
          >
            {analysis.sourceType === 'workspace'
              ? 'Active workspace folder'
              : analysis.sourceType === 'folder'
                ? analysis.sourceLocation || 'Selected local folder'
                : analysis.sourceType === 'github'
                  ? analysis.sourceLocation || 'GitHub repository'
                  : analysis.sourceLocation || 'Uploaded ZIP archive'}
          </div>
        </div>
      </div>

      {/* Auto-Detected Windows Architecture Optimization Strip */}
      {analysis.detectedArchitecture && (
        <div className="bg-white border border-slate-200 rounded-lg px-5 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <Cpu className="w-4 h-4 text-blue-600 shrink-0 mt-0.5 sm:mt-0" />
            <div className="min-w-0">
              <div className="text-sm font-medium text-slate-900">
                Detected Target Architecture:{' '}
                <span className="font-mono font-semibold text-blue-700">
                  Windows {analysis.detectedArchitecture.architecture}
                </span>
              </div>
              <div className="text-xs text-slate-500 mt-0.5">
                {analysis.detectedArchitecture.detail}
              </div>
            </div>
          </div>
          <div className="text-xs font-mono text-slate-600 whitespace-nowrap shrink-0">
            {selectedArchitecture === analysis.detectedArchitecture.architecture
              ? `DesktopConfig optimized for ${selectedArchitecture}`
              : `Build target overridden to ${selectedArchitecture}`}
          </div>
        </div>
      )}

      {/* Missing Required Packages Callout */}
      {analysis.missingPackages.length > 0 && !offlineMode && (
        <div className="bg-amber-50 border border-amber-200 rounded-lg p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="min-w-0">
            <div className="text-sm font-semibold text-amber-950">
              {analysis.missingPackages.length} missing necessary package
              {analysis.missingPackages.length === 1 ? '' : 's'} detected
            </div>
            <p className="text-xs text-amber-900 mt-1">
              Missing:{' '}
              <span className="font-mono">
                {analysis.missingPackages.map((p) => p.name).join(', ')}
              </span>
              . You can review and install them automatically after confirmation.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenPackagePrompt}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
          >
            <PackagePlus className="w-4 h-4" />
            Review &amp; Install Packages
          </button>
        </div>
      )}

      {/* Detected Stack Metadata Line + External Web App ZIP Uploader */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Electron Packaging Checklist</h2>
              <div className="text-xs text-slate-500 mt-0.5">
                {analysis.technologies.join(' · ')}
              </div>
            </div>
            {!offlineMode && (
              <button
                type="button"
                onClick={onOpenPackagePrompt}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
              >
                <PackagePlus className="w-3.5 h-3.5" />
                {analysis.missingPackages.length > 0
                  ? `Install Missing (${analysis.missingPackages.length})`
                  : 'Install Packages'}
              </button>
            )}
          </div>

          <ul className="divide-y divide-slate-100 mt-2">
            {analysis.readiness.map((item) => (
              <li key={item.id} className="py-3.5 flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900">{item.label}</div>
                  <div className="text-xs text-slate-500 mt-0.5">{item.detail}</div>
                </div>
                <div className="shrink-0 flex items-center gap-1.5 text-xs font-medium">
                  {item.passed ? (
                    <span className="inline-flex items-center gap-1 text-emerald-700">
                      <Check className="w-3.5 h-3.5" />
                      Ready
                    </span>
                  ) : (
                    <span className="text-amber-700">Pending</span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200">
              <h2 className="text-base font-semibold text-slate-900">Select Project Source</h2>
              <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-md">
                {(
                  [
                    { id: 'folder' as ImportSourceTab, label: 'Local Folder' },
                    { id: 'github' as ImportSourceTab, label: 'GitHub URL' },
                    { id: 'zip' as ImportSourceTab, label: '.ZIP' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    disabled={importing}
                    onClick={() => setImportTab(tab.id)}
                    className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                      importTab === tab.id
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <p className="mt-3 text-xs text-slate-600 leading-relaxed">
              {importTab === 'folder'
                ? 'Browse any web app folder on your local drives (React, Vue, Angular, Vite, or HTML/CSS/JS). node_modules and .git are skipped automatically.'
                : importTab === 'github'
                  ? 'Import any public GitHub repository by HTTPS URL or owner/repo shorthand, inspect its stack, and compile a standalone Windows installer.'
                  : 'Upload a .ZIP archive of your web application to inspect its files and package a Windows Setup.exe without modifying your original source.'}
            </p>
          </div>

          <div className="mt-5 space-y-3">
            {/* Local Drive Folder Picker */}
            {importTab === 'folder' && (
              <div className="space-y-3">
                <input
                  ref={folderInputRef}
                  type="file"
                  multiple
                  webkitdirectory=""
                  onChange={handleFolderChange}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={importing || offlineMode}
                  onClick={() => folderInputRef.current?.click()}
                  className="w-full py-7 px-5 border border-dashed border-slate-300 rounded-lg bg-slate-50 hover:bg-slate-100/80 hover:border-blue-400 transition-colors flex flex-col items-center justify-center text-center disabled:opacity-50"
                >
                  {importing ? (
                    <Loader2 className="w-6 h-6 text-blue-600 mb-2.5 animate-spin" />
                  ) : (
                    <FolderOpen className="w-6 h-6 text-slate-600 mb-2.5" />
                  )}
                  <span className="text-sm font-medium text-slate-900">
                    {importing
                      ? importStatusLabel || 'Reading local project folder...'
                      : 'Select Local Project Folder'}
                  </span>
                  <span className="mt-1 text-xs text-slate-500">
                    {offlineMode
                      ? 'Folder import requires the local packaging server'
                      : 'Choose a folder from your local drive (up to 100 MB source files)'}
                  </span>
                </button>

                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    disabled={importing || offlineMode}
                    checked={autoBuildOnFolderSelect}
                    onChange={(e) => setAutoBuildOnFolderSelect(e.target.checked)}
                    className="w-3.5 h-3.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  <span>Run Windows .EXE build process automatically after folder import</span>
                </label>
              </div>
            )}

            {/* GitHub Repository URL Importer */}
            {importTab === 'github' && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleGitHubSubmit(false);
                }}
                className="space-y-3"
              >
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    GitHub Repository URL
                  </label>
                  <div className="relative">
                    <Globe className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      disabled={importing || offlineMode}
                      value={githubUrl}
                      onChange={(e) => setGithubUrl(e.target.value)}
                      placeholder="https://github.com/owner/repo"
                      className="w-full pl-8 pr-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-slate-50"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Branch or Tag <span className="text-slate-400 font-normal">(optional, defaults to repo default)</span>
                  </label>
                  <div className="relative">
                    <GitBranch className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      disabled={importing || offlineMode}
                      value={githubBranch}
                      onChange={(e) => setGithubBranch(e.target.value)}
                      placeholder="main"
                      className="w-full pl-8 pr-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-slate-50"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                  <button
                    type="submit"
                    disabled={importing || offlineMode || !githubUrl.trim()}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap disabled:opacity-50"
                  >
                    {importing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Globe className="w-3.5 h-3.5" />}
                    Import &amp; Analyze
                  </button>
                  <button
                    type="button"
                    disabled={importing || building || offlineMode || !githubUrl.trim()}
                    onClick={() => handleGitHubSubmit(true)}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 transition-colors whitespace-nowrap disabled:opacity-50"
                  >
                    {importing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                    Import &amp; Run Build
                  </button>
                </div>
              </form>
            )}

            {/* ZIP Archive Uploader */}
            {importTab === 'zip' && (
              <div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".zip"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={importing || offlineMode}
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full py-7 px-5 border border-dashed border-slate-300 rounded-lg bg-slate-50 hover:bg-slate-100/80 hover:border-blue-400 transition-colors flex flex-col items-center justify-center text-center disabled:opacity-50"
                >
                  {importing ? (
                    <Loader2 className="w-6 h-6 text-blue-600 mb-2.5 animate-spin" />
                  ) : (
                    <FolderUp className="w-6 h-6 text-slate-600 mb-2.5" />
                  )}
                  <span className="text-sm font-medium text-slate-900">
                    {importing
                      ? importStatusLabel || 'Extracting & inspecting project archive...'
                      : 'Select Web App .ZIP Archive'}
                  </span>
                  <span className="mt-1 text-xs text-slate-500">
                    {offlineMode
                      ? 'Upload requires the local packaging server'
                      : 'Supports Vite, React, Vue, Angular, or static HTML/CSS/JS up to 100 MB'}
                  </span>
                </button>
              </div>
            )}

            {/* Quick Run Build action for already-imported external project */}
            {analysis.sourceType !== 'workspace' && !offlineMode && (
              <div className="pt-3 border-t border-slate-200 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-medium text-slate-900 truncate">
                    Loaded: {analysis.projectName}
                  </div>
                  <div className="text-[11px] text-slate-500 truncate" title={analysis.sourceLocation || ''}>
                    {analysis.sourceLocation || 'External project ready'}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={building || !canStartBuild}
                  title={!canStartBuild && buildDisabledReason ? buildDisabledReason : undefined}
                  onClick={onStartBuild}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  {building ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                  {building ? 'Building...' : 'Run Build'}
                </button>
              </div>
            )}

            {uploadError && (
              <div className="flex items-start gap-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded-md p-3">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{uploadError}</span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Inspected Project Files Table */}
      <div className="bg-white border border-slate-200 rounded-lg">
        <div className="p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Project File Inventory</h2>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              Showing {filteredFiles.length} of {analysis.files.length} inspected files
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
              {(['all', 'source', 'electron', 'config', 'asset'] as CategoryFilter[]).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 capitalize ${
                    categoryFilter === cat
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter file path..."
                className="pl-9 pr-3 py-1.5 text-sm bg-white border border-slate-300 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 w-56"
              />
            </div>
          </div>
        </div>

        <div className="overflow-x-auto max-h-80 overflow-y-auto">
          <table className="w-full text-left border-collapse">
            <thead className="bg-slate-50 sticky top-0 border-b border-slate-200">
              <tr className="text-xs font-medium text-slate-500">
                <th className="py-2.5 px-5">Relative Path</th>
                <th className="py-2.5 px-5">Category</th>
                <th className="py-2.5 px-5 text-right">Size</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filteredFiles.length === 0 ? (
                <tr>
                  <td colSpan={3} className="py-8 px-5 text-center text-slate-500">
                    No files match the current filter.
                  </td>
                </tr>
              ) : (
                filteredFiles.map((file) => (
                  <tr key={file.path} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-2.5 px-5 font-mono text-xs text-slate-900">{file.path}</td>
                    <td className="py-2.5 px-5 text-xs text-slate-600 capitalize">{file.category}</td>
                    <td className="py-2.5 px-5 text-right font-mono text-xs tabular-nums text-slate-600">
                      {formatBytes(file.size)}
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
