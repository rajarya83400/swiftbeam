"use client";

import React, { useEffect } from "react";
import dynamic from "next/dynamic";
import type { LottieLightProps } from "lottie-react";
import { Heart, Sparkles, X } from "lucide-react";
import {
  LOTTIE_BOY_SWOON_FALL,
  LOTTIE_RECEIVER_FLYING_KISS,
  LOTTIE_RECEIVER_PULL,
  LOTTIE_SENDER_PUSH,
} from "@/lib/lottie-animations";
import { formatSpeed } from "@/lib/device";

// Client-only dynamic import of lottie-react v3 LottieLight (smaller + SSR-safe)
const Lottie = dynamic<LottieLightProps>(
  () => import("lottie-react").then((mod) => mod.LottieLight),
  { ssr: false }
);

export type ActiveTransferMotion = "sending" | "receiving" | null;
export type CelebrationType = "sender-swoon" | "receiver-kiss" | null;

interface TransferLottieBannerProps {
  motion: ActiveTransferMotion;
  speedBps?: number;
  fileName?: string;
}

export function TransferLottieBanner({
  motion,
  speedBps = 0,
  fileName,
}: TransferLottieBannerProps) {
  if (!motion) return null;

  const isSending = motion === "sending";

  return (
    <div
      className={`sb-lottie-stage ${isSending ? "is-sending" : "is-receiving"}`}
      aria-live="polite"
    >
      <div className="sb-lottie-canvas-box">
        <Lottie
          key={motion}
          src={isSending ? LOTTIE_SENDER_PUSH : LOTTIE_RECEIVER_PULL}
          autoplay
          loop
          style={{ width: "100%", height: "100%" }}
        />
      </div>

      <div className="sb-lottie-copy">
        <span className="sb-lottie-pill mono">
          <Sparkles size={12} />
          {isSending ? "SENDER ENGINE • PUSHING" : "RECEIVER ENGINE • PULLING"}
        </span>
        <h3 className="sb-lottie-title">
          {isSending
            ? "Full-power push — beaming your files across!"
            : "Pulling incoming files straight into your device!"}
        </h3>
        <p className="sb-lottie-sub mono">
          {fileName ? `${fileName} • ` : ""}
          {speedBps > 0 ? formatSpeed(speedBps) : "Direct P2P Stream Active"}
        </p>
      </div>
    </div>
  );
}

interface TransferCelebrationOverlayProps {
  celebration: CelebrationType;
  onClose: () => void;
}

export function TransferCelebrationOverlay({
  celebration,
  onClose,
}: TransferCelebrationOverlayProps) {
  useEffect(() => {
    if (!celebration) return;
    const duration = celebration === "sender-swoon" ? 4800 : 4200;
    const timer = setTimeout(onClose, duration);
    return () => clearTimeout(timer);
  }, [celebration, onClose]);

  if (!celebration) return null;

  if (celebration === "sender-swoon") {
    return (
      <div
        className="sb-celebration-layer"
        role="status"
        aria-live="polite"
        aria-label="Transfer complete! Receiver sent a flying kiss."
      >
        {/* Top-to-bottom joyful falling boy character clutching his chest! */}
        <div className="sb-swoon-fall-runner">
          <div className="sb-swoon-lottie-wrap">
            <Lottie
              src={LOTTIE_BOY_SWOON_FALL}
              autoplay
              loop={false}
              style={{ width: 280, height: 280 }}
            />
          </div>
        </div>

        {/* Floating pink heart confetti trail */}
        <div className="sb-heart-rain" aria-hidden="true">
          <span className="sb-float-heart h1">♥</span>
          <span className="sb-float-heart h2">♥</span>
          <span className="sb-float-heart h3">♥</span>
          <span className="sb-float-heart h4">♥</span>
          <span className="sb-float-heart h5">♥</span>
          <span className="sb-float-heart h6">♥</span>
        </div>

        {/* Clean celebratory status toast at top center */}
        <div className="sb-celebration-banner">
          <Heart size={16} style={{ color: "#ff4d79", fill: "#ff4d79" }} />
          <span>
            <strong>Flying Kiss Received!</strong> File delivered &amp; CRC-32
            verified!
          </span>
          <button
            type="button"
            className="sb-toast-close"
            aria-label="Dismiss celebration"
            onClick={onClose}
          >
            <X size={14} />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className="sb-celebration-layer"
      role="status"
      aria-live="polite"
      aria-label="Transfer complete! Sending a flying kiss to sender."
    >
      <div className="sb-kiss-card">
        <button
          type="button"
          className="sb-icon-btn"
          aria-label="Close celebration"
          onClick={onClose}
          style={{
            position: "absolute",
            top: 12,
            right: 12,
            width: 30,
            height: 30,
          }}
        >
          <X size={14} />
        </button>

        <div style={{ width: 290, height: 190, margin: "0 auto" }}>
          <Lottie
            src={LOTTIE_RECEIVER_FLYING_KISS}
            autoplay
            loop
            style={{ width: "100%", height: "100%" }}
          />
        </div>

        <div className="sb-kiss-caption">
          <span className="sb-badge sb-badge-success mono">
            <Heart size={12} style={{ fill: "currentColor" }} />
            TRANSFER COMPLETE • VERIFIED
          </span>
          <p
            style={{
              margin: "8px 0 0",
              fontSize: "0.94rem",
              fontWeight: 700,
            }}
          >
            Files received safely — blowing a flying kiss to sender!
          </p>
        </div>
      </div>
    </div>
  );
}
