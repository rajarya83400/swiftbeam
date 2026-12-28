"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import QRCode from "qrcode";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Copy,
  FilePlus2,
  FolderInput,
  FolderOpen,
  HardDriveDownload,
  Laptop,
  Link2,
  Lock,
  Monitor,
  Moon,
  Radio,
  Send,
  ShieldCheck,
  Smartphone,
  Sun,
  Trash2,
  Unplug,
  Upload,
  Wifi,
  X,
  Zap,
} from "lucide-react";
import { KeyInput } from "@/components/KeyInput";
import { TransferList } from "@/components/TransferList";
import { detectDeviceInfo, formatBytes } from "@/lib/device";
import {
  downloadBundleAsZip,
  extractDroppedFiles,
  extractInputFiles,
  isDirectDiskSaveSupported,
  triggerBrowserDownload,
  type DirectoryPickerWindow,
  type StagedFile,
} from "@/lib/file-utils";
import { SwiftBeamEngine, type EnginePhase } from "@/lib/p2p-engine";
import type {
  ConnectionStats,
  PeerDeviceInfo,
  StorageMode,
  TextSnippetMessage,
  TransferItemState,
} from "@/lib/types";

interface ToastItem {
  id: string;
  message: string;
  tone: "info" | "success" | "warning" | "error";
}

type ThemeMode = "system" | "light" | "dark";

