import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ChevronDown,
  Minus,
  Square,
  X,
  ShieldCheck,
  Monitor,
  FileText,
  Upload,
  Check,
  FolderTree,
  Cpu,
  SlidersHorizontal,
} from 'lucide-react';
import type { DesktopConfig, DetectedArchitectureInfo, WindowsArchitecture } from '../types/packager';
import type { DesktopConfigValidationResult } from '../lib/validation';
import { formatBytes } from '../lib/offlineFallback';

interface FrameworkPreset {
  id: string;
  label: string;
  tagline: string;
  summary: string;
  patch: Partial<DesktopConfig>;
}

const FRAMEWORK_PRESETS: FrameworkPreset[] = [
  {
    id: 'react-vite',
    label: 'React (Vite)',
    tagline: 'dist/ · 1360×860 · Hardened SPA',
    summary: 'Optimized for Vite + React single-page apps with offline bundle loading and isolated renderer.',
    patch: {
      outputDir: 'dist',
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
      iconBackgroundHex: '#0F172A',
      iconAccentHex: '#2563EB',
    },
  },
  {
    id: 'vue-vite',
    label: 'Vue 3 (Vite)',
    tagline: 'dist/ · 1280×820 · Hardened SPA',
    summary: 'Configured for Vue 3 + Vite builds with compact desktop geometry and sandboxed preload.',
    patch: {
      outputDir: 'dist',
      width: 1280,
      height: 820,
      minWidth: 900,
      minHeight: 600,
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
      iconBackgroundHex: '#111827',
      iconAccentHex: '#059669',
    },
  },
  {
    id: 'svelte',
    label: 'Svelte / SvelteKit',
    tagline: 'build/ · 1200×780 · Lightweight',
    summary: 'Targets SvelteKit adapter-static output (build/) with responsive window sizing.',
    patch: {
      outputDir: 'build',
      width: 1200,
      height: 780,
      minWidth: 840,
      minHeight: 560,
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
      iconBackgroundHex: '#18181B',
      iconAccentHex: '#D97706',
    },
  },
  {
    id: 'nextjs-export',
    label: 'Next.js (Static Export)',
    tagline: 'out/ · 1400×880 · Wide Dashboard',
    summary: 'Configured for Next.js static export (output: "export") producing out/index.html.',
    patch: {
      outputDir: 'out',
      width: 1400,
      height: 880,
      minWidth: 1024,
      minHeight: 680,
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
      iconBackgroundHex: '#0F172A',
      iconAccentHex: '#0284C7',
    },
  },
  {
    id: 'angular',
    label: 'Angular',
    tagline: 'dist/browser · 1360×860 · Menu Bar Visible',
    summary: 'Configured for Angular CLI production output with full native Windows application menu.',
    patch: {
      outputDir: 'dist/browser',
      width: 1360,
      height: 860,
      minWidth: 960,
      minHeight: 640,
      resizable: true,
      minimizable: true,
      maximizable: true,
      closable: true,
      autoHideMenuBar: false,
      offlineSupport: true,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      singleInstance: true,
      iconBackgroundHex: '#1C1917',
      iconAccentHex: '#DC2626',
    },
  },
  {
    id: 'static-html',
    label: 'Static HTML / CSS / JS',
    tagline: './ · 1080×720 · Zero-Build Web App',
    summary: 'Loads root index.html directly without a bundler for classic HTML5/CSS3/JS apps.',
    patch: {
      outputDir: '.',
      width: 1080,
      height: 720,
      minWidth: 720,
      minHeight: 500,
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
      singleInstance: false,
      iconBackgroundHex: '#0C192C',
      iconAccentHex: '#0284C7',
    },
  },
];

interface DesktopConfigViewProps {
  config: DesktopConfig;
  validation: DesktopConfigValidationResult;
  detectedArchitecture: DetectedArchitectureInfo | null;
  iconPreviewUrl: string;
  licenseBusy: boolean;
  licenseMessage: string | null;
  onChange: (patch: Partial<DesktopConfig>) => void;
  onRedetectArchitecture: () => void;
  onUploadLicenseFile: (file: File) => void;
  onProceedNext: () => void;
}

