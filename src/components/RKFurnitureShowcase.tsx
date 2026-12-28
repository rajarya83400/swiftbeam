"use client";

import React, { useRef, useState } from "react";
import {
  ArrowRight,
  Award,
  Check,
  Copy,
  ShieldCheck,
  Sparkles,
  Tag,
  X,
} from "lucide-react";

interface RKFurnitureShowcaseProps {
  onCopyOfferCode?: (code: string) => void;
  variant?: "full" | "mini";
}

const SHADI_SET_ITEMS = [
  { title: "King-Size Box Bed", detail: "Seasoned hardwood + hydraulic/box storage" },
  { title: "Heavy-Gauge Steel Almirah", detail: "Full mirror, powder-coated rustproof finish" },
  { title: "Designer Dressing Table", detail: "Wide mirror, cosmetics storage & matching stool" },
  { title: "3-Seater Modern Sofa", detail: "High-density foam + premium fabric upholstery" },
  { title: "Center Coffee Table", detail: "Matching wood-grain finish & lower shelf" },
  { title: "Direct Factory Warranty", detail: "Custom polish shade & doorstep delivery support" },
];

const SHOWROOM_COLLECTIONS = [
  {
    id: "shadi",
    label: "Shadi Set @ ₹39,000",
    price: "₹39,000",
    subtitle: "Complete Wedding Home Combo — Best Value Factory Package",
    items: SHADI_SET_ITEMS,
  },
  {
    id: "steel",
    label: "Steel Almirah & Boxes",
    price: "Factory Direct",
    subtitle: "Heavy-gauge Tata/Jindal grade steel cupboards, lockers & trunks",
    items: [
      { title: "2-Door & 3-Door Almirahs", detail: "Mirror front, hidden locker & bangle stand" },
      { title: "Powder-Coated Finish", detail: "Scratch-resistant multi-coat glossy/matte paint" },
      { title: "Heavy Steel Trunks", detail: "Reinforced wedding storage boxes in all sizes" },
      { title: "Custom Color Matching", detail: "Ivory, walnut, maroon, champagne & matte grey" },
    ],
  },
  {
    id: "wood",
    label: "Designer Wood Beds & Sofas",
    price: "Custom Made",
    subtitle: "Crafted teak, sheesham & engineered wood beds, dining & sofa sets",
    items: [
      { title: "Tufted & Box Beds", detail: "Queen & King size with deep under-bed storage" },
      { title: "L-Shape & 5-Seater Sofas", detail: "Solid frame + stain-resistant luxury fabrics" },
      { title: "4 & 6 Seater Dining Sets", detail: "Tempered glass or marble-top solid wood frames" },
      { title: "Showroom Custom Orders", detail: "Built to your room size & preferred polish" },
    ],
  },
];