export function SwiftBeamApp() {
  const [mode, setMode] = useState<"send" | "receive">("send");
  const [phase, setPhase] = useState<EnginePhase>("idle");
  const [phaseDetail, setPhaseDetail] = useState<string>("");
  const [theme, setTheme] = useState<ThemeMode>("system");

  const [myDevice, setMyDevice] = useState<PeerDeviceInfo>({
    name: "This Device",
    os: "Device",
    browser: "Browser",
    isMobile: false,
  });
  const [customDeviceName, setCustomDeviceName] = useState<string>("");

  // Host state
  const [stagedFiles, setStagedFiles] = useState<StagedFile[]>([]);
  const [requireApproval, setRequireApproval] = useState<boolean>(true);
  const [roomCode, setRoomCode] = useState<string>("");
  const [roomExpiresAt, setRoomExpiresAt] = useState<number>(0);
  const [remainingSecs, setRemainingSecs] = useState<number>(0);
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [pendingPeer, setPendingPeer] = useState<PeerDeviceInfo | null>(null);

  // Receiver state
  const [joinCode, setJoinCode] = useState<string>("");
  const [connectedPeer, setConnectedPeer] = useState<PeerDeviceInfo | null>(null);

  // Connected session state
  const [transfers, setTransfers] = useState<TransferItemState[]>([]);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [isZipping, setIsZipping] = useState<boolean>(false);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [stats, setStats] = useState<ConnectionStats>({
    pathType: "connecting",
    rttMs: null,
    localCandidateType: null,
    remoteCandidateType: null,
    activeChannels: 0,
    negotiatedChunkSize: 65536,
    sasCode: null,
  });
  const [directFolderName, setDirectFolderName] = useState<string | null>(null);
  const [directSaveAvailable, setDirectSaveAvailable] = useState<boolean>(false);

  // Text snippets
  const [snippets, setSnippets] = useState<TextSnippetMessage[]>([]);
  const [snippetDraft, setSnippetDraft] = useState<string>("");

  // Infra info & feedback
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [copiedKey, setCopiedKey] = useState<boolean>(false);
  const [copiedLink, setCopiedLink] = useState<boolean>(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [liveAnnouncement, setLiveAnnouncement] = useState<string>("");
  const [infraInfo, setInfraInfo] = useState<{
    storageMode: StorageMode;
    turnConfigured: boolean;
    isVercel: boolean;
  } | null>(null);
  const [dismissedInfraNote, setDismissedInfraNote] = useState<boolean>(false);

  const engineRef = useRef<SwiftBeamEngine | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const approvalDialogRef = useRef<HTMLDialogElement | null>(null);

  const announce = useCallback((message: string) => {
    setLiveAnnouncement(message);
    if (
      typeof document !== "undefined" &&
      "ariaNotify" in document &&
      typeof (document as Document & { ariaNotify?: (msg: string) => void }).ariaNotify === "function"
    ) {
      try {
        (document as Document & { ariaNotify: (msg: string) => void }).ariaNotify(message);
      } catch {
        // Fallback live region already updated
      }
    }
  }, []);

  const pushToast = useCallback(
    (message: string, tone: ToastItem["tone"] = "info") => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
      announce(message);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4500);
    },
    [announce]
  );

  // Initialize device info, direct disk capability, URL ?key= prefill, and engine
  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      const info = detectDeviceInfo();
      setMyDevice(info);
      setCustomDeviceName(info.name);
      setDirectSaveAvailable(isDirectDiskSaveSupported());

      if (typeof window !== "undefined") {
        const params = new URLSearchParams(window.location.search);
        const keyParam = params.get("key")?.replace(/\D/g, "").slice(0, 4);
        if (keyParam && keyParam.length === 4) {
          setMode("receive");
          setJoinCode(keyParam);
        }
      }
    });

    const engine = new SwiftBeamEngine({
      onPhaseChange: (nextPhase, detail) => {
        setPhase(nextPhase);
        setPhaseDetail(detail || "");
        if (nextPhase === "connected") {
          setErrorMsg("");
          pushToast("Direct encrypted P2P tunnel connected!", "success");
        }
      },
      onRoomCreated: ({ code, expiresAt }) => {
        setRoomCode(code);
        setRoomExpiresAt(expiresAt);
      },
      onPeerJoinRequest: (peer) => {
        setPendingPeer(peer);
      },
      onPeerInfo: (peer) => {
        setConnectedPeer(peer);
      },
      onTransfersChange: (items) => {
        setTransfers(items);
      },
      onStatsChange: (nextStats) => {
        setStats(nextStats);
      },
      onTextMessage: (msg) => {
        setSnippets((prev) => [msg, ...prev]);
      },
      onError: (msg) => {
        setErrorMsg(msg);
        pushToast(msg, "error");
      },
      onToast: (msg, tone) => {
        pushToast(msg, tone || "info");
      },
    });

    engineRef.current = engine;
    engine
      .fetchIceConfig()
      .then((cfg) => {
        if (!active) return;
        setInfraInfo({
          storageMode: cfg.storageMode,
          turnConfigured: cfg.turnConfigured,
          isVercel: cfg.isVercel,
        });
      })
      .catch(() => {});

    return () => {
      active = false;
      engine.dispose();
    };
  }, [pushToast]);

  // Theme application
  useEffect(() => {
    const root = document.documentElement;
    if (theme === "system") {
      root.removeAttribute("data-theme");
    } else {
      root.setAttribute("data-theme", theme);
    }
  }, [theme]);

  // Native <dialog> open/close control for sender approval
  useEffect(() => {
    const dialog = approvalDialogRef.current;
    if (!dialog) return;

    if (phase === "approval_needed" && pendingPeer) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [phase, pendingPeer]);

  // Countdown timer for 4-digit security key
  useEffect(() => {
    if (!roomExpiresAt || (phase !== "waiting_for_peer" && phase !== "approval_needed")) {
      return;
    }
    const update = () => {
      const diff = Math.max(0, Math.ceil((roomExpiresAt - Date.now()) / 1000));
      setRemainingSecs(diff);
    };
    const initialTimer = setTimeout(update, 0);
    const timer = setInterval(update, 1000);
    return () => {
      clearTimeout(initialTimer);
      clearInterval(timer);
    };
  }, [roomExpiresAt, phase]);

  // Generate QR code when 4-digit key is ready
  useEffect(() => {
    if (!roomCode || typeof window === "undefined") {
      return;
    }
    let cancelled = false;
    const shareUrl = `${window.location.origin}/?key=${roomCode}`;
    QRCode.toDataURL(shareUrl, {
      width: 272,
      margin: 1,
      color: { dark: "#13161c", light: "#ffffff" },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl("");
      });
    return () => {
      cancelled = true;
    };
  }, [roomCode]);

  const effectiveDevice: PeerDeviceInfo = useMemo(
    () => ({
      ...myDevice,
      name: customDeviceName.trim() || myDevice.name,
    }),
    [myDevice, customDeviceName]
  );

  const totalStagedBytes = useMemo(
    () => stagedFiles.reduce((acc, f) => acc + f.file.size, 0),
    [stagedFiles]
  );

  const addFilesToQueueOrStage = useCallback(
    (incoming: StagedFile[]) => {
      if (incoming.length === 0) return;
      if (phase === "connected" || phase === "waiting_for_peer" || phase === "negotiating") {
        engineRef.current?.queueFilesToSend(incoming);
        pushToast(
          `Queued ${incoming.length} ${incoming.length === 1 ? "file" : "files"} for instant P2P transfer`,
          "info"
        );
      } else {
        setStagedFiles((prev) => [...prev, ...incoming]);
      }
    },
    [phase, pushToast]
  );

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const extracted = await extractDroppedFiles(e.dataTransfer);
    addFilesToQueueOrStage(extracted);
  };

  const handleGenerateKey = async () => {
    setErrorMsg("");
    const engine = engineRef.current;
    if (!engine) return;
    const ok = await engine.startHostSession(effectiveDevice, {
      autoAccept: !requireApproval,
    });
    if (ok && stagedFiles.length > 0) {
      engine.queueFilesToSend(stagedFiles);
      setStagedFiles([]);
    }
  };

  const handleJoinWithKey = async () => {
    const clean = joinCode.replace(/\D/g, "");
    if (clean.length !== 4) {
      setErrorMsg("Enter all 4 digits of the security key.");
      return;
    }
    setErrorMsg("");
    await engineRef.current?.joinSession(clean, effectiveDevice);
  };

  const handleDialogClose = () => {
    const dialog = approvalDialogRef.current;
    if (!dialog) return;
    const choice = dialog.returnValue;
    dialog.returnValue = "";
    setPendingPeer(null);

    if (choice === "approve") {
      void engineRef.current?.approvePeer();
    } else if (phase === "approval_needed") {
      void engineRef.current?.rejectPeer();
    }
  };

  const handleChooseDirectFolder = async () => {
    const win = window as DirectoryPickerWindow;
    if (!win.showDirectoryPicker) return;
    try {
      const handle = await win.showDirectoryPicker({ mode: "readwrite" });
      engineRef.current?.setDirectDirectoryHandle(handle);
      setDirectFolderName(handle.name);
      pushToast(
        `Direct disk streaming enabled → "${handle.name}"`,
        "success"
      );
    } catch {
      // User cancelled picker
    }
  };

  const handleDownloadFile = async (fileId: number) => {
    const stored = engineRef.current?.getReceivedFile(fileId);
    if (!stored?.getBlob) return;
    const blob = await stored.getBlob();
    triggerBrowserDownload(blob, stored.name);
  };

  const handleDownloadAllZip = async () => {
    const engine = engineRef.current;
    if (!engine) return;
    const downloadable = engine
      .getAllReceivedFiles()
      .filter((f) => f.kind !== "direct-disk" && Boolean(f.getBlob));
    if (downloadable.length === 0) return;

    setIsZipping(true);
    try {
      await downloadBundleAsZip(
        downloadable,
        `swiftbeam-${roomCode || joinCode || "bundle"}.zip`
      );
      pushToast(`Downloaded ${downloadable.length} files as ZIP`, "success");
    } catch {
      pushToast("Failed to create ZIP archive", "error");
    } finally {
      setIsZipping(false);
    }
  };

  const handleCopyKey = async () => {
    if (!roomCode) return;
    await navigator.clipboard.writeText(roomCode).catch(() => {});
    setCopiedKey(true);
    pushToast("4-digit key copied", "success");
    setTimeout(() => setCopiedKey(false), 1800);
  };

  const handleCopyInviteLink = async () => {
    if (!roomCode || typeof window === "undefined") return;
    const link = `${window.location.origin}/?key=${roomCode}`;
    await navigator.clipboard.writeText(link).catch(() => {});
    setCopiedLink(true);
    pushToast("Direct pairing link copied", "success");
    setTimeout(() => setCopiedLink(false), 1800);
  };

  const handleSendSnippet = (e: React.FormEvent) => {
    e.preventDefault();
    if (!snippetDraft.trim()) return;
    engineRef.current?.sendTextSnippet(snippetDraft);
    setSnippetDraft("");
  };

  const handleResetSession = () => {
    engineRef.current?.disconnect(true);
    setRoomCode("");
    setRoomExpiresAt(0);
    setConnectedPeer(null);
    setPendingPeer(null);
    setErrorMsg("");
    setIsPaused(false);
    setTransfers([]);
    setSnippets([]);
  };

  const cycleTheme = () => {
    setTheme((prev) =>
      prev === "system" ? "dark" : prev === "dark" ? "light" : "system"
    );
  };

  const pathBadgeLabel = useMemo(() => {
    switch (stats.pathType) {
      case "lan":
        return "Direct LAN (Ultra Fast)";
      case "p2p":
        return "Direct P2P (WAN)";
      case "relay":
        return "TURN Relay";
      default:
        return "Direct P2P";
    }
  }, [stats.pathType]);

  const formatCountdown = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m}:${String(s).padStart(2, "0")}`;
  };

  const isSessionActive = phase !== "idle" && phase !== "error";

  return (
    <div className="sb-page">
      {/* Hidden native inputs for multi-file and nested folder selection */}
      <input
        ref={fileInputRef}
        id="hidden-file-input"
        type="file"
        multiple
        className="sr-only"
        onChange={(e) => {
          addFilesToQueueOrStage(extractInputFiles(e.target.files));
          e.target.value = "";
        }}
      />
      <input
        ref={folderInputRef}
        id="hidden-folder-input"
        type="file"
        multiple
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        {...({ webkitdirectory: "", directory: "" } as any)}
        className="sr-only"
        onChange={(e) => {
          addFilesToQueueOrStage(extractInputFiles(e.target.files));
          e.target.value = "";
        }}
      />

      {/* Screen-reader fallback live announcement region */}
      <div className="sr-only" aria-live="polite" role="status">
        {liveAnnouncement}
      </div>

      {/* Header */}
      <header className="sb-header">
        <Link
          href="/"
          className="sb-brand"
          onClick={(e) => {
            if (isSessionActive) {
              e.preventDefault();
            }
          }}
        >
          <span className="sb-logo" aria-hidden="true">
            <Zap size={18} strokeWidth={2.4} />
          </span>
          <span className="sb-brand-name">SwiftBeam</span>
        </Link>

        <div className="sb-header-actions">
          <div className="sb-device-chip" title="Your visible device identity">
            {myDevice.isMobile ? <Smartphone size={14} /> : <Laptop size={14} />}
            <span>{effectiveDevice.name}</span>
          </div>

          <button
            id="btn-theme-toggle"
            type="button"
            className="sb-icon-btn"
            onClick={cycleTheme}
            aria-label={`Color theme: ${theme}. Click to switch.`}
            title={`Theme: ${theme}`}
          >
            {theme === "dark" ? (
              <Moon size={16} />
            ) : theme === "light" ? (
              <Sun size={16} />
            ) : (
              <Monitor size={16} />
            )}
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="sb-main">
        {phase === "idle" || phase === "error" ? (
          <section className="sb-hero">
            <h1>Direct file &amp; folder transfer with a 4-digit key.</h1>
            <p>
              Pair any two devices worldwide in seconds. Files stream directly
              peer-to-peer over 4 parallel encrypted WebRTC lanes — zero cloud
              upload wait, zero file size limits.
            </p>
          </section>
        ) : null}

        {/* Production Redis advisory only if deployed on Vercel without Redis env vars */}
        {infraInfo?.isVercel &&
          infraInfo.storageMode === "memory" &&
          !dismissedInfraNote && (
            <div className="sb-banner sb-banner-warning" role="note">
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <AlertTriangle size={16} style={{ flexShrink: 0 }} />
                <span>
                  Running in serverless memory mode. Connect free{" "}
                  <strong>Upstash Redis</strong> in Vercel Marketplace for
                  100% multi-region 4-digit key reliability.
                </span>
              </div>
              <button
                type="button"
                className="sb-btn sb-btn-ghost sb-btn-sm"
                onClick={() => setDismissedInfraNote(true)}
              >
                Dismiss
              </button>
            </div>
          )}

        {/* Primary Workspace Card */}
        <section className="sb-card" aria-label="File transfer workspace">
          {/* IDLE / ERROR STATE: Send or Receive Tabs */}
          {(phase === "idle" || phase === "error") && (
            <>
              <div className="sb-tabs" role="tablist" aria-label="Transfer mode">
                <button
                  id="tab-send"
                  type="button"
                  role="tab"
                  className="sb-tab"
                  aria-selected={mode === "send"}
                  onClick={() => {
                    setMode("send");
                    setErrorMsg("");
                  }}
                >
                  <Upload size={16} />
                  Send Files / Folder
                </button>
                <button
                  id="tab-receive"
                  type="button"
                  role="tab"
                  className="sb-tab"
                  aria-selected={mode === "receive"}
                  onClick={() => {
                    setMode("receive");
                    setErrorMsg("");
                  }}
                >
                  <HardDriveDownload size={16} />
                  Receive with 4-Digit Key
                </button>
              </div>

              {errorMsg && (
                <div className="sb-banner sb-banner-danger" role="alert">
                  <span>{errorMsg}</span>
                  <button
                    type="button"
                    className="sb-icon-btn"
                    aria-label="Dismiss error"
                    onClick={() => setErrorMsg("")}
                    style={{ width: 28, height: 28 }}
                  >
                    <X size={14} />
                  </button>
                </div>
              )}

              {mode === "send" ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
                  <div
                    id="dropzone-send"
                    className={`sb-dropzone ${isDragging ? "is-dragging" : ""}`}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDragging(true);
                    }}
                    onDragLeave={() => setIsDragging(false)}
                    onDrop={(e) => void handleDrop(e)}
                  >
                    <div className="sb-drop-icon" aria-hidden="true">
                      <FolderInput size={22} />
                    </div>
                    <div>
                      <p className="sb-drop-title">
                        Drop any files or full folders here
                      </p>
                      <p className="sb-drop-sub">
                        Videos, APKs, archives, codebases — nested folder trees
                        preserved automatically
                      </p>
                    </div>
                    <div className="sb-drop-actions">
                      <button
                        id="btn-pick-files"
                        type="button"
                        className="sb-btn sb-btn-secondary"
                        onClick={() => fileInputRef.current?.click()}
                      >
                        <FilePlus2 size={16} />
                        Select Files
                      </button>
                      <button
                        id="btn-pick-folder"
                        type="button"
                        className="sb-btn sb-btn-secondary"
                        onClick={() => folderInputRef.current?.click()}
                      >
                        <FolderOpen size={16} />
                        Select Folder
                      </button>
                    </div>
                  </div>

                  {stagedFiles.length > 0 && (
                    <div className="sb-staged-box">
                      <div className="sb-staged-head">
                        <span className="mono">
                          {stagedFiles.length}{" "}
                          {stagedFiles.length === 1 ? "item" : "items"} ready •{" "}
                          {formatBytes(totalStagedBytes)}
                        </span>
                        <button
                          type="button"
                          className="sb-btn sb-btn-ghost sb-btn-sm"
                          onClick={() => setStagedFiles([])}
                        >
                          <Trash2 size={13} />
                          Clear all
                        </button>
                      </div>

                      <ul className="sb-staged-list">
                        {stagedFiles.slice(0, 60).map((item, idx) => (
                          <li
                            key={`${item.relativePath}-${idx}`}
                            className="sb-staged-item"
                          >
                            <div className="sb-staged-meta">
                              <span
                                className="sb-staged-path"
                                title={item.relativePath}
                              >
                                {item.relativePath}
                              </span>
                              <span className="sb-staged-size mono">
                                {formatBytes(item.file.size)}
                              </span>
                            </div>
                            <button
                              type="button"
                              className="sb-icon-btn"
                              aria-label={`Remove ${item.relativePath}`}
                              onClick={() =>
                                setStagedFiles((prev) =>
                                  prev.filter((_, i) => i !== idx)
                                )
                              }
                              style={{ width: 26, height: 26 }}
                            >
                              <X size={13} />
                            </button>
                          </li>
                        ))}
                        {stagedFiles.length > 60 && (
                          <li
                            className="sb-staged-item"
                            style={{ justifyContent: "center", color: "var(--ink-muted)" }}
                          >
                            + {stagedFiles.length - 60} more files in selected folders
                          </li>
                        )}
                      </ul>
                    </div>
                  )}

                  <div className="sb-send-footer">
                    <label className="sb-toggle-label">
                      <input
                        id="chk-require-approval"
                        type="checkbox"
                        checked={requireApproval}
                        onChange={(e) => setRequireApproval(e.target.checked)}
                      />
                      <span>Require my approval before pairing (recommended)</span>
                    </label>

                    <button
                      id="btn-generate-key"
                      type="button"
                      className="sb-btn sb-btn-primary sb-btn-lg"
                      onClick={() => void handleGenerateKey()}
                    >
                      Generate 4-Digit Security Key
                      <ArrowRight size={17} />
                    </button>
                  </div>
                </div>
              ) : (
                <div className="sb-receive-panel">
                  <div>
                    <h2 style={{ margin: 0, fontSize: "1.15rem", fontWeight: 700 }}>
                      Enter the 4-digit security key
                    </h2>
                    <p
                      style={{
                        margin: "6px 0 0",
                        fontSize: "0.88rem",
                        color: "var(--ink-secondary)",
                      }}
                    >
                      Ask the sender for their 4-digit code to open a direct encrypted link.
                    </p>
                  </div>

                  <KeyInput
                    value={joinCode}
                    onChange={(val) => {
                      setJoinCode(val);
                      if (errorMsg) setErrorMsg("");
                    }}
                    onSubmit={() => void handleJoinWithKey()}
                  />

                  <div className="sb-name-field">
                    <label htmlFor="input-device-name">Your device name:</label>
                    <input
                      id="input-device-name"
                      type="text"
                      className="sb-text-input"
                      maxLength={40}
                      value={customDeviceName}
                      onChange={(e) => setCustomDeviceName(e.target.value)}
                      placeholder="e.g. Raj's Phone"
                    />
                  </div>

                  <button
                    id="btn-connect-key"
                    type="button"
                    className="sb-btn sb-btn-primary sb-btn-lg"
                    disabled={joinCode.length !== 4}
                    onClick={() => void handleJoinWithKey()}
                  >
                    Connect Securely
                    <ArrowRight size={17} />
                  </button>
                </div>
              )}
            </>
          )}

          {/* CREATING / WAITING FOR PEER (HOST VIEW) */}
          {(phase === "creating_room" ||
            phase === "waiting_for_peer" ||
            phase === "approval_needed") && (
            <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
              <div className="sb-session-bar">
                <div className="sb-peer-summary">
                  <Radio size={18} style={{ color: "var(--accent)" }} />
                  <div>
                    <div style={{ fontWeight: 700, fontSize: "0.98rem" }}>
                      {phase === "creating_room"
                        ? "Generating 4-digit security key..."
                        : "Share this 4-digit key with the receiver"}
                    </div>
                    <div style={{ fontSize: "0.82rem", color: "var(--ink-secondary)" }}>
                      Direct transfer starts immediately once the other device connects.
                    </div>
                  </div>
                </div>
                <button
                  id="btn-cancel-waiting"
                  type="button"
                  className="sb-btn sb-btn-secondary sb-btn-sm"
                  onClick={handleResetSession}
                >
                  Cancel
                </button>
              </div>

              {roomCode && (
                <div className="sb-key-stage">
                  <div className="sb-key-left">
                    <div
                      className="sb-key-digits"
                      aria-label={`4-digit security key: ${roomCode.split("").join(" ")}`}
                    >
                      {roomCode.split("").map((digit, i) => (
                        <span key={i} className="sb-key-digit mono">
                          {digit}
                        </span>
                      ))}
                    </div>

                    <div className="sb-key-meta">
                      <span className="sb-badge sb-badge-accent mono">
                        Expires in {formatCountdown(remainingSecs)}
                      </span>
                      <span className="sb-badge sb-badge-neutral">
                        <Lock size={12} />
                        {requireApproval ? "Approval Gate ON" : "Auto-Accept ON"}
                      </span>
                    </div>

                    <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                      <button
                        id="btn-copy-key"
                        type="button"
                        className="sb-btn sb-btn-primary"
                        onClick={() => void handleCopyKey()}
                      >
                        {copiedKey ? <Check size={15} /> : <Copy size={15} />}
                        {copiedKey ? "Copied Key" : "Copy Key"}
                      </button>
                      <button
                        id="btn-copy-link"
                        type="button"
                        className="sb-btn sb-btn-secondary"
                        onClick={() => void handleCopyInviteLink()}
                      >
                        {copiedLink ? <Check size={15} /> : <Link2 size={15} />}
                        {copiedLink ? "Link Copied" : "Copy Pairing Link"}
                      </button>
                      <button
                        type="button"
                        className="sb-btn sb-btn-secondary"
                        onClick={() => fileInputRef.current?.click()}
                      >
                        <FilePlus2 size={15} />
                        Add More Files
                      </button>
                    </div>
                  </div>

                  {qrDataUrl && (
                    <div className="sb-qr-wrap">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={qrDataUrl}
                        alt={`QR code for 4-digit pairing key ${roomCode}`}
                      />
                      <span className="sb-qr-caption">Scan on phone</span>
                    </div>
                  )}
                </div>
              )}

              {transfers.length > 0 && (
                <div style={{ fontSize: "0.84rem", color: "var(--ink-secondary)" }} className="mono">
                  {transfers.length} {transfers.length === 1 ? "file" : "files"} queued (
                  {formatBytes(transfers.reduce((a, b) => a + b.size, 0))}) — will auto-send upon pairing.
                </div>
              )}
            </div>
          )}

          {/* JOINING / AWAITING APPROVAL / NEGOTIATING */}
          {(phase === "joining_room" ||
            phase === "awaiting_approval" ||
            phase === "negotiating") && (
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 16,
                padding: "28px 12px",
                textAlign: "center",
              }}
            >
              <span className="sb-badge sb-badge-accent mono">
                Key {roomCode || joinCode}
              </span>
              <h2 style={{ margin: 0, fontSize: "1.2rem" }}>
                {phase === "joining_room" && "Locating security channel..."}
                {phase === "awaiting_approval" &&
                  `Waiting for ${connectedPeer?.name || "sender"} to approve...`}
                {phase === "negotiating" &&
                  "Opening 4 parallel encrypted P2P lanes..."}
              </h2>
              <progress
                className="sb-progress"
                style={{ maxWidth: 320 }}
                aria-label="Establishing peer-to-peer connection"
              />
              <button
                type="button"
                className="sb-btn sb-btn-secondary sb-btn-sm"
                onClick={handleResetSession}
              >
                Cancel
              </button>
            </div>
          )}

          {/* CONNECTED OR DISCONNECTED SESSION VIEW */}
          {(phase === "connected" || phase === "disconnected") && (
            <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
              <div className="sb-session-bar">
                <div className="sb-peer-summary">
                  <span
                    className="sb-status-indicator"
                    style={{
                      background:
                        phase === "connected" ? "var(--success)" : "var(--warning)",
                    }}
                  />
                  <div>
                    <div style={{ fontWeight: 700, fontSize: "0.98rem" }}>
                      {phase === "connected"
                        ? `Connected to ${connectedPeer?.name || "Peer Device"}`
                        : phaseDetail || "Session Disconnected"}
                    </div>
                    <div className="sb-telemetry-row" style={{ marginTop: 4 }}>
                      <span
                        className={`sb-badge ${
                          stats.pathType === "lan"
                            ? "sb-badge-success"
                            : stats.pathType === "relay"
                              ? "sb-badge-warning"
                              : "sb-badge-accent"
                        }`}
                      >
                        <Wifi size={12} />
                        {pathBadgeLabel}
                        {stats.rttMs !== null ? ` • ${stats.rttMs}ms` : ""}
                      </span>

                      <span className="sb-badge sb-badge-neutral mono">
                        {stats.activeChannels || 2}× Lanes •{" "}
                        {Math.round(stats.negotiatedChunkSize / 1024)} KB chunks
                      </span>

                      {stats.sasCode && (
                        <span
                          className="sb-badge sb-badge-success mono"
                          title="Compare this verification code on both devices to confirm zero-MITM E2E encryption"
                        >
                          <ShieldCheck size={12} />
                          E2E {stats.sasCode}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <button
                  id="btn-disconnect"
                  type="button"
                  className="sb-btn sb-btn-danger sb-btn-sm"
                  onClick={handleResetSession}
                >
                  <Unplug size={14} />
                  {phase === "connected" ? "Disconnect" : "New Session"}
                </button>
              </div>

              {/* Direct-to-disk streaming banner for desktop Chrome/Edge */}
              {phase === "connected" && directSaveAvailable && (
                <div className="sb-banner">
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <HardDriveDownload
                      size={17}
                      style={{ color: "var(--accent)", flexShrink: 0 }}
                    />
                    <span>
                      {directFolderName ? (
                        <>
                          Incoming files &amp; folders stream straight to{" "}
                          <strong>{directFolderName}</strong> (zero RAM limit).
                        </>
                      ) : (
                        <>
                          Receiving multi-GB files or folders? Pick a save folder
                          to stream directly to disk.
                        </>
                      )}
                    </span>
                  </div>
                  <button
                    id="btn-choose-save-folder"
                    type="button"
                    className="sb-btn sb-btn-secondary sb-btn-sm"
                    onClick={() => void handleChooseDirectFolder()}
                  >
                    <FolderOpen size={14} />
                    {directFolderName ? "Change Folder" : "Choose Save Folder"}
                  </button>
                </div>
              )}

              {/* Bidirectional Send Dropzone */}
              {phase === "connected" && (
                <div
                  id="dropzone-connected"
                  className={`sb-dropzone is-compact ${isDragging ? "is-dragging" : ""}`}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={(e) => void handleDrop(e)}
                >
                  <div>
                    <p className="sb-drop-title" style={{ fontSize: "0.94rem" }}>
                      Send files or folders instantly (bidirectional)
                    </p>
                    <p className="sb-drop-sub" style={{ marginTop: 2 }}>
                      Drag &amp; drop here — both devices can send at the same time
                    </p>
                  </div>
                  <div className="sb-drop-actions">
                    <button
                      type="button"
                      className="sb-btn sb-btn-primary sb-btn-sm"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <FilePlus2 size={14} />
                      Send Files
                    </button>
                    <button
                      type="button"
                      className="sb-btn sb-btn-secondary sb-btn-sm"
                      onClick={() => folderInputRef.current?.click()}
                    >
                      <FolderOpen size={14} />
                      Send Folder
                    </button>
                  </div>
                </div>
              )}

              {/* Live File Transfers */}
              <TransferList
                items={transfers}
                isPaused={isPaused}
                isZipping={isZipping}
                onTogglePause={() => {
                  const next = !isPaused;
                  setIsPaused(next);
                  engineRef.current?.setPaused(next);
                }}
                onCancelFile={(id) => engineRef.current?.cancelFile(id)}
                onDownloadFile={(id) => void handleDownloadFile(id)}
                onDownloadAllZip={() => void handleDownloadAllZip()}
              />

              {/* Instant Text / Clipboard Snippet Relay */}
              <div className="sb-snippets-box">
                <div
                  style={{
                    fontSize: "0.84rem",
                    fontWeight: 600,
                    color: "var(--ink-secondary)",
                  }}
                >
                  Instant Text &amp; Link Clipboard
                </div>

                {phase === "connected" && (
                  <form className="sb-snippet-form" onSubmit={handleSendSnippet}>
                    <label htmlFor="input-snippet" className="sr-only">
                      Send text or link
                    </label>
                    <input
                      id="input-snippet"
                      type="text"
                      className="sb-text-input"
                      placeholder="Paste a link, password, or note to send instantly..."
                      value={snippetDraft}
                      onChange={(e) => setSnippetDraft(e.target.value)}
                    />
                    <button
                      id="btn-send-snippet"
                      type="submit"
                      className="sb-btn sb-btn-secondary"
                      disabled={!snippetDraft.trim()}
                    >
                      <Send size={14} />
                      Send
                    </button>
                  </form>
                )}

                {snippets.length > 0 && (
                  <div className="sb-snippet-list">
                    {snippets.map((item) => (
                      <div key={item.id} className="sb-snippet-item">
                        <div style={{ minWidth: 0 }}>
                          <div
                            style={{
                              fontSize: "0.72rem",
                              color: "var(--ink-muted)",
                              marginBottom: 2,
                            }}
                          >
                            {item.sender === "self"
                              ? "You"
                              : connectedPeer?.name || "Peer"}
                          </div>
                          <div className="sb-snippet-text">{item.text}</div>
                        </div>
                        <button
                          type="button"
                          className="sb-btn sb-btn-ghost sb-btn-sm"
                          onClick={() => {
                            navigator.clipboard
                              .writeText(item.text)
                              .then(() => pushToast("Copied text", "success"))
                              .catch(() => {});
                          }}
                        >
                          <Copy size={13} />
                          Copy
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </section>

        {/* Architecture Highlights Strip */}
        <section className="sb-specs" aria-label="Performance highlights">
          <div className="sb-spec-card">
            <div className="sb-spec-title">
              <Zap size={16} style={{ color: "var(--accent)" }} />
              4-Lane Parallel P2P
            </div>
            <p className="sb-spec-desc">
              Stripes zero-copy binary frames across 4 WebRTC channels with
              adaptive SCTP backpressure to saturate Wi-Fi and fiber links.
            </p>
          </div>
          <div className="sb-spec-card">
            <div className="sb-spec-title">
              <ShieldCheck size={16} style={{ color: "var(--success)" }} />
              Zero-Trust 4-Digit Key
            </div>
            <p className="sb-spec-desc">
              Rate-limited 5-minute single-use keys, sender approval gate, DTLS
              encryption, SAS fingerprint, and streaming CRC-32 verification.
            </p>
          </div>
          <div className="sb-spec-card">
            <div className="sb-spec-title">
              <FolderOpen size={16} style={{ color: "var(--accent)" }} />
              Full Folders &amp; Multi-GB
            </div>
            <p className="sb-spec-desc">
              Preserves nested folders, streams directly to disk or OPFS to
              prevent RAM crashes, and exports instant multi-file ZIP bundles.
            </p>
          </div>
        </section>
      </main>

      <footer className="sb-footer">
        SwiftBeam transfers files directly peer-to-peer between browsers. No
        file bytes are ever stored on any server.
      </footer>

      {/* Native <dialog> Modal for Sender Connection Approval (Modern Web Guidance) */}
      <dialog
        ref={approvalDialogRef}
        id="dialog-peer-approval"
        className="sb-dialog"
        aria-labelledby="approval-dialog-title"
        onClose={handleDialogClose}
      >
        <h1 id="approval-dialog-title" className="sb-dialog-title">
          Approve incoming device?
        </h1>
        <p className="sb-dialog-desc">
          A device entered your 4-digit security key{" "}
          <strong className="mono">{roomCode}</strong>. Confirm that you trust
          this device before opening the direct tunnel.
        </p>

        {pendingPeer && (
          <div className="sb-dialog-device">
            {pendingPeer.isMobile ? (
              <Smartphone size={22} style={{ color: "var(--accent)" }} />
            ) : (
              <Laptop size={22} style={{ color: "var(--accent)" }} />
            )}
            <div>
              <div style={{ fontWeight: 700, fontSize: "0.95rem" }}>
                {pendingPeer.name}
              </div>
              <div style={{ fontSize: "0.8rem", color: "var(--ink-secondary)" }}>
                {pendingPeer.browser} • {pendingPeer.os}
              </div>
            </div>
          </div>
        )}

        <form method="dialog" className="sb-dialog-actions">
          <button
            id="btn-decline-peer"
            value="reject"
            type="submit"
            className="sb-btn sb-btn-secondary"
            autoFocus
          >
            Decline
          </button>
          <button
            id="btn-approve-peer"
            value="approve"
            type="submit"
            className="sb-btn sb-btn-primary"
          >
            Accept &amp; Connect
          </button>
        </form>
      </dialog>

      {/* Accessible Toast Notification Region */}
      <div
        className="sb-toast-region"
        role="region"
        aria-label="Notifications"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className="sb-toast"
            data-tone={toast.tone}
          >
            <span>{toast.message}</span>
            <button
              type="button"
              className="sb-toast-close"
              aria-label="Dismiss notification"
              onClick={() =>
                setToasts((prev) => prev.filter((t) => t.id !== toast.id))
              }
            >
              <X size={14} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