type ViewportPreset = 'desktop' | 'laptop' | 'compact';

function buildLicenseTemplate(kind: 'mit' | 'apache' | 'eula', config: DesktopConfig): string {
  const year = new Date().getFullYear();
  const holder = config.author || config.productName || 'WinForge Desktop Studio';
  const app = config.productName || 'MyApp';

  if (kind === 'mit') {
    return `MIT License

Copyright (c) ${year} ${holder}

Permission is hereby granted, free of charge, to any person obtaining a copy of ${app} and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED.`;
  }

  if (kind === 'apache') {
    return `Apache License, Version 2.0

Copyright ${year} ${holder}

Licensed under the Apache License, Version 2.0 (the "License"); you may not use ${app} except in compliance with the License. You may obtain a copy of the License at http://www.apache.org/licenses/LICENSE-2.0.

Unless required by applicable law or agreed to in writing, software distributed under the License is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.`;
  }

  return `END-USER LICENSE AGREEMENT (EULA)

Software: ${app} (v${config.version || '1.0.0'})
Publisher: ${holder}
Copyright (c) ${year} ${holder}. All rights reserved.

By installing or using ${app}, you agree to be bound by the terms of this End-User License Agreement. You are granted a non-exclusive, non-transferable license to install and run this Windows desktop application on compatible devices.

THIS SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND.`;
}

