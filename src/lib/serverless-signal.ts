import type {
  PeerDeviceInfo,
  SerializedIceCandidate,
  SerializedSessionDescription,
} from "./types";

const NTFY_BASE = "https://ntfy.sh";
const NTFY_WS_BASE = "wss://ntfy.sh";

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
  | { kind: "join"; from: string; device: PeerDeviceInfo }
  | {
      kind: "host-ack";
      from: string;
      to: string;
      hostDevice: PeerDeviceInfo;
      autoAccept: boolean;
    }
  | { kind: "busy"; from: string; to: string }
  | { kind: "reject"; from: string; to: string }
  | {
      kind: "offer";
      from: string;
      to: string;
      offer: SerializedSessionDescription;
    }
  | {
      kind: "answer";
      from: string;
      to: string;
      answer: SerializedSessionDescription;
    }
  | {
      kind: "ice";
      from: string;
      to: string;
      candidates: SerializedIceCandidate[];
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
    return window.location.host.toLowerCase();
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
  private onMessage: (msg: ServerlessSignalPayload) => void;
  private onOpenCallback?: () => void;
  private onErrorCallback?: (err: string) => void;
  private openedOnce = false;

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

    await this.openSocket();
  }

  private openSocket(): Promise<void> {
    return new Promise((resolve, reject) => {
      if (this.closed) {
        resolve();
        return;
      }

      let settled = false;
      const ws = new WebSocket(`${NTFY_WS_BASE}/${this.topic}/ws`);
      this.ws = ws;

      const connectTimeout = setTimeout(() => {
        if (!settled) {
          settled = true;
          ws.close();
          reject(new Error("Signaling relay connection timed out."));
        }
      }, 9000);

      ws.onmessage = (event) => {
        if (this.closed || typeof event.data !== "string") return;
        try {
          const envelope = JSON.parse(event.data) as {
            event?: string;
            message?: string;
          };

          if (envelope.event === "open") {
            clearTimeout(connectTimeout);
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

          if (envelope.event === "message" && typeof envelope.message === "string") {
            void this.decryptAndDispatch(envelope.message);
          }
        } catch {
          // Ignore keepalive or malformed frames
        }
      };

      ws.onerror = () => {
        clearTimeout(connectTimeout);
        if (!settled) {
          settled = true;
          reject(new Error("Could not connect to encrypted signaling relay."));
        }
      };

      ws.onclose = () => {
        clearTimeout(connectTimeout);
        if (!this.closed && this.openedOnce) {
          this.reconnectTimer = setTimeout(() => {
            if (!this.closed) {
              this.openSocket().catch(() => {
                this.onErrorCallback?.("Signaling relay disconnected.");
              });
            }
          }, 1200);
        }
      };
    });
  }

  private async decryptAndDispatch(wireText: string): Promise<void> {
    if (!this.aesKey || this.closed) return;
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

      // Ignore our own broadcasts
      if (msg.from === this.clientId) return;
      if ("to" in msg && msg.to && msg.to !== this.clientId) return;

      this.onMessage(msg);
    } catch {
      // Ignore undecryptable or foreign messages
    }
  }

  public async send(payload: ServerlessSignalPayload): Promise<void> {
    if (!this.aesKey || !this.topic || this.closed) return;

    const iv = new Uint8Array(12);
    crypto.getRandomValues(iv);
    const encoded = new TextEncoder().encode(JSON.stringify(payload));
    const cipherBuf = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      this.aesKey,
      encoded
    );

    const body = JSON.stringify({
      iv: bytesToBase64(iv),
      d: bytesToBase64(new Uint8Array(cipherBuf)),
    });

    const res = await fetch(`${NTFY_BASE}/${this.topic}`, {
      method: "POST",
      body,
      cache: "no-store",
    });

    if (!res.ok) {
      throw new Error(`Signaling relay returned HTTP ${res.status}`);
    }
  }

  public close(): void {
    this.closed = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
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
