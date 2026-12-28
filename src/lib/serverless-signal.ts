import type {
  PeerDeviceInfo,
  SerializedIceCandidate,
  SerializedSessionDescription,
} from "./types";

const NTFY_WS_BASE = "wss://ntfy.sh";
const MAX_MESSAGE_AGE_SECONDS = 180; // Ignore any cached message older than 3 minutes

const WEAK_CODES = new Set([
  "0000",
  "1111",
  "2222",
  "3333",
  "4444",
  "5555",
  "6666",
  "7777",
  "8888",
  "9999",
  "1234",
  "4321",
  "0123",
  "3210",
  "2580",
  "1379",
]);

export type ServerlessSignalPayload =
  | { kind: "join"; from: string; device: PeerDeviceInfo; ts?: number }
  | {
      kind: "host-ack";
      from: string;
      to: string;
      hostDevice: PeerDeviceInfo;
      autoAccept: boolean;
      ts?: number;
    }
  | { kind: "busy"; from: string; to: string; ts?: number }
  | { kind: "reject"; from: string; to: string; ts?: number }
  | {
      kind: "offer";
      from: string;
      to: string;
      offer: SerializedSessionDescription;
      ts?: number;
    }
  | {
      kind: "answer";
      from: string;
      to: string;
      answer: SerializedSessionDescription;
      ts?: number;
    }
  | {
      kind: "ice";
      from: string;
      to: string;
      candidates: SerializedIceCandidate[];
      ts?: number;
    };

export function generateClientRoomCode(): string {
  const buf = new Uint32Array(1);
  for (let i = 0; i < 40; i++) {
    crypto.getRandomValues(buf);
    const code = String(buf[0] % 10000).padStart(4, "0");
    if (!WEAK_CODES.has(code)) return code;
  }
  return String(Math.floor(1000 + Math.random() * 8999));
}

export function generateClientPeerId(prefix: "h" | "p"): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `${prefix}-${hex}`;
}

