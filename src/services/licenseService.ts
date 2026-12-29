/**
 * Oturum açma / lisans ve tek cihaz kilidi ana anahtarı.
 * - false: Giriş ekranı ve uzaktan lisans kontrolü geçici olarak devre dışıdır;
 *          tüm URL, cihaz ID, yerel hafıza anahtarları ve kilit ekranı ayarları korunur.
 * - true:  Aynı ayarlarla oturum açma ve tek cihaz lisans kontrolü anında tekrar devreye girer.
 */
export const LICENSE_GATE_ENABLED = false;

export const LICENSE_ENDPOINT_URL =
  'https://script.google.com/macros/s/AKfycbxkUv8xsjjN4oktWaS3FgRuHsarkWFRYKk0We7Vz0J4t9Di44lx9AcqSkoZH14B4RQ9oA/exec';

export const LICENSE_CODE_STORAGE_KEY = 'saglikci_nobet_lisans_kodu';
export const DEVICE_ID_STORAGE_KEY = 'saglikci_nobet_cihaz_id';

export type LicenseCheckResult = 'OPEN' | 'DEVICE_FULL' | 'LOCKED';

let inMemoryDeviceId: string | null = null;

interface DesktopDeviceBridge {
  __DEVICE_HASH__?: unknown;
  __DEVICE_ID__?: unknown;
  __ELECTRON_DEVICE_HASH__?: unknown;
  desktopDeviceId?: unknown;
  nativeDeviceId?: unknown;
  deviceId?: unknown;
  electron?: {
    deviceHash?: unknown;
    deviceId?: unknown;
    getDeviceHash?: () => string | Promise<string>;
    getDeviceId?: () => string | Promise<string>;
  };
  electronAPI?: {
    deviceHash?: unknown;
    deviceId?: unknown;
    getDeviceHash?: () => string | Promise<string>;
    getDeviceId?: () => string | Promise<string>;
  };
}

function normalizeDeviceId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Checks whether a desktop wrapper (Node/Electron preload) has defined a persistent
 * hardware/device hash and returns it with highest priority.
 */
async function getDesktopWrapperDeviceId(): Promise<string | null> {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as DesktopDeviceBridge;

  const directCandidates: unknown[] = [
    w.__ELECTRON_DEVICE_HASH__,
    w.__DEVICE_HASH__,
    w.__DEVICE_ID__,
    w.electronAPI?.deviceHash,
    w.electronAPI?.deviceId,
    w.electron?.deviceHash,
    w.electron?.deviceId,
    w.desktopDeviceId,
    w.nativeDeviceId,
    w.deviceId,
  ];

  for (const candidate of directCandidates) {
    const normalized = normalizeDeviceId(candidate);
    if (normalized) return normalized;
  }

  const asyncGetters = [
    w.electronAPI?.getDeviceHash,
    w.electronAPI?.getDeviceId,
    w.electron?.getDeviceHash,
    w.electron?.getDeviceId,
  ];

  for (const getter of asyncGetters) {
    if (typeof getter !== 'function') continue;
    try {
      const resolved = normalizeDeviceId(await getter());
      if (resolved) return resolved;
    } catch {
      // Ignore wrapper bridge errors and fall through to browser storage ID
    }
  }

  return null;
}

function generateBrowserDeviceId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0'));
    return `${hex.slice(0, 4).join('')}-${hex.slice(4, 6).join('')}-${hex.slice(6, 8).join('')}-${hex.slice(8, 10).join('')}-${hex.slice(10, 16).join('')}`;
  }
  return `dev-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

/**
 * Resolves the persistent device identifier for single-device licensing:
 * 1. Prioritizes a persistent device hash provided by a desktop wrapper (Node/Electron).
 * 2. Otherwise reads the stored browser ID from localStorage.
 * 3. If absent, generates one via `crypto.randomUUID()` and persists it in localStorage.
 */
export async function getOrCreateDeviceId(): Promise<string> {
  const wrapperId = await getDesktopWrapperDeviceId();
  if (wrapperId) {
    inMemoryDeviceId = wrapperId;
    try {
      localStorage.setItem(DEVICE_ID_STORAGE_KEY, wrapperId);
    } catch {
      // Ignore storage quota / privacy mode errors
    }
    return wrapperId;
  }

  try {
    const stored = normalizeDeviceId(localStorage.getItem(DEVICE_ID_STORAGE_KEY));
    if (stored) {
      inMemoryDeviceId = stored;
      return stored;
    }
  } catch {
    // Ignore storage read errors
  }

  if (inMemoryDeviceId) {
    return inMemoryDeviceId;
  }

  const generated = generateBrowserDeviceId();
  inMemoryDeviceId = generated;
  try {
    localStorage.setItem(DEVICE_ID_STORAGE_KEY, generated);
  } catch {
    // Ignore storage write errors
  }
  return generated;
}

export function getStoredLicenseCode(): string {
  try {
    return (localStorage.getItem(LICENSE_CODE_STORAGE_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function saveStoredLicenseCode(code: string): void {
  try {
    localStorage.setItem(LICENSE_CODE_STORAGE_KEY, code.trim());
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function clearStoredLicenseCode(): void {
  try {
    localStorage.removeItem(LICENSE_CODE_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

/**
 * Verifies the license code and device ID against the remote Google Apps Script endpoint.
 * - Uses a plain GET request with no custom headers to avoid CORS preflight issues on Apps Script.
 * - Disables caching with `cache: 'no-store'` and a `&t=` cache-busting parameter.
 * - Returns:
 *   - 'OPEN' strictly when trimmed, uppercased response equals 'ACIK'.
 *   - 'DEVICE_FULL' strictly when trimmed, uppercased response equals 'CIHAZ_DOLU'.
 *   - 'LOCKED' for 'KAPALI', mismatches, HTTP errors, unexpected text, or network failures.
 */
export async function verifyLicenseCode(
  rawCode: string,
  signal?: AbortSignal
): Promise<LicenseCheckResult> {
  const code = rawCode.trim();
  if (!code) {
    return 'LOCKED';
  }

  const deviceId = await getOrCreateDeviceId();
  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const url = `${LICENSE_ENDPOINT_URL}?kod=${encodeURIComponent(code)}&cihaz=${encodeURIComponent(deviceId)}&t=${Date.now()}`;

  try {
    const response = await fetch(url, {
      method: 'GET',
      cache: 'no-store',
      signal,
    });

    if (!response.ok) {
      return 'LOCKED';
    }

    const bodyText = await response.text();
    const normalized = bodyText.replace(/^\uFEFF/, '').trim().toUpperCase();
    if (normalized === 'ACIK') {
      return 'OPEN';
    }
    if (normalized === 'CIHAZ_DOLU') {
      return 'DEVICE_FULL';
    }
    return 'LOCKED';
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    return 'LOCKED';
  }
}
