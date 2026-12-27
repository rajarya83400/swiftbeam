# SwiftBeam — Ultra-Fast 4-Digit Key P2P File & Folder Transfer

SwiftBeam lets any two devices anywhere in the world transfer **any file type, full nested folders, and instant text snippets** directly browser-to-browser using a **4-digit security key** — engineered to deploy in 1 click on **Vercel**.

## Why It's Ultra-Fast

- **Direct WebRTC Peer-to-Peer (Zero Server Upload Wait):** Transfer begins the instant both devices pair. Same Wi-Fi transfers automatically route over **Direct LAN** (50–100+ MB/s); cross-network transfers connect over **Direct WAN P2P**.
- **4-Lane Parallel DataChannel Striping:** Zero-copy 16-byte binary frames (`[fileId][chunkIndex][byteOffset][payload]`) are striped across 4 parallel `RTCDataChannel`s with dynamic SCTP `maxMessageSize` tuning and `bufferedAmountLowThreshold` backpressure.
- **Full Nested Folder Support & Multi-GB Streaming:**
  - Drag & drop entire folders (recursive directory traversal preserves relative paths).
  - Desktop Chrome/Edge supports **Direct-to-Disk Folder Streaming** (`showDirectoryPicker`) so 10 GB+ transfers use flat RAM.
  - Mobile/Safari/Firefox automatically use **OPFS (Origin Private File System)** for large files and 1-click **ZIP bundle export** via `fflate`.
- **Zero-Trust 4-Digit Security:**
  - Cryptographically random 4-digit keys with weak-code filtering, 5-minute TTL, and per-IP brute-force rate limiting.
  - Sender **Approval Gate** modal before any WebRTC handshake completes.
  - Mandatory WebRTC DTLS end-to-end encryption + deterministic **SAS Verification Fingerprint** + real-time **CRC-32 integrity check** per file.

## Deploying on Vercel (1-Click)

1. Import this repository (`rajarya83400/swiftbeam`) in [Vercel](https://vercel.com/new) and click **Deploy**.
2. **Recommended (30 seconds — Free Tier):** For 100% multi-region serverless 4-digit key reliability across all Vercel edge/lambda instances, attach **Upstash Redis** from the Vercel Marketplace (Storage → Marketplace → Upstash Redis). It automatically sets `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` (or `KV_REST_API_URL` / `KV_REST_API_TOKEN`).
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
