export type StorageMode = "upstash-redis" | "serverless-wss" | "memory";

export type RoomStatus =
  | "waiting"
  | "pending_approval"
  | "approved"
  | "connected"
  | "rejected"
  | "closed";

export interface PeerDeviceInfo {
  name: string;
  os: string;
  browser: string;
  isMobile: boolean;
}

export interface SerializedIceCandidate {
  candidate: string;
  sdpMid?: string | null;
  sdpMLineIndex?: number | null;
  usernameFragment?: string | null;
}

export interface SerializedSessionDescription {
  type: "offer" | "answer";
  sdp: string;
}

export interface SignalRoom {
  code: string;
  hostToken: string;
  peerToken: string | null;
  hostDevice: PeerDeviceInfo;
  peerDevice: PeerDeviceInfo | null;
  autoAccept: boolean;
  status: RoomStatus;
  offer: SerializedSessionDescription | null;
  answer: SerializedSessionDescription | null;
  hostIce: SerializedIceCandidate[];
  peerIce: SerializedIceCandidate[];
  createdAt: number;
  expiresAt: number;
  rejectedPeerTokens: string[];
}

export interface FileManifestItem {
  id: number;
  name: string;
  relativePath: string;
  size: number;
  type: string;
  lastModified: number;
  batchId: string;
  checksum?: string;
}

export type TransferDirection = "outgoing" | "incoming";

export type FileTransferStatus =
  | "queued"
  | "transferring"
  | "paused"
  | "verifying"
  | "completed"
  | "failed"
  | "cancelled";

export interface TransferItemState {
  id: number;
  batchId: string;
  name: string;
  relativePath: string;
  size: number;
  type: string;
  direction: TransferDirection;
  status: FileTransferStatus;
  bytesTransferred: number;
  speedBps: number;
  etaSeconds: number | null;
  startedAt: number | null;
  completedAt: number | null;
  verified?: boolean;
  checksum?: string;
  savedToDiskDirectly?: boolean;
  hasBlobOrOpfs?: boolean;
  error?: string;
}

export interface TextSnippetMessage {
  id: string;
  sender: "self" | "peer";
  text: string;
  timestamp: number;
}

export type ConnectionPathType =
  | "lan"
  | "p2p"
  | "relay"
  | "connecting"
  | "unknown";

export interface ConnectionStats {
  pathType: ConnectionPathType;
  rttMs: number | null;
  localCandidateType: string | null;
  remoteCandidateType: string | null;
  activeChannels: number;
  negotiatedChunkSize: number;
  sasCode: string | null;
}

export type ControlMessage =
  | { type: "manifest"; batchId: string; files: FileManifestItem[] }
  | { type: "file-start"; fileId: number }
  | { type: "file-end"; fileId: number; crc32: string }
  | { type: "file-ack"; fileId: number; verified: boolean; savedDirect: boolean }
  | { type: "pause"; paused: boolean }
  | { type: "cancel-file"; fileId: number }
  | { type: "text-snippet"; id: string; text: string; timestamp: number }
  | { type: "ping"; t: number }
  | { type: "pong"; t: number }
  | { type: "bye" };
