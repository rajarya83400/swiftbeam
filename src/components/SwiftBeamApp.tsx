"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import QRCode from "qrcode";
import {
  ArrowRight,
  Check,
  Copy,
  Cpu,
  FilePlus2,
  FolderInput,
  FolderOpen,
  Gauge,
  HardDriveDownload,
  KeyRound,
  Laptop,
  Link2,
  Lock,
  Play,
  Radio,
  Send,
  ShieldCheck,
  Smartphone,
  Trash2,
  Unplug,
  Upload,
  Wifi,
  X,
  Zap,
} from "lucide-react";
import { InteractiveBeamCanvas } from "@/components/InteractiveBeamCanvas";
import { KeyInput } from "@/components/KeyInput";
import {
  TransferCelebrationOverlay,
  TransferLottieBanner,
  type ActiveTransferMotion,
  type CelebrationType,
} from "@/components/TransferLottieStage";
import { TransferList } from "@/components/TransferList";
import { VintageLightSwitch } from "@/components/VintageLightSwitch";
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

type ThemeMode = "dark" | "light";

const SIM_SIZES = [
  { id: "100mb", label: "100 MB", mb: 100 },
  { id: "1gb", label: "1 GB", mb: 1024 },
  { id: "5gb", label: "5 GB", mb: 5120 },
  { id: "25gb", label: "25 GB", mb: 25600 },
] as const;

const FAQ_ITEMS = [
  {
    q: "How does 4-digit security key pairing stay safe?",
    a: "Every 4-digit key is cryptographically random, auto-expires in 5 minutes, and sits behind a Sender Approval Gate modal. Zero bytes leave your device unless you approve the incoming peer. Once paired, WebRTC enforces DTLS encryption and displays a matching E2E SAS verification code on both screens.",
  },
  {
    q: "Can I transfer complete nested folders and multi-GB files?",
    a: "Yes. Drop any folder or use Select Folder to preserve the complete directory tree. On desktop Chrome/Edge you can select a destination folder to stream gigabytes directly to disk with flat RAM. On mobile, Safari, and Firefox, SwiftBeam buffers large files in OPFS and provides 1-click ZIP bundle downloads.",
  },
  {
    q: "Why is direct P2P twice as fast as cloud upload links?",
    a: "Cloud tools make you upload 100% of your file to a server before the receiver can even begin downloading (2x total wait). SwiftBeam streams chunks directly device-to-device across parallel WebRTC lanes — starting download on the receiver the exact millisecond you hit send.",
  },
  {
    q: "Are my files ever saved on a server?",
    a: "Never. All file bytes travel strictly peer-to-peer between the two paired browsers over an encrypted WebRTC tunnel.",
  },
];

function formatSimDuration(seconds: number): string {
  if (seconds < 1) return "< 1 sec";
  if (seconds < 60) return `${Math.round(seconds)} sec`;
  const mins = Math.floor(seconds / 60);
  const secs = Math.round(seconds % 60);
  return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
}

