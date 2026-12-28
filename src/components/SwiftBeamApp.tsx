"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import QRCode from "qrcode";
import {
  ArrowRight,
  Award,
  Check,
  Copy,
  FilePlus2,
  FolderInput,
  FolderOpen,
  Gauge,
  HardDriveDownload,
  KeyRound,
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
import { RKFurnitureShowcase } from "@/components/RKFurnitureShowcase";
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
  TextSnippetMessage,
  TransferItemState,
} from "@/lib/types";

interface ToastItem {
  id: string;
  message: string;
  tone: "info" | "success" | "warning" | "error";
}

type ThemeMode = "system" | "light" | "dark";

const FAQ_ITEMS = [
  {
    q: "How does 4-digit security key pairing stay safe?",
    a: "Every 4-digit key is cryptographically random, expires automatically in 5 minutes, and is protected by a Sender Approval Gate modal. Even if someone guesses a code, zero bytes transfer unless you click Accept & Connect. Once connected, WebRTC enforces DTLS encryption and displays a matching E2E SAS verification code on both screens.",
  },
  {
    q: "Can I transfer complete folders and multi-GB files?",
    a: "Yes. Drag and drop any folder (or use Select Folder) to preserve the full nested directory hierarchy. Desktop Chrome/Edge users can pick a destination folder to stream gigabytes directly to disk with flat RAM usage. Mobile, Safari, and Firefox users get OPFS disk buffering plus 1-click ZIP bundle downloads.",
  },
  {
    q: "Why is SwiftBeam faster than traditional file sharing sites?",
    a: "Traditional sites force you to upload 100% of your file to a cloud server before the receiver can even start downloading (2x time). SwiftBeam streams directly device-to-device over 2 parallel WebRTC data lanes — hitting 50–100+ MB/s on local Wi-Fi and full fiber/5G speed over the internet.",
  },
  {
    q: "Are my files ever stored on a server?",
    a: "Never. Your files move directly between the two paired browsers over an encrypted peer-to-peer tunnel. Only tiny encrypted handshake packets are exchanged for 1 second during pairing.",
  },
];

