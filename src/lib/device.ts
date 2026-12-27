import type { PeerDeviceInfo } from "./types";

export function detectDeviceInfo(): PeerDeviceInfo {
  if (typeof navigator === "undefined") {
    return {
      name: "Web Device",
      os: "Unknown",
      browser: "Browser",
      isMobile: false,
    };
  }

  const ua = navigator.userAgent || "";
  const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);

  let os = "Desktop";
  if (/Android/i.test(ua)) os = "Android";
  else if (/iPhone|iPad|iPod/i.test(ua)) os = "iOS";
  else if (/Windows/i.test(ua)) os = "Windows";
  else if (/Mac OS X|Macintosh/i.test(ua)) os = "macOS";
  else if (/CrOS/i.test(ua)) os = "ChromeOS";
  else if (/Linux/i.test(ua)) os = "Linux";

  let browser = "Browser";
  if (/Edg\//i.test(ua)) browser = "Edge";
  else if (/OPR\/|Opera/i.test(ua)) browser = "Opera";
  else if (/Firefox\//i.test(ua)) browser = "Firefox";
  else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = "Chrome";
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = "Safari";

  return {
    name: `${browser} on ${os}`,
    os,
    browser,
    isMobile,
  };
}

export function formatBytes(bytes: number, decimals = 1): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const k = 1024;
  const units = ["B", "KB", "MB", "GB", "TB"];
  const idx = Math.min(
    units.length - 1,
    Math.floor(Math.log(bytes) / Math.log(k))
  );
  const value = bytes / Math.pow(k, idx);
  return `${value.toFixed(idx === 0 ? 0 : decimals)} ${units[idx]}`;
}

export function formatSpeed(bytesPerSecond: number): string {
  if (!Number.isFinite(bytesPerSecond) || bytesPerSecond <= 0) return "0 MB/s";
  if (bytesPerSecond >= 1024 * 1024 * 1024) {
    return `${(bytesPerSecond / (1024 * 1024 * 1024)).toFixed(2)} GB/s`;
  }
  if (bytesPerSecond >= 1024 * 1024) {
    return `${(bytesPerSecond / (1024 * 1024)).toFixed(1)} MB/s`;
  }
  if (bytesPerSecond >= 1024) {
    return `${(bytesPerSecond / 1024).toFixed(0)} KB/s`;
  }
  return `${Math.round(bytesPerSecond)} B/s`;
}

export function formatEta(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return "—";
  if (seconds < 1) return "<1s";
  if (seconds < 60) return `${Math.ceil(seconds)}s`;
  const mins = Math.floor(seconds / 60);
  const secs = Math.ceil(seconds % 60);
  if (mins < 60) return `${mins}m ${secs}s`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return `${hrs}h ${remMins}m`;
}

export function extractFingerprintFromSdp(sdp?: string | null): string | null {
  if (!sdp) return null;
  const match = sdp.match(/a=fingerprint:sha-256\s+([0-9A-Fa-f:]+)/);
  return match ? match[1].toUpperCase() : null;
}

export async function deriveSasCode(
  localSdp?: string | null,
  remoteSdp?: string | null
): Promise<string | null> {
  const fpA = extractFingerprintFromSdp(localSdp);
  const fpB = extractFingerprintFromSdp(remoteSdp);
  if (!fpA || !fpB) return null;

  // Deterministic order so both peers compute the exact same SAS verification string
  const combined = [fpA, fpB].sort().join("|");
  try {
    if (typeof crypto !== "undefined" && crypto.subtle) {
      const encoded = new TextEncoder().encode(combined);
      const digest = await crypto.subtle.digest("SHA-256", encoded);
      const bytes = new Uint8Array(digest);
      const hex = Array.from(bytes.slice(0, 4))
        .map((b) => b.toString(16).padStart(2, "0").toUpperCase())
        .join("");
      return `${hex.slice(0, 4)}-${hex.slice(4, 8)}`;
    }
  } catch {
    // Fallback below
  }
  return combined.replace(/[^A-F0-9]/g, "").slice(0, 8);
}