export const DesktopConfigView: React.FC<DesktopConfigViewProps> = ({
  config,
  validation,
  detectedArchitecture,
  iconPreviewUrl,
  licenseBusy,
  licenseMessage,
  onChange,
  onRedetectArchitecture,
  onUploadLicenseFile,
  onProceedNext,
}) => {
  const [previewPreset, setPreviewPreset] = useState<ViewportPreset>('desktop');
  const [isMaximizedPreview, setIsMaximizedPreview] = useState(false);
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [appliedPreset, setAppliedPreset] = useState<FrameworkPreset | null>(null);
  const licenseInputRef = useRef<HTMLInputElement | null>(null);
  const presetsDropdownRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!presetsOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (presetsDropdownRef.current && !presetsDropdownRef.current.contains(e.target as Node)) {
        setPresetsOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPresetsOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [presetsOpen]);

  const handleApplyPreset = (preset: FrameworkPreset) => {
    onChange(preset.patch);
    setAppliedPreset(preset);
    setPresetsOpen(false);
  };

  const previewSizeLabel =
    previewPreset === 'desktop'
      ? `${config.width} × ${config.height}px`
      : previewPreset === 'laptop'
        ? '1280 × 720px'
        : `${config.minWidth} × ${config.minHeight}px`;

  const productName = config.productName || 'MyApp';
  const effectiveShortcutName = config.shortcutName.trim() || productName;
  const effectiveStartMenuFolder = config.startMenuFolder.trim() || productName;
  const startMenuResolvedPath = config.useStartMenuSubfolder
    ? `Start Menu\\Programs\\${effectiveStartMenuFolder}\\${effectiveShortcutName}.lnk`
    : `Start Menu\\Programs\\${effectiveShortcutName}.lnk`;
  const licenseByteSize = new TextEncoder().encode(config.licenseContent || '').length;

  const handleLicenseFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onUploadLicenseFile(file);
      e.target.value = '';
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            02. Desktop &amp; Window
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Configure Electron application metadata, native Windows frame behavior, renderer security isolation, and advanced NSIS installer options.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {/* Framework Presets Dropdown */}
          <div className="relative" ref={presetsDropdownRef}>
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={presetsOpen}
              onClick={() => setPresetsOpen((open) => !open)}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              <SlidersHorizontal className="w-4 h-4 text-slate-500" />
              <span>{appliedPreset ? `Preset: ${appliedPreset.label}` : 'Presets'}</span>
              <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform ${presetsOpen ? 'rotate-180' : ''}`} />
            </button>

            {presetsOpen && (
              <div
                role="menu"
                aria-label="Framework configuration presets"
                className="absolute right-0 mt-2 w-80 bg-white border border-slate-200 rounded-lg shadow-lg z-30 overflow-hidden"
              >
                <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200">
                  <div className="text-xs font-semibold text-slate-900">Load Framework Preset</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    Updates output folder, window geometry, and security defaults while keeping your app identity.
                  </div>
                </div>
                <div className="py-1 max-h-80 overflow-y-auto divide-y divide-slate-100">
                  {FRAMEWORK_PRESETS.map((preset) => {
                    const isCurrent = appliedPreset?.id === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        role="menuitem"
                        onClick={() => handleApplyPreset(preset)}
                        className={`w-full px-3.5 py-2.5 text-left transition-colors hover:bg-slate-50 ${
                          isCurrent ? 'bg-blue-50/60' : ''
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-900">{preset.label}</span>
                          <span className="text-[11px] font-mono text-slate-500 shrink-0">
                            {preset.patch.outputDir}/
                          </span>
                        </div>
                        <div className="text-[11px] font-mono text-blue-700 mt-0.5">{preset.tagline}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5 leading-snug">{preset.summary}</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onProceedNext}
            className="px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
          >
            Configure Icon &amp; Installer
          </button>
        </div>
      </div>

      {appliedPreset && (
        <div
          role="status"
          className="px-4 py-3 bg-blue-50 border border-blue-200 rounded-lg text-xs text-blue-900 flex items-center justify-between gap-4"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Check className="w-4 h-4 text-blue-700 shrink-0" />
            <span className="truncate">
              Loaded <span className="font-semibold">{appliedPreset.label}</span> preset ({appliedPreset.tagline}).
            </span>
          </div>
          <button
            type="button"
            onClick={() => setAppliedPreset(null)}
            aria-label="Dismiss preset notice"
            className="p-1 text-blue-600 hover:text-blue-900 shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {!validation.isValid && (
        <div
          role="alert"
          className="px-4 py-3.5 bg-red-50 border border-red-200 rounded-lg flex items-start gap-3 text-sm text-red-900"
        >
          <AlertCircle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <div className="font-semibold">Required configuration fields need attention before building</div>
            <p className="text-xs text-red-800">
              {validation.summary} Building a Windows .EXE is paused until all highlighted fields are valid.
            </p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Form Column */}
        <div className="lg:col-span-7 space-y-6">
          {/* Application Identity */}
          <section className="bg-white border border-slate-200 rounded-lg p-6">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <h2 className="text-base font-semibold text-slate-900">Application Identity</h2>
              <span className="text-xs text-slate-500">
                <span className="text-red-600">*</span> Required for Windows build
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-5">
              <div>
                <label htmlFor="desktop-product-name" className="block text-xs font-medium text-slate-700 mb-1.5">
                  Application / Executable Name <span className="text-red-600">*</span>
                </label>
                <input
                  id="desktop-product-name"
                  type="text"
                  value={config.productName}
                  aria-invalid={Boolean(validation.errors.productName)}
                  aria-describedby={validation.errors.productName ? 'desktop-product-name-error' : undefined}
                  onChange={(e) => {
                    const nextName = e.target.value;
                    onChange({
                      productName: nextName,
                      appName: nextName,
                      windowTitle: config.windowTitle === config.productName ? nextName : config.windowTitle,
                      shortcutName: config.shortcutName === config.productName ? nextName : config.shortcutName,
                      startMenuFolder: config.startMenuFolder === config.productName ? nextName : config.startMenuFolder,
                    });
                  }}
                  className={`w-full px-3 py-2 text-sm bg-white border rounded-md text-slate-900 focus:outline-none focus:ring-2 ${
                    validation.errors.productName
                      ? 'border-red-400 focus:ring-red-500'
                      : 'border-slate-300 focus:ring-blue-500'
                  }`}
                />
                {validation.errors.productName && (
                  <p id="desktop-product-name-error" className="mt-1.5 flex items-start gap-1.5 text-xs text-red-700">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{validation.errors.productName}</span>
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="desktop-version" className="block text-xs font-medium text-slate-700 mb-1.5">
                  Version (SemVer) <span className="text-red-600">*</span>
                </label>
                <input
                  id="desktop-version"
                  type="text"
                  value={config.version}
                  aria-invalid={Boolean(validation.errors.version)}
                  aria-describedby={validation.errors.version ? 'desktop-version-error' : undefined}
                  onChange={(e) => onChange({ version: e.target.value })}
                  placeholder="1.0.0"
                  className={`w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border rounded-md text-slate-900 focus:outline-none focus:ring-2 ${
                    validation.errors.version
                      ? 'border-red-400 focus:ring-red-500'
                      : 'border-slate-300 focus:ring-blue-500'
                  }`}
                />
                {validation.errors.version && (
                  <p id="desktop-version-error" className="mt-1.5 flex items-start gap-1.5 text-xs text-red-700">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{validation.errors.version}</span>
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Window Title
                </label>
                <input
                  type="text"
                  value={config.windowTitle}
                  onChange={(e) => onChange({ windowTitle: e.target.value })}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Windows AppUserModelID
                </label>
                <input
                  type="text"
                  value={config.appId}
                  onChange={(e) => onChange({ appId: e.target.value })}
                  className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Publisher / Author
                </label>
                <input
                  type="text"
                  value={config.author}
                  onChange={(e) => onChange({ author: e.target.value })}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label htmlFor="desktop-output-dir" className="block text-xs font-medium text-slate-700 mb-1.5">
                  Web Build Output Folder <span className="text-red-600">*</span>
                </label>
                <input
                  id="desktop-output-dir"
                  type="text"
                  value={config.outputDir}
                  aria-invalid={Boolean(validation.errors.outputDir)}
                  aria-describedby={validation.errors.outputDir ? 'desktop-output-dir-error' : undefined}
                  onChange={(e) => onChange({ outputDir: e.target.value })}
                  placeholder="dist"
                  className={`w-full px-3 py-2 text-sm font-mono bg-white border rounded-md text-slate-900 focus:outline-none focus:ring-2 ${
                    validation.errors.outputDir
                      ? 'border-red-400 focus:ring-red-500'
                      : 'border-slate-300 focus:ring-blue-500'
                  }`}
                />
                {validation.errors.outputDir && (
                  <p id="desktop-output-dir-error" className="mt-1.5 flex items-start gap-1.5 text-xs text-red-700">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{validation.errors.outputDir}</span>
                  </p>
                )}
              </div>
            </div>

            {/* Target Windows CPU Architecture (Auto-Detected during Analysis) */}
            <div className="mt-5 pt-5 border-t border-slate-200 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Cpu className="w-4 h-4 text-slate-600" />
                  <span className="text-xs font-semibold text-slate-900">
                    Target Windows CPU Architecture
                  </span>
                </div>
                <div className="flex items-center gap-3 text-xs">
                  {detectedArchitecture && (
                    <span className="font-mono text-slate-500">
                      Auto-detected: {detectedArchitecture.architecture}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={onRedetectArchitecture}
                    className="text-blue-600 hover:text-blue-700 font-medium whitespace-nowrap"
                  >
                    Auto-detect
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {(
                  [
                    {
                      id: 'x64' as WindowsArchitecture,
                      title: 'Windows x64 (64-bit)',
                      subtitle: 'Intel / AMD processors · Standard Windows 10 & 11',
                    },
                    {
                      id: 'arm64' as WindowsArchitecture,
                      title: 'Windows ARM64',
                      subtitle: 'Snapdragon / Copilot+ PC & Apple Silicon Windows VM',
                    },
                  ] as const
                ).map((archOption) => {
                  const active = config.architecture === archOption.id;
                  return (
                    <button
                      key={archOption.id}
                      type="button"
                      onClick={() => onChange({ architecture: archOption.id })}
                      className={`p-3 rounded-md border text-left transition-colors ${
                        active
                          ? 'border-blue-600 bg-blue-50/70'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-900">{archOption.title}</span>
                        <span className="text-[11px] font-mono text-slate-500">{archOption.id}</span>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">{archOption.subtitle}</div>
                    </button>
                  );
                })}
              </div>

              <p className="text-xs text-slate-500">
                Targeting a single native <span className="font-mono">{config.architecture}</span> build optimizes NSIS compilation time and keeps Setup.exe compact.
              </p>
            </div>
          </section>

          {/* Advanced NSIS Installer Settings */}
          <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <div className="flex items-center gap-2">
                <FolderTree className="w-4 h-4 text-slate-600" />
                <h2 className="text-base font-semibold text-slate-900">Advanced NSIS Installer Settings</h2>
              </div>
              <span className="text-xs font-mono text-slate-500">Shortcuts · Start Menu · License</span>
            </div>

            {/* Shortcut Name & Start Menu Folder */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Shortcut Display Name
                </label>
                <input
                  type="text"
                  value={config.shortcutName}
                  onChange={(e) => onChange({ shortcutName: e.target.value })}
                  placeholder={productName}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <p className="mt-1.5 text-[11px] font-mono text-slate-500 truncate" title={`Desktop\\${effectiveShortcutName}.lnk`}>
                  Desktop\{effectiveShortcutName}.lnk
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Start Menu Folder Name
                </label>
                <input
                  type="text"
                  value={config.startMenuFolder}
                  disabled={!config.useStartMenuSubfolder}
                  onChange={(e) => onChange({ startMenuFolder: e.target.value })}
                  placeholder={productName}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-slate-50 disabled:text-slate-400"
                />
                <p className="mt-1.5 text-[11px] font-mono text-slate-500 truncate" title={startMenuResolvedPath}>
                  {startMenuResolvedPath}
                </p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-1">
              <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.useStartMenuSubfolder}
                  onChange={(e) => onChange({ useStartMenuSubfolder: e.target.checked })}
                  className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                <span>Group Start Menu shortcuts inside a dedicated folder</span>
              </label>
              <span className="text-xs text-slate-500">
                {config.useStartMenuSubfolder ? 'Includes Uninstall shortcut in folder' : 'Places link directly in Start Menu Programs'}
              </span>
            </div>

            {/* Custom license.txt Configuration */}
            <div className="pt-5 border-t border-slate-200 space-y-4">
              <div className="flex items-start justify-between gap-4">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.includeLicense}
                    onChange={(e) => onChange({ includeLicense: e.target.checked })}
                    className="mt-0.5 w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  <div>
                    <div className="text-sm font-medium text-slate-900">
                      Display custom license agreement (license.txt) during setup
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      Adds the NSIS MUI_PAGE_LICENSE step requiring users to accept your license text before selecting an install folder.
                    </div>
                  </div>
                </label>
              </div>

              {config.includeLicense && (
                <div className="space-y-3.5 pt-2">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <FileText className="w-4 h-4 text-slate-500 shrink-0" />
                      <input
                        type="text"
                        value={config.licenseFileName}
                        onChange={(e) => onChange({ licenseFileName: e.target.value })}
                        aria-label="License filename"
                        className="px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md text-slate-900 w-44 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                      <span className="text-xs font-mono tabular-nums text-slate-500 whitespace-nowrap">
                        {formatBytes(licenseByteSize)}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <input
                        ref={licenseInputRef}
                        type="file"
                        accept=".txt,text/plain"
                        onChange={handleLicenseFileSelected}
                        className="hidden"
                      />
                      <button
                        type="button"
                        disabled={licenseBusy}
                        onClick={() => licenseInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        {licenseBusy ? 'Loading...' : 'Select license.txt'}
                      </button>
                    </div>
                  </div>

                  {/* Quick License Templates */}
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="text-slate-500">Insert template:</span>
                    {(
                      [
                        { id: 'eula', label: 'Commercial EULA' },
                        { id: 'mit', label: 'MIT License' },
                        { id: 'apache', label: 'Apache 2.0' },
                      ] as const
                    ).map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() =>
                          onChange({
                            licenseContent: buildLicenseTemplate(tpl.id, config),
                          })
                        }
                        className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200/80 rounded transition-colors whitespace-nowrap shrink-0"
                      >
                        {tpl.label}
                      </button>
                    ))}
                  </div>

                  <textarea
                    rows={6}
                    value={config.licenseContent}
                    onChange={(e) => onChange({ licenseContent: e.target.value })}
                    placeholder="Paste or upload plain-text license agreement contents..."
                    className="w-full px-3 py-2.5 text-xs font-mono leading-relaxed bg-slate-50 border border-slate-300 rounded-md text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />

                  {licenseMessage && (
                    <div className="flex items-center gap-1.5 text-xs text-emerald-700">
                      <Check className="w-3.5 h-3.5 shrink-0" />
                      <span>{licenseMessage}</span>
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>

          {/* Window Geometry & Controls */}
          <section className="bg-white border border-slate-200 rounded-lg p-6">
            <h2 className="text-base font-semibold text-slate-900 pb-4 border-b border-slate-200">
              Window Dimensions &amp; Responsive Controls
            </h2>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mt-5">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Width (px)</label>
                <input
                  type="number"
                  min={640}
                  max={3840}
                  value={config.width}
                  onChange={(e) => onChange({ width: Number(e.target.value) || 1360 })}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Height (px)</label>
                <input
                  type="number"
                  min={480}
                  max={2160}
                  value={config.height}
                  onChange={(e) => onChange({ height: Number(e.target.value) || 860 })}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Min Width</label>
                <input
                  type="number"
                  min={360}
                  max={1920}
                  value={config.minWidth}
                  onChange={(e) => onChange({ minWidth: Number(e.target.value) || 960 })}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Min Height</label>
                <input
                  type="number"
                  min={320}
                  max={1440}
                  value={config.minHeight}
                  onChange={(e) => onChange({ minHeight: Number(e.target.value) || 640 })}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-5 pt-4 border-t border-slate-100">
              {(
                [
                  { key: 'minimizable', label: 'Minimize button' },
                  { key: 'maximizable', label: 'Maximize / Restore button' },
                  { key: 'closable', label: 'Close button' },
                  { key: 'resizable', label: 'Responsive window resizing' },
                  { key: 'autoHideMenuBar', label: 'Auto-hide menu bar (Alt to show)' },
                  { key: 'offlineSupport', label: 'Bundle local assets for offline usage' },
                  { key: 'singleInstance', label: 'Single Windows app instance lock' },
                ] as Array<{ key: keyof DesktopConfig; label: string }>
              ).map((item) => (
                <label key={item.key} className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer py-1">
                  <input
                    type="checkbox"
                    checked={Boolean(config[item.key])}
                    onChange={(e) => onChange({ [item.key]: e.target.checked })}
                    className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  <span>{item.label}</span>
                </label>
              ))}
            </div>
          </section>

          {/* Electron Security Hardening */}
          <section className="bg-white border border-slate-200 rounded-lg p-6">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-700" />
                <h2 className="text-base font-semibold text-slate-900">Electron Security Hardening</h2>
              </div>
              <span className="text-xs text-emerald-700 font-medium">Recommended defaults active</span>
            </div>

            <div className="divide-y divide-slate-100 mt-2">
              <label className="py-3.5 flex items-center justify-between gap-4 cursor-pointer">
                <div>
                  <div className="text-sm font-medium text-slate-900">Context Isolation</div>
                  <div className="text-xs text-slate-500">
                    Isolates preload scripts from the renderer DOM using contextBridge.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={config.contextIsolation}
                  onChange={(e) => onChange({ contextIsolation: e.target.checked })}
                  className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
              </label>

              <label className="py-3.5 flex items-center justify-between gap-4 cursor-pointer">
                <div>
                  <div className="text-sm font-medium text-slate-900">Disable Node.js Integration in Renderer</div>
                  <div className="text-xs text-slate-500">
                    Prevents web renderer scripts from accessing Node.js APIs directly (nodeIntegration: false).
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={!config.nodeIntegration}
                  onChange={(e) => onChange({ nodeIntegration: !e.target.checked })}
                  className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
              </label>

              <label className="py-3.5 flex items-center justify-between gap-4 cursor-pointer">
                <div>
                  <div className="text-sm font-medium text-slate-900">OS Process Sandbox</div>
                  <div className="text-xs text-slate-500">
                    Runs the Chromium renderer process inside the Windows OS sandbox.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={config.sandbox}
                  onChange={(e) => onChange({ sandbox: e.target.checked })}
                  className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
              </label>

              <label className="py-3.5 flex items-center justify-between gap-4 cursor-pointer">
                <div>
                  <div className="text-sm font-medium text-slate-900">Enforce Web Security</div>
                  <div className="text-xs text-slate-500">
                    Keeps Chromium same-origin policy enabled and blocks insecure mixed content.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={config.webSecurity}
                  onChange={(e) => onChange({ webSecurity: e.target.checked })}
                  className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
              </label>
            </div>
          </section>
        </div>

        {/* Right Live Windows Frame Preview Column */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-6 lg:sticky lg:top-6">
          <div className="flex items-center justify-between pb-4 border-b border-slate-200">
            <div className="flex items-center gap-2">
              <Monitor className="w-4 h-4 text-slate-600" />
              <h2 className="text-base font-semibold text-slate-900">Windows 11 Frame Preview</h2>
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
              {(['desktop', 'laptop', 'compact'] as ViewportPreset[]).map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setPreviewPreset(preset)}
                  className={`px-2 py-1 text-xs font-medium rounded capitalize transition-colors ${
                    previewPreset === preset
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          {/* Simulated Windows Desktop Canvas */}
          <div className="mt-5 bg-slate-900 rounded-lg p-4 overflow-hidden">
            <div
              className={`bg-white rounded-md overflow-hidden border border-slate-700/80 transition-all duration-150 mx-auto ${
                isMaximizedPreview
                  ? 'w-full'
                  : previewPreset === 'desktop'
                    ? 'w-full'
                    : previewPreset === 'laptop'
                      ? 'w-11/12'
                      : 'w-9/12'
              }`}
            >
              {/* Windows Native Titlebar */}
              <div className="h-9 bg-slate-100 border-b border-slate-200 px-3 flex items-center justify-between select-none">
                <div className="flex items-center gap-2 min-w-0">
                  <img
                    src={iconPreviewUrl}
                    alt="Application window icon"
                    referrerPolicy="no-referrer"
                    className="w-4 h-4 rounded-xs object-contain shrink-0"
                  />
                  <span className="text-xs font-medium text-slate-800 truncate">
                    {config.windowTitle || productName}
                  </span>
                </div>
                <div className="flex items-center shrink-0">
                  {config.minimizable && (
                    <span className="w-8 h-9 inline-flex items-center justify-center text-slate-600">
                      <Minus className="w-3.5 h-3.5" />
                    </span>
                  )}
                  {config.maximizable && (
                    <button
                      type="button"
                      onClick={() => setIsMaximizedPreview((v) => !v)}
                      title="Toggle maximized preview"
                      className="w-8 h-9 inline-flex items-center justify-center text-slate-600 hover:bg-slate-200 transition-colors"
                    >
                      <Square className="w-3 h-3" />
                    </button>
                  )}
                  {config.closable && (
                    <span className="w-8 h-9 inline-flex items-center justify-center text-slate-600">
                      <X className="w-3.5 h-3.5" />
                    </span>
                  )}
                </div>
              </div>

              {/* Optional Menu Bar */}
              {!config.autoHideMenuBar && (
                <div className="h-6 bg-white border-b border-slate-200 px-3 flex items-center gap-4 text-[11px] text-slate-600">
                  <span>File</span>
                  <span>Edit</span>
                  <span>View</span>
                  <span>Window</span>
                </div>
              )}

              {/* Packaged Web App Viewport */}
              <div className="p-5 bg-[#F8FAFC] min-h-[210px] flex flex-col justify-between">
                <div>
                  <div className="text-xs font-mono text-slate-500">
                    {config.offlineSupport ? `file://resources/app.asar/${config.outputDir}/index.html` : 'https://app.local'}
                  </div>
                  <div className="mt-3 text-base font-semibold text-slate-900">
                    {productName}
                  </div>
                  <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                    {config.description}
                  </p>
                </div>

                <div className="mt-6 pt-3 border-t border-slate-200 flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500">
                  <span>{previewSizeLabel}</span>
                  <span>
                    {config.contextIsolation && !config.nodeIntegration ? 'Isolated Renderer' : 'Custom Policy'}
                  </span>
                </div>
              </div>
            </div>

            {/* Simulated Windows Taskbar */}
            <div className="mt-4 h-8 bg-slate-950/90 rounded-sm px-3 flex items-center justify-between text-[11px] text-slate-400">
              <div className="flex items-center gap-2">
                <img
                  src={iconPreviewUrl}
                  alt="Taskbar icon"
                  referrerPolicy="no-referrer"
                  className="w-4 h-4 rounded-xs object-contain"
                />
                <span className="text-slate-200 font-medium">{effectiveShortcutName}</span>
              </div>
              <span className="font-mono tabular-nums">Win10/11 {config.architecture}</span>
            </div>
          </div>

          <dl className="mt-5 divide-y divide-slate-100 text-xs">
            <div className="py-2.5 flex justify-between gap-4">
              <dt className="text-slate-500 shrink-0">Target architecture</dt>
              <dd className="font-mono text-slate-900 truncate">Windows 10/11 ({config.architecture})</dd>
            </div>
            <div className="py-2.5 flex justify-between gap-4">
              <dt className="text-slate-500 shrink-0">Executable binary</dt>
              <dd className="font-mono text-slate-900 truncate">{productName}.exe</dd>
            </div>
            <div className="py-2.5 flex justify-between gap-4">
              <dt className="text-slate-500 shrink-0">Installer output</dt>
              <dd className="font-mono text-slate-900 truncate">{productName}-Setup.exe</dd>
            </div>
            <div className="py-2.5 flex justify-between gap-4">
              <dt className="text-slate-500 shrink-0">Shortcut label</dt>
              <dd className="font-mono text-slate-900 truncate">{effectiveShortcutName}</dd>
            </div>
            <div className="py-2.5 flex justify-between gap-4">
              <dt className="text-slate-500 shrink-0">Start Menu path</dt>
              <dd className="font-mono text-slate-900 truncate" title={startMenuResolvedPath}>
                {config.useStartMenuSubfolder ? `${effectiveStartMenuFolder}\\${effectiveShortcutName}` : effectiveShortcutName}
              </dd>
            </div>
            <div className="py-2.5 flex justify-between gap-4">
              <dt className="text-slate-500 shrink-0">License agreement</dt>
              <dd className="text-slate-900 truncate">
                {config.includeLicense ? `build/${config.licenseFileName || 'license.txt'}` : 'Not required'}
              </dd>
            </div>
            <div className="py-2.5 flex justify-between gap-4">
              <dt className="text-slate-500 shrink-0">Security posture</dt>
              <dd className="text-slate-900 text-right">
                contextIsolation: {String(config.contextIsolation)} · nodeIntegration: {String(config.nodeIntegration)}
              </dd>
            </div>
          </dl>
        </div>
      </div>
    </div>
  );
};
