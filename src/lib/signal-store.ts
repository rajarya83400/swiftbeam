import crypto from "crypto";
import type { SignalRoom, StorageMode } from "./types";

const ROOM_TTL_SECONDS = 300; // 5 minutes
const ROOM_PREFIX = "sb:room:";
const RATE_PREFIX = "sb:rl:";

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

interface MemoryEntry {
  value: string;
  expiresAt: number;
}

interface RateEntry {
  count: number;
  resetAt: number;
}

declare global {
  var __swiftbeamRooms: Map<string, MemoryEntry> | undefined;
  var __swiftbeamRates: Map<string, RateEntry> | undefined;
}

const memRooms =
  globalThis.__swiftbeamRooms ?? (globalThis.__swiftbeamRooms = new Map());
const memRates =
  globalThis.__swiftbeamRates ?? (globalThis.__swiftbeamRates = new Map());

function getRedisCredentials(): { url: string; token: string } | null {
  const url =
    process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || "";
  const token =
    process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || "";
  if (url && token) {
    return { url: url.replace(/\/+$/, ""), token };
  }
  return null;
}

export function getStorageMode(): StorageMode {
  return getRedisCredentials() ? "upstash-redis" : "memory";
}

async function redisCommand<T = unknown>(
  args: (string | number)[]
): Promise<T> {
  const creds = getRedisCredentials();
  if (!creds) {
    throw new Error("Redis credentials not configured");
  }

  const res = await fetch(creds.url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${creds.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(args),
    cache: "no-store",
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Redis REST error ${res.status}: ${body}`);
  }

  const data = (await res.json()) as { result: T; error?: string };
  if (data.error) {
    throw new Error(`Redis command error: ${data.error}`);
  }
  return data.result;
}

function pruneMemory(): void {
  const now = Date.now();
  if (memRooms.size > 500) {
    for (const [k, v] of memRooms.entries()) {
      if (v.expiresAt <= now) memRooms.delete(k);
    }
  }
  if (memRates.size > 2000) {
    for (const [k, v] of memRates.entries()) {
      if (v.resetAt <= now) memRates.delete(k);
    }
  }
}

export function generateSecureToken(): string {
  return crypto.randomBytes(24).toString("hex");
}

export function safeTokenEqual(
  a: string | null | undefined,
  b: string | null | undefined
): boolean {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
  } catch {
    return false;
  }
}

export async function checkRateLimit(
  bucket: string,
  ip: string,
  limit: number,
  windowSeconds: number
): Promise<{ allowed: boolean; retryAfter: number }> {
  const key = `${RATE_PREFIX}${bucket}:${ip}`;
  const creds = getRedisCredentials();

  if (creds) {
    try {
      const count = await redisCommand<number>(["INCR", key]);
      if (count === 1) {
        await redisCommand(["EXPIRE", key, windowSeconds]);
      }
      if (count > limit) {
        const ttl = await redisCommand<number>(["TTL", key]);
        return { allowed: false, retryAfter: Math.max(1, ttl || windowSeconds) };
      }
      return { allowed: true, retryAfter: 0 };
    } catch {
      // Fail open to memory rate limiter if Redis is transiently unreachable
    }
  }

  pruneMemory();
  const now = Date.now();
  const existing = memRates.get(key);
  if (!existing || existing.resetAt <= now) {
    memRates.set(key, { count: 1, resetAt: now + windowSeconds * 1000 });
    return { allowed: true, retryAfter: 0 };
  }
  existing.count += 1;
  if (existing.count > limit) {
    return {
      allowed: false,
      retryAfter: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }
  return { allowed: true, retryAfter: 0 };
}

export async function getRoom(code: string): Promise<SignalRoom | null> {
  const key = `${ROOM_PREFIX}${code}`;
  const creds = getRedisCredentials();

  if (creds) {
    const raw = await redisCommand<string | null>(["GET", key]);
    if (!raw) return null;
    try {
      const room = JSON.parse(raw) as SignalRoom;
      if (room.expiresAt <= Date.now()) {
        await deleteRoom(code);
        return null;
      }
      return room;
    } catch {
      return null;
    }
  }

  pruneMemory();
  const entry = memRooms.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    memRooms.delete(key);
    return null;
  }
  return JSON.parse(entry.value) as SignalRoom;
}

export async function saveRoom(room: SignalRoom): Promise<void> {
  const key = `${ROOM_PREFIX}${room.code}`;
  const ttl = Math.max(
    10,
    Math.min(ROOM_TTL_SECONDS, Math.ceil((room.expiresAt - Date.now()) / 1000))
  );
  const serialized = JSON.stringify(room);
  const creds = getRedisCredentials();

  if (creds) {
    await redisCommand(["SET", key, serialized, "EX", ttl]);
    return;
  }

  pruneMemory();
  memRooms.set(key, {
    value: serialized,
    expiresAt: room.expiresAt,
  });
}

export async function reserveRoomCode(
  buildRoom: (code: string, expiresAt: number) => SignalRoom
): Promise<SignalRoom> {
  const creds = getRedisCredentials();

  for (let attempt = 0; attempt < 40; attempt++) {
    const num = crypto.randomInt(0, 10000);
    const code = String(num).padStart(4, "0");
    if (WEAK_CODES.has(code)) continue;

    const expiresAt = Date.now() + ROOM_TTL_SECONDS * 1000;
    const room = buildRoom(code, expiresAt);
    const key = `${ROOM_PREFIX}${code}`;
    const serialized = JSON.stringify(room);

    if (creds) {
      const result = await redisCommand<string | null>([
        "SET",
        key,
        serialized,
        "EX",
        ROOM_TTL_SECONDS,
        "NX",
      ]);
      if (result === "OK") {
        return room;
      }
    } else {
      pruneMemory();
      const existing = memRooms.get(key);
      if (!existing || existing.expiresAt <= Date.now()) {
        memRooms.set(key, { value: serialized, expiresAt });
        return room;
      }
    }
  }

  throw new Error("All 4-digit channels are currently busy. Please retry in a moment.");
}

export async function deleteRoom(code: string): Promise<void> {
  const key = `${ROOM_PREFIX}${code}`;
  const creds = getRedisCredentials();
  if (creds) {
    await redisCommand(["DEL", key]).catch(() => {});
    return;
  }
  memRooms.delete(key);
}

export const SIGNAL_ROOM_TTL_SECONDS = ROOM_TTL_SECONDS;
