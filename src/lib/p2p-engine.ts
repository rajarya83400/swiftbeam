import { StreamingCRC32 } from "./crc32";
import { deriveSasCode } from "./device";
import {
  createFileSink,
  type FileSink,
  type ReceivedFileStorage,
  type StagedFile,
} from "./file-utils";
import type {
  ConnectionPathType,
  ConnectionStats,
  ControlMessage,
  FileManifestItem,
  PeerDeviceInfo,
  SerializedIceCandidate,
  StorageMode,
  TextSnippetMessage,
  TransferItemState,
} from "./types";

const PARALLEL_CHANNELS = 4;
const HEADER_BYTES = 16;
const DEFAULT_CHUNK_SIZE = 64 * 1024; // 64 KB safe baseline
const MAX_CHUNK_SIZE = 192 * 1024; // 192 KB max when negotiated
const BUFFER_LOW_THRESHOLD = 512 * 1024; // 512 KB
const BUFFER_HIGH_WATER = 3 * 1024 * 1024; // 3 MB per channel (12 MB total pipeline)
const POLL_INTERVAL_MS = 350;

export type EnginePhase =
  | "idle"
  | "creating_room"
  | "waiting_for_peer"
  | "approval_needed"
  | "joining_room"
  | "awaiting_approval"
  | "negotiating"
  | "connected"
  | "disconnected"
  | "error";

export interface EngineCallbacks {
  onPhaseChange: (phase: EnginePhase, detail?: string) => void;
  onRoomCreated: (info: {
    code: string;
    expiresAt: number;
    storageMode: StorageMode;
  }) => void;
  onPeerJoinRequest: (peer: PeerDeviceInfo) => void;
  onPeerInfo: (peer: PeerDeviceInfo) => void;
  onTransfersChange: (items: TransferItemState[]) => void;
  onStatsChange: (stats: ConnectionStats) => void;
  onTextMessage: (msg: TextSnippetMessage) => void;
  onError: (message: string) => void;
  onToast: (message: string, tone?: "info" | "success" | "warning" | "error") => void;
}

interface IncomingFileTracker {
  manifest: FileManifestItem;
  sink: FileSink;
  crc: StreamingCRC32;
  nextChunkIndex: number;
  reorderBuffer: Map<number, Uint8Array>;
  bytesReceived: number;
  writeChain: Promise<void>;
  expectedCrc: string | null;
  ended: boolean;
  cancelled: boolean;
  lastTickTime: number;
  lastTickBytes: number;
  ewmaSpeed: number;
}

interface OutgoingQueueEntry {
  manifest: FileManifestItem;
  file: File;
  manifestSent: boolean;
}

export class SwiftBeamEngine {
  private callbacks: EngineCallbacks;
  private pc: RTCPeerConnection | null = null;
  private controlChannel: RTCDataChannel | null = null;
  private dataChannels: RTCDataChannel[] = [];
  private role: "host" | "peer" | null = null;
  private code: string | null = null;
  private token: string | null = null;
  private autoAccept = false;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private statsTimer: ReturnType<typeof setInterval> | null = null;
  private iceFlushTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingLocalIce: SerializedIceCandidate[] = [];
  private seenRemoteIce = 0;
  private remoteDescSet = false;
  private queuedRemoteIce: SerializedIceCandidate[] = [];
  private negotiatedChunkSize = DEFAULT_CHUNK_SIZE;
  private nextFileId = 1;
  private directDirHandle: FileSystemDirectoryHandle | null = null;

  private transfers = new Map<number, TransferItemState>();
  private receivedStorage = new Map<number, ReceivedFileStorage>();
  private incomingTrackers = new Map<number, IncomingFileTracker>();
  private outgoingQueue: OutgoingQueueEntry[] = [];
  private cancelledFileIds = new Set<number>();
  private isSendingLoopActive = false;
  private isPaused = false;
  private pauseResolvers: Array<() => void> = [];
  private disposed = false;
  private answerPosted = false;
  private answerApplied = false;
  private approvalRequested = false;
  private signalingCleaned = false;
  private peerConnectedOnce = false;
  private cachedIceServers: RTCIceServer[] | null = null;

  constructor(callbacks: EngineCallbacks) {
    this.callbacks = callbacks;
  }

  public setDirectDirectoryHandle(handle: FileSystemDirectoryHandle | null): void {
    this.directDirHandle = handle;
  }

  public getReceivedFile(fileId: number): ReceivedFileStorage | undefined {
    return this.receivedStorage.get(fileId);
  }

  public getAllReceivedFiles(): ReceivedFileStorage[] {
    return Array.from(this.receivedStorage.values());
  }

  public async fetchIceConfig(): Promise<{
    iceServers: RTCIceServer[];
    turnConfigured: boolean;
    storageMode: StorageMode;
    isVercel: boolean;
  }> {
    const res = await fetch("/api/ice", { cache: "no-store" });
    if (!res.ok) {
      return {
        iceServers: [
          { urls: "stun:stun.l.google.com:19302" },
          { urls: "stun:stun.cloudflare.com:3478" },
        ],
        turnConfigured: false,
        storageMode: "memory",
        isVercel: false,
      };
    }
    const data = (await res.json()) as {
      iceServers: RTCIceServer[];
      turnConfigured: boolean;
      storageMode: StorageMode;
      isVercel: boolean;
    };
    this.cachedIceServers = data.iceServers;
    return data;
  }

