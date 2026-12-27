"use client";

import React, { useRef } from "react";

interface KeyInputProps {
  value: string;
  onChange: (next: string) => void;
  onSubmit: () => void;
  disabled?: boolean;
}

export function KeyInput({
  value,
  onChange,
  onSubmit,
  disabled = false,
}: KeyInputProps) {
  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const digits = [0, 1, 2, 3].map((idx) => value[idx] ?? "");

  const updateDigit = (index: number, raw: string) => {
    const cleaned = raw.replace(/\D/g, "");
    if (!cleaned) {
      const next = [...digits];
      next[index] = "";
      onChange(next.join("").slice(0, 4));
      return;
    }

    // Handle pasting or typing multiple digits
    const next = [...digits];
    let cursor = index;
    for (const ch of cleaned) {
      if (cursor >= 4) break;
      next[cursor] = ch;
      cursor += 1;
    }
    const joined = next.join("").slice(0, 4);
    onChange(joined);

    if (cursor < 4) {
      inputRefs.current[cursor]?.focus();
    } else {
      inputRefs.current[3]?.focus();
    }
  };

  const handleKeyDown = (
    index: number,
    e: React.KeyboardEvent<HTMLInputElement>
  ) => {
    if (e.key === "Backspace") {
      if (digits[index]) {
        const next = [...digits];
        next[index] = "";
        onChange(next.join(""));
      } else if (index > 0) {
        const next = [...digits];
        next[index - 1] = "";
        onChange(next.join(""));
        inputRefs.current[index - 1]?.focus();
      }
      e.preventDefault();
    } else if (e.key === "ArrowLeft" && index > 0) {
      inputRefs.current[index - 1]?.focus();
      e.preventDefault();
    } else if (e.key === "ArrowRight" && index < 3) {
      inputRefs.current[index + 1]?.focus();
      e.preventDefault();
    } else if (e.key === "Enter" && value.length === 4) {
      onSubmit();
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 4);
    if (!pasted) return;
    onChange(pasted);
    const focusIdx = Math.min(3, pasted.length);
    inputRefs.current[focusIdx]?.focus();
  };

  return (
    <div
      className="sb-otp-group"
      role="group"
      aria-label="4-digit security key"
    >
      {digits.map((digit, index) => (
        <input
          key={index}
          id={`security-key-digit-${index + 1}`}
          ref={(el) => {
            inputRefs.current[index] = el;
          }}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete={index === 0 ? "one-time-code" : "off"}
          aria-label={`Security key digit ${index + 1} of 4`}
          className="sb-otp-input mono"
          maxLength={4}
          value={digit}
          disabled={disabled}
          onChange={(e) => updateDigit(index, e.target.value)}
          onKeyDown={(e) => handleKeyDown(index, e)}
          onPaste={handlePaste}
          onFocus={(e) => e.currentTarget.select()}
        />
      ))}
    </div>
  );
}