export function SwiftBeamApp() {
  const [mode, setMode] = useState<"send" | "receive">("send");
  const [phase, setPhase] = useState<EnginePhase>("idle");
  const [phaseDetail, setPhaseDetail] = useState<string>("");
  const [theme, setTheme] = useState<ThemeMode>("system");
  const [headerScrolled, setHeaderScrolled] = useState<boolean>(false);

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
  const [connectedPeer, setConnectedPeer] = useState<PeerDeviceInfo | null>(
    null
  );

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
    negotiatedChunkSize: 61440,
    sasCode: null,
  });
  const [directFolderName, setDirectFolderName] = useState<string | null>(null);
  const [directSaveAvailable, setDirectSaveAvailable] =
    useState<boolean>(false);

  // Text snippets
  const [snippets, setSnippets] = useState<TextSnippetMessage[]>([]);
  const [snippetDraft, setSnippetDraft] = useState<string>("");

  // UI feedback
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [copiedKey, setCopiedKey] = useState<boolean>(false);
  const [copiedLink, setCopiedLink] = useState<boolean>(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [liveAnnouncement, setLiveAnnouncement] = useState<string>("");

  const engineRef = useRef<SwiftBeamEngine | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const approvalDialogRef = useRef<HTMLDialogElement | null>(null);
  const scrollRibbonRef = useRef<HTMLDivElement | null>(null);
  const workspaceCardRef = useRef<HTMLElement | null>(null);

  const announce = useCallback((message: string) => {
    setLiveAnnouncement(message);
    if (
      typeof document !== "undefined" &&
      "ariaNotify" in document &&
      typeof (document as Document & { ariaNotify?: (msg: string) => void })
        .ariaNotify === "function"
    ) {
      try {
        (document as Document & { ariaNotify: (msg: string) => void }).ariaNotify(
          message
        );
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

  // Pointer-reactive spotlight helper (zero React re-renders)
  const updatePointerSpotlight = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      const target = e.currentTarget;
      const rect = target.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const x = ((e.clientX - rect.left) / rect.width) * 100;
      const y = ((e.clientY - rect.top) / rect.height) * 100;
      target.style.setProperty("--mouse-x", `${x.toFixed(1)}%`);
      target.style.setProperty("--mouse-y", `${y.toFixed(1)}%`);
    },
    []
  );

  // Scroll header elevation + progressive fallbacks for scroll-driven animations
  useEffect(() => {
    if (typeof window === "undefined") return;

    const supportsScrollTimeline =
      typeof CSS !== "undefined" &&
      CSS.supports("animation-timeline", "scroll()");

    const handleScroll = () => {
      setHeaderScrolled(window.scrollY > 16);
      if (!supportsScrollTimeline && scrollRibbonRef.current) {
        const scrollable =
          document.documentElement.scrollHeight - window.innerHeight;
        const pct = scrollable > 0 ? Math.min(1, window.scrollY / scrollable) : 0;
        scrollRibbonRef.current.style.transform = `scaleX(${pct})`;
      }
    };

    handleScroll();
    window.addEventListener("scroll", handleScroll, { passive: true });

    // IntersectionObserver fallback when native view() timeline isn't supported
    const supportsViewTimeline =
      typeof CSS !== "undefined" &&
      CSS.supports("(animation-timeline: view()) and (animation-range: entry)");
    const prefersMotion = window.matchMedia(
      "(prefers-reduced-motion: no-preference)"
    ).matches;

    let observer: IntersectionObserver | null = null;
    if (!supportsViewTimeline && prefersMotion) {
      const targets = document.querySelectorAll(".sb-reveal");
      targets.forEach((el) => el.classList.add("sb-reveal-fallback"));
      observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) {
              entry.target.classList.add("is-visible");
              observer?.unobserve(entry.target);
            }
          }
        },
        { threshold: 0.12 }
      );
      targets.forEach((el) => observer?.observe(el));
    }

    return () => {
      window.removeEventListener("scroll", handleScroll);
      observer?.disconnect();
    };
  }, []);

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
    engine.fetchIceConfig().catch(() => {});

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
    if (
      !roomExpiresAt ||
      (phase !== "waiting_for_peer" && phase !== "approval_needed")
    ) {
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
      width: 280,
      margin: 1,
      color: { dark: "#101319", light: "#ffffff" },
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
      if (
        phase === "connected" ||
        phase === "waiting_for_peer" ||
        phase === "negotiating"
      ) {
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
      pushToast(`Direct disk streaming enabled → "${handle.name}"`, "success");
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
      {/* Scroll Progress Indicator (Modern Web Guidance: animation-timeline: scroll()) */}
      <div
        ref={scrollRibbonRef}
        className="sb-scroll-progress"
        aria-hidden="true"
      />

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

      {/* Sticky Glass Architectural Header */}
      <div className={`sb-header-wrap ${headerScrolled ? "is-scrolled" : ""}`}>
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

          <nav className="sb-header-nav" aria-label="Page sections">
            <a href="#how-it-works" className="sb-nav-link">
              How It Works
            </a>
            <a href="#speed-compare" className="sb-nav-link">
              Speed
            </a>
            <a href="#faq" className="sb-nav-link">
              FAQ
            </a>
            <a href="#rk-furniture-partner" className="sb-nav-partner">
              <Award size={13} />
              RK Furniture • ₹39,000
            </a>
          </nav>

          <div className="sb-header-actions">
            <div className="sb-device-chip" title="Your visible device identity">
              {myDevice.isMobile ? (
                <Smartphone size={14} />
              ) : (
                <Laptop size={14} />
              )}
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
      </div>

      {/* Main Content */}
      <main className="sb-main">
        {phase === "idle" || phase === "error" ? (
          <section className="sb-hero">
            <h1>Direct file &amp; folder transfer with a 4-digit key.</h1>
            <p>
              Pair any two devices worldwide in seconds. Files and nested
              folders stream straight device-to-device over encrypted WebRTC
              lanes — zero cloud upload wait, zero file size limits.
            </p>
            <div className="sb-hero-metrics mono">
              <span className="sb-hero-metric">
                <Zap size={13} style={{ color: "var(--accent)" }} />
                Instant P2P Start
              </span>
              <span className="sb-hero-metric">
                <Lock size={13} style={{ color: "var(--success)" }} />
                DTLS Encrypted + Approval Gate
              </span>
              <span className="sb-hero-metric">
                <FolderOpen size={13} style={{ color: "var(--accent)" }} />
                Full Folders &amp; Multi-GB Disk Stream
              </span>
            </div>
          </section>
        ) : null}

        {/* Primary Interactive Workspace Card (Pointer-Reactive Spotlight) */}
        <section
          ref={workspaceCardRef}
          className="sb-card sb-spotlight-surface"
          aria-label="File transfer workspace"
          onPointerMove={updatePointerSpotlight}
        >
          <div className="sb-spotlight-layer" aria-hidden="true" />

          {/* IDLE / ERROR STATE: Send or Receive Tabs */}
          {(phase === "idle" || phase === "error") && (
            <>
              <div
                className="sb-tabs"
                role="tablist"
                aria-label="Transfer mode"
                data-active={mode}
              >
                <div className="sb-tabs-indicator" aria-hidden="true" />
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
                <div
                  style={{ display: "flex", flexDirection: "column", gap: 18 }}
                >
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
                      <FolderInput size={24} />
                    </div>
                    <div>
                      <p className="sb-drop-title">
                        Drop any files or full folders here
                      </p>
                      <p className="sb-drop-sub">
                        Videos, APKs, archives, photos, codebases — complete
                        folder structure preserved automatically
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
                            style={{
                              justifyContent: "center",
                              color: "var(--ink-muted)",
                            }}
                          >
                            + {stagedFiles.length - 60} more files in selected
                            folders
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
                      <span>
                        Require my approval before pairing (recommended)
                      </span>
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
                    <h2
                      style={{
                        margin: 0,
                        fontSize: "1.25rem",
                        fontWeight: 700,
                      }}
                    >
                      Enter the 4-digit security key
                    </h2>
                    <p
                      style={{
                        margin: "6px 0 0",
                        fontSize: "0.89rem",
                        color: "var(--ink-secondary)",
                      }}
                    >
                      Type the sender&apos;s 4-digit key to establish an
                      encrypted peer-to-peer link.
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
                    <div style={{ fontWeight: 700, fontSize: "1rem" }}>
                      {phase === "creating_room"
                        ? "Generating 4-digit security key..."
                        : "Share this 4-digit key with the receiver"}
                    </div>
                    <div
                      style={{
                        fontSize: "0.82rem",
                        color: "var(--ink-secondary)",
                      }}
                    >
                      Direct encrypted transfer starts immediately once paired.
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
                <div
                  style={{
                    fontSize: "0.84rem",
                    color: "var(--ink-secondary)",
                  }}
                  className="mono"
                >
                  {transfers.length}{" "}
                  {transfers.length === 1 ? "file" : "files"} queued (
                  {formatBytes(transfers.reduce((a, b) => a + b.size, 0))}) —
                  will auto-send upon pairing.
                </div>
              )}

              {/* Subtle Sponsored Partner Strip while waiting */}
              <RKFurnitureShowcase
                variant="mini"
                onCopyOfferCode={(code) =>
                  pushToast(`Offer code ${code} copied for RK Furniture & Steel!`, "success")
                }
              />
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
              <h2 style={{ margin: 0, fontSize: "1.25rem" }}>
                {phase === "joining_room" && "Locating security channel..."}
                {phase === "awaiting_approval" &&
                  `Waiting for ${connectedPeer?.name || "sender"} to approve...`}
                {phase === "negotiating" &&
                  "Opening encrypted direct P2P lanes..."}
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
                        phase === "connected"
                          ? "var(--success)"
                          : "var(--warning)",
                    }}
                  />
                  <div>
                    <div style={{ fontWeight: 700, fontSize: "1rem" }}>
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
                    <p
                      className="sb-drop-title"
                      style={{ fontSize: "0.95rem" }}
                    >
                      Send files or folders instantly (bidirectional)
                    </p>
                    <p className="sb-drop-sub" style={{ marginTop: 2 }}>
                      Drag &amp; drop here — both devices can send at the same
                      time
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
                  <form
                    className="sb-snippet-form"
                    onSubmit={handleSendSnippet}
                  >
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

              {/* Tasteful Partner Strip during live transfer */}
              <RKFurnitureShowcase
                variant="mini"
                onCopyOfferCode={(code) =>
                  pushToast(`Offer code ${code} copied for RK Furniture & Steel!`, "success")
                }
              />
            </div>
          )}
        </section>

        {/* Featured Luxury Partner Banner: RK Furniture & Steel (Shadi Set @ ₹39,000) */}
        <RKFurnitureShowcase
          variant="full"
          onCopyOfferCode={(code) =>
            pushToast(
              `Offer code ${code} copied! Mention at RK Furniture & Steel for Shadi Set @ ₹39,000.`,
              "success"
            )
          }
        />

        {/* Scroll-Driven 3-Step Interactive Journey */}
        <section
          id="how-it-works"
          className="sb-section sb-reveal"
          aria-labelledby="how-heading"
        >
          <div className="sb-section-head">
            <div>
              <div className="sb-section-kicker">3-Step Pairing</div>
              <h2 id="how-heading" className="sb-section-title">
                Engineered for zero-friction transfers anywhere.
              </h2>
            </div>
          </div>

          <div className="sb-steps-grid">
            <article
              className="sb-step-card sb-spotlight-surface"
              onPointerMove={updatePointerSpotlight}
            >
              <div className="sb-spotlight-layer" aria-hidden="true" />
              <div className="sb-step-num mono">01</div>
              <h3 className="sb-step-title">Drop Files or Entire Folders</h3>
              <p className="sb-step-desc">
                Select APKs, 4K videos, ZIPs, or full project folders. Recursive
                directory traversal preserves every subfolder path automatically.
              </p>
            </article>

            <article
              className="sb-step-card sb-spotlight-surface"
              onPointerMove={updatePointerSpotlight}
            >
              <div className="sb-spotlight-layer" aria-hidden="true" />
              <div className="sb-step-num mono">02</div>
              <h3 className="sb-step-title">Share Your 4-Digit Key</h3>
              <p className="sb-step-desc">
                Read out the 4-digit key or scan the instant QR code. Your
                device prompts for approval before opening the encrypted tunnel.
              </p>
            </article>

            <article
              className="sb-step-card sb-spotlight-surface"
              onPointerMove={updatePointerSpotlight}
            >
              <div className="sb-spotlight-layer" aria-hidden="true" />
              <div className="sb-step-num mono">03</div>
              <h3 className="sb-step-title">Stream at Full Line Speed</h3>
              <p className="sb-step-desc">
                Zero-copy binary frames flow across parallel WebRTC lanes with
                CRC-32 integrity checks and direct-to-disk streaming.
              </p>
            </article>
          </div>
        </section>

        {/* Scroll-Driven Speed Benchmark Comparison */}
        <section
          id="speed-compare"
          className="sb-section sb-reveal"
          aria-labelledby="speed-heading"
        >
          <div className="sb-section-head">
            <div>
              <div className="sb-section-kicker">Throughput Architecture</div>
              <h2 id="speed-heading" className="sb-section-title">
                Why direct P2P finishes twice as fast as cloud links.
              </h2>
            </div>
            <span className="sb-badge sb-badge-accent mono">
              <Gauge size={13} />
              Zero Cloud Upload Wait
            </span>
          </div>

          <div className="sb-bench-card">
            <div className="sb-bench-row">
              <div className="sb-bench-meta">
                <span>SwiftBeam Direct LAN (Same Wi-Fi)</span>
                <span className="mono" style={{ color: "var(--success)" }}>
                  50 – 100+ MB/s • Instant Start
                </span>
              </div>
              <div className="sb-bench-track">
                <div
                  className="sb-bench-fill is-success"
                  style={{ width: "96%" }}
                />
              </div>
            </div>

            <div className="sb-bench-row">
              <div className="sb-bench-meta">
                <span>SwiftBeam Direct WAN (Anywhere Online)</span>
                <span className="mono" style={{ color: "var(--accent)" }}>
                  1× Hop Direct Stream • No Size Limit
                </span>
              </div>
              <div className="sb-bench-track">
                <div
                  className="sb-bench-fill is-accent"
                  style={{ width: "78%" }}
                />
              </div>
            </div>

            <div className="sb-bench-row">
              <div className="sb-bench-meta">
                <span style={{ color: "var(--ink-secondary)" }}>
                  Traditional Cloud Sites (Upload → Wait → Download)
                </span>
                <span className="mono" style={{ color: "var(--ink-muted)" }}>
                  2× Total Time • Storage Caps
                </span>
              </div>
              <div className="sb-bench-track">
                <div
                  className="sb-bench-fill is-muted"
                  style={{ width: "36%" }}
                />
              </div>
            </div>
          </div>
        </section>

        {/* Native <details> Accordion FAQ (Modern Web Guidance) */}
        <section
          id="faq"
          className="sb-section sb-reveal"
          aria-labelledby="faq-heading"
        >
          <div className="sb-section-head">
            <div>
              <div className="sb-section-kicker">Questions &amp; Security</div>
              <h2 id="faq-heading" className="sb-section-title">
                Built for speed, privacy, and everyday reliability.
              </h2>
            </div>
          </div>

          <div className="sb-accordion">
            {FAQ_ITEMS.map((item) => (
              <details key={item.q}>
                <summary>{item.q}</summary>
                <div className="sb-accordion-body">{item.a}</div>
              </details>
            ))}
          </div>
        </section>
      </main>

      <footer className="sb-footer">
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <KeyRound size={14} style={{ color: "var(--accent)" }} />
          SwiftBeam transfers files directly browser-to-browser. Zero server
          storage.
        </span>
        <span>
          Featured Partner:{" "}
          <a
            href="#rk-furniture-partner"
            style={{
              color: "var(--ink)",
              fontWeight: 600,
              textDecoration: "none",
            }}
          >
            RK Furniture &amp; Steel — Shadi Set @ ₹39,000
          </a>
        </span>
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
              <div
                style={{ fontSize: "0.8rem", color: "var(--ink-secondary)" }}
              >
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
          <div key={toast.id} className="sb-toast" data-tone={toast.tone}>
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