export function RKFurnitureShowcase({
  onCopyOfferCode,
  variant = "full",
}: RKFurnitureShowcaseProps) {
  const cardRef = useRef<HTMLElement | null>(null);
  const modalRef = useRef<HTMLDialogElement | null>(null);
  const [activeTab, setActiveTab] = useState<string>("shadi");
  const [copied, setCopied] = useState(false);

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const el = cardRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;
    el.style.setProperty("--mouse-x", `${x.toFixed(1)}%`);
    el.style.setProperty("--mouse-y", `${y.toFixed(1)}%`);
  };

  const openModal = () => {
    const dialog = modalRef.current;
    if (dialog && !dialog.open) {
      dialog.showModal();
    }
  };

  const handleCopyCode = () => {
    const code = "RKSHADI39";
    navigator.clipboard?.writeText(code).catch(() => {});
    setCopied(true);
    onCopyOfferCode?.(code);
    setTimeout(() => setCopied(false), 2000);
  };

  const currentCollection =
    SHOWROOM_COLLECTIONS.find((c) => c.id === activeTab) ||
    SHOWROOM_COLLECTIONS[0];

  const modalMarkup = (
    <dialog
      ref={modalRef}
      id={variant === "full" ? "dialog-rk-furniture-full" : "dialog-rk-furniture-mini"}
      className="sb-dialog is-rk-modal"
      aria-labelledby={`rk-modal-title-${variant}`}
    >
      <div className="rk-modal-hero">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/rk-furniture-shadi-set.jpg"
          alt="RK Furniture & Steel luxury wedding Shadi furniture set showroom"
        />
        <div className="rk-modal-hero-fade" aria-hidden="true" />
        <button
          type="button"
          className="sb-icon-btn"
          aria-label="Close RK Furniture & Steel offer details"
          onClick={() => modalRef.current?.close()}
          autoFocus
          style={{
            position: "absolute",
            top: 14,
            right: 14,
            background: "rgba(20,15,11,0.78)",
            borderColor: "rgba(212,163,89,0.35)",
            color: "#f8f3ea",
          }}
        >
          <X size={16} />
        </button>
        <div
          style={{
            position: "absolute",
            left: 24,
            bottom: 14,
            display: "flex",
            flexDirection: "column",
            gap: 2,
          }}
        >
          <span
            style={{
              fontSize: "0.7rem",
              fontWeight: 700,
              letterSpacing: "0.1em",
              textTransform: "uppercase",
              color: "var(--rk-brass-bright)",
            }}
          >
            RK Furniture &amp; Steel • Direct Factory Showroom
          </span>
          <h1
            id={`rk-modal-title-${variant}`}
            style={{
              margin: 0,
              fontSize: "1.45rem",
              fontWeight: 700,
              color: "#ffffff",
            }}
          >
            Complete Shadi Set @{" "}
            <span className="mono" style={{ color: "var(--rk-brass-bright)" }}>
              ₹39,000
            </span>
          </h1>
        </div>
      </div>

      <div className="rk-modal-body">
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {SHOWROOM_COLLECTIONS.map((col) => (
            <button
              key={col.id}
              type="button"
              className="sb-btn sb-btn-sm"
              onClick={() => setActiveTab(col.id)}
              style={{
                background:
                  activeTab === col.id ? "var(--rk-brass)" : "var(--rk-surface)",
                color: activeTab === col.id ? "#16110d" : "var(--rk-cream)",
                borderColor: "rgba(212,163,89,0.28)",
              }}
            >
              {col.label}
            </button>
          ))}
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 8,
          }}
        >
          <p style={{ margin: 0, fontSize: "0.88rem", color: "var(--rk-muted)" }}>
            {currentCollection.subtitle}
          </p>
          <span
            className="mono"
            style={{
              fontSize: "1.05rem",
              fontWeight: 700,
              color: "var(--rk-brass-bright)",
            }}
          >
            {currentCollection.price}
          </span>
        </div>

        <div className="rk-package-list">
          {currentCollection.items.map((item) => (
            <div key={item.title} className="rk-package-item">
              <ShieldCheck
                size={16}
                style={{ color: "var(--rk-brass-bright)", flexShrink: 0 }}
              />
              <div>
                <div style={{ fontWeight: 600, color: "#ffffff" }}>
                  {item.title}
                </div>
                <div style={{ fontSize: "0.75rem", color: "var(--rk-muted)" }}>
                  {item.detail}
                </div>
              </div>
            </div>
          ))}
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 12,
            paddingTop: 6,
            borderTop: "1px solid rgba(212,163,89,0.2)",
          }}
        >
          <div style={{ fontSize: "0.8rem", color: "var(--rk-muted)" }}>
            Mention code{" "}
            <strong
              className="mono"
              style={{ color: "var(--rk-brass-bright)" }}
            >
              RKSHADI39
            </strong>{" "}
            at RK Furniture &amp; Steel for priority delivery &amp; Shadi Set
            pricing.
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button
              type="button"
              className="sb-btn sb-btn-brass sb-btn-sm"
              onClick={handleCopyCode}
            >
              {copied ? <Check size={14} /> : <Copy size={14} />}
              {copied ? "Code Copied" : "Copy Offer Code"}
            </button>
            <button
              type="button"
              className="sb-btn sb-btn-sm"
              style={{
                background: "var(--rk-surface)",
                color: "var(--rk-cream)",
                borderColor: "rgba(212,163,89,0.28)",
              }}
              onClick={() => modalRef.current?.close()}
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );

  if (variant === "mini") {
    return (
      <>
        <aside className="rk-mini-strip" aria-label="Sponsored partner RK Furniture and Steel">
          <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/rk-furniture-shadi-set.jpg"
              alt="RK Furniture & Steel Shadi Set"
              className="rk-mini-thumb"
            />
            <div style={{ minWidth: 0 }}>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  fontSize: "0.7rem",
                  fontWeight: 700,
                  letterSpacing: "0.08em",
                  textTransform: "uppercase",
                  color: "var(--rk-brass-bright)",
                }}
              >
                <Sparkles size={11} />
                Sponsored Partner • RK Furniture &amp; Steel
              </div>
              <div style={{ fontSize: "0.86rem", fontWeight: 600, color: "#ffffff" }}>
                Buy Furniture at RK Furniture &amp; Steel — Complete Shadi Set @{" "}
                <span className="mono" style={{ color: "var(--rk-brass-bright)" }}>
                  ₹39,000
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            className="sb-btn sb-btn-brass sb-btn-sm"
            onClick={openModal}
          >
            View Shadi Set
            <ArrowRight size={14} />
          </button>
        </aside>
        {modalMarkup}
      </>
    );
  }

  return (
    <>
      <section
        id="rk-furniture-partner"
        ref={cardRef}
        className="rk-showcase sb-reveal"
        aria-label="Featured Partner: RK Furniture and Steel Shadi Set Offer"
        onPointerMove={handlePointerMove}
      >
        <div className="rk-showcase-sheen" aria-hidden="true" />

        <div className="rk-visual-pane">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/rk-furniture-shadi-set.jpg"
            alt="RK Furniture and Steel complete Shadi Set featuring teak wood bed, steel almirah, dressing table, sofa and center table"
          />
          <div className="rk-visual-overlay" aria-hidden="true" />

          <div className="rk-price-stamp">
            <span className="rk-price-label">Complete Shadi Set</span>
            <span className="rk-price-value mono">₹39,000</span>
          </div>
        </div>

        <div className="rk-content-pane">
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div className="rk-kicker">
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <Award size={14} />
                RK Furniture &amp; Steel
              </span>
              <span className="rk-ad-tag">SPONSORED</span>
            </div>

            <h2 className="rk-heading">
              Buy Furniture at RK Furniture &amp; Steel — Shadi Set @{" "}
              <span className="mono" style={{ color: "var(--rk-brass-bright)" }}>
                ₹39,000
              </span>
            </h2>

            <p className="rk-copy">
              Upgrade your home or wedding gifting with direct-from-factory wood
              &amp; heavy-gauge steel furniture. Built for lifelong durability,
              luxury polish finish, and unbeatable Shadi package value.
            </p>

            <div className="rk-items-grid">
              <span className="rk-item-chip">King Box Bed</span>
              <span className="rk-item-chip">Heavy Steel Almirah</span>
              <span className="rk-item-chip">Backlit Dressing Table</span>
              <span className="rk-item-chip">3-Seater Sofa</span>
              <span className="rk-item-chip">Center Table</span>
            </div>
          </div>

          <div className="rk-cta-row">
            <button
              id="btn-rk-explore-offer"
              type="button"
              className="sb-btn sb-btn-brass"
              onClick={openModal}
            >
              Explore Shadi Set @ ₹39,000
              <ArrowRight size={16} />
            </button>

            <button
              id="btn-rk-copy-code"
              type="button"
              className="sb-btn sb-btn-sm"
              style={{
                background: "var(--rk-surface)",
                color: "var(--rk-cream)",
                borderColor: "rgba(212,163,89,0.3)",
                padding: "10px 14px",
              }}
              onClick={handleCopyCode}
            >
              {copied ? <Check size={14} /> : <Tag size={14} />}
              {copied ? "Copied RKSHADI39" : "Code: RKSHADI39"}
            </button>
          </div>
        </div>
      </section>
      {modalMarkup}
    </>
  );
}
