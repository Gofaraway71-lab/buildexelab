import React, { useRef, useState } from 'react';
import { Upload, Check, FolderOpen } from 'lucide-react';
import type { DesktopConfig } from '../types/packager';

interface InstallerIconViewProps {
  config: DesktopConfig;
  iconPreviewUrl: string;
  iconBusy: boolean;
  iconMessage: string | null;
  offlineMode: boolean;
  onChange: (patch: Partial<DesktopConfig>) => void;
  onRegenerateIcon: (opts: {
    letter: string;
    backgroundHex: string;
    accentHex: string;
    shape: 'rounded' | 'square';
  }) => void;
  onUploadIconPng: (file: File) => void;
  onProceedNext: () => void;
}

const COLOR_PRESETS = [
  { label: 'Slate Blue', bg: '#0F172A', accent: '#2563EB' },
  { label: 'Graphite Emerald', bg: '#111827', accent: '#059669' },
  { label: 'Obsidian Amber', bg: '#18181B', accent: '#D97706' },
  { label: 'Navy Cyan', bg: '#0C192C', accent: '#0284C7' },
  { label: 'Charcoal Crimson', bg: '#1C1917', accent: '#DC2626' },
];

export const InstallerIconView: React.FC<InstallerIconViewProps> = ({
  config,
  iconPreviewUrl,
  iconBusy,
  iconMessage,
  offlineMode,
  onChange,
  onRegenerateIcon,
  onUploadIconPng,
  onProceedNext,
}) => {
  const pngInputRef = useRef<HTMLInputElement | null>(null);
  const [wizardStep, setWizardStep] = useState<'license' | 'directory' | 'shortcuts' | 'finish'>('directory');

  const handlePngSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onUploadIconPng(file);
      e.target.value = '';
    }
  };

  const applyIconStyle = (patch: Partial<DesktopConfig>) => {
    const next = { ...config, ...patch, customIconUploaded: false };
    onChange({ ...patch, customIconUploaded: false });
    onRegenerateIcon({
      letter: next.iconLetter,
      backgroundHex: next.iconBackgroundHex,
      accentHex: next.iconAccentHex,
      shape: next.iconShape,
    });
  };

  const productName = config.productName || 'MyApp';
  const defaultInstallPath = config.perMachine
    ? `C:\\Program Files\\${productName}`
    : `C:\\Users\\<Username>\\AppData\\Local\\Programs\\${productName}`;

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            03. Icon &amp; Windows Installer
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Generate a multi-resolution Windows .ico asset and configure the NSIS 64-bit Setup.exe installation wizard.
          </p>
        </div>

        <button
          type="button"
          onClick={onProceedNext}
          className="px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
        >
          Inspect Config Files
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Windows .ico Studio */}
        <section className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-6 space-y-5">
          <div className="flex items-center justify-between pb-4 border-b border-slate-200">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Windows Application Icon (.ico)</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Multi-resolution binary: 16×16 · 32×32 · 48×48 · 256×256 px
              </p>
            </div>
            <span className="text-xs font-mono text-slate-500">build/icon.ico</span>
          </div>

          {/* Multi-size Icon Preview Row */}
          <div className="bg-slate-50 border border-slate-200 rounded-md p-5 flex items-end justify-around gap-4">
            {[
              { px: 64, label: '256px (Explorer)' },
              { px: 48, label: '48px (Desktop)' },
              { px: 32, label: '32px (Taskbar)' },
              { px: 16, label: '16px (Titlebar)' },
            ].map((slot) => (
              <div key={slot.px} className="flex flex-col items-center gap-2">
                <div className="flex items-center justify-center" style={{ height: 64 }}>
                  <img
                    src={iconPreviewUrl}
                    alt={`Windows icon preview ${slot.label}`}
                    referrerPolicy="no-referrer"
                    style={{ width: slot.px, height: slot.px }}
                    className="object-contain"
                  />
                </div>
                <span className="text-[11px] font-mono tabular-nums text-slate-500">{slot.label}</span>
              </div>
            ))}
          </div>

          {/* Icon Customizer Controls */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Monogram Character</label>
              <input
                type="text"
                maxLength={1}
                value={config.iconLetter}
                onChange={(e) => applyIconStyle({ iconLetter: (e.target.value || 'M').toUpperCase() })}
                className="w-full px-3 py-2 text-sm font-mono uppercase bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Corner Geometry</label>
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
                {(['rounded', 'square'] as const).map((shape) => (
                  <button
                    key={shape}
                    type="button"
                    onClick={() => applyIconStyle({ iconShape: shape })}
                    className={`flex-1 py-1.5 text-xs font-medium rounded capitalize transition-colors ${
                      config.iconShape === shape
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {shape}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <div className="text-xs font-medium text-slate-700 mb-2">Icon Palette Presets</div>
            <div className="flex flex-wrap gap-2">
              {COLOR_PRESETS.map((preset) => {
                const active =
                  config.iconBackgroundHex.toLowerCase() === preset.bg.toLowerCase() &&
                  config.iconAccentHex.toLowerCase() === preset.accent.toLowerCase();
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => applyIconStyle({ iconBackgroundHex: preset.bg, iconAccentHex: preset.accent })}
                    className={`inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                      active
                        ? 'border-blue-600 bg-blue-50 text-blue-900'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span
                      className="w-3 h-3 rounded-xs shrink-0"
                      style={{ background: `linear-gradient(135deg, ${preset.bg}, ${preset.accent})` }}
                    />
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Custom PNG Upload */}
          <div className="pt-4 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <div className="text-xs font-medium text-slate-900">Use Custom PNG Icon</div>
              <div className="text-xs text-slate-500">
                Upload a 256×256 PNG to wrap into build/icon.ico automatically.
              </div>
            </div>
            <input
              ref={pngInputRef}
              type="file"
              accept="image/png"
              onChange={handlePngSelected}
              className="hidden"
            />
            <button
              type="button"
              disabled={iconBusy || offlineMode}
              onClick={() => pngInputRef.current?.click()}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <Upload className="w-3.5 h-3.5" />
              {iconBusy ? 'Converting...' : 'Upload PNG'}
            </button>
          </div>

          {iconMessage && (
            <div className="flex items-center gap-2 text-xs text-emerald-700">
              <Check className="w-3.5 h-3.5 shrink-0" />
              <span>{iconMessage}</span>
            </div>
          )}
        </section>

        {/* Right: NSIS Installer Options + Live Setup Wizard Preview */}
        <div className="lg:col-span-6 space-y-6">
          <section className="bg-white border border-slate-200 rounded-lg p-6">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <h2 className="text-base font-semibold text-slate-900">NSIS Installer Settings</h2>
              <span className="text-xs font-mono text-slate-500">Windows 10 / 11 · {config.architecture}</span>
            </div>

            <div className="divide-y divide-slate-100 mt-2">
              {(
                [
                  {
                    key: 'allowToChangeInstallationDirectory',
                    title: 'Allow custom installation directory',
                    desc: 'Enables assisted NSIS wizard mode (oneClick: false) so users can browse and pick the destination folder.',
                  },
                  {
                    key: 'createDesktopShortcut',
                    title: 'Create Desktop shortcut',
                    desc: `Places a ${productName} shortcut icon on the Windows Desktop.`,
                  },
                  {
                    key: 'createStartMenuShortcut',
                    title: 'Create Start Menu shortcut',
                    desc: `Registers ${productName} in the Windows Start Menu programs list.`,
                  },
                  {
                    key: 'includeUninstaller',
                    title: 'Include Windows Uninstaller',
                    desc: 'Registers Uninstall entry in Windows Apps & Features with icon and clean removal.',
                  },
                  {
                    key: 'runAfterFinish',
                    title: 'Launch application after installation',
                    desc: `Offers to run ${productName}.exe when setup finishes.`,
                  },
                  {
                    key: 'perMachine',
                    title: 'Install for all users (Program Files)',
                    desc: 'Requests Windows UAC elevation to install system-wide instead of per-user AppData.',
                  },
                ] as Array<{ key: keyof DesktopConfig; title: string; desc: string }>
              ).map((item) => (
                <label key={item.key} className="py-3 flex items-start justify-between gap-4 cursor-pointer">
                  <div>
                    <div className="text-sm font-medium text-slate-900">{item.title}</div>
                    <div className="text-xs text-slate-500 mt-0.5">{item.desc}</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(config[item.key])}
                    onChange={(e) => onChange({ [item.key]: e.target.checked })}
                    className="mt-1 w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                </label>
              ))}
            </div>
          </section>

          {/* Interactive NSIS Setup Wizard Preview */}
          <section className="bg-white border border-slate-200 rounded-lg p-6">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <h2 className="text-base font-semibold text-slate-900">NSIS Setup Wizard Preview</h2>
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
                {(
                  [
                    ...(config.includeLicense ? [{ id: 'license' as const, label: 'License' }] : []),
                    { id: 'directory' as const, label: 'Folder' },
                    { id: 'shortcuts' as const, label: 'Shortcuts' },
                    { id: 'finish' as const, label: 'Finish' },
                  ]
                ).map((step) => (
                  <button
                    key={step.id}
                    type="button"
                    onClick={() => setWizardStep(step.id)}
                    className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                      wizardStep === step.id
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {step.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-4 border border-slate-300 rounded-md overflow-hidden bg-slate-50">
              {/* Installer Titlebar */}
              <div className="bg-white border-b border-slate-200 px-3.5 py-2 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <img
                    src={iconPreviewUrl}
                    alt="NSIS installer icon"
                    referrerPolicy="no-referrer"
                    className="w-4 h-4 object-contain"
                  />
                  <span className="text-xs font-medium text-slate-800">
                    {productName} {config.version} Setup
                  </span>
                </div>
                <span className="text-[11px] font-mono text-slate-400">NSIS {config.architecture}</span>
              </div>

              {/* Installer Body */}
              <div className="p-4 min-h-[148px]">
                {wizardStep === 'license' && (
                  <div className="space-y-2.5">
                    <div className="text-xs font-semibold text-slate-900">
                      License Agreement ({config.licenseFileName || 'license.txt'})
                    </div>
                    <pre className="p-2.5 bg-white border border-slate-300 rounded text-[11px] font-mono text-slate-700 max-h-24 overflow-y-auto whitespace-pre-wrap">
                      {config.licenseContent || 'End-User License Agreement'}
                    </pre>
                  </div>
                )}

                {wizardStep === 'directory' && (
                  <div className="space-y-3">
                    <div className="text-xs font-semibold text-slate-900">Choose Install Location</div>
                    <p className="text-xs text-slate-600">
                      Setup will install {productName} in the following folder.
                      {config.allowToChangeInstallationDirectory
                        ? ' Users can select a custom directory.'
                        : ' Directory selection is locked to the default path.'}
                    </p>
                    <div className="flex items-center gap-2">
                      <div className="flex-1 px-2.5 py-1.5 bg-white border border-slate-300 rounded text-xs font-mono text-slate-800 truncate">
                        {defaultInstallPath}
                      </div>
                      <span className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white border border-slate-300 rounded text-xs text-slate-700 shrink-0">
                        <FolderOpen className="w-3.5 h-3.5" />
                        Browse
                      </span>
                    </div>
                  </div>
                )}

                {wizardStep === 'shortcuts' && (
                  <div className="space-y-2.5">
                    <div className="text-xs font-semibold text-slate-900">Shortcuts &amp; System Registration</div>
                    <ul className="space-y-1.5 text-xs text-slate-700">
                      <li>
                        Desktop Shortcut:{' '}
                        <span className="font-medium font-mono">
                          {config.createDesktopShortcut
                            ? `${config.shortcutName.trim() || productName}.lnk`
                            : 'Disabled'}
                        </span>
                      </li>
                      <li>
                        Start Menu Folder:{' '}
                        <span className="font-medium font-mono">
                          {config.createStartMenuShortcut
                            ? config.useStartMenuSubfolder
                              ? `${config.startMenuFolder.trim() || productName}\\${config.shortcutName.trim() || productName}.lnk`
                              : `${config.shortcutName.trim() || productName}.lnk (Top-level)`
                            : 'Disabled'}
                        </span>
                      </li>
                      <li>
                        Windows Uninstaller:{' '}
                        <span className="font-medium font-mono">
                          {config.includeUninstaller ? `Uninstall ${productName}.exe` : 'Disabled'}
                        </span>
                      </li>
                    </ul>
                  </div>
                )}

                {wizardStep === 'finish' && (
                  <div className="space-y-2.5">
                    <div className="text-xs font-semibold text-slate-900">Completing {productName} Setup</div>
                    <p className="text-xs text-slate-600">
                      {productName} has been installed on your computer. Click Finish to close Setup.
                    </p>
                    <div className="text-xs text-slate-800 pt-1">
                      {config.runAfterFinish ? `✓ Run ${productName}` : 'Launch manually from Desktop or Start Menu'}
                    </div>
                  </div>
                )}
              </div>

              {/* Installer Footer */}
              <div className="bg-white border-t border-slate-200 px-4 py-2.5 flex items-center justify-between text-xs text-slate-500">
                <span className="font-mono">{productName}-Setup.exe</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setWizardStep((prev) =>
                        prev === 'finish' ? 'shortcuts' : prev === 'shortcuts' ? 'directory' : 'directory'
                      )
                    }
                    className="px-2.5 py-1 border border-slate-300 rounded text-slate-700 hover:bg-slate-50"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setWizardStep((prev) =>
                        prev === 'directory' ? 'shortcuts' : prev === 'shortcuts' ? 'finish' : 'directory'
                      )
                    }
                    className="px-2.5 py-1 bg-blue-600 text-white rounded hover:bg-blue-700"
                  >
                    {wizardStep === 'finish' ? 'Restart Preview' : 'Next'}
                  </button>
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
