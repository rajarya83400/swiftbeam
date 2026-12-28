"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";

interface VintageLightSwitchProps {
  theme: "dark" | "light";
  onThemeChange: (next: "dark" | "light") => void;
}

function playMechanicalClick(turningOn: boolean): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    // Short tactile switch snap
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(turningOn ? 620 : 420, now);
    osc.frequency.exponentialRampToValueAtTime(turningOn ? 180 : 120, now + 0.045);

    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.055);

    if (turningOn) {
      // Subtle warm filament buzz during flicker
      const hum = ctx.createOscillator();
      const humGain = ctx.createGain();
      hum.type = "sine";
      hum.frequency.setValueAtTime(100, now + 0.06);
      humGain.gain.setValueAtTime(0.025, now + 0.06);
      humGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.65);
      hum.connect(humGain);
      humGain.connect(ctx.destination);
      hum.start(now + 0.06);
      hum.stop(now + 0.68);
    }

    setTimeout(() => void ctx.close().catch(() => {}), 850);
  } catch {
    // Ignore if autoplay audio blocked
  }
}

export function VintageLightSwitch({
  theme,
  onThemeChange,
}: VintageLightSwitchProps) {
  const isLightOn = theme === "light";
  const [switchDown, setSwitchDown] = useState<boolean>(isLightOn);
  const [bulbIntensity, setBulbIntensity] = useState<number>(isLightOn ? 1 : 0);
  const [screenFlash, setScreenFlash] = useState<number>(0);
  const [flashColor, setFlashColor] = useState<"warm" | "dim">("warm");
  const [isFlickering, setIsFlickering] = useState<boolean>(false);
  const timersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);

  const clearTimers = useCallback(() => {
    timersRef.current.forEach((t) => clearTimeout(t));
    timersRef.current = [];
  }, []);

  useEffect(() => {
    return () => clearTimers();
  }, [clearTimers]);

  // Sync visual bulb when theme is changed externally
  useEffect(() => {
    if (!isFlickering) {
      queueMicrotask(() => {
        setSwitchDown(theme === "light");
        setBulbIntensity(theme === "light" ? 1 : 0);
      });
    }
  }, [theme, isFlickering]);

  const handleToggle = () => {
    clearTimers();
    const turningOn = theme === "dark";
    setSwitchDown(turningOn);
    playMechanicalClick(turningOn);

    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (reducedMotion) {
      setBulbIntensity(turningOn ? 1 : 0);
      setScreenFlash(0);
      onThemeChange(turningOn ? "light" : "dark");
      return;
    }

    setIsFlickering(true);

    if (turningOn) {
      // Classic Indian "bijli bhukbhuk" 4-stage power flicker before full light!
      setFlashColor("warm");
      const sequence: Array<{
        at: number;
        bulb: number;
        flash: number;
        commitLight?: boolean;
        done?: boolean;
      }> = [
        { at: 0, bulb: 0.42, flash: 0.24 }, // Flicker 1 ON
        { at: 95, bulb: 0.04, flash: 0.02 }, // Dip 1
        { at: 185, bulb: 0.75, flash: 0.44 }, // Flicker 2 ON
        { at: 280, bulb: 0.08, flash: 0.04 }, // Dip 2
        { at: 375, bulb: 0.94, flash: 0.66 }, // Flicker 3 bright surge
        { at: 465, bulb: 0.2, flash: 0.1 }, // Dip 3
        { at: 550, bulb: 1.0, flash: 0.82, commitLight: true }, // Bijli stabilized! Light Mode ON
        { at: 730, bulb: 1.0, flash: 0.18 }, // Smooth warm settle
        { at: 920, bulb: 1.0, flash: 0, done: true },
      ];

      for (const step of sequence) {
        timersRef.current.push(
          setTimeout(() => {
            setBulbIntensity(step.bulb);
            setScreenFlash(step.flash);
            if (step.commitLight) onThemeChange("light");
            if (step.done) setIsFlickering(false);
          }, step.at)
        );
      }
    } else {
      // Realistic power-cut tungsten dim flicker (Light -> Dark Mode)
      setFlashColor("dim");
      const sequence: Array<{
        at: number;
        bulb: number;
        flash: number;
        commitDark?: boolean;
        done?: boolean;
      }> = [
        { at: 0, bulb: 0.52, flash: 0.35 },
        { at: 90, bulb: 0.12, flash: 0.62 },
        { at: 175, bulb: 0.35, flash: 0.3 },
        { at: 265, bulb: 0.04, flash: 0.72, commitDark: true },
        { at: 380, bulb: 0, flash: 0.25 },
        { at: 520, bulb: 0, flash: 0, done: true },
      ];

      for (const step of sequence) {
        timersRef.current.push(
          setTimeout(() => {
            setBulbIntensity(step.bulb);
            setScreenFlash(step.flash);
            if (step.commitDark) onThemeChange("dark");
            if (step.done) setIsFlickering(false);
          }, step.at)
        );
      }
    }
  };

  return (
    <>
      <div
        className="sb-vintage-rig"
        title={
          isLightOn
            ? "Switch OFF bulb for Dark Mode"
            : "Switch ON vintage bulb for Light Mode"
        }
      >
        {/* Old-school Bakelite/Ivory Switchboard */}
        <button
          id="btn-theme-toggle"
          type="button"
          className={`sb-switchboard ${switchDown ? "is-on" : ""}`}
          onClick={handleToggle}
          aria-pressed={switchDown}
          aria-label={
            switchDown
              ? "Light switch ON (Light Mode). Click to switch OFF for Dark Mode."
              : "Light switch OFF (Dark Mode). Click to switch ON for Light Mode."
          }
        >
          <span className="sb-screw sb-screw-tl" aria-hidden="true" />
          <span className="sb-screw sb-screw-tr" aria-hidden="true" />
          <span className="sb-screw sb-screw-bl" aria-hidden="true" />
          <span className="sb-screw sb-screw-br" aria-hidden="true" />

          <span className="sb-switch-well" aria-hidden="true">
            <span className="sb-rocker">
              <span className="sb-rocker-dot" />
            </span>
          </span>
          <span className="sb-switch-tag mono" aria-hidden="true">
            {switchDown ? "ON" : "OFF"}
          </span>
        </button>

        {/* Curved Vintage Electric Wire + Hanging Tungsten Bulb */}
        <div
          className="sb-wire-bulb-wrap"
          aria-hidden="true"
          style={
            {
              "--bulb-glow": bulbIntensity,
            } as React.CSSProperties
          }
        >
          <svg
            className="sb-wire-svg"
            viewBox="0 0 64 46"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            {/* Braided vintage twin-wire looping from switchboard to bulb holder */}
            <path
              d="M 0 18 C 16 18, 22 4, 34 4 C 45 4, 46 8, 46 13"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
            />
            <path
              d="M 0 21 C 17 21, 23 7, 34 7 C 43 7, 46 10, 46 14"
              stroke="currentColor"
              strokeWidth="1.2"
              strokeDasharray="3 3"
              opacity="0.55"
            />

            {/* Brass Edison Socket Holder */}
            <rect
              x="40.5"
              y="12"
              width="11"
              height="6.5"
              rx="1.8"
              fill="#B68B40"
              stroke="#6F511D"
              strokeWidth="1"
            />
            <line
              x1="41.5"
              y1="14.5"
              x2="50.5"
              y2="14.5"
              stroke="#E6C37A"
              strokeWidth="0.9"
            />

            {/* Warm radial halo around lit bulb */}
            <circle
              cx="46"
              cy="28"
              r="16"
              fill="#FFD55A"
              opacity={bulbIntensity * 0.42}
            />

            {/* Glass Bulb */}
            <path
              d="M 41.5 18.5 C 37 21.5, 36.5 29.5, 40.5 34 C 42 35.8, 42.5 37.5, 46 37.5 C 49.5 37.5, 50 35.8, 51.5 34 C 55.5 29.5, 55 21.5, 50.5 18.5 Z"
              fill={
                bulbIntensity > 0.05
                  ? `rgba(255, 238, 155, ${0.28 + bulbIntensity * 0.68})`
                  : "rgba(148, 163, 184, 0.14)"
              }
              stroke={
                bulbIntensity > 0.1
                  ? `rgba(255, 214, 92, ${0.55 + bulbIntensity * 0.45})`
                  : "rgba(148, 163, 184, 0.45)"
              }
              strokeWidth="1.3"
            />

            {/* Coiled Tungsten Filament */}
            <path
              d="M 43.5 19 L 44.3 25 L 45.4 23.2 L 46.5 25.4 L 47.6 23.2 L 48.5 25 L 48.5 19"
              stroke={bulbIntensity > 0.08 ? "#FFF9D6" : "#64748B"}
              strokeWidth={bulbIntensity > 0.2 ? "1.6" : "1.1"}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
      </div>

      {/* Full-Screen "Bijli Bhukbhuk" Power Flicker Wash */}
      {screenFlash > 0 && (
        <div
          className="sb-bijli-overlay"
          aria-hidden="true"
          style={{
            opacity: screenFlash,
            background:
              flashColor === "warm"
                ? "radial-gradient(circle at 82% 8%, rgba(255, 245, 190, 0.96) 0%, rgba(255, 224, 128, 0.72) 45%, rgba(255, 210, 96, 0.52) 100%)"
                : "radial-gradient(circle at 82% 8%, rgba(24, 20, 14, 0.75) 0%, rgba(6, 8, 12, 0.92) 70%)",
          }}
        />
      )}
    </>
  );
}