async function sha256Bytes(text: string): Promise<Uint8Array> {
  const encoded = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", encoded);
  return new Uint8Array(digest);
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function getOriginSalt(): string {
  if (typeof window !== "undefined" && window.location?.host) {
    return window.location.host.toLowerCase().replace(/^www\./, "");
  }
  return "swiftbeam.app";
}

export class ServerlessSignalChannel {
  private code: string;
  private clientId: string;
  private topic = "";
  private aesKey: CryptoKey | null = null;
  private ws: WebSocket | null = null;
  private closed = false;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private fallbackPollTimer: ReturnType<typeof setInterval> | null = null;
  private visibilityHandler: (() => void) | null = null;
  private onMessage: (msg: ServerlessSignalPayload) => void;
  private onOpenCallback?: () => void;
  private onErrorCallback?: (err: string) => void;
  private openedOnce = false;
  private wsHealthy = false;
  private createdAtSec = Math.floor(Date.now() / 1000);
  private lastSeenSec = Math.floor(Date.now() / 1000) - 5;
  private seenIds = new Set<string>();

  constructor(options: {
    code: string;
    clientId: string;
    onMessage: (msg: ServerlessSignalPayload) => void;
    onOpen?: () => void;
    onError?: (err: string) => void;
  }) {
    this.code = options.code;
    this.clientId = options.clientId;
    this.onMessage = options.onMessage;
    this.onOpenCallback = options.onOpen;
    this.onErrorCallback = options.onError;
  }

  public async connect(): Promise<void> {
    const salt = getOriginSalt();
    const topicHash = bytesToHex(
      await sha256Bytes(`swiftbeam-topic-v2:${salt}:${this.code}`)
    );
    this.topic = `sb2-${topicHash.slice(0, 26)}`;

    const rawKey = await sha256Bytes(`swiftbeam-aes-v2:${salt}:${this.code}`);
    const keyCopy = new ArrayBuffer(rawKey.byteLength);
    new Uint8Array(keyCopy).set(rawKey);
    this.aesKey = await crypto.subtle.importKey(
      "raw",
      keyCopy,
      { name: "AES-GCM" },
      false,
      ["encrypt", "decrypt"]
    );

    this.createdAtSec = Math.floor(Date.now() / 1000);
    this.lastSeenSec = this.createdAtSec - 5;

    // Wake-up catch-up for mobile tabs returning from WhatsApp/other apps
    if (typeof document !== "undefined") {
      this.visibilityHandler = () => {
        if (document.visibilityState === "visible" && !this.closed) {
          void this.pollRelayOnce();
        }
      };
      document.addEventListener("visibilitychange", this.visibilityHandler);
    }

    // Try real-time WebSocket first; gracefully fall back to /api/relay polling if blocked
    try {
      await this.openSocket();
    } catch {
      if (!this.closed) {
        this.startFallbackPolling();
      }
    }

    // Lightweight periodic safety catch-up in case a mobile OS pauses WS briefly
    if (!this.closed && !this.fallbackPollTimer) {
      this.fallbackPollTimer = setInterval(() => {
        if (!this.closed && !this.wsHealthy) {
          void this.pollRelayOnce();
        }
      }, 1500);
    }
  }

  private openSocket(): Promise<void> {
    return new Promise((resolve, reject) => {
      if (this.closed) {
        resolve();
        return;
      }

      let settled = false;
      const ws = new WebSocket(`${NTFY_WS_BASE}/${this.topic}/ws?since=all`);
      this.ws = ws;

      const connectTimeout = setTimeout(() => {
        if (!settled) {
          settled = true;
          try {
            ws.close();
          } catch {
            // Ignore
          }
          reject(new Error("WebSocket relay timed out."));
        }
      }, 6000);

      ws.onmessage = (event) => {
        if (this.closed || typeof event.data !== "string") return;
        try {
          const envelope = JSON.parse(event.data) as {
            event?: string;
            id?: string;
            time?: number;
            message?: string;
          };

          if (envelope.event === "open") {
            clearTimeout(connectTimeout);
            this.wsHealthy = true;
            if (!settled) {
              settled = true;
              resolve();
            }
            if (!this.openedOnce) {
              this.openedOnce = true;
              this.onOpenCallback?.();
            }
            return;
          }

          if (
            envelope.event === "message" &&
            typeof envelope.message === "string"
          ) {
            void this.processEnvelope(
              envelope.id || "",
              envelope.time || Math.floor(Date.now() / 1000),
              envelope.message
            );
          }
        } catch {
          // Ignore keepalive frames
        }
      };

      ws.onerror = () => {
        clearTimeout(connectTimeout);
        this.wsHealthy = false;
        if (!settled) {
          settled = true;
          reject(new Error("WebSocket relay connection failed."));
        }
      };

      ws.onclose = () => {
        clearTimeout(connectTimeout);
        this.wsHealthy = false;
        if (!this.closed && this.openedOnce) {
          this.reconnectTimer = setTimeout(() => {
            if (!this.closed) {
              this.openSocket().catch(() => {
                this.startFallbackPolling();
              });
            }
          }, 1500);
        }
      };
    });
  }

  private startFallbackPolling(): void {
    if (this.closed) return;
    if (this.fallbackPollTimer) {
      clearInterval(this.fallbackPollTimer);
    }
    void this.pollRelayOnce();
    this.fallbackPollTimer = setInterval(() => {
      if (!this.closed) {
        void this.pollRelayOnce();
      }
    }, 900);
  }

  private async pollRelayOnce(): Promise<void> {
    if (!this.topic || this.closed) return;
    try {
      const res = await fetch(
        `/api/relay?topic=${encodeURIComponent(this.topic)}`,
        { cache: "no-store" }
      );
      if (!res.ok) return;
      const data = (await res.json()) as {
        messages?: Array<{ id: string; time: number; message: string }>;
      };
      if (!Array.isArray(data.messages)) return;
      for (const m of data.messages) {
        await this.processEnvelope(m.id, m.time, m.message);
      }
    } catch {
      // Retry on next poll tick
    }
  }

  private async processEnvelope(
    id: string,
    timeSec: number,
    wireText: string
  ): Promise<void> {
    if (!this.aesKey || this.closed) return;

    if (id) {
      if (this.seenIds.has(id)) return;
      this.seenIds.add(id);
    }

    const nowSec = Math.floor(Date.now() / 1000);
    if (timeSec > 0 && nowSec - timeSec > MAX_MESSAGE_AGE_SECONDS) {
      return;
    }
    if (timeSec > this.lastSeenSec) {
      this.lastSeenSec = timeSec;
    }

    try {
      const parsed = JSON.parse(wireText) as { iv?: string; d?: string };
      if (!parsed.iv || !parsed.d) return;

      const iv = base64ToBytes(parsed.iv);
      const cipher = base64ToBytes(parsed.d);
      const ivBuf = new ArrayBuffer(iv.byteLength);
      new Uint8Array(ivBuf).set(iv);
      const cipherBuf = new ArrayBuffer(cipher.byteLength);
      new Uint8Array(cipherBuf).set(cipher);

      const plainBuf = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: ivBuf },
        this.aesKey,
        cipherBuf
      );
      const msg = JSON.parse(
        new TextDecoder().decode(plainBuf)
      ) as ServerlessSignalPayload;

      // Drop stale messages from a previous session that reused the same 4-digit code
      if (
        typeof msg.ts === "number" &&
        Date.now() - msg.ts > MAX_MESSAGE_AGE_SECONDS * 1000
      ) {
        return;
      }

      // Ignore our own broadcasts
      if (msg.from === this.clientId) return;
      if ("to" in msg && msg.to && msg.to !== this.clientId) return;

      this.onMessage(msg);
    } catch {
      // Ignore undecryptable messages
    }
  }

  public async send(payload: ServerlessSignalPayload): Promise<void> {
    if (!this.aesKey || !this.topic || this.closed) return;

    const stampedPayload: ServerlessSignalPayload = {
      ...payload,
      ts: Date.now(),
    };

    const iv = new Uint8Array(12);
    crypto.getRandomValues(iv);
    const encoded = new TextEncoder().encode(JSON.stringify(stampedPayload));
    const cipherBuf = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      this.aesKey,
      encoded
    );

    const body = JSON.stringify({
      iv: bytesToBase64(iv),
      d: bytesToBase64(new Uint8Array(cipherBuf)),
    });

    // Publish via same-origin Vercel /api/relay route (avoids browser Origin 403)
    const res = await fetch("/api/relay", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ topic: this.topic, body }),
      cache: "no-store",
    });

    if (!res.ok) {
      const errData = (await res.json().catch(() => ({}))) as {
        error?: string;
      };
      throw new Error(errData.error || `Signaling relay error (HTTP ${res.status})`);
    }
  }

  public close(): void {
    this.closed = true;
    this.wsHealthy = false;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.fallbackPollTimer) {
      clearInterval(this.fallbackPollTimer);
      this.fallbackPollTimer = null;
    }
    if (this.visibilityHandler && typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", this.visibilityHandler);
      this.visibilityHandler = null;
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // Ignore
      }
      this.ws = null;
    }
  }
}
