"use client";

import React, { useEffect, useRef } from "react";

interface InteractiveBeamCanvasProps {
  isTransferring: boolean;
  isConnected: boolean;
  theme: "dark" | "light";
}

interface Shockwave {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  alpha: number;
  color: string;
}

interface KineticDot {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  depth: number;
  baseAlpha: number;
}

export function InteractiveBeamCanvas({
  isTransferring,
  isConnected,
  theme,
}: InteractiveBeamCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef({ isTransferring, isConnected, theme });

  useEffect(() => {
    stateRef.current = { isTransferring, isConnected, theme };
  }, [isTransferring, isConnected, theme]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    if (reducedMotion) return;

    let rafId = 0;
    let width = window.innerWidth;
    let height = window.innerHeight;
    let scrollY = window.scrollY;
    let lastScrollY = window.scrollY;
    let scrollVelocity = 0;

    const pointer = { x: width * 0.5, y: height * 0.35, active: false };
    const shockwaves: Shockwave[] = [];
    const dots: KineticDot[] = [];

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      if (dots.length === 0) {
        const count = width < 640 ? 28 : 48;
        for (let i = 0; i < count; i++) {
          dots.push({
            x: Math.random() * width,
            y: Math.random() * height,
            vx: (Math.random() - 0.5) * 0.32,
            vy: (Math.random() - 0.5) * 0.25,
            size: 1.1 + Math.random() * 1.9,
            depth: 0.3 + Math.random() * 0.9,
            baseAlpha: 0.14 + Math.random() * 0.26,
          });
        }
      }
    };

    const spawnWave = (x: number, y: number, strong = false) => {
      const { isConnected: conn, theme: t } = stateRef.current;
      const color = conn
        ? "0, 229, 153"
        : t === "light"
          ? "0, 122, 94"
          : "0, 229, 153";
      shockwaves.push({
        x,
        y,
        radius: 6,
        maxRadius: strong ? 170 : 110,
        alpha: strong ? 0.42 : 0.24,
        color,
      });
      if (shockwaves.length > 10) shockwaves.shift();
    };

    const onPointerMove = (e: PointerEvent) => {
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      pointer.active = true;
    };

    const onPointerDown = (e: PointerEvent) => {
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      pointer.active = true;
      spawnWave(e.clientX, e.clientY, true);
    };

    const onPointerLeave = () => {
      pointer.active = false;
    };

    const onScroll = () => {
      const next = window.scrollY;
      scrollVelocity = Math.max(-28, Math.min(28, (next - lastScrollY) * 0.45));
      lastScrollY = next;
      scrollY = next;
    };

    resize();
    window.addEventListener("resize", resize);
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerdown", onPointerDown, { passive: true });
    window.addEventListener("pointerleave", onPointerLeave);
    window.addEventListener("scroll", onScroll, { passive: true });

    const render = () => {
      ctx.clearRect(0, 0, width, height);
      const { isTransferring: xfer, isConnected: conn, theme: t } =
        stateRef.current;

      scrollVelocity *= 0.9;
      const isDark = t !== "light";
      const accentRgb = conn
        ? "0, 229, 153"
        : isDark
          ? "0, 229, 153"
          : "0, 138, 96";
      const warmRgb = isDark ? "255, 168, 52" : "196, 114, 0";

      // Ambient pointer aura (ultra subtle depth, zero clutter)
      if (pointer.active) {
        const aura = ctx.createRadialGradient(
          pointer.x,
          pointer.y,
          0,
          pointer.x,
          pointer.y,
          240
        );
        aura.addColorStop(0, `rgba(${accentRgb}, ${isDark ? 0.095 : 0.06})`);
        aura.addColorStop(1, `rgba(${accentRgb}, 0)`);
        ctx.fillStyle = aura;
        ctx.fillRect(pointer.x - 240, pointer.y - 240, 480, 480);
      }

      // Kinetic particles reacting magnetically to pointer, scroll velocity, and live transfers
      for (let i = 0; i < dots.length; i++) {
        const d = dots[i];
        const streamBoost = xfer ? 4.2 * d.depth : conn ? 1.1 : 0.35;
        d.x += d.vx + (xfer ? streamBoost : 0);
        d.y += d.vy - scrollVelocity * 0.25 * d.depth;

        if (pointer.active) {
          const dx = pointer.x - d.x;
          const dy = pointer.y - d.y;
          const distSq = dx * dx + dy * dy;
          if (distSq < 26000 && distSq > 4) {
            const dist = Math.sqrt(distSq);
            const pull = ((160 - dist) / 160) * 0.22;
            d.x += (dx / dist) * pull;
            d.y += (dy / dist) * pull;
          }
        }

        // Wrap softly around viewport
        if (d.x < -12) d.x = width + 12;
        if (d.x > width + 12) d.x = -12;
        if (d.y < -12) d.y = height + 12;
        if (d.y > height + 12) d.y = -12;

        const scrollShiftAlpha = Math.min(
          0.6,
          d.baseAlpha + Math.abs(scrollVelocity) * 0.012
        );
        const rgb = i % 5 === 0 ? warmRgb : accentRgb;

        if (xfer) {
          // High-speed directional light streaks during active file transfer
          ctx.strokeStyle = `rgba(${rgb}, ${scrollShiftAlpha})`;
          ctx.lineWidth = d.size * 0.85;
          ctx.beginPath();
          ctx.moveTo(d.x, d.y);
          ctx.lineTo(d.x - 18 * d.depth, d.y);
          ctx.stroke();
        } else {
          ctx.fillStyle = `rgba(${rgb}, ${scrollShiftAlpha})`;
          ctx.beginPath();
          ctx.arc(d.x, d.y, d.size, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Touch / click concentric shockwave ripples
      for (let i = shockwaves.length - 1; i >= 0; i--) {
        const w = shockwaves[i];
        w.radius += (w.maxRadius - w.radius) * 0.085 + 1.4;
        w.alpha *= 0.93;

        if (w.alpha < 0.012 || w.radius >= w.maxRadius) {
          shockwaves.splice(i, 1);
          continue;
        }

        ctx.strokeStyle = `rgba(${w.color}, ${w.alpha})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(w.x, w.y, w.radius, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Subtle scroll-depth horizon glow at top/bottom edge
      const scrollRatio = Math.min(1, scrollY / 900);
      if (scrollRatio > 0.02) {
        const edgeGrad = ctx.createRadialGradient(
          width * (0.2 + scrollRatio * 0.6),
          height * 0.15,
          0,
          width * (0.2 + scrollRatio * 0.6),
          height * 0.15,
          360
        );
        edgeGrad.addColorStop(
          0,
          `rgba(${accentRgb}, ${isDark ? 0.065 : 0.04})`
        );
        edgeGrad.addColorStop(1, `rgba(${accentRgb}, 0)`);
        ctx.fillStyle = edgeGrad;
        ctx.fillRect(0, 0, width, height);
      }

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointerleave", onPointerLeave);
      window.removeEventListener("scroll", onScroll);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="sb-kinetic-canvas"
      aria-hidden="true"
    />
  );
}
