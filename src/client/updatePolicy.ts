/**
 * v1.2.0 update-banner policy.
 *
 * The embedded Electron desktop app must NEVER offer a "refresh interface" reload:
 * its UI ships inside the packaged app, so window.location.reload() only reloads the
 * same bundled files (which caused the endless "Arayüz güncellemesi hazır" loop when
 * live latest.json was still v1.1.7). Desktop updates arrive only as packaged .exe
 * updates through desktop/updater.cjs when remote.version > currentVersion.
 *
 * No update banner of any kind is shown when the remote manifest is OLDER than the
 * running version (strict semver: 1.1.7 < 1.2.0).
 */

export function compareSemver(a: unknown, b: unknown): number {
  const parse = (v: unknown) =>
    String(v ?? "")
      .trim()
      .replace(/^v/i, "")
      .split(/[.+-]/)
      .slice(0, 3)
      .map((part) => {
        const n = Number.parseInt(part, 10);
        return Number.isFinite(n) ? n : 0;
      });
  const left = parse(a);
  const right = parse(b);
  for (let i = 0; i < 3; i++) {
    const l = left[i] || 0;
    const r = right[i] || 0;
    if (l > r) return 1;
    if (l < r) return -1;
  }
  return 0;
}

export interface UpdateRuntimeInfo {
  hasDesktopBridge?: boolean;
  hasPm169Desktop?: boolean;
  hostname?: string;
  protocol?: string;
  userAgent?: string;
}

/** True for the packaged/embedded Electron desktop app (any detection signal). */
export function isEmbeddedDesktopRuntime(info: UpdateRuntimeInfo): boolean {
  if (info.hasDesktopBridge || info.hasPm169Desktop) return true;
  if (/Electron/i.test(String(info.userAgent || ""))) return true;
  const host = String(info.hostname || "").toLowerCase();
  const protocol = String(info.protocol || "").toLowerCase();
  if (protocol === "file:") return true;
  // Embedded UI is served only on loopback (localhost:16948, or a random loopback port after EADDRINUSE).
  if (host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]") return true;
  return false;
}

export function detectEmbeddedDesktop(): boolean {
  if (typeof window === "undefined") return false;
  const w = window as unknown as { desktopBridge?: unknown; pm169Desktop?: unknown };
  return isEmbeddedDesktopRuntime({
    hasDesktopBridge: Boolean(w.desktopBridge),
    hasPm169Desktop: Boolean(w.pm169Desktop),
    hostname: window.location?.hostname,
    protocol: window.location?.protocol,
    userAgent: typeof navigator !== "undefined" ? navigator.userAgent : "",
  });
}

export interface WebReloadBannerInput {
  isDesktop: boolean;
  remoteVersion?: string;
  currentVersion: string;
  remoteBuildId?: string;
  localBuildId?: string;
}

/** Web-only "Arayüz güncellemesi hazır — Yenile" banner decision. */
export function shouldShowWebReloadBanner(input: WebReloadBannerInput): boolean {
  if (input.isDesktop) return false;
  const remoteVersion = String(input.remoteVersion || "").trim();
  const currentVersion = String(input.currentVersion || "").trim();
  if (!remoteVersion || !currentVersion) return false;
  if (compareSemver(remoteVersion, currentVersion) < 0) return false;
  const remoteBuildId = String(input.remoteBuildId || "").trim();
  const localBuildId = String(input.localBuildId || "").trim();
  if (!remoteBuildId || remoteBuildId === "dev" || !localBuildId || localBuildId === "dev") return false;
  return remoteBuildId !== localBuildId;
}

export interface DesktopUpdateBannerInput {
  isDesktop: boolean;
  desktopUpdate?: boolean;
  remoteVersion?: string;
  currentVersion: string;
}

/** Desktop packaged .exe update banner: only when remote.version is strictly newer. */
export function shouldShowDesktopUpdateBanner(input: DesktopUpdateBannerInput): boolean {
  if (!input.isDesktop || !input.desktopUpdate) return false;
  const remoteVersion = String(input.remoteVersion || "").trim();
  const currentVersion = String(input.currentVersion || "").trim();
  if (!remoteVersion || !currentVersion) return false;
  return compareSemver(remoteVersion, currentVersion) > 0;
}
