# SwiftBeam — Ultra-Fast 4-Digit Key P2P File & Folder Transfer

SwiftBeam lets any two devices anywhere in the world transfer **any file type, full nested folders, and instant text snippets** directly browser-to-browser using a **4-digit security key** — engineered to deploy in 1 click on **Vercel**.

## Why It's Ultra-Fast

- **Direct WebRTC Peer-to-Peer (Zero Server Upload Wait):** Transfer begins the instant both devices pair. Same Wi-Fi transfers automatically route over **Direct LAN** (50–100+ MB/s); cross-network transfers connect over **Direct WAN P2P**.
- **4-Lane Parallel DataChannel Striping:** Zero-copy 16-byte binary frames (`[fileId][chunkIndex][byteOffset][payload]`) are striped across 4 parallel `RTCDataChannel`s with dynamic SCTP `maxMessageSize` tuning and `bufferedAmountLowThreshold` backpressure.
- **Full Nested Folder Support, Paste-to-Send & Multi-GB Streaming:**
  - Drag & drop entire folders (recursive directory traversal preserves relative paths) or press **`Ctrl+V` / `Cmd+V`** to paste screenshots and files straight into the transfer queue.
  - Desktop Chrome/Edge supports **Direct-to-Disk Folder Streaming** (`showDirectoryPicker`) so 10 GB+ transfers use flat RAM.
  - Mobile/Safari/Firefox automatically use **OPFS (Origin Private File System)** for large files and 1-click **ZIP bundle export** via `fflate`.
- **Interactive Motion & Vintage Switchboard UI:**
  - Custom `lottie-react` transfer animations (pushing sender, pulling receiver, flying kiss & top-to-bottom boy swoon celebrations) plus an old-school wired bulb theme switch with realistic power-flicker transition.
- **Zero-Trust 4-Digit Security:**
  - Cryptographically random 4-digit keys with weak-code filtering, 5-minute TTL, and per-IP brute-force rate limiting.
  - Sender **Approval Gate** modal before any WebRTC handshake completes.
  - Mandatory WebRTC DTLS end-to-end encryption + deterministic **SAS Verification Fingerprint** + real-time **CRC-32 integrity check** per file.

## Deploying on Vercel (Zero-Config 1-Click)

1. Import this repository (`rajarya83400/swiftbeam`) in [Vercel](https://vercel.com/new) and click **Deploy** — **no environment variables required!**
   - Out-of-the-box on Vercel, SwiftBeam automatically uses **AES-GCM-256 encrypted real-time serverless WebSocket signaling** over standard port 443 (`wss://`), so 4-digit keys pair reliably worldwide across all serverless instances without requiring a database.
2. **Optional (Private First-Party Signaling):** If you want 100% first-party signaling with per-IP server-side rate limiting, attach free **Upstash Redis** from Vercel Marketplace (`Storage → Marketplace → Upstash Redis`). SwiftBeam automatically detects `UPSTASH_REDIS_REST_URL` / `KV_REST_API_URL` and switches seamlessly.
3. **Optional (For Strict Corporate/College Firewalls):** Add free TURN relay credentials from **Cloudflare Calls TURN** or **Metered.ca**:
   - Cloudflare TURN: `CLOUDFLARE_TURN_TOKEN_ID` + `CLOUDFLARE_TURN_API_TOKEN`
   - Or Metered.ca: `METERED_DOMAIN` + `METERED_API_KEY`
   - Or self-hosted coturn: `TURN_URL`, `TURN_USERNAME`, `TURN_CREDENTIAL`

## Local Development

```bash
npm install
npm run dev
```

Open `http://localhost:3000` in two browser tabs or two devices on the same network to test sending files and folders with a 4-digit key immediately (zero env vars required locally).
