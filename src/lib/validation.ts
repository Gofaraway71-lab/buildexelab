import type { DesktopConfig } from '../types/packager';

export interface DesktopConfigValidationErrors {
  productName?: string;
  version?: string;
  outputDir?: string;
}

export interface DesktopConfigValidationResult {
  isValid: boolean;
  errors: DesktopConfigValidationErrors;
  summary: string | null;
}

const RESERVED_WINDOWS_NAMES = new Set([
  'CON',
  'PRN',
  'AUX',
  'NUL',
  'COM1',
  'COM2',
  'COM3',
  'COM4',
  'COM5',
  'COM6',
  'COM7',
  'COM8',
  'COM9',
  'LPT1',
  'LPT2',
  'LPT3',
  'LPT4',
  'LPT5',
  'LPT6',
  'LPT7',
  'LPT8',
  'LPT9',
]);

const SEMVER_REGEX = /^(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

/**
 * Validates required DesktopConfig fields ('productName', 'version', and 'outputDir')
 * before allowing a Windows Electron / NSIS build to start.
 */
export function validateDesktopConfig(
  config: Pick<DesktopConfig, 'productName' | 'version' | 'outputDir'>
): DesktopConfigValidationResult {
  const errors: DesktopConfigValidationErrors = {};

  // 1. Validate productName
  const rawName = typeof config.productName === 'string' ? config.productName.trim() : '';
  if (!rawName) {
    errors.productName = 'Application name is required.';
  } else if (rawName.length > 64) {
    errors.productName = 'Application name must be 64 characters or fewer.';
  } else if (/[<>:"/\\|?*\u0000-\u001f]/.test(rawName)) {
    errors.productName = 'Cannot contain Windows-invalid characters (< > : " / \\ | ? *).';
  } else if (!/[A-Za-z0-9]/.test(rawName)) {
    errors.productName = 'Must include at least one letter or number.';
  } else if (rawName.endsWith('.') || RESERVED_WINDOWS_NAMES.has(rawName.toUpperCase())) {
    errors.productName = 'Cannot use a reserved Windows filename or end with a period.';
  }

  // 2. Validate version (Semantic Versioning X.Y.Z for Windows PE FileVersion compatibility)
  const rawVersion = typeof config.version === 'string' ? config.version.trim() : '';
  if (!rawVersion) {
    errors.version = 'Version is required (for example: 1.0.0).';
  } else {
    const match = SEMVER_REGEX.exec(rawVersion);
    if (!match) {
      errors.version = 'Enter a valid SemVer version like 1.0.0 or 2.1.0-beta.1.';
    } else {
      const [major, minor, patch] = [Number(match[1]), Number(match[2]), Number(match[3])];
      if (major > 65535 || minor > 65535 || patch > 65535) {
        errors.version = 'Major, minor, and patch numbers must be between 0 and 65535.';
      }
    }
  }

  // 3. Validate outputDir (must be '.' or a safe relative directory path)
  const rawOutputDir = typeof config.outputDir === 'string' ? config.outputDir.trim() : '';
  if (!rawOutputDir) {
    errors.outputDir = 'Web build output folder is required (for example: dist, build, or .).';
  } else if (rawOutputDir !== '.') {
    const normalized = rawOutputDir.replace(/\\/g, '/');
    const segments = normalized.split('/').filter((seg) => seg.length > 0);
    if (
      normalized.startsWith('/') ||
      /^[A-Za-z]:/.test(normalized) ||
      /[<>:"|?*\u0000-\u001f]/.test(normalized) ||
      segments.length === 0 ||
      segments.some((seg) => seg === '..' || seg === '.')
    ) {
      errors.outputDir = 'Use "." or a safe relative folder path such as dist, build, or dist/client.';
    }
  }

  const errorKeys = Object.keys(errors) as Array<keyof DesktopConfigValidationErrors>;
  const isValid = errorKeys.length === 0;
  const fieldLabels: Record<keyof DesktopConfigValidationErrors, string> = {
    productName: 'Application Name',
    version: 'Version',
    outputDir: 'Web Build Output Folder',
  };

  return {
    isValid,
    errors,
    summary: isValid
      ? null
      : `Fix ${errorKeys.map((k) => fieldLabels[k]).join(', ')} in Desktop & Window before starting a build.`,
  };
}
