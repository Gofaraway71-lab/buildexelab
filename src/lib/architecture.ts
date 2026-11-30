import type { DetectedArchitectureInfo, WindowsArchitecture } from '../types/packager';

interface NavigatorUADataHighEntropyValues {
  architecture?: string;
  bitness?: string;
  platform?: string;
  platformVersion?: string;
}

interface NavigatorUAData {
  platform?: string;
  getHighEntropyValues?: (hints: string[]) => Promise<NavigatorUADataHighEntropyValues>;
}

interface NavigatorWithUAData extends Navigator {
  userAgentData?: NavigatorUAData;
}

/**
 * Normalizes a raw CPU architecture string or User-Agent token into a supported
 * Windows Electron-Builder target architecture ('x64' | 'arm64').
 */
export function parseWindowsArchitecture(raw?: string | null): WindowsArchitecture | null {
  if (!raw) return null;
  const value = raw.toLowerCase();

  if (
    value.includes('arm64') ||
    value.includes('aarch64') ||
    value.includes('woa64') ||
    value.includes('windows arm') ||
    value === 'arm'
  ) {
    return 'arm64';
  }

  if (
    value.includes('x86_64') ||
    value.includes('x64') ||
    value.includes('amd64') ||
    value.includes('win64') ||
    value.includes('wow64') ||
    value === 'x86'
  ) {
    return 'x64';
  }

  return null;
}

/**
 * Auto-detects the user's Windows architecture (x64 vs arm64) during the Analysis phase
 * using (in priority order):
 * 1. Packaged Electron preload bridge (process.arch)
 * 2. Browser User-Agent Client Hints high-entropy API (navigator.userAgentData)
 * 3. Standard navigator.userAgent / navigator.platform signals
 * 4. Default x64 fallback for broad Windows 10/11 compatibility
 */
export async function detectWindowsArchitecture(): Promise<DetectedArchitectureInfo> {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      architecture: 'x64',
      source: 'default',
      platform: 'Windows',
      detail: 'Defaulted to x64 (64-bit Intel/AMD) outside browser runtime.',
    };
  }

  // 1. Electron packaged desktop runtime (exact process.arch from main process)
  if (window.desktopApp?.getInfo) {
    try {
      const info = await window.desktopApp.getInfo();
      const parsed = parseWindowsArchitecture(info.arch);
      if (parsed) {
        return {
          architecture: parsed,
          source: 'electron-preload',
          platform: info.platform === 'win32' ? 'Windows' : info.platform || 'Desktop',
          detail: `Detected native ${parsed} CPU from Electron runtime (${info.arch}).`,
        };
      }
    } catch {
      // Fall through to browser detection
    }
  }

  // 2. Modern Chromium/Edge User-Agent Client Hints API (accurate on Windows 10/11 x64 & ARM64)
  const nav = navigator as NavigatorWithUAData;
  if (nav.userAgentData?.getHighEntropyValues) {
    try {
      const hints = await nav.userAgentData.getHighEntropyValues([
        'architecture',
        'bitness',
        'platform',
      ]);
      const parsed = parseWindowsArchitecture(hints.architecture);
      const platform = hints.platform || nav.userAgentData.platform || 'Unknown OS';
      if (parsed) {
        const bitnessSuffix = hints.bitness ? ` ${hints.bitness}-bit` : '';
        return {
          architecture: parsed,
          source: 'ua-client-hints',
          platform,
          detail: `Detected ${parsed} via User-Agent Client Hints (${hints.architecture}${bitnessSuffix} on ${platform}).`,
        };
      }
    } catch {
      // Fall through to User-Agent string inspection
    }
  }

  // 3. Fallback: inspect navigator.userAgent and navigator.platform
  const ua = navigator.userAgent || '';
  const platformStr = navigator.platform || '';
  const combined = `${ua} ${platformStr}`;
  const isWindows = /windows|win32|win64|wow64/i.test(combined);
  const parsedFromUa = parseWindowsArchitecture(combined);

  if (parsedFromUa) {
    return {
      architecture: parsedFromUa,
      source: 'user-agent',
      platform: isWindows ? 'Windows' : platformStr || 'Browser',
      detail: `Detected ${parsedFromUa} from browser platform signature (${isWindows ? 'Windows' : platformStr || 'Web'}).`,
    };
  }

  // 4. Safe default for Windows 10/11 installers
  return {
    architecture: 'x64',
    source: 'default',
    platform: isWindows ? 'Windows' : platformStr || 'Browser',
    detail: 'Defaulted to Windows x64 (64-bit Intel/AMD) for widest Windows 10/11 compatibility.',
  };
}
