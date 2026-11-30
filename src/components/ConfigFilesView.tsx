import React, { useState } from 'react';
import { AlertCircle, Check, Copy, Download } from 'lucide-react';
import type { GeneratedFilePreview } from '../types/packager';
import type { DesktopConfigValidationResult } from '../lib/validation';

interface ConfigFilesViewProps {
  files: GeneratedFilePreview[];
  configValidation: DesktopConfigValidationResult;
  onFixConfigErrors: () => void;
  onStartBuild: () => void;
  building: boolean;
}

export const ConfigFilesView: React.FC<ConfigFilesViewProps> = ({
  files,
  configValidation,
  onFixConfigErrors,
  onStartBuild,
  building,
}) => {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [copiedFile, setCopiedFile] = useState<string | null>(null);

  const activeFile = files[selectedIndex] || files[0];

  const handleCopy = async () => {
    if (!activeFile) return;
    try {
      await navigator.clipboard.writeText(activeFile.content);
      setCopiedFile(activeFile.filename);
      setTimeout(() => setCopiedFile(null), 1800);
    } catch {
      // Clipboard blocked in restricted context; ignore gracefully
    }
  };

  const handleDownloadSingle = () => {
    if (!activeFile) return;
    const blob = new Blob([activeFile.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = activeFile.filename.split('/').pop()?.replace(/\s+\(.*\)$/, '') || 'config.txt';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            04. Generated Configuration Files
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Review the exact Electron main process, isolated preload bridge, NSIS Electron Builder YAML, and Windows build scripts generated from your settings.
          </p>
        </div>

        <button
          type="button"
          disabled={building || !configValidation.isValid}
          title={!configValidation.isValid && configValidation.summary ? configValidation.summary : undefined}
          onClick={onStartBuild}
          className="px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          {building ? 'Building Installer...' : 'Build Windows .EXE Now'}
        </button>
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

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {/* File Tabs */}
        <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5 flex items-center gap-1 overflow-x-auto">
          {files.map((file, idx) => (
            <button
              key={file.filename}
              type="button"
              onClick={() => setSelectedIndex(idx)}
              className={`px-3 py-1.5 text-xs font-mono rounded-md transition-colors whitespace-nowrap shrink-0 ${
                idx === selectedIndex
                  ? 'bg-white text-slate-900 font-medium shadow-xs border border-slate-200'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/50'
              }`}
            >
              {file.filename}
            </button>
          ))}
        </div>

        {activeFile && (
          <>
            {/* File Description & Actions */}
            <div className="px-5 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <p className="text-xs text-slate-600">{activeFile.description}</p>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                >
                  {copiedFile === activeFile.filename ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Copy
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleDownloadSingle}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  Save File
                </button>
              </div>
            </div>

            {/* Code Viewport */}
            <div className="bg-[#0F172A] text-slate-100 p-5 overflow-x-auto max-h-[520px] overflow-y-auto">
              <pre className="text-xs font-mono leading-relaxed">
                <code>{activeFile.content}</code>
              </pre>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
