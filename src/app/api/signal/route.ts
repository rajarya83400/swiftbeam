import { NextRequest, NextResponse } from "next/server";
import {
  checkRateLimit,
  deleteRoom,
  generateSecureToken,
  getRoom,
  getStorageMode,
  reserveRoomCode,
  safeTokenEqual,
  saveRoom,
} from "@/lib/signal-store";
import type {
  PeerDeviceInfo,
  SerializedIceCandidate,
  SerializedSessionDescription,
} from "@/lib/types";

function getClientIp(req: NextRequest): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0]?.trim() || "unknown";
  }
  return req.headers.get("x-real-ip") || "local";
}

function sanitizeDevice(raw: unknown): PeerDeviceInfo {
  const obj = (raw && typeof raw === "object" ? raw : {}) as Record<
    string,
    unknown
  >;
  const str = (v: unknown, fallback: string, max = 48) =>
    typeof v === "string" && v.trim()
      ? v.trim().slice(0, max)
      : fallback;

  return {
    name: str(obj.name, "Unknown Device", 48),
    os: str(obj.os, "Device", 24),
    browser: str(obj.browser, "Browser", 24),
    isMobile: Boolean(obj.isMobile),
  };
}

function isValidCode(code: unknown): code is string {
  return typeof code === "string" && /^\d{4}$/.test(code);
}

function isValidSdp(
  sdp: unknown,
  expectedType: "offer" | "answer"
): sdp is SerializedSessionDescription {
  if (!sdp || typeof sdp !== "object") return false;
  const candidate = sdp as Record<string, unknown>;
  return (
    candidate.type === expectedType &&
    typeof candidate.sdp === "string" &&
    candidate.sdp.length > 20 &&
    candidate.sdp.length < 100_000
  );
}

function sanitizeCandidates(raw: unknown): SerializedIceCandidate[] {
  if (!Array.isArray(raw)) return [];
  const valid: SerializedIceCandidate[] = [];
  for (const item of raw.slice(0, 64)) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    if (typeof obj.candidate !== "string" || obj.candidate.length > 2048) {
      continue;
    }
    valid.push({
      candidate: obj.candidate,
      sdpMid: typeof obj.sdpMid === "string" ? obj.sdpMid : null,
      sdpMLineIndex:
        typeof obj.sdpMLineIndex === "number" ? obj.sdpMLineIndex : null,
      usernameFragment:
        typeof obj.usernameFragment === "string" ? obj.usernameFragment : null,
    });
  }
  return valid;
}

