import { connection, NextResponse } from "next/server";
import { getStorageMode } from "@/lib/signal-store";

interface IceServer {
  urls: string | string[];
  username?: string;
  credential?: string;
}

const DEFAULT_STUN_SERVERS: IceServer[] = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
  { urls: "stun:stun2.l.google.com:19302" },
  { urls: "stun:stun3.l.google.com:19302" },
  { urls: "stun:stun4.l.google.com:19302" },
  { urls: "stun:stun.cloudflare.com:3478" },
  { urls: "stun:global.stun.twilio.com:3478" },
];

export async function GET() {
  await connection();
  const iceServers: IceServer[] = [...DEFAULT_STUN_SERVERS];
  let turnConfigured = false;

  // Option 1: Cloudflare Calls TURN (recommended free tier)
  const cfTokenId = process.env.CLOUDFLARE_TURN_TOKEN_ID;
  const cfApiToken = process.env.CLOUDFLARE_TURN_API_TOKEN;
  if (cfTokenId && cfApiToken) {
    try {
      const res = await fetch(
        `https://rtc.live.cloudflare.com/v1/turn/keys/${cfTokenId}/credentials/generate`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${cfApiToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ ttl: 3600 }),
          cache: "no-store",
        }
      );
      if (res.ok) {
        const data = (await res.json()) as { iceServers?: IceServer };
        if (data.iceServers) {
          iceServers.push(data.iceServers);
          turnConfigured = true;
        }
      }
    } catch {
      // Fallback to STUN or next TURN option
    }
  }

  // Option 2: Metered.ca TURN
  const meteredDomain = process.env.METERED_DOMAIN;
  const meteredApiKey = process.env.METERED_API_KEY;
  if (!turnConfigured && meteredDomain && meteredApiKey) {
    try {
      const res = await fetch(
        `https://${meteredDomain}/api/v1/turn/credentials?apiKey=${encodeURIComponent(meteredApiKey)}`,
        { cache: "no-store" }
      );
      if (res.ok) {
        const data = (await res.json()) as IceServer[];
        if (Array.isArray(data) && data.length > 0) {
          iceServers.push(...data);
          turnConfigured = true;
        }
      }
    } catch {
      // Fallback to STUN
    }
  }

  // Option 3: Custom coturn / static TURN credentials
  const customTurnUrl = process.env.TURN_URL;
  const customTurnUser = process.env.TURN_USERNAME;
  const customTurnPass = process.env.TURN_CREDENTIAL;
  if (!turnConfigured && customTurnUrl) {
    iceServers.push({
      urls: customTurnUrl.split(",").map((u) => u.trim()),
      ...(customTurnUser ? { username: customTurnUser } : {}),
      ...(customTurnPass ? { credential: customTurnPass } : {}),
    });
    turnConfigured = true;
  }

  return NextResponse.json({
    iceServers,
    turnConfigured,
    storageMode: getStorageMode(),
    isVercel: Boolean(process.env.VERCEL),
  });
}