  private async getIceServers(): Promise<RTCIceServer[]> {
    if (this.cachedIceServers) return this.cachedIceServers;
    const cfg = await this.fetchIceConfig();
    return cfg.iceServers;
  }

  private async parseJsonSafe(res: Response): Promise<Record<string, unknown>> {
    const text = await res.text();
    if (!text) return {};
    try {
      return JSON.parse(text) as Record<string, unknown>;
    } catch {
      return {
        error: `Server error (HTTP ${res.status}). Please retry.`,
      };
    }
  }

  public async startHostSession(
    device: PeerDeviceInfo,
    options: { autoAccept: boolean }
  ): Promise<void> {
    this.resetInternal(false);
    this.role = "host";
    this.autoAccept = options.autoAccept;
    this.callbacks.onPhaseChange("creating_room");

    try {
      const res = await fetch("/api/signal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          device,
          autoAccept: options.autoAccept,
        }),
      });
      const data = await this.parseJsonSafe(res);
      if (!res.ok) {
        throw new Error(
          typeof data.error === "string"
            ? data.error
            : "Failed to generate 4-digit security key"
        );
      }

      this.code = String(data.code);
      this.token = String(data.hostToken);
      this.callbacks.onRoomCreated({
        code: String(data.code),
        expiresAt: Number(data.expiresAt),
        storageMode: (data.storageMode as StorageMode) || "memory",
      });
      this.callbacks.onPhaseChange("waiting_for_peer");
      this.startSignalingPoll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to start session";
      this.callbacks.onPhaseChange("error", msg);
      this.callbacks.onError(msg);
    }
  }

  public async joinSession(code: string, device: PeerDeviceInfo): Promise<void> {
    this.resetInternal(false);
    this.role = "peer";
    this.code = code;
    this.callbacks.onPhaseChange("joining_room");

    try {
      const res = await fetch("/api/signal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "join",
          code,
          device,
        }),
      });
      const data = await this.parseJsonSafe(res);
      if (!res.ok) {
        throw new Error(
          typeof data.error === "string"
            ? data.error
            : "Could not connect with that 4-digit key"
        );
      }

      this.token = String(data.peerToken);
      if (data.hostDevice && typeof data.hostDevice === "object") {
        this.callbacks.onPeerInfo(data.hostDevice as PeerDeviceInfo);
      }
      this.callbacks.onPhaseChange("awaiting_approval");
      this.startSignalingPoll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Connection failed";
      this.callbacks.onPhaseChange("error", msg);
      this.callbacks.onError(msg);
    }
  }

  public async approvePeer(): Promise<void> {
    if (this.role !== "host" || !this.code || !this.token) return;
    this.callbacks.onPhaseChange("negotiating");

    try {
      await this.createPeerConnection();
      const pc = this.pc!;

      // Create ordered control channel + 4 parallel binary striped data channels
      const ctrl = pc.createDataChannel("control", { ordered: true });
      this.attachControlChannel(ctrl);

      this.dataChannels = [];
      for (let i = 0; i < PARALLEL_CHANNELS; i++) {
        const dc = pc.createDataChannel(`data-${i}`, { ordered: true });
        this.attachDataChannel(dc, i);
      }

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      const res = await fetch("/api/signal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "approve",
          code: this.code,
          token: this.token,
          offer: {
            type: offer.type,
            sdp: offer.sdp,
          },
        }),
      });
      const data = await this.parseJsonSafe(res);
      if (!res.ok) {
        throw new Error(
          typeof data.error === "string"
            ? data.error
            : "Failed to send WebRTC offer"
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to approve peer";
      this.callbacks.onPhaseChange("error", msg);
      this.callbacks.onError(msg);
    }
  }

  public async rejectPeer(): Promise<void> {
    if (this.role !== "host" || !this.code || !this.token) return;
    this.approvalRequested = false;

    try {
      await fetch("/api/signal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "reject",
          code: this.code,
          token: this.token,
        }),
      });
      this.callbacks.onPhaseChange("waiting_for_peer");
      this.callbacks.onToast("Connection declined. Key remains active.", "info");
    } catch {
      this.callbacks.onPhaseChange("waiting_for_peer");
    }
  }

  private async createPeerConnection(): Promise<void> {
    if (this.pc) {
      this.pc.close();
      this.pc = null;
    }

    const iceServers = await this.getIceServers();
    const pc = new RTCPeerConnection({
      iceServers,
      iceCandidatePoolSize: 6,
      bundlePolicy: "max-bundle",
    });
    this.pc = pc;
    this.remoteDescSet = false;
    this.queuedRemoteIce = [];

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        this.queueLocalIceCandidate(event.candidate.toJSON());
      }
    };

    pc.onconnectionstatechange = () => {
      if (this.disposed) return;
      const state = pc.connectionState;
      if (state === "connected") {
        this.handleConnected();
      } else if (state === "failed" || state === "closed") {
        if (this.peerConnectedOnce) {
          this.callbacks.onPhaseChange("disconnected", "Peer disconnected");
        } else {
          this.callbacks.onPhaseChange(
            "error",
            "Direct P2P connection failed (strict firewall). Configure TURN for relay support."
          );
          this.callbacks.onError(
            "Could not establish direct P2P tunnel. If on a strict corporate/college network, add free Cloudflare/Metered TURN credentials."
          );
        }
      } else if (state === "disconnected" && this.peerConnectedOnce) {
        this.callbacks.onToast("Connection interrupted — attempting recovery...", "warning");
      }
    };

    pc.ondatachannel = (event) => {
      const ch = event.channel;
      if (ch.label === "control") {
        this.attachControlChannel(ch);
      } else if (ch.label.startsWith("data-")) {
        const idx = Number.parseInt(ch.label.split("-")[1] || "0", 10) || 0;
        this.attachDataChannel(ch, idx);
      }
    };
  }

  private attachControlChannel(ch: RTCDataChannel): void {
    this.controlChannel = ch;
    ch.onopen = () => {
      this.checkAllChannelsReady();
    };
    ch.onmessage = (event) => {
      if (typeof event.data !== "string") return;
      try {
        const msg = JSON.parse(event.data) as ControlMessage;
        this.handleControlMessage(msg);
      } catch {
        // Ignore malformed control frames
      }
    };
    ch.onclose = () => {
      if (this.peerConnectedOnce && !this.disposed) {
        this.callbacks.onPhaseChange("disconnected", "Session ended");
      }
    };
  }

  private attachDataChannel(ch: RTCDataChannel, index: number): void {
    ch.binaryType = "arraybuffer";
    ch.bufferedAmountLowThreshold = BUFFER_LOW_THRESHOLD;
    this.dataChannels[index] = ch;

    ch.onopen = () => {
      this.checkAllChannelsReady();
    };
    ch.onmessage = (event) => {
      if (event.data instanceof ArrayBuffer) {
        this.handleBinaryFrame(event.data);
      } else if (event.data instanceof Blob) {
        event.data.arrayBuffer().then((buf) => this.handleBinaryFrame(buf));
      }
    };
  }

  private checkAllChannelsReady(): void {
    if (this.disposed) return;
    const ctrlOpen = this.controlChannel?.readyState === "open";
    const openDataCount = this.dataChannels.filter(
      (c) => c && c.readyState === "open"
    ).length;

    if (ctrlOpen && openDataCount >= 1) {
      this.handleConnected();
    }
  }

  private handleConnected(): void {
    if (this.peerConnectedOnce) {
      this.updateNegotiatedChunkSize();
      return;
    }
    this.peerConnectedOnce = true;
    this.updateNegotiatedChunkSize();
    this.stopSignalingPoll();
    this.cleanupSignalingRoom();
    this.callbacks.onPhaseChange("connected");
    this.startStatsMonitor();

    // Flush any files already queued before peer connected
    if (this.outgoingQueue.length > 0 && !this.isSendingLoopActive) {
      void this.processOutgoingQueue();
    }
  }

  private updateNegotiatedChunkSize(): void {
    const maxMsg = this.pc?.sctp?.maxMessageSize;
    if (maxMsg && Number.isFinite(maxMsg) && maxMsg > HEADER_BYTES + 16384) {
      const safe = Math.min(MAX_CHUNK_SIZE, Math.floor((maxMsg - HEADER_BYTES - 1024) / 4096) * 4096);
      this.negotiatedChunkSize = Math.max(16 * 1024, safe);
    } else {
      this.negotiatedChunkSize = DEFAULT_CHUNK_SIZE;
    }
  }

  private queueLocalIceCandidate(cand: RTCIceCandidateInit): void {
    if (!cand.candidate) return;
    this.pendingLocalIce.push({
      candidate: cand.candidate,
      sdpMid: cand.sdpMid ?? null,
      sdpMLineIndex: cand.sdpMLineIndex ?? null,
      usernameFragment: cand.usernameFragment ?? null,
    });
    if (!this.iceFlushTimer) {
      this.iceFlushTimer = setTimeout(() => {
        this.iceFlushTimer = null;
        void this.flushLocalIce();
      }, 120);
    }
  }

  private async flushLocalIce(): Promise<void> {
    if (
      !this.code ||
      !this.token ||
      !this.role ||
      this.pendingLocalIce.length === 0 ||
      this.signalingCleaned
    ) {
      return;
    }
    const batch = this.pendingLocalIce.splice(0, 64);
    try {
      await fetch("/api/signal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "ice",
          code: this.code,
          token: this.token,
          role: this.role,
          candidates: batch,
        }),
      });
    } catch {
      // Non-fatal
    }
  }

  private startSignalingPoll(): void {
    this.stopSignalingPoll();
    this.pollTimer = setInterval(() => {
      void this.pollSignalingOnce();
    }, POLL_INTERVAL_MS);
    void this.pollSignalingOnce();
  }

  private stopSignalingPoll(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  private async pollSignalingOnce(): Promise<void> {
    if (this.disposed || !this.code || !this.token || !this.role) return;

    try {
      const url = `/api/signal?code=${encodeURIComponent(this.code)}&role=${this.role}&token=${encodeURIComponent(this.token)}&sinceIce=${this.seenRemoteIce}`;
      const res = await fetch(url, { cache: "no-store" });
      if (res.status === 404) {
        if (!this.peerConnectedOnce) {
          this.stopSignalingPoll();
          this.callbacks.onPhaseChange("error", "Session expired");
          this.callbacks.onError("4-digit security key expired. Generate a new key.");
        }
        return;
      }
      if (!res.ok) return;

      const data = await res.json();

      if (this.role === "host") {
        if (
          data.status === "pending_approval" &&
          data.peerDevice &&
          !this.approvalRequested
        ) {
          this.approvalRequested = true;
          this.callbacks.onPeerInfo(data.peerDevice);
          if (this.autoAccept) {
            await this.approvePeer();
          } else {
            this.callbacks.onPhaseChange("approval_needed");
            this.callbacks.onPeerJoinRequest(data.peerDevice);
          }
        }

        if (data.answer && this.pc && !this.answerApplied) {
          this.answerApplied = true;
          await this.pc.setRemoteDescription(new RTCSessionDescription(data.answer));
          this.remoteDescSet = true;
          await this.drainQueuedRemoteIce();
        }
      } else {
        // Peer role
        if (data.status === "rejected") {
          this.stopSignalingPoll();
          this.callbacks.onPhaseChange("error", "Connection declined by sender");
          this.callbacks.onError("The sender declined the connection request.");
          return;
        }

        if (data.offer && !this.answerPosted) {
          this.answerPosted = true;
          this.callbacks.onPhaseChange("negotiating");
          await this.createPeerConnection();
          const pc = this.pc!;
          await pc.setRemoteDescription(new RTCSessionDescription(data.offer));
          this.remoteDescSet = true;
          await this.drainQueuedRemoteIce();

          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);

          await fetch("/api/signal", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "answer",
              code: this.code,
              token: this.token,
              answer: {
                type: answer.type,
                sdp: answer.sdp,
              },
            }),
          });
        }
      }

      if (Array.isArray(data.ice) && data.ice.length > 0) {
        this.seenRemoteIce = data.iceTotal ?? this.seenRemoteIce + data.ice.length;
        for (const cand of data.ice as SerializedIceCandidate[]) {
          if (this.pc && this.remoteDescSet) {
            await this.pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
          } else {
            this.queuedRemoteIce.push(cand);
          }
        }
      }
    } catch {
      // Transient network hiccup during polling; retry on next tick
    }
  }

  private async drainQueuedRemoteIce(): Promise<void> {
    if (!this.pc || !this.remoteDescSet) return;
    const items = this.queuedRemoteIce.splice(0, this.queuedRemoteIce.length);
    for (const cand of items) {
      await this.pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
    }
  }

  private cleanupSignalingRoom(): void {
    if (this.signalingCleaned || !this.code || !this.token) return;
    this.signalingCleaned = true;
    // Wait briefly so any final ICE candidates settle before deleting the signaling record
    const code = this.code;
    const token = this.token;
    setTimeout(() => {
      fetch(
        `/api/signal?code=${encodeURIComponent(code)}&token=${encodeURIComponent(token)}`,
        { method: "DELETE" }
      ).catch(() => {});
    }, 4000);
  }

  private startStatsMonitor(): void {
    if (this.statsTimer) clearInterval(this.statsTimer);
    let cachedSas: string | null = null;

    const tick = async () => {
      if (!this.pc || this.disposed) return;

      if (!cachedSas) {
        cachedSas = await deriveSasCode(
          this.pc.localDescription?.sdp,
          this.pc.remoteDescription?.sdp
        );
      }

      let pathType: ConnectionPathType = "connecting";
      let rttMs: number | null = null;
      let localCandidateType: string | null = null;
      let remoteCandidateType: string | null = null;

      try {
        const stats = await this.pc.getStats();
        let activePair: Record<string, unknown> | null = null;
        const candidates = new Map<string, Record<string, unknown>>();

        stats.forEach((report) => {
          if (
            report.type === "local-candidate" ||
            report.type === "remote-candidate"
          ) {
            candidates.set(report.id, report as unknown as Record<string, unknown>);
          }
          if (report.type === "candidate-pair") {
            const r = report as unknown as Record<string, unknown>;
            if (r.nominated || r.state === "succeeded") {
              if (!activePair || r.nominated) {
                activePair = r;
              }
            }
          }
        });

        if (activePair) {
          const pair = activePair as Record<string, unknown>;
          if (typeof pair.currentRoundTripTime === "number") {
            rttMs = Math.round(pair.currentRoundTripTime * 1000);
          }
          const local = candidates.get(String(pair.localCandidateId || ""));
          const remote = candidates.get(String(pair.remoteCandidateId || ""));
          localCandidateType = typeof local?.candidateType === "string" ? local.candidateType : null;
          remoteCandidateType = typeof remote?.candidateType === "string" ? remote.candidateType : null;

          if (localCandidateType === "relay" || remoteCandidateType === "relay") {
            pathType = "relay";
          } else if (
            localCandidateType === "host" &&
            remoteCandidateType === "host"
          ) {
            pathType = "lan";
          } else if (localCandidateType || remoteCandidateType) {
            pathType = "p2p";
          } else {
            pathType = "unknown";
          }
        }
      } catch {
        // getStats unsupported or closed
      }

      const activeChannels = this.dataChannels.filter(
        (c) => c && c.readyState === "open"
      ).length;

      this.callbacks.onStatsChange({
        pathType,
        rttMs,
        localCandidateType,
        remoteCandidateType,
        activeChannels,
        negotiatedChunkSize: this.negotiatedChunkSize,
        sasCode: cachedSas,
      });
    };

    void tick();
    this.statsTimer = setInterval(() => void tick(), 1800);
  }

  private sendControl(msg: ControlMessage): void {
    if (this.controlChannel && this.controlChannel.readyState === "open") {
      this.controlChannel.send(JSON.stringify(msg));
    }
  }

  public sendTextSnippet(text: string): void {
    const trimmed = text.trim();
    if (!trimmed) return;
    const msg: TextSnippetMessage = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      sender: "self",
      text: trimmed,
      timestamp: Date.now(),
    };
    this.sendControl({
      type: "text-snippet",
      id: msg.id,
      text: msg.text,
      timestamp: msg.timestamp,
    });
    this.callbacks.onTextMessage(msg);
  }

  public queueFilesToSend(stagedFiles: StagedFile[]): void {
    if (stagedFiles.length === 0) return;

    const batchId = `batch-${Date.now()}`;
    const manifests: FileManifestItem[] = [];

    for (const item of stagedFiles) {
      const id = this.nextFileId++;
      const manifest: FileManifestItem = {
        id,
        name: item.file.name,
        relativePath: item.relativePath,
        size: item.file.size,
        type: item.file.type || "application/octet-stream",
        lastModified: item.file.lastModified || Date.now(),
        batchId,
      };
      manifests.push(manifest);
      const isLive =
        this.peerConnectedOnce && this.controlChannel?.readyState === "open";
      this.outgoingQueue.push({
        manifest,
        file: item.file,
        manifestSent: isLive,
      });
      this.transfers.set(id, {
        id,
        batchId,
        name: manifest.name,
        relativePath: manifest.relativePath,
        size: manifest.size,
        type: manifest.type,
        direction: "outgoing",
        status: "queued",
        bytesTransferred: 0,
        speedBps: 0,
        etaSeconds: null,
        startedAt: null,
        completedAt: null,
      });
    }

    this.emitTransfers();

    if (this.peerConnectedOnce && this.controlChannel?.readyState === "open") {
      this.sendControl({ type: "manifest", batchId, files: manifests });
      if (!this.isSendingLoopActive) {
        void this.processOutgoingQueue();
      }
    }
  }

  public setPaused(paused: boolean): void {
    this.isPaused = paused;
    this.sendControl({ type: "pause", paused });
    for (const item of this.transfers.values()) {
      if (item.status === "transferring" && paused) {
        item.status = "paused";
      } else if (item.status === "paused" && !paused) {
        item.status = "transferring";
      }
    }
    if (!paused) {
      const resolvers = this.pauseResolvers.splice(0);
      resolvers.forEach((r) => r());
    }
    this.emitTransfers();
  }

  public cancelFile(fileId: number): void {
    this.cancelledFileIds.add(fileId);
    this.sendControl({ type: "cancel-file", fileId });
    const item = this.transfers.get(fileId);
    if (item && item.status !== "completed") {
      item.status = "cancelled";
      item.speedBps = 0;
      item.etaSeconds = null;
      this.emitTransfers();
    }
    const tracker = this.incomingTrackers.get(fileId);
    if (tracker) {
      tracker.cancelled = true;
      void tracker.sink.abort();
      this.incomingTrackers.delete(fileId);
    }
  }

  private async waitIfPaused(): Promise<void> {
    if (!this.isPaused) return;
    await new Promise<void>((resolve) => {
      this.pauseResolvers.push(resolve);
    });
  }

  private pickBestDataChannel(): RTCDataChannel | null {
    const open = this.dataChannels.filter((c) => c && c.readyState === "open");
    if (open.length === 0) return null;
    let best = open[0];
    for (let i = 1; i < open.length; i++) {
      if (open[i].bufferedAmount < best.bufferedAmount) {
        best = open[i];
      }
    }
    return best;
  }

  private async waitForChannelBuffer(ch: RTCDataChannel): Promise<void> {
    if (ch.bufferedAmount < BUFFER_HIGH_WATER) return;
    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        ch.removeEventListener("bufferedamountlow", done);
        ch.removeEventListener("close", done);
        resolve();
      };
      ch.addEventListener("bufferedamountlow", done, { once: true });
      ch.addEventListener("close", done, { once: true });
      // Safety fallback check in case bufferedAmount already drained
      if (ch.bufferedAmount < BUFFER_LOW_THRESHOLD) {
        done();
      }
    });
  }

  private async processOutgoingQueue(): Promise<void> {
    if (this.isSendingLoopActive) return;
    this.isSendingLoopActive = true;

    try {
      const unsentEntries = this.outgoingQueue.filter((e) => !e.manifestSent);
      if (unsentEntries.length > 0 && this.controlChannel?.readyState === "open") {
        const byBatch = new Map<string, FileManifestItem[]>();
        for (const e of unsentEntries) {
          e.manifestSent = true;
          const list = byBatch.get(e.manifest.batchId) || [];
          list.push(e.manifest);
          byBatch.set(e.manifest.batchId, list);
        }
        for (const [batchId, files] of byBatch.entries()) {
          this.sendControl({ type: "manifest", batchId, files });
        }
      }

      while (this.outgoingQueue.length > 0 && !this.disposed) {
        const entry = this.outgoingQueue.shift()!;
        if (this.cancelledFileIds.has(entry.manifest.id)) continue;
        await this.sendSingleFile(entry);
      }
    } finally {
      this.isSendingLoopActive = false;
    }
  }

  private async sendSingleFile(entry: OutgoingQueueEntry): Promise<void> {
    const { manifest, file } = entry;
    const state = this.transfers.get(manifest.id);
    if (!state) return;

    state.status = this.isPaused ? "paused" : "transferring";
    state.startedAt = Date.now();
    this.emitTransfers();

    this.sendControl({ type: "file-start", fileId: manifest.id });

    const crc = new StreamingCRC32();
    const chunkSize = this.negotiatedChunkSize;
    let offset = 0;
    let chunkIndex = 0;
    let lastEmitTime = performance.now();
    let lastBytes = 0;
    let ewmaSpeed = 0;

    try {
      // Handle 0-byte files cleanly
      if (file.size === 0) {
        this.sendControl({
          type: "file-end",
          fileId: manifest.id,
          crc32: crc.digestHex(),
        });
        state.status = "verifying";
        state.bytesTransferred = 0;
        this.emitTransfers();
        return;
      }

      // Read in 4 MB slabs from disk to minimize File.slice() syscall overhead
      const SLAB_SIZE = Math.max(chunkSize * 16, 2 * 1024 * 1024);

      while (offset < file.size && !this.disposed) {
        if (this.cancelledFileIds.has(manifest.id)) {
          return;
        }
        await this.waitIfPaused();

        const slabEnd = Math.min(file.size, offset + SLAB_SIZE);
        const slabBuffer = await file.slice(offset, slabEnd).arrayBuffer();
        const slabBytes = new Uint8Array(slabBuffer);

        let slabPos = 0;
        while (slabPos < slabBytes.length && !this.disposed) {
          if (this.cancelledFileIds.has(manifest.id)) {
            return;
          }
          await this.waitIfPaused();

          const len = Math.min(chunkSize, slabBytes.length - slabPos);
          const payload = slabBytes.subarray(slabPos, slabPos + len);
          crc.update(payload);

          const ch = this.pickBestDataChannel();
          if (!ch) {
            throw new Error("Data channel closed during transfer");
          }
          if (ch.bufferedAmount >= BUFFER_HIGH_WATER) {
            await this.waitForChannelBuffer(ch);
          }
          if (ch.readyState !== "open") {
            throw new Error("Connection closed during transfer");
          }

          // Zero-copy binary frame: [4B fileId][4B chunkIndex][8B byteOffset][payload]
          const frame = new ArrayBuffer(HEADER_BYTES + len);
          const header = new DataView(frame);
          header.setUint32(0, manifest.id, false);
          header.setUint32(4, chunkIndex, false);
          header.setBigUint64(8, BigInt(offset), false);
          new Uint8Array(frame, HEADER_BYTES).set(payload);

          ch.send(frame);

          offset += len;
          slabPos += len;
          chunkIndex += 1;
          state.bytesTransferred = offset;

          const now = performance.now();
          const dt = (now - lastEmitTime) / 1000;
          if (dt >= 0.14 || offset >= file.size) {
            const instantSpeed = dt > 0 ? (offset - lastBytes) / dt : 0;
            ewmaSpeed =
              ewmaSpeed === 0 ? instantSpeed : ewmaSpeed * 0.65 + instantSpeed * 0.35;
            state.speedBps = ewmaSpeed;
            const remaining = Math.max(0, file.size - offset);
            state.etaSeconds = ewmaSpeed > 0 ? remaining / ewmaSpeed : null;
            lastEmitTime = now;
            lastBytes = offset;
            this.emitTransfers();
          }
        }
      }

      if (this.cancelledFileIds.has(manifest.id)) return;

      const checksum = crc.digestHex();
      state.checksum = checksum;
      state.status = "verifying";
      this.emitTransfers();

      this.sendControl({
        type: "file-end",
        fileId: manifest.id,
        crc32: checksum,
      });
    } catch (err) {
      state.status = "failed";
      state.error = err instanceof Error ? err.message : "Transfer interrupted";
      state.speedBps = 0;
      state.etaSeconds = null;
      this.emitTransfers();
    }
  }

  private handleControlMessage(msg: ControlMessage): void {
    switch (msg.type) {
      case "manifest": {
        for (const f of msg.files) {
          if (this.transfers.has(f.id)) continue;
          this.transfers.set(f.id, {
            id: f.id,
            batchId: f.batchId,
            name: f.name,
            relativePath: f.relativePath,
            size: f.size,
            type: f.type,
            direction: "incoming",
            status: "queued",
            bytesTransferred: 0,
            speedBps: 0,
            etaSeconds: null,
            startedAt: null,
            completedAt: null,
          });
        }
        this.emitTransfers();
        break;
      }

      case "file-start": {
        const state = this.transfers.get(msg.fileId);
        if (!state) return;
        state.status = "transferring";
        state.startedAt = Date.now();
        this.emitTransfers();
        void this.ensureIncomingTracker(msg.fileId);
        break;
      }

      case "file-end": {
        void this.finalizeIncomingFile(msg.fileId, msg.crc32);
        break;
      }

      case "file-ack": {
        const state = this.transfers.get(msg.fileId);
        if (!state) return;
        state.status = "completed";
        state.verified = msg.verified;
        state.savedToDiskDirectly = msg.savedDirect;
        state.bytesTransferred = state.size;
        state.completedAt = Date.now();
        state.etaSeconds = 0;
        this.emitTransfers();
        break;
      }

      case "pause": {
        this.isPaused = msg.paused;
        for (const item of this.transfers.values()) {
          if (item.status === "transferring" && msg.paused) {
            item.status = "paused";
          } else if (item.status === "paused" && !msg.paused) {
            item.status = "transferring";
          }
        }
        if (!msg.paused) {
          const resolvers = this.pauseResolvers.splice(0);
          resolvers.forEach((r) => r());
        }
        this.emitTransfers();
        break;
      }

      case "cancel-file": {
        this.cancelledFileIds.add(msg.fileId);
        const state = this.transfers.get(msg.fileId);
        if (state && state.status !== "completed") {
          state.status = "cancelled";
          state.speedBps = 0;
          state.etaSeconds = null;
          this.emitTransfers();
        }
        const tracker = this.incomingTrackers.get(msg.fileId);
        if (tracker) {
          tracker.cancelled = true;
          void tracker.sink.abort();
          this.incomingTrackers.delete(msg.fileId);
        }
        break;
      }

      case "text-snippet": {
        this.callbacks.onTextMessage({
          id: msg.id,
          sender: "peer",
          text: msg.text,
          timestamp: msg.timestamp,
        });
        this.callbacks.onToast("New text snippet received", "info");
        break;
      }

      case "bye": {
        this.callbacks.onPhaseChange("disconnected", "Peer ended the session");
        this.callbacks.onToast("Peer disconnected from session", "info");
        break;
      }

      case "ping": {
        this.sendControl({ type: "pong", t: msg.t });
        break;
      }
    }
  }

  private async ensureIncomingTracker(
    fileId: number
  ): Promise<IncomingFileTracker | null> {
    const existing = this.incomingTrackers.get(fileId);
    if (existing) return existing;

    const state = this.transfers.get(fileId);
    if (!state) return null;

    const manifest: FileManifestItem = {
      id: state.id,
      name: state.name,
      relativePath: state.relativePath,
      size: state.size,
      type: state.type,
      lastModified: Date.now(),
      batchId: state.batchId,
    };

    const sink = await createFileSink({
      fileId: manifest.id,
      name: manifest.name,
      relativePath: manifest.relativePath,
      type: manifest.type,
      size: manifest.size,
      directDirHandle: this.directDirHandle,
    });

    const tracker: IncomingFileTracker = {
      manifest,
      sink,
      crc: new StreamingCRC32(),
      nextChunkIndex: 0,
      reorderBuffer: new Map(),
      bytesReceived: 0,
      writeChain: Promise.resolve(),
      expectedCrc: null,
      ended: false,
      cancelled: false,
      lastTickTime: performance.now(),
      lastTickBytes: 0,
      ewmaSpeed: 0,
    };

    this.incomingTrackers.set(fileId, tracker);
    return tracker;
  }

  private handleBinaryFrame(buffer: ArrayBuffer): void {
    if (buffer.byteLength < HEADER_BYTES) return;
    const view = new DataView(buffer);
    const fileId = view.getUint32(0, false);
    const chunkIndex = view.getUint32(4, false);
    const payload = new Uint8Array(buffer, HEADER_BYTES);

    if (this.cancelledFileIds.has(fileId)) return;

    void this.ingestChunk(fileId, chunkIndex, payload);
  }

  private async ingestChunk(
    fileId: number,
    chunkIndex: number,
    payload: Uint8Array
  ): Promise<void> {
    const tracker = await this.ensureIncomingTracker(fileId);
    if (!tracker || tracker.cancelled) return;

    // Buffer out-of-order chunks arriving across parallel channels
    const copy = new Uint8Array(payload.byteLength);
    copy.set(payload);
    tracker.reorderBuffer.set(chunkIndex, copy);

    tracker.writeChain = tracker.writeChain.then(async () => {
      if (tracker.cancelled) return;

      while (tracker.reorderBuffer.has(tracker.nextChunkIndex)) {
        const chunk = tracker.reorderBuffer.get(tracker.nextChunkIndex)!;
        tracker.reorderBuffer.delete(tracker.nextChunkIndex);
        tracker.nextChunkIndex += 1;

        tracker.crc.update(chunk);
        await tracker.sink.write(chunk);
        tracker.bytesReceived += chunk.byteLength;
      }

      const state = this.transfers.get(fileId);
      if (state) {
        if (state.status === "queued") {
          state.status = "transferring";
          state.startedAt = Date.now();
        }
        state.bytesTransferred = tracker.bytesReceived;

        const now = performance.now();
        const dt = (now - tracker.lastTickTime) / 1000;
        if (dt >= 0.14 || tracker.bytesReceived >= state.size) {
          const instant = dt > 0 ? (tracker.bytesReceived - tracker.lastTickBytes) / dt : 0;
          tracker.ewmaSpeed =
            tracker.ewmaSpeed === 0
              ? instant
              : tracker.ewmaSpeed * 0.65 + instant * 0.35;
          state.speedBps = tracker.ewmaSpeed;
          const rem = Math.max(0, state.size - tracker.bytesReceived);
          state.etaSeconds = tracker.ewmaSpeed > 0 ? rem / tracker.ewmaSpeed : null;
          tracker.lastTickTime = now;
          tracker.lastTickBytes = tracker.bytesReceived;
          this.emitTransfers();
        }
      }

      if (
        tracker.ended &&
        tracker.bytesReceived >= tracker.manifest.size &&
        tracker.reorderBuffer.size === 0
      ) {
        await this.completeIncomingTracker(fileId, tracker);
      }
    });
  }

  private async finalizeIncomingFile(
    fileId: number,
    expectedCrc: string
  ): Promise<void> {
    const tracker = await this.ensureIncomingTracker(fileId);
    if (!tracker || tracker.cancelled) return;

    tracker.expectedCrc = expectedCrc;
    tracker.ended = true;

    tracker.writeChain = tracker.writeChain.then(async () => {
      if (tracker.cancelled) return;
      if (
        tracker.bytesReceived >= tracker.manifest.size &&
        tracker.reorderBuffer.size === 0
      ) {
        await this.completeIncomingTracker(fileId, tracker);
      }
    });
  }

  private async completeIncomingTracker(
    fileId: number,
    tracker: IncomingFileTracker
  ): Promise<void> {
    if (!this.incomingTrackers.has(fileId)) return;
    this.incomingTrackers.delete(fileId);

    const actualCrc = tracker.crc.digestHex();
    const verified =
      !tracker.expectedCrc || actualCrc === tracker.expectedCrc;

    const stored = await tracker.sink.close();
    this.receivedStorage.set(fileId, stored);

    const state = this.transfers.get(fileId);
    if (state) {
      state.status = "completed";
      state.bytesTransferred = state.size;
      state.completedAt = Date.now();
      state.etaSeconds = 0;
      state.verified = verified;
      state.checksum = actualCrc;
      state.savedToDiskDirectly = stored.kind === "direct-disk";
      state.hasBlobOrOpfs = Boolean(stored.getBlob);
      this.emitTransfers();
    }

    this.sendControl({
      type: "file-ack",
      fileId,
      verified,
      savedDirect: stored.kind === "direct-disk",
    });
  }

  private emitTransfers(): void {
    const list = Array.from(this.transfers.values()).sort((a, b) => b.id - a.id);
    this.callbacks.onTransfersChange(list);
  }

  public disconnect(notifyPeer = true): void {
    if (notifyPeer && this.controlChannel?.readyState === "open") {
      try {
        this.sendControl({ type: "bye" });
      } catch {
        // Ignore
      }
    }
    if (this.code && this.token && !this.signalingCleaned) {
      fetch(
        `/api/signal?code=${encodeURIComponent(this.code)}&token=${encodeURIComponent(this.token)}`,
        { method: "DELETE" }
      ).catch(() => {});
      this.signalingCleaned = true;
    }
    this.resetInternal(false);
    this.callbacks.onPhaseChange("idle");
  }

  public dispose(): void {
    this.disposed = true;
    this.disconnect(true);
    for (const stored of this.receivedStorage.values()) {
      void stored.cleanup?.();
    }
    this.receivedStorage.clear();
  }

  private resetInternal(clearTransfers: boolean): void {
    this.stopSignalingPoll();
    if (this.statsTimer) {
      clearInterval(this.statsTimer);
      this.statsTimer = null;
    }
    if (this.iceFlushTimer) {
      clearTimeout(this.iceFlushTimer);
      this.iceFlushTimer = null;
    }
    if (this.controlChannel) {
      this.controlChannel.close();
      this.controlChannel = null;
    }
    for (const ch of this.dataChannels) {
      if (ch) ch.close();
    }
    this.dataChannels = [];
    if (this.pc) {
      this.pc.close();
      this.pc = null;
    }
    this.role = null;
    this.code = null;
    this.token = null;
    this.pendingLocalIce = [];
    this.seenRemoteIce = 0;
    this.remoteDescSet = false;
    this.queuedRemoteIce = [];
    this.answerPosted = false;
    this.answerApplied = false;
    this.approvalRequested = false;
    this.signalingCleaned = false;
    this.peerConnectedOnce = false;
    this.isSendingLoopActive = false;
    this.isPaused = false;
    this.outgoingQueue = [];
    if (clearTransfers) {
      this.transfers.clear();
      this.emitTransfers();
    }
  }
}
