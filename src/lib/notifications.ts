export type BrowserNotificationPermission = 'granted' | 'denied' | 'default' | 'unsupported';

export interface BuildNotificationPayload {
  buildId: string;
  status: 'completed' | 'failed';
  productName: string;
  durationMs: number | null;
  installerName?: string;
  error?: string | null;
  iconUrl?: string;
}

const DEFAULT_DOCUMENT_TITLE = 'WinForge Desktop Packager';

export function getNotificationPermission(): BrowserNotificationPermission {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestBrowserNotificationPermission(): Promise<BrowserNotificationPermission> {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

function playNotificationTone(status: 'completed' | 'failed'): void {
  if (typeof window === 'undefined') return;
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;

  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = status === 'completed' ? [587.33, 880] : [330, 246.94];

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.14);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.08, now + idx * 0.14 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.14 + 0.24);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.14);
      osc.stop(now + idx * 0.14 + 0.26);
    });

    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 800);
  } catch {
    // Audio playback blocked by browser autoplay policy; ignore silently
  }
}

export function resetDocumentTitle(): void {
  if (typeof document !== 'undefined') {
    document.title = DEFAULT_DOCUMENT_TITLE;
  }
}

export function notifyBuildResult(payload: BuildNotificationPayload): void {
  const durationText =
    payload.durationMs !== null ? ` in ${(payload.durationMs / 1000).toFixed(1)}s` : '';

  const title =
    payload.status === 'completed'
      ? `${payload.productName} Windows build complete`
      : `${payload.productName} Windows build failed`;

  const body =
    payload.status === 'completed'
      ? `${payload.installerName || `${payload.productName}-Setup.exe`} is ready to download${durationText}.`
      : payload.error || `The Electron-Builder packaging process exited with an error${durationText}.`;

  // Update browser tab title when minimized or in background
  if (typeof document !== 'undefined' && document.hidden) {
    document.title =
      payload.status === 'completed'
        ? `Build Ready — ${payload.productName}`
        : `Build Failed — ${payload.productName}`;
  }

  // Play subtle Web Audio chime
  playNotificationTone(payload.status);

  // Dispatch native OS/browser notification if permission granted
  if (getNotificationPermission() === 'granted') {
    try {
      const notification = new Notification(title, {
        body,
        icon: payload.iconUrl,
        tag: `winforge-build-${payload.buildId}`,
      });
      notification.onclick = () => {
        try {
          window.focus();
        } catch {
          // Ignore focus restrictions
        }
        notification.close();
      };
    } catch {
      // Notification constructor may be restricted in certain iframe sandboxes
    }
  }
}
