"use client";

import React from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Download,
  FileArchive,
  HardDrive,
  Pause,
  Play,
  ShieldCheck,
  X,
} from "lucide-react";
import { formatBytes, formatEta, formatSpeed } from "@/lib/device";
import type { TransferItemState } from "@/lib/types";

interface TransferListProps {
  items: TransferItemState[];
  isPaused: boolean;
  isZipping: boolean;
  onTogglePause: () => void;
  onCancelFile: (fileId: number) => void;
  onDownloadFile: (fileId: number) => void;
  onDownloadAllZip: () => void;
}

export function TransferList({
  items,
  isPaused,
  isZipping,
  onTogglePause,
  onCancelFile,
  onDownloadFile,
  onDownloadAllZip,
}: TransferListProps) {
  if (items.length === 0) return null;

  const activeItems = items.filter(
    (i) => i.status === "transferring" || i.status === "paused" || i.status === "queued"
  );
  const totalSpeedBps = items.reduce(
    (acc, i) => (i.status === "transferring" ? acc + i.speedBps : acc),
    0
  );
  const totalBytes = items.reduce((acc, i) => acc + i.size, 0);
  const transferredBytes = items.reduce(
    (acc, i) => acc + Math.min(i.size, i.bytesTransferred),
    0
  );
  const completedDownloadable = items.filter(
    (i) =>
      i.direction === "incoming" &&
      i.status === "completed" &&
      !i.savedToDiskDirectly &&
      i.hasBlobOrOpfs
  );

  return (
    <section aria-label="Active and completed transfers" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div className="sb-transfer-header">
        <div className="sb-transfer-stats">
          <span className="sb-speed-readout mono" aria-live="polite">
            {activeItems.length > 0 ? formatSpeed(totalSpeedBps) : "Transfer Ready"}
          </span>
          <span style={{ fontSize: "0.84rem", color: "var(--ink-secondary)" }} className="mono">
            {formatBytes(transferredBytes)} / {formatBytes(totalBytes)} ({items.length}{" "}
            {items.length === 1 ? "item" : "items"})
          </span>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          {activeItems.length > 0 && (
            <button
              id="btn-toggle-pause"
              type="button"
              className="sb-btn sb-btn-secondary sb-btn-sm"
              onClick={onTogglePause}
            >
              {isPaused ? <Play size={14} /> : <Pause size={14} />}
              {isPaused ? "Resume" : "Pause"}
            </button>
          )}

          {completedDownloadable.length >= 2 && (
            <button
              id="btn-download-all-zip"
              type="button"
              className="sb-btn sb-btn-primary sb-btn-sm"
              onClick={onDownloadAllZip}
              disabled={isZipping}
            >
              <FileArchive size={14} />
              {isZipping
                ? "Packing ZIP..."
                : `Download All (${completedDownloadable.length}) .ZIP`}
            </button>
          )}
        </div>
      </div>

      <div className="sb-transfer-list">
        {items.map((item) => {
          const pct =
            item.size > 0
              ? Math.min(100, Math.round((item.bytesTransferred / item.size) * 100))
              : item.status === "completed"
                ? 100
                : 0;
          const isIndeterminate = item.status === "verifying";
          const progressClass = `sb-progress ${
            item.status === "completed"
              ? "is-complete"
              : item.status === "failed" || item.status === "cancelled"
                ? "is-error"
                : ""
          }`;

          return (
            <article key={item.id} className="sb-transfer-item">
              <div className="sb-transfer-top">
                <div className="sb-file-title-wrap">
                  {item.direction === "outgoing" ? (
                    <ArrowUpRight size={17} style={{ color: "var(--accent)", flexShrink: 0 }} />
                  ) : (
                    <ArrowDownLeft size={17} style={{ color: "var(--amber)", flexShrink: 0 }} />
                  )}
                  <div style={{ minWidth: 0 }}>
                    <div className="sb-file-name" title={item.relativePath}>
                      {item.relativePath}
                    </div>
                    <div className="sb-file-sub mono">
                      <span>
                        {formatBytes(item.bytesTransferred)} / {formatBytes(item.size)}
                      </span>
                      {item.status === "transferring" && (
                        <>
                          <span>•</span>
                          <span>{formatSpeed(item.speedBps)}</span>
                          <span>•</span>
                          <span>ETA {formatEta(item.etaSeconds)}</span>
                        </>
                      )}
                      {item.status === "completed" &&
                        item.startedAt &&
                        item.completedAt && (
                          <span>
                            • Done in{" "}
                            {Math.max(
                              0.1,
                              (item.completedAt - item.startedAt) / 1000
                            ).toFixed(1)}
                            s
                          </span>
                        )}
                      {item.status === "queued" && <span>• Queued</span>}
                      {item.status === "paused" && <span>• Paused</span>}
                      {item.status === "verifying" && <span>• Verifying CRC-32...</span>}
                      {item.status === "cancelled" && <span>• Cancelled</span>}
                      {item.status === "failed" && (
                        <span style={{ color: "var(--danger)" }}>
                          • {item.error || "Failed"}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
                  {item.status === "completed" && item.verified && (
                    <span
                      className="sb-badge sb-badge-success"
                      title={item.checksum ? `CRC-32: ${item.checksum}` : "Verified"}
                    >
                      <ShieldCheck size={13} />
                      Verified
                    </span>
                  )}

                  {item.status === "completed" &&
                    item.direction === "incoming" &&
                    item.savedToDiskDirectly && (
                      <span className="sb-badge sb-badge-neutral">
                        <HardDrive size={13} />
                        Saved to Folder
                      </span>
                    )}

                  {item.status === "completed" &&
                    item.direction === "incoming" &&
                    !item.savedToDiskDirectly &&
                    item.hasBlobOrOpfs && (
                      <button
                        type="button"
                        className="sb-btn sb-btn-primary sb-btn-sm"
                        onClick={() => onDownloadFile(item.id)}
                      >
                        <Download size={14} />
                        Save
                      </button>
                    )}

                  {item.status === "completed" && item.direction === "outgoing" && (
                    <span className="sb-badge sb-badge-success">
                      <CheckCircle2 size={13} />
                      Sent
                    </span>
                  )}

                  {(item.status === "queued" ||
                    item.status === "transferring" ||
                    item.status === "paused") && (
                    <button
                      type="button"
                      className="sb-icon-btn"
                      aria-label={`Cancel transfer of ${item.name}`}
                      onClick={() => onCancelFile(item.id)}
                      style={{ width: 30, height: 30 }}
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
              </div>

              <progress
                className={progressClass}
                max={100}
                value={isIndeterminate ? undefined : pct}
                aria-label={`Transfer progress for ${item.name}`}
              />
            </article>
          );
        })}
      </div>
    </section>
  );
}