export function SwiftBeamApp() {
  const [mode, setMode] = useState<"send" | "receive">("send");
  const [phase, setPhase] = useState<EnginePhase>("idle");
  const [phaseDetail, setPhaseDetail] = useState<string>("");
  const [theme, setTheme] = useState<ThemeMode>("dark");
  const [headerScrolled, setHeaderScrolled] = useState<boolean>(false);
  const [simSizeId, setSimSizeId] = useState<(typeof SIM_SIZES)[number]["id"]>("1gb");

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
    negotiatedChunkSize: 61440,
    sasCode: null,
  });
  const [directFolderName, setDirectFolderName] = useState<string | null>(null);
  const [directSaveAvailable, setDirectSaveAvailable] = useState<boolean>(false);

  // Text snippets
  const [snippets, setSnippets] = useState<TextSnippetMessage[]>([]);
  const [snippetDraft, setSnippetDraft] = useState<string>("");

  // UI feedback & Lottie animation states
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [copiedKey, setCopiedKey] = useState<boolean>(false);
  const [copiedLink, setCopiedLink] = useState<boolean>(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [liveAnnouncement, setLiveAnnouncement] = useState<string>("");
  const [previewMotion, setPreviewMotion] = useState<ActiveTransferMotion>(null);
  const [celebration, setCelebration] = useState<CelebrationType>(null);

  const engineRef = useRef<SwiftBeamEngine | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const approvalDialogRef = useRef<HTMLDialogElement | null>(null);
  const scrollRibbonRef = useRef<HTMLDivElement | null>(null);
  const celebratedIdsRef = useRef<Set<number>>(new Set());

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

  // 3D magnetic tilt + specular spotlight tracking (pure CSS custom properties, 0 re-renders)
  const handleTiltMove = useCallback(
    (e: React.PointerEvent<HTMLElement>, maxDeg = 3.2) => {
      const el = e.currentTarget;
      const rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const px = (e.clientX - rect.left) / rect.width;
      const py = (e.clientY - rect.top) / rect.height;
      const rx = (0.5 - py) * (maxDeg * 2);
      const ry = (px - 0.5) * (maxDeg * 2);
      el.style.setProperty("--mouse-x", `${(px * 100).toFixed(1)}%`);
      el.style.setProperty("--mouse-y", `${(py * 100).toFixed(1)}%`);
      el.style.setProperty("--rx", `${rx.toFixed(2)}deg`);
      el.style.setProperty("--ry", `${ry.toFixed(2)}deg`);
    },
    []
  );

  const handleTiltLeave = useCallback((e: React.PointerEvent<HTMLElement>) => {
    const el = e.currentTarget;
    el.style.setProperty("--rx", "0deg");
    el.style.setProperty("--ry", "0deg");
  }, []);

  // Scroll ribbon + progressive fallback for scroll-driven animations
  useEffect(() => {
    if (typeof window === "undefined") return;

    const supportsScrollTimeline =
      typeof CSS !== "undefined" &&
      CSS.supports("animation-timeline", "scroll()");

    const handleScroll = () => {
      setHeaderScrolled(window.scrollY > 14);
      if (!supportsScrollTimeline && scrollRibbonRef.current) {
        const scrollable =
          document.documentElement.scrollHeight - window.innerHeight;
        const pct =
          scrollable > 0 ? Math.min(1, window.scrollY / scrollable) : 0;
        scrollRibbonRef.current.style.transform = `scaleX(${pct})`;
      }
    };

    handleScroll();
    window.addEventListener("scroll", handleScroll, { passive: true });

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
        // Trigger character celebration when a file newly finishes!
        for (const item of items) {
          if (
            item.status === "completed" &&
            !celebratedIdsRef.current.has(item.id)
          ) {
            celebratedIdsRef.current.add(item.id);
            setCelebration(
              item.direction === "outgoing" ? "sender-swoon" : "receiver-kiss"
            );
          }
        }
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

  // Apply explicit dark/light theme
  useEffect(() => {
    const root = document.documentElement;
    if (theme === "light") {
      root.setAttribute("data-theme", "light");
    } else {
      root.removeAttribute("data-theme");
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
      width: 284,
      margin: 1,
      color: { dark: "#0a0d12", light: "#ffffff" },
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

  const activeTransferItem = useMemo(
    () => transfers.find((t) => t.status === "transferring") || null,
    [transfers]
  );

  const isTransferringNow = Boolean(activeTransferItem);

  const simSpec = useMemo(() => {
    const selected =
      SIM_SIZES.find((s) => s.id === simSizeId) || SIM_SIZES[1];
    const mb = selected.mb;
    const lanSec = mb / 90; // 90 MB/s Wi-Fi 6 LAN
    const wanSec = mb / 28; // 28 MB/s direct fiber/5G P2P
    const cloudSec = (mb / 12) * 2 + 4; // Upload + server process + Download
    return {
      label: selected.label,
      lanTime: formatSimDuration(lanSec),
      wanTime: formatSimDuration(wanSec),
      cloudTime: formatSimDuration(cloudSec),
      lanPct: Math.min(97, Math.max(82, 96 - Math.log10(mb) * 2.5)),
      wanPct: Math.min(78, Math.max(58, 76 - Math.log10(mb) * 3)),
      cloudPct: Math.min(34, Math.max(18, 32 - Math.log10(mb) * 2.8)),
    };
  }, [simSizeId]);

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

  // Global Ctrl+V / Cmd+V Paste-to-Send for copied screenshots & files
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      const files = Array.from(e.clipboardData?.files || []);
      if (files.length === 0) return;
      e.preventDefault();
      const staged: StagedFile[] = files.map((file, idx) => {
        const ext = file.type.split("/")[1] || "bin";
        const name =
          file.name && file.name !== "image.png"
            ? file.name
            : `pasted-${Date.now()}-${idx + 1}.${ext}`;
        const namedFile =
          name === file.name
            ? file
            : new File([file], name, {
                type: file.type,
                lastModified: Date.now(),
              });
        return { file: namedFile, relativePath: namedFile.name };
      });
      if (phase === "idle" || phase === "error") {
        setMode("send");
      }
      addFilesToQueueOrStage(staged);
      pushToast(
        `Pasted ${staged.length} ${staged.length === 1 ? "item" : "items"} from clipboard`,
        "success"
      );
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [addFilesToQueueOrStage, phase, pushToast]);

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
      // Cancelled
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
    setCelebration(null);
    celebratedIdsRef.current.clear();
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
      {/* Live 60fps Interactive Touch Shockwave & Scroll-Depth Canvas */}
      <InteractiveBeamCanvas
        isTransferring={isTransferringNow}
        isConnected={phase === "connected"}
        theme={theme}
      />

      {/* Scroll Progress Beam (Modern Web Guidance) */}
      <div
        ref={scrollRibbonRef}
        className="sb-scroll-progress"
        aria-hidden="true"
      />

      {/* Hidden native inputs */}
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

      {/* Screen-reader announcement region */}
      <div className="sr-only" aria-live="polite" role="status">
        {liveAnnouncement}
      </div>

      {/* Floating Glass Header */}
      <div className={`sb-header-wrap ${headerScrolled ? "is-scrolled" : ""}`}>
        <header className="sb-header">
          <Link
            href="/"
            className="sb-brand"
            onClick={(e) => {
              if (isSessionActive) e.preventDefault();
            }}
          >
            <span className="sb-logo" aria-hidden="true">
              <Zap size={18} strokeWidth={2.6} />
            </span>
            <span className="sb-brand-name">SwiftBeam</span>
          </Link>

          <nav className="sb-header-nav" aria-label="Navigation">
            <a href="#architecture" className="sb-nav-link">
              Engine
            </a>
            <a href="#speed-sim" className="sb-nav-link">
              Speed Race
            </a>
            <a href="#faq" className="sb-nav-link">
              Security &amp; FAQ
            </a>
          </nav>

          <div className="sb-header-actions">
            <div className="sb-device-chip" title="Your visible device identity">
              <span className="sb-live-dot" aria-hidden="true" />
              {myDevice.isMobile ? (
                <Smartphone size={13} />
              ) : (
                <Laptop size={13} />
              )}
              <span>{effectiveDevice.name}</span>
            </div>

            <VintageLightSwitch theme={theme} onThemeChange={setTheme} />
          </div>
        </header>
      </div>

      {/* Main Content */}
      <main className="sb-main">
        {/* Asymmetric Command Deck (Above the Fold) */}
        <section
          className={`sb-deck-grid ${isSessionActive ? "is-expanded" : ""}`}
          aria-label="SwiftBeam transfer deck"
        >
          {/* Left Command Column (shown in idle/error mode) */}
          {!isSessionActive && (
            <div className="sb-command-col">
              <div>
                <div className="sb-kicker-line mono">
                  <Radio size={13} />
                  DIRECT WEBRTC P2P INSTRUMENT
                </div>
                <h1 className="sb-hero-title" style={{ marginTop: 12 }}>
                  Drop. Key. <span>Beam.</span>
                </h1>
              </div>

              <p className="sb-hero-sub">
                Beam any file or nested folder between two devices anywhere on
                Earth with a 4-digit security key. Zero cloud upload wait,
                direct encrypted lanes, unlimited gigabytes.
              </p>

              {/* Hardware Mode Switcher */}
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
                  Send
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
                  Receive Key
                </button>
              </div>

              {/* Precision Protocol Spec Readout */}
              <div className="sb-spec-strip">
                <div className="sb-spec-cell">
                  <span className="sb-spec-label">Transport</span>
                  <span className="sb-spec-val mono">2× SCTP Parallel Lanes</span>
                </div>
                <div className="sb-spec-cell">
                  <span className="sb-spec-label">Encryption</span>
                  <span className="sb-spec-val mono">DTLS + SAS Check</span>
                </div>
                <div className="sb-spec-cell">
                  <span className="sb-spec-label">Cloud Storage</span>
                  <span className="sb-spec-val mono">0 Bytes Stored</span>
                </div>
                <div className="sb-spec-cell">
                  <span className="sb-spec-label">Integrity</span>
                  <span className="sb-spec-val mono">Live CRC-32 Verified</span>
                </div>
              </div>
            </div>
          )}

          {/* Right Interactive 3D Magnetic Transfer Deck */}
          <div
            className="sb-tilt-card sb-deck-card"
            onPointerMove={(e) => handleTiltMove(e, isSessionActive ? 1.2 : 2.8)}
            onPointerLeave={handleTiltLeave}
          >
            <div className="sb-spotlight-layer" aria-hidden="true" />

            {/* IDLE / ERROR STATE */}
            {!isSessionActive && (
              <>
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
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: 18,
                    }}
                  >
                    <div
                      id="dropzone-send"
                      className={`sb-portal-zone ${isDragging ? "is-dragging" : ""}`}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setIsDragging(true);
                      }}
                      onDragLeave={() => setIsDragging(false)}
                      onDrop={(e) => void handleDrop(e)}
                    >
                      <div
                        className="sb-orbital-core"
                        onClick={() => fileInputRef.current?.click()}
                        role="button"
                        tabIndex={0}
                        aria-label="Click to select files"
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            fileInputRef.current?.click();
                          }
                        }}
                      >
                        <div className="sb-orbit-ring" aria-hidden="true" />
                        <div
                          className="sb-orbit-ring-inner"
                          aria-hidden="true"
                        />
                        <div className="sb-orbital-emitter" aria-hidden="true">
                          <FolderInput size={24} />
                        </div>
                      </div>

                      <div>
                        <p className="sb-drop-title">
                          Drop files or entire folders into the beam
                        </p>
                        <p className="sb-drop-sub">
                          Videos, APKs, ZIP archives, photos, codebases — nested
                          folder hierarchy preserved automatically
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
                            {stagedFiles.length === 1 ? "item" : "items"} armed •{" "}
                            {formatBytes(totalStagedBytes)}
                          </span>
                          <button
                            type="button"
                            className="sb-btn sb-btn-ghost sb-btn-sm"
                            onClick={() => setStagedFiles([])}
                          >
                            <Trash2 size={13} />
                            Clear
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
                        <span>Approval gate before pairing</span>
                      </label>

                      <button
                        id="btn-generate-key"
                        type="button"
                        className="sb-btn sb-btn-primary sb-btn-lg"
                        onClick={() => void handleGenerateKey()}
                      >
                        Generate 4-Digit Key
                        <ArrowRight size={17} />
                      </button>
                    </div>

                    {/* Interactive Lottie Animation Preview Bar */}
                    <div className="sb-preview-strip">
                      <span
                        className="mono"
                        style={{
                          fontSize: "0.72rem",
                          color: "var(--ink-muted)",
                          fontWeight: 700,
                          letterSpacing: "0.06em",
                        }}
                      >
                        LOTTIE MOTION PREVIEW
                      </span>
                      <div className="sb-preview-btns">
                        <button
                          id="btn-preview-push"
                          type="button"
                          className={`sb-btn sb-btn-sm ${
                            previewMotion === "sending"
                              ? "sb-btn-primary"
                              : "sb-btn-secondary"
                          }`}
                          onClick={() =>
                            setPreviewMotion((prev) =>
                              prev === "sending" ? null : "sending"
                            )
                          }
                        >
                          <Play size={12} />
                          Push
                        </button>
                        <button
                          id="btn-preview-pull"
                          type="button"
                          className={`sb-btn sb-btn-sm ${
                            previewMotion === "receiving"
                              ? "sb-btn-primary"
                              : "sb-btn-secondary"
                          }`}
                          onClick={() =>
                            setPreviewMotion((prev) =>
                              prev === "receiving" ? null : "receiving"
                            )
                          }
                        >
                          <Play size={12} />
                          Pull
                        </button>
                        <button
                          id="btn-preview-kiss"
                          type="button"
                          className="sb-btn sb-btn-secondary sb-btn-sm"
                          onClick={() => setCelebration("receiver-kiss")}
                        >
                          Flying Kiss
                        </button>
                        <button
                          id="btn-preview-swoon"
                          type="button"
                          className="sb-btn sb-btn-secondary sb-btn-sm"
                          onClick={() => setCelebration("sender-swoon")}
                        >
                          Boy Swoon Fall
                        </button>
                      </div>
                    </div>

                    {previewMotion && (
                      <TransferLottieBanner
                        motion={previewMotion}
                        speedBps={previewMotion === "sending" ? 84_500_000 : 78_200_000}
                        fileName={
                          previewMotion === "sending"
                            ? "Project_Folder.zip (Preview)"
                            : "Movie_4K.mp4 (Preview)"
                        }
                      />
                    )}
                  </div>
                ) : (
                  <div className="sb-receive-panel">
                    <div>
                      <div
                        className="sb-kicker-line mono"
                        style={{ justifyContent: "center", marginBottom: 6 }}
                      >
                        <KeyRound size={13} />
                        SECURITY VAULT PAIRING
                      </div>
                      <h2
                        style={{
                          margin: 0,
                          fontSize: "1.4rem",
                          fontWeight: 700,
                        }}
                      >
                        Enter 4-Digit Security Key
                      </h2>
                      <p
                        style={{
                          margin: "6px 0 0",
                          fontSize: "0.88rem",
                          color: "var(--ink-secondary)",
                        }}
                      >
                        Type or paste the sender&apos;s code to open a direct
                        encrypted tunnel.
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
                      <label htmlFor="input-device-name">Device label:</label>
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

            {/* CREATING / WAITING FOR PEER (HOST VAULT VIEW) */}
            {(phase === "creating_room" ||
              phase === "waiting_for_peer" ||
              phase === "approval_needed") && (
              <div
                style={{ display: "flex", flexDirection: "column", gap: 22 }}
              >
                <div className="sb-session-bar">
                  <div className="sb-peer-summary">
                    <Radio size={18} style={{ color: "var(--accent)" }} />
                    <div>
                      <div style={{ fontWeight: 700, fontSize: "1.02rem" }}>
                        {phase === "creating_room"
                          ? "Arming 4-digit security vault..."
                          : "Share this 4-digit key with the receiver"}
                      </div>
                      <div
                        style={{
                          fontSize: "0.82rem",
                          color: "var(--ink-secondary)",
                        }}
                      >
                        Direct P2P stream begins the instant both devices pair.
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
                          Add Files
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
                        <span className="sb-qr-caption">Scan to Pair</span>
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
                    auto-beaming on connect.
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
                  gap: 18,
                  padding: "32px 12px",
                  textAlign: "center",
                }}
              >
                <span className="sb-badge sb-badge-accent mono">
                  KEY {roomCode || joinCode}
                </span>
                <h2 style={{ margin: 0, fontSize: "1.3rem" }}>
                  {phase === "joining_room" && "Locating encrypted channel..."}
                  {phase === "awaiting_approval" &&
                    `Waiting for ${connectedPeer?.name || "sender"} to approve...`}
                  {phase === "negotiating" &&
                    "Locking direct WebRTC P2P lanes..."}
                </h2>
                <progress
                  className="sb-progress"
                  style={{ maxWidth: 340 }}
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
              <div
                style={{ display: "flex", flexDirection: "column", gap: 18 }}
              >
                <div className="sb-session-bar">
                  <div className="sb-peer-summary">
                    <span
                      className="sb-status-indicator"
                      style={{
                        background:
                          phase === "connected"
                            ? "var(--accent)"
                            : "var(--amber)",
                      }}
                    />
                    <div>
                      <div style={{ fontWeight: 700, fontSize: "1.04rem" }}>
                        {phase === "connected"
                          ? `Connected to ${connectedPeer?.name || "Peer Device"}`
                          : phaseDetail || "Session Disconnected"}
                      </div>
                      <div className="sb-telemetry-row" style={{ marginTop: 5 }}>
                        <span
                          className={`sb-badge ${
                            stats.pathType === "relay"
                              ? "sb-badge-warning"
                              : "sb-badge-success"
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
                            title="Verify this code matches on both devices to confirm end-to-end encryption"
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

                {phase === "connected" && directSaveAvailable && (
                  <div className="sb-banner">
                    <div
                      style={{ display: "flex", alignItems: "center", gap: 10 }}
                    >
                      <HardDriveDownload
                        size={17}
                        style={{ color: "var(--accent)", flexShrink: 0 }}
                      />
                      <span>
                        {directFolderName ? (
                          <>
                            Direct disk streaming active →{" "}
                            <strong>{directFolderName}</strong>
                          </>
                        ) : (
                          <>
                            Receiving multi-GB files or folders? Pick a folder
                            to stream straight to disk.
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
                      {directFolderName ? "Change Folder" : "Choose Folder"}
                    </button>
                  </div>
                )}

                {phase === "connected" && (
                  <div
                    id="dropzone-connected"
                    className={`sb-portal-zone is-compact ${isDragging ? "is-dragging" : ""}`}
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
                        style={{ fontSize: "0.96rem" }}
                      >
                        Beam more files or folders (bidirectional)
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

                {activeTransferItem && (
                  <TransferLottieBanner
                    motion={
                      activeTransferItem.direction === "outgoing"
                        ? "sending"
                        : "receiving"
                    }
                    speedBps={activeTransferItem.speedBps}
                    fileName={activeTransferItem.name}
                  />
                )}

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

                <div className="sb-snippets-box">
                  <div
                    style={{
                      fontSize: "0.82rem",
                      fontWeight: 700,
                      color: "var(--ink-secondary)",
                      letterSpacing: "0.04em",
                      textTransform: "uppercase",
                    }}
                    className="mono"
                  >
                    Instant Text &amp; Link Beam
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
                        placeholder="Paste a link, code, or note to beam instantly..."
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
          </div>
        </section>

        {/* Scroll-Choreographed 3D Hardware Modules */}
        <section
          id="architecture"
          className="sb-section sb-reveal"
          aria-labelledby="arch-heading"
        >
          <div className="sb-section-head">
            <div>
              <div className="sb-kicker-line mono">01 / PROTOCOL ENGINE</div>
              <h2 id="arch-heading" className="sb-section-title">
                Built like precision hardware, right in your browser.
              </h2>
            </div>
          </div>

          <div className="sb-modules-grid">
            <article
              className="sb-tilt-card sb-module-card"
              onPointerMove={(e) => handleTiltMove(e, 4.5)}
              onPointerLeave={handleTiltLeave}
            >
              <div className="sb-spotlight-layer" aria-hidden="true" />
              <div className="sb-module-top">
                <span className="sb-module-index mono">MODULE 01</span>
                <span className="sb-module-icon" aria-hidden="true">
                  <Cpu size={20} />
                </span>
              </div>
              <div>
                <h3 className="sb-module-title">Zero-Copy Parallel Lanes</h3>
                <p className="sb-module-desc">
                  Raw 16-byte binary frames stripe across dual WebRTC SCTP
                  channels with adaptive 60 KB chunking and tight backpressure.
                </p>
              </div>
            </article>

            <article
              className="sb-tilt-card sb-module-card"
              onPointerMove={(e) => handleTiltMove(e, 4.5)}
              onPointerLeave={handleTiltLeave}
            >
              <div className="sb-spotlight-layer" aria-hidden="true" />
              <div className="sb-module-top">
                <span className="sb-module-index mono">MODULE 02</span>
                <span className="sb-module-icon" aria-hidden="true">
                  <ShieldCheck size={20} />
                </span>
              </div>
              <div>
                <h3 className="sb-module-title">4-Digit Vault + Approval Gate</h3>
                <p className="sb-module-desc">
                  Single-use 5-minute keys, AES-GCM encrypted handshake, sender
                  approval dialog, and DTLS SAS fingerprint matching.
                </p>
              </div>
            </article>

            <article
              className="sb-tilt-card sb-module-card"
              onPointerMove={(e) => handleTiltMove(e, 4.5)}
              onPointerLeave={handleTiltLeave}
            >
              <div className="sb-spotlight-layer" aria-hidden="true" />
              <div className="sb-module-top">
                <span className="sb-module-index mono">MODULE 03</span>
                <span className="sb-module-icon" aria-hidden="true">
                  <FolderOpen size={20} />
                </span>
              </div>
              <div>
                <h3 className="sb-module-title">Nested Folders &amp; Disk Stream</h3>
                <p className="sb-module-desc">
                  Preserves full folder hierarchies, streams multi-GB transfers
                  straight to disk or OPFS, and packs instant ZIP bundles.
                </p>
              </div>
            </article>
          </div>
        </section>

        {/* Interactive Speed Race Simulator */}
        <section
          id="speed-sim"
          className="sb-section sb-reveal"
          aria-labelledby="sim-heading"
        >
          <div className="sb-section-head">
            <div>
              <div className="sb-kicker-line mono">02 / LIVE SPEED RACE</div>
              <h2 id="sim-heading" className="sb-section-title">
                Tap a file size to compare transfer times.
              </h2>
            </div>

            <div
              className="sb-size-pills"
              role="group"
              aria-label="Simulated transfer size"
            >
              {SIM_SIZES.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className="sb-size-pill mono"
                  aria-pressed={simSizeId === s.id}
                  onClick={() => setSimSizeId(s.id)}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          <div
            className="sb-tilt-card sb-race-deck"
            onPointerMove={(e) => handleTiltMove(e, 1.8)}
            onPointerLeave={handleTiltLeave}
          >
            <div className="sb-spotlight-layer" aria-hidden="true" />

            <div className="sb-race-lanes">
              <div className="sb-race-row">
                <div className="sb-race-meta">
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                    <Zap size={15} style={{ color: "var(--accent)" }} />
                    SwiftBeam Direct LAN (Same Wi-Fi)
                  </span>
                  <span className="mono" style={{ color: "var(--accent)" }}>
                    {simSpec.label} in ~{simSpec.lanTime} • 90 MB/s
                  </span>
                </div>
                <div className="sb-race-track">
                  <div
                    className="sb-race-fill is-emerald"
                    style={{ width: `${simSpec.lanPct}%` }}
                  />
                </div>
              </div>

              <div className="sb-race-row">
                <div className="sb-race-meta">
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                    <Gauge size={15} style={{ color: "var(--amber)" }} />
                    SwiftBeam Direct WAN (Anywhere Worldwide)
                  </span>
                  <span className="mono" style={{ color: "var(--amber)" }}>
                    {simSpec.label} in ~{simSpec.wanTime} • Direct 1× Hop
                  </span>
                </div>
                <div className="sb-race-track">
                  <div
                    className="sb-race-fill is-amber"
                    style={{ width: `${simSpec.wanPct}%` }}
                  />
                </div>
              </div>

              <div className="sb-race-row">
                <div className="sb-race-meta">
                  <span style={{ color: "var(--ink-secondary)" }}>
                    Traditional Cloud Sites (Upload → Wait → Download)
                  </span>
                  <span className="mono" style={{ color: "var(--ink-muted)" }}>
                    {simSpec.label} in ~{simSpec.cloudTime} • 2× Latency
                  </span>
                </div>
                <div className="sb-race-track">
                  <div
                    className="sb-race-fill is-muted"
                    style={{ width: `${simSpec.cloudPct}%` }}
                  />
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Native <details> FAQ Accordion (Modern Web Guidance) */}
        <section
          id="faq"
          className="sb-section sb-reveal"
          aria-labelledby="faq-heading"
        >
          <div className="sb-section-head">
            <div>
              <div className="sb-kicker-line mono">03 / SECURITY &amp; FAQ</div>
              <h2 id="faq-heading" className="sb-section-title">
                Zero servers. Zero limits.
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
        <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
          <Zap size={14} style={{ color: "var(--accent)" }} />
          SwiftBeam — Direct Browser-to-Browser WebRTC Transfer
        </span>
        <span className="mono">DTLS E2E • ZERO CLOUD STORAGE</span>
      </footer>

      {/* Native <dialog> Modal for Sender Approval */}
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
          <strong className="mono" style={{ color: "var(--accent)" }}>
            {roomCode}
          </strong>
          . Confirm that you trust this device before opening the tunnel.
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

      {/* Transfer Complete Character Celebration Overlay (Flying Kiss / Top-to-Bottom Swoon Fall) */}
      <TransferCelebrationOverlay
        celebration={celebration}
        onClose={() => setCelebration(null)}
      />

      {/* Accessible Toast Region */}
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