export async function POST(req: NextRequest) {
  try {
    const ip = getClientIp(req);
    const body = (await req.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;

    if (!body || typeof body.action !== "string") {
      return NextResponse.json(
        { error: "Invalid request payload" },
        { status: 400 }
      );
    }

    const action = body.action;

    // 1. CREATE ROOM (Sender generates a 4-digit security key)
    if (action === "create") {
      const rl = await checkRateLimit("create", ip, 20, 60);
      if (!rl.allowed) {
        return NextResponse.json(
          {
            error: `Too many sessions created. Retry in ${rl.retryAfter}s.`,
          },
          { status: 429 }
        );
      }

      const hostDevice = sanitizeDevice(body.device);
      const autoAccept = Boolean(body.autoAccept);
      const hostToken = generateSecureToken();

      const room = await reserveRoomCode((code, expiresAt) => ({
        code,
        hostToken,
        peerToken: null,
        hostDevice,
        peerDevice: null,
        autoAccept,
        status: "waiting",
        offer: null,
        answer: null,
        hostIce: [],
        peerIce: [],
        createdAt: Date.now(),
        expiresAt,
        rejectedPeerTokens: [],
      }));

      return NextResponse.json({
        code: room.code,
        hostToken: room.hostToken,
        expiresAt: room.expiresAt,
        storageMode: getStorageMode(),
      });
    }

    // 2. JOIN ROOM (Receiver enters 4-digit security key)
    if (action === "join") {
      const rl = await checkRateLimit("join", ip, 10, 60);
      if (!rl.allowed) {
        return NextResponse.json(
          {
            error: `Too many key attempts. Please wait ${rl.retryAfter}s for security.`,
          },
          { status: 429 }
        );
      }

      if (!isValidCode(body.code)) {
        return NextResponse.json(
          { error: "Please enter a valid 4-digit security key." },
          { status: 400 }
        );
      }

      const room = await getRoom(body.code);
      if (!room) {
        return NextResponse.json(
          { error: "Invalid or expired 4-digit key. Ask the sender for a fresh code." },
          { status: 404 }
        );
      }

      if (room.status !== "waiting") {
        return NextResponse.json(
          { error: "This 4-digit key is already paired with another device." },
          { status: 409 }
        );
      }

      const peerToken = generateSecureToken();
      room.peerToken = peerToken;
      room.peerDevice = sanitizeDevice(body.device);
      room.status = "pending_approval";
      room.offer = null;
      room.answer = null;
      room.hostIce = [];
      room.peerIce = [];

      await saveRoom(room);

      return NextResponse.json({
        code: room.code,
        peerToken,
        hostDevice: room.hostDevice,
        autoAccept: room.autoAccept,
        status: room.status,
        expiresAt: room.expiresAt,
      });
    }

    // 3. APPROVE & SEND OFFER (Host approves guest + posts WebRTC SDP offer)
    if (action === "approve") {
      if (!isValidCode(body.code) || typeof body.token !== "string") {
        return NextResponse.json({ error: "Missing code or token" }, { status: 400 });
      }
      if (!isValidSdp(body.offer, "offer")) {
        return NextResponse.json({ error: "Invalid WebRTC offer" }, { status: 400 });
      }

      const room = await getRoom(body.code);
      if (!room) {
        return NextResponse.json({ error: "Session expired" }, { status: 404 });
      }
      if (!safeTokenEqual(room.hostToken, body.token)) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
      }
      if (!room.peerToken) {
        return NextResponse.json(
          { error: "No receiving device waiting to connect" },
          { status: 409 }
        );
      }

      room.status = "approved";
      room.offer = body.offer;
      await saveRoom(room);

      return NextResponse.json({ ok: true, status: room.status });
    }

    // 4. REJECT PEER (Host declines unknown peer and re-opens 4-digit room)
    if (action === "reject") {
      if (!isValidCode(body.code) || typeof body.token !== "string") {
        return NextResponse.json({ error: "Missing code or token" }, { status: 400 });
      }

      const room = await getRoom(body.code);
      if (!room) {
        return NextResponse.json({ error: "Session expired" }, { status: 404 });
      }
      if (!safeTokenEqual(room.hostToken, body.token)) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
      }

      if (room.peerToken) {
        room.rejectedPeerTokens = [
          ...room.rejectedPeerTokens.slice(-10),
          room.peerToken,
        ];
      }
      room.peerToken = null;
      room.peerDevice = null;
      room.offer = null;
      room.answer = null;
      room.hostIce = [];
      room.peerIce = [];
      room.status = "waiting";

      await saveRoom(room);
      return NextResponse.json({ ok: true, status: room.status });
    }

    // 5. ANSWER (Peer responds with WebRTC SDP answer)
    if (action === "answer") {
      if (!isValidCode(body.code) || typeof body.token !== "string") {
        return NextResponse.json({ error: "Missing code or token" }, { status: 400 });
      }
      if (!isValidSdp(body.answer, "answer")) {
        return NextResponse.json({ error: "Invalid WebRTC answer" }, { status: 400 });
      }

      const room = await getRoom(body.code);
      if (!room) {
        return NextResponse.json({ error: "Session expired" }, { status: 404 });
      }
      if (!safeTokenEqual(room.peerToken, body.token)) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
      }

      room.answer = body.answer;
      room.status = "connected";
      await saveRoom(room);

      return NextResponse.json({ ok: true, status: room.status });
    }

    // 6. TRICKLE ICE CANDIDATES (Host or Peer pushes newly gathered ICE candidates)
    if (action === "ice") {
      if (
        !isValidCode(body.code) ||
        typeof body.token !== "string" ||
        (body.role !== "host" && body.role !== "peer")
      ) {
        return NextResponse.json({ error: "Invalid ICE payload" }, { status: 400 });
      }

      const room = await getRoom(body.code);
      if (!room) {
        return NextResponse.json({ error: "Session expired" }, { status: 404 });
      }

      const candidates = sanitizeCandidates(body.candidates);
      if (candidates.length === 0) {
        return NextResponse.json({ ok: true });
      }

      if (body.role === "host") {
        if (!safeTokenEqual(room.hostToken, body.token)) {
          return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
        }
        room.hostIce = [...room.hostIce, ...candidates].slice(0, 120);
      } else {
        if (!safeTokenEqual(room.peerToken, body.token)) {
          return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
        }
        room.peerIce = [...room.peerIce, ...candidates].slice(0, 120);
      }

      await saveRoom(room);
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Internal signaling error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const code = searchParams.get("code");
    const role = searchParams.get("role");
    const token = searchParams.get("token");
    const sinceIce = Math.max(
      0,
      Number.parseInt(searchParams.get("sinceIce") || "0", 10) || 0
    );

    if (!isValidCode(code) || (role !== "host" && role !== "peer") || !token) {
      return NextResponse.json(
        { error: "Missing or invalid query parameters" },
        { status: 400 }
      );
    }

    const room = await getRoom(code);
    if (!room) {
      return NextResponse.json({ status: "closed" }, { status: 404 });
    }

    if (role === "host") {
      if (!safeTokenEqual(room.hostToken, token)) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
      }
      return NextResponse.json({
        status: room.status,
        peerDevice: room.peerDevice,
        answer: room.answer,
        ice: room.peerIce.slice(sinceIce),
        iceTotal: room.peerIce.length,
        expiresAt: room.expiresAt,
      });
    }

    // Peer polling
    if (room.rejectedPeerTokens.some((t) => safeTokenEqual(t, token))) {
      return NextResponse.json({ status: "rejected" });
    }
    if (!safeTokenEqual(room.peerToken, token)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    return NextResponse.json({
      status: room.status,
      hostDevice: room.hostDevice,
      offer: room.offer,
      ice: room.hostIce.slice(sinceIce),
      iceTotal: room.hostIce.length,
      expiresAt: room.expiresAt,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to poll signaling state";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const code = searchParams.get("code");
    const token = searchParams.get("token");

    if (!isValidCode(code) || !token) {
      return NextResponse.json({ error: "Missing code or token" }, { status: 400 });
    }

    const room = await getRoom(code);
    if (!room) {
      return NextResponse.json({ ok: true });
    }

    if (
      !safeTokenEqual(room.hostToken, token) &&
      !safeTokenEqual(room.peerToken, token)
    ) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    await deleteRoom(code);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: true });
  }
}
