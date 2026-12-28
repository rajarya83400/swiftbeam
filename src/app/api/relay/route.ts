import { connection, NextRequest, NextResponse } from "next/server";

const NTFY_BASE = "https://ntfy.sh";
const TOPIC_PATTERN = /^sb2-[a-f0-9]{26}$/;
const MAX_PAYLOAD_BYTES = 16 * 1024; // 16 KB max encrypted signaling packet

function isValidTopic(topic: unknown): topic is string {
  return typeof topic === "string" && TOPIC_PATTERN.test(topic);
}

/**
 * Same-origin server-to-server relay for encrypted WebRTC signaling packets.
 * Prevents browser Origin headers from triggering ntfy.sh's 403 WAF block,
 * while strictly restricting topics to SwiftBeam's hashed `sb2-*` namespace.
 */
export async function POST(req: NextRequest) {
  await connection();
  try {
    const raw = (await req.json().catch(() => null)) as {
      topic?: unknown;
      body?: unknown;
    } | null;

    if (
      !raw ||
      !isValidTopic(raw.topic) ||
      typeof raw.body !== "string" ||
      raw.body.length === 0 ||
      raw.body.length > MAX_PAYLOAD_BYTES
    ) {
      return NextResponse.json(
        { error: "Invalid signaling relay payload" },
        { status: 400 }
      );
    }

    const upstream = await fetch(`${NTFY_BASE}/${raw.topic}`, {
      method: "POST",
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "User-Agent": "SwiftBeam-Relay/1.0",
      },
      body: raw.body,
      cache: "no-store",
    });

    if (!upstream.ok) {
      const detail = await upstream.text().catch(() => "");
      return NextResponse.json(
        {
          error:
            upstream.status === 429
              ? "Public signaling relay rate-limited. Retry shortly or attach free Upstash Redis on Vercel."
              : `Relay upstream error (${upstream.status})`,
          detail: detail.slice(0, 200),
        },
        { status: upstream.status === 429 ? 429 : 502 }
      );
    }

    const meta = (await upstream.json().catch(() => ({}))) as {
      id?: string;
      time?: number;
    };

    return NextResponse.json(
      { ok: true, id: meta.id ?? null, time: meta.time ?? null },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to publish signal packet",
      },
      { status: 502 }
    );
  }
}

/**
 * Server-side catch-up / fallback poll for recent messages in a `sb2-*` topic.
 * Used when mobile browsers wake from background or strict networks block WSS.
 */
export async function GET(req: NextRequest) {
  await connection();
  try {
    const { searchParams } = new URL(req.url);
    const topic = searchParams.get("topic");

    if (!isValidTopic(topic)) {
      return NextResponse.json({ error: "Invalid topic" }, { status: 400 });
    }

    const upstream = await fetch(
      `${NTFY_BASE}/${topic}/json?poll=1&since=all`,
      {
        headers: { "User-Agent": "SwiftBeam-Relay/1.0" },
        cache: "no-store",
      }
    );

    if (!upstream.ok) {
      return NextResponse.json(
        { messages: [], error: `Upstream HTTP ${upstream.status}` },
        { status: 502 }
      );
    }

    const ndjson = await upstream.text();
    const messages: Array<{ id: string; time: number; message: string }> = [];

    for (const line of ndjson.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const parsed = JSON.parse(trimmed) as {
          event?: string;
          id?: string;
          time?: number;
          message?: string;
        };
        if (
          parsed.event === "message" &&
          typeof parsed.id === "string" &&
          typeof parsed.message === "string"
        ) {
          messages.push({
            id: parsed.id,
            time: typeof parsed.time === "number" ? parsed.time : 0,
            message: parsed.message,
          });
        }
      } catch {
        // Skip malformed line
      }
    }

    return NextResponse.json(
      { messages },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return NextResponse.json(
      {
        messages: [],
        error: err instanceof Error ? err.message : "Relay poll failed",
      },
      { status: 502 }
    );
  }
}
