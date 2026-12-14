import { useState, useEffect, useRef, useCallback } from "react";
import QRCode from "qrcode";
import { analyzeContent, mergeWithAi, type AnalysisResult, type Indicator } from "./analyzer";
import { fetchAiReview } from "./ai";
import GeminiPanel from "./GeminiPanel";
import { pastedScanName } from "./scanName";
import { trackScanStarted, trackScanCompleted, trackResultLeft, type ResultRiskLevel } from "./analytics";

// ─── Types ───────────────────────────────────────────────────────────────────
type View = "login" | "mfa" | "upload" | "scanning" | "high-risk" | "suspicious" | "safe" | "incomplete" | "history" | "alerts" | "settings";
type ScanResult = "high-risk" | "suspicious" | "safe" | "incomplete";
type UploadTab = "file" | "text";
type FontSize = "standard" | "large" | "xl";

type CurrentUser = {
  id: number;
  name: string;
  email: string;
  role: string;
  avatar: string | null;
  totpEnabled: boolean;
};

interface AppSettings {
  fontSize: FontSize;
  highContrast: boolean;
  reduceMotion: boolean;
}

// ─── Static data ─────────────────────────────────────────────────────────────
const HISTORY_ITEMS = [
  { name: "invoice_Q3_2026.pdf", status: "high-risk", date: "11 Sep 2026, 09:14", user: "Sarah Kim", size: "214 KB" },
  { name: "welcome_offer.eml", status: "high-risk", date: "11 Sep 2026, 08:57", user: "Sarah Kim", size: "38 KB" },
  { name: "board_minutes_sept.docx", status: "safe", date: "11 Sep 2026, 08:02", user: "Sarah Kim", size: "1.1 MB" },
  { name: "shipping_update.msg", status: "safe", date: "10 Sep 2026, 17:44", user: "Sarah Kim", size: "61 KB" },
  { name: "password_reset.eml", status: "high-risk", date: "10 Sep 2026, 14:20", user: "Sarah Kim", size: "29 KB" },
  { name: "hr_policy_update.pdf", status: "safe", date: "10 Sep 2026, 11:06", user: "Sarah Kim", size: "445 KB" },
  { name: "urgent_wire_transfer.msg", status: "high-risk", date: "9 Sep 2026, 16:33", user: "Sarah Kim", size: "52 KB" },
];

const ALERT_ITEMS = [
  {
    id: 1,
    title: "High-risk email detected on shared mailbox",
    detail: "finance@acme.com received a phishing attempt impersonating CFO. File: wire_transfer_auth.eml",
    severity: "critical",
    time: "2 min ago",
    read: false,
  },
  {
    id: 2,
    title: "3 employees scanned the same phishing email",
    detail: "Coordinated phishing campaign detected. 3 users submitted invoice_Q3_2026.pdf within 10 minutes.",
    severity: "high",
    time: "18 min ago",
    read: false,
  },
  {
    id: 3,
    title: "New phishing domain spoofing your brand",
    detail: "acme-secure-login.net was registered 6 days ago and is being used in active phishing campaigns.",
    severity: "high",
    time: "1 hr ago",
    read: false,
  },
  {
    id: 4,
    title: "DMARC policy weakened — action recommended",
    detail: "Your DMARC policy changed from p=reject to p=none at 03:12 UTC. Review your DNS records.",
    severity: "medium",
    time: "6 hr ago",
    read: true,
  },
  {
    id: 5,
    title: "Monthly summary: 23 scans, 7 threats blocked",
    detail: "August 2026 report is ready. Threat rate: 30%. Top vector: domain impersonation.",
    severity: "info",
    time: "Yesterday",
    read: true,
  },
];

// ─── Icons (inline SVG wrappers) ─────────────────────────────────────────────
const Icon = {
  upload: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="17 8 12 3 7 8" /><line x1="12" y1="3" x2="12" y2="15" /></svg>,
  clock: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" /></svg>,
  bell: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.73 21a2 2 0 0 1-3.46 0" /></svg>,
  settings: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06-.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" /></svg>,
  check: <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>,
  chevronRight: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 18 15 12 9 6" /></svg>,
  chevronLeft: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6" /></svg>,
  file: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /></svg>,
  shield: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /></svg>,
  warning: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" /><line x1="12" y1="9" x2="12" y2="13" /><line x1="12" y1="17" x2="12.01" y2="17" /></svg>,
  shieldCheck: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /><polyline points="9 12 11 14 15 10" /></svg>,
  info: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" /></svg>,
  phone: <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07A19.5 19.5 0 0 1 4.69 12 19.79 19.79 0 0 1 1.61 3.43 2 2 0 0 1 3.6 1.25h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L7.91 8.37a16 16 0 0 0 6 6l1.27-.9a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z" /></svg>,
  eye: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" /><circle cx="12" cy="12" r="3" /></svg>,
  eyeOff: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" /><line x1="1" y1="1" x2="23" y2="23" /></svg>,
  logout: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><polyline points="16 17 21 12 16 7" /><line x1="21" y1="12" x2="9" y2="12" /></svg>,
};

// ─── Helpers ─────────────────────────────────────────────────────────────────
function StatusBadge({ status }: { status: string }) {
  if (status === "high-risk") {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold" style={{ background: "#FEE2E2", color: "#B91C1C", border: "1px solid #FECACA" }}>
        <span className="w-1.5 h-1.5 rounded-full" style={{ background: "#DC2626" }} aria-hidden />
        High Risk
      </span>
    );
  }
  if (status === "suspicious") {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold" style={{ background: "#FFFBEB", color: "#92400E", border: "1px solid #FDE68A" }}>
        <span className="w-1.5 h-1.5 rounded-full" style={{ background: "#B45309" }} aria-hidden />
        Suspicious
      </span>
    );
  }
  if (status !== "safe") {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold" style={{ background: "#F1F5F9", color: "#475569", border: "1px solid #E2E8F0" }}>
        <span className="w-1.5 h-1.5 rounded-full" style={{ background: "#64748B" }} aria-hidden />
        Check incomplete
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold" style={{ background: "#D1FAE5", color: "#065F46", border: "1px solid #BBF7D0" }}>
      <span className="w-1.5 h-1.5 rounded-full" style={{ background: "#059669" }} aria-hidden />
      Safe
    </span>
  );
}

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className="relative flex-shrink-0 rounded-full transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
      style={{ width: 44, height: 24, background: checked ? "#2563EB" : "#CBD5E1" }}
    >
      <span
        className="absolute top-0.5 left-0.5 rounded-full bg-white shadow transition-transform duration-200"
        style={{ width: 20, height: 20, transform: checked ? "translateX(20px)" : "translateX(0)" }}
      />
    </button>
  );
}

// ─── Toast ───────────────────────────────────────────────────────────────────
function Toast({ message, type, onDismiss }: { message: string; type: "success" | "error" | "info"; onDismiss: () => void }) {
  useEffect(() => {
    const t = setTimeout(onDismiss, 4000);
    return () => clearTimeout(t);
  }, [onDismiss]);

  const colors = {
    success: { bg: "#F0FDF4", border: "#BBF7D0", text: "#065F46", icon: "#059669" },
    error: { bg: "#FFF5F5", border: "#FECACA", text: "#991B1B", icon: "#DC2626" },
    info: { bg: "#EFF6FF", border: "#DBEAFE", text: "#1E40AF", icon: "#3B82F6" },
  }[type];

  return (
    <div
      role="alert"
      className="ps-toast fixed bottom-6 right-6 z-50 flex items-center gap-3 px-5 py-4 rounded-2xl shadow-xl"
      style={{ background: colors.bg, border: `1.5px solid ${colors.border}`, maxWidth: 360 }}
    >
      <span style={{ color: colors.icon }} aria-hidden>
        {type === "success" ? <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /><polyline points="9 12 11 14 15 10" /></svg>
          : type === "error" ? Icon.warning
            : Icon.info}
      </span>
      <p className="text-sm font-semibold flex-1" style={{ color: colors.text }}>{message}</p>
      <button onClick={onDismiss} aria-label="Dismiss notification" style={{ color: colors.icon }}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
      </button>
    </div>
  );
}

// ─── Sidebar ─────────────────────────────────────────────────────────────────
const NAV_ITEMS = [
  { id: "upload", label: "Upload", icon: Icon.upload },
  { id: "history", label: "Scan History", icon: Icon.clock },
  { id: "alerts", label: "Alerts", icon: Icon.bell },
  { id: "settings", label: "Settings", icon: Icon.settings },
];

function Sidebar({
  activeNav, onNav, onLogout, hc, currentUser,
}: {
  activeNav: string;
  onNav: (id: string) => void;
  onLogout: () => void;
  hc: boolean;
  currentUser: CurrentUser | null;
}) {
  const bg = hc ? "#000000" : "#0F172A";
  const border = hc ? "rgba(255,255,255,0.2)" : "rgba(255,255,255,0.06)";

  return (
    <aside
      className="ps-sidebar fixed left-0 top-0 bottom-0 flex flex-col z-20"
      style={{ width: 240, background: bg, borderRight: `1px solid ${border}` }}
    >
      {/* Logo */}
      <div className="px-5 pt-6 pb-5" style={{ borderBottom: `1px solid ${border}` }}>
        <button
          type="button"
          onClick={() => onNav("upload")}
          aria-label="PhishScan home"
          className="flex items-center gap-3 text-left rounded-lg cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
        >
          <span className="flex items-center justify-center rounded-xl" style={{ width: 38, height: 38, background: "linear-gradient(135deg,#2563EB 0%,#1D4ED8 100%)" }}>
            <span style={{ color: "white" }}>{Icon.shield}</span>
          </span>
          <span className="block">
            <span className="block font-bold text-base leading-tight tracking-tight" style={{ color: "white" }}>PhishScan</span>
            <span className="block text-xs font-medium" style={{ color: "#94A3B8" }}>Email Security</span>
          </span>
        </button>
      </div>

      {/* Nav */}
      <nav className="flex-1 px-3 py-4 overflow-y-auto" aria-label="Main navigation">
        <p className="px-3 mb-2 text-xs font-semibold uppercase tracking-widest" style={{ color: "#94A3B8" }}>Main</p>
        {NAV_ITEMS.map((item) => {
          const active = activeNav === item.id;
          return (
            <button
              key={item.id}
              onClick={() => onNav(item.id)}
              aria-current={active ? "page" : undefined}
              className="w-full flex items-center gap-3 px-3 py-3 rounded-lg mb-0.5 text-sm font-medium transition-colors duration-150 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
              style={{
                background: active ? (hc ? "rgba(37,99,235,0.3)" : "rgba(37,99,235,0.15)") : "transparent",
                color: active ? "#60A5FA" : (hc ? "#CBD5E1" : "#94A3B8"),
                border: active ? `1px solid rgba(37,99,235,0.3)` : "1px solid transparent",
              }}
            >
              <span aria-hidden style={{ color: active ? "#60A5FA" : (hc ? "#64748B" : "#64748B") }}>{item.icon}</span>
              <span className="flex-1">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* User */}
      <div className="px-3 pb-4 pt-3" style={{ borderTop: `1px solid ${border}` }}>
        <div className="flex items-center gap-3 px-3 py-2.5 rounded-lg" style={{ background: hc ? "rgba(255,255,255,0.08)" : "rgba(255,255,255,0.04)" }}>
          {currentUser?.avatar ? (
            <img src={currentUser.avatar} alt="" className="rounded-full flex-shrink-0 object-cover" style={{ width: 34, height: 34 }} />
          ) : (
            <div className="flex items-center justify-center rounded-full text-sm font-bold flex-shrink-0" style={{ width: 34, height: 34, background: "linear-gradient(135deg,#6366F1,#8B5CF6)", color: "white" }}>
              {currentUser ? currentUser.name.split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase() : "?"}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold truncate" style={{ color: "white" }}>{currentUser?.name ?? "Signed out"}</p>
            <p className="text-xs truncate" style={{ color: "#94A3B8" }}>{currentUser?.role ?? ""}</p>
          </div>
          <button
            onClick={onLogout}
            aria-label="Sign out"
            title="Sign out"
            className="flex-shrink-0 p-1.5 rounded-md transition-colors duration-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
            style={{ color: "#94A3B8" }}
          >
            {Icon.logout}
          </button>
        </div>
      </div>
    </aside>
  );
}

// ─── TopBar ───────────────────────────────────────────────────────────────────
function TopBar({ crumb, hc }: { crumb: string; hc: boolean }) {
  return (
    <div
      className="ps-desktop-topbar sticky top-0 z-10 flex items-center justify-between px-8 h-14"
      style={{
        background: hc ? "rgba(0,0,0,0.95)" : "rgba(248,250,252,0.9)",
        backdropFilter: "blur(12px)",
        borderBottom: `1px solid ${hc ? "rgba(255,255,255,0.12)" : "#E2E8F0"}`,
      }}
    >
      <div className="flex items-center gap-2 text-xs" style={{ color: hc ? "#94A3B8" : "#64748B" }}>
        <span style={{ color: hc ? "#CBD5E1" : undefined }}>PhishScan</span>
        <span aria-hidden style={{ color: hc ? "#64748B" : undefined }}>{Icon.chevronRight}</span>
        <span className="font-semibold" style={{ color: hc ? "white" : "#475569" }}>{crumb}</span>
      </div>
    </div>
  );
}

// ─── Mobile top bar ───────────────────────────────────────────────────────────
// Shown only below 768px wide (see the ps-mobile-topbar rules in index.css);
// it takes the sidebar's place on phones. Hidden on larger screens.
function MobileTopBar({
  activeNav, onNav, onLogout, hc, currentUser,
}: {
  activeNav: string;
  onNav: (id: string) => void;
  onLogout: () => void;
  hc: boolean;
  currentUser: CurrentUser | null;
}) {
  const [open, setOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const firstItemRef = useRef<HTMLButtonElement>(null);
  const bg = hc ? "#000000" : "#0F172A";
  const border = hc ? "rgba(255,255,255,0.2)" : "rgba(255,255,255,0.06)";

  useEffect(() => {
    if (!open) return;
    firstItemRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        menuButtonRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const go = (id: string) => {
    setOpen(false);
    onNav(id);
  };

  const itemStyle = (active: boolean): React.CSSProperties => ({
    width: "100%", display: "flex", alignItems: "center", gap: 12, minHeight: 48, padding: "0 12px",
    borderRadius: 8, fontSize: "1rem", fontWeight: 500, textAlign: "left", marginBottom: 2,
    background: active ? (hc ? "rgba(37,99,235,0.3)" : "rgba(37,99,235,0.15)") : "transparent",
    color: active ? "#60A5FA" : (hc ? "#E2E8F0" : "#CBD5E1"),
    border: active ? "1px solid rgba(37,99,235,0.3)" : "1px solid transparent",
  });

  return (
    <div
      className="ps-mobile-topbar"
      style={{ position: "sticky", top: 0, zIndex: 30, height: 56, alignItems: "center", justifyContent: "space-between", padding: "0 6px 0 12px", background: bg, borderBottom: `1px solid ${border}` }}
    >
      <button
        type="button"
        onClick={() => go("upload")}
        aria-label="PhishScan home"
        className="ps-focus-ring"
        style={{ display: "flex", alignItems: "center", gap: 10, minHeight: 44, padding: "0 4px", borderRadius: 8 }}
      >
        <span style={{ display: "flex", alignItems: "center", justifyContent: "center", width: 32, height: 32, borderRadius: 10, background: "linear-gradient(135deg,#2563EB 0%,#1D4ED8 100%)", color: "white" }}>
          {Icon.shield}
        </span>
        <span style={{ color: "white", fontWeight: 700, fontSize: "1.0667rem", letterSpacing: "-0.01em" }}>PhishScan</span>
      </button>
      <button
        ref={menuButtonRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={open ? "Close menu" : "Open menu"}
        aria-expanded={open}
        aria-controls="ps-mobile-menu"
        className="ps-focus-ring"
        style={{ display: "flex", alignItems: "center", justifyContent: "center", width: 44, height: 44, borderRadius: 8, color: hc ? "#F9FAFB" : "#CBD5E1" }}
      >
        {open ? (
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
        ) : (
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><line x1="3" y1="6" x2="21" y2="6" /><line x1="3" y1="12" x2="21" y2="12" /><line x1="3" y1="18" x2="21" y2="18" /></svg>
        )}
      </button>

      {open && (
        <>
          <div onClick={() => setOpen(false)} aria-hidden style={{ position: "fixed", top: 56, left: 0, right: 0, bottom: 0, background: "rgba(15,23,42,0.5)", zIndex: 29 }} />
          <div id="ps-mobile-menu" style={{ position: "absolute", top: 56, left: 0, right: 0, zIndex: 31, background: bg, borderBottom: `1px solid ${border}`, padding: "8px 12px 12px", boxShadow: "0 12px 24px rgba(0,0,0,0.25)" }}>
            <nav aria-label="Mobile navigation">
              {NAV_ITEMS.map((item, i) => {
                const active = activeNav === item.id;
                return (
                  <button
                    key={item.id}
                    ref={i === 0 ? firstItemRef : undefined}
                    type="button"
                    onClick={() => go(item.id)}
                    aria-current={active ? "page" : undefined}
                    className="ps-focus-ring"
                    style={itemStyle(active)}
                  >
                    <span aria-hidden style={{ color: active ? "#60A5FA" : "#94A3B8", display: "flex" }}>{item.icon}</span>
                    <span>{item.label}</span>
                  </button>
                );
              })}
              <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 12px 8px", marginTop: 8, borderTop: `1px solid ${border}` }}>
                {currentUser?.avatar ? (
                  <img src={currentUser.avatar} alt="" style={{ width: 34, height: 34, borderRadius: 9999, objectFit: "cover", flexShrink: 0 }} />
                ) : (
                  <span aria-hidden style={{ display: "flex", alignItems: "center", justifyContent: "center", width: 34, height: 34, borderRadius: 9999, flexShrink: 0, background: "linear-gradient(135deg,#6366F1,#8B5CF6)", color: "white", fontWeight: 700, fontSize: "0.9334rem" }}>
                    {currentUser ? currentUser.name.split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase() : "?"}
                  </span>
                )}
                <span style={{ minWidth: 0, flex: 1 }}>
                  <span style={{ display: "block", color: "white", fontWeight: 600, fontSize: "1rem", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{currentUser?.name ?? "Signed out"}</span>
                  <span style={{ display: "block", color: "#94A3B8", fontSize: "0.9334rem", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{currentUser?.role ?? ""}</span>
                </span>
              </div>
              <button
                type="button"
                onClick={() => { setOpen(false); onLogout(); }}
                className="ps-focus-ring"
                style={itemStyle(false)}
              >
                <span aria-hidden style={{ color: "#94A3B8", display: "flex" }}>{Icon.logout}</span>
                <span>Sign out</span>
              </button>
            </nav>
          </div>
        </>
      )}
    </div>
  );
}

// ─── Login Screen ─────────────────────────────────────────────────────────────
function LoginScreen({ onSuccess, onMfaRequired }: { onSuccess: (user: CurrentUser) => void; onMfaRequired: (userId: number) => void }) {
  const [mode, setMode] = useState<"login" | "register">("register");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

    const API_BASE = (import.meta.env.VITE_API_URL ?? "http://localhost:3001").replace(/\/+$/, "");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (mode === "register" && !name.trim()) { setError("Please enter your name."); return; }
    if (!email.trim()) { setError("Please enter your email address."); return; }
    if (!password) { setError("Please enter your password."); return; }

    setLoading(true);
    try {
      const endpoint = mode === "login" ? "/api/login" : "/api/register";
      const body = mode === "login" ? { email, password } : { name, email, password };
      const res = await fetch(`${API_BASE}${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();

      if (!res.ok) {
        setError(data.error || "Something went wrong. Please try again.");
        setLoading(false);
        return;
      }

      if (data.mfaRequired) {
        onMfaRequired(data.userId);
        return;
      }

      onSuccess(data.user);
    } catch {
      setError("Couldn't reach the server. Make sure the backend is running (npm run server).");
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center px-4" style={{ background: "#F8FAFC" }}>
      <div className="w-full" style={{ maxWidth: 420 }}>
        {/* Logo */}
        <div className="flex flex-col items-center mb-8">
          <div className="flex items-center justify-center rounded-2xl mb-4" style={{ width: 56, height: 56, background: "linear-gradient(135deg,#2563EB 0%,#1D4ED8 100%)" }}>
            <span style={{ color: "white" }}><svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" /></svg></span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-gray-900">{mode === "login" ? "Sign in to PhishScan" : "Create your PhishScan account"}</h1>
          <p className="text-sm mt-1" style={{ color: "#64748B" }}>Protect your organisation from phishing attacks</p>
        </div>

        {/* Card */}
        <div className="ps-auth-card rounded-2xl bg-white p-8 shadow-sm" style={{ border: "1px solid #E2E8F0" }}>
          <form onSubmit={handleSubmit} noValidate>
            {error && (
              <div role="alert" className="flex items-center gap-2.5 px-4 py-3 rounded-xl mb-5 text-sm font-medium" style={{ background: "#FEF2F2", border: "1px solid #FECACA", color: "#DC2626" }}>
                <span aria-hidden style={{ flexShrink: 0 }}>{Icon.warning}</span>
                {error}
              </div>
            )}

            {mode === "register" && (
              <div className="mb-5">
                <label htmlFor="login-name" className="block text-sm font-semibold mb-2" style={{ color: "#374151" }}>Full name</label>
                <input
                  id="login-name"
                  type="text"
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Jane Doe"
                  className="w-full px-4 py-3 rounded-xl text-sm focus:outline-none transition-shadow duration-150"
                  style={{ border: "1.5px solid #CBD5E1", color: "#0F172A", background: "white" }}
                  onFocus={(e) => { e.target.style.border = "1.5px solid #2563EB"; e.target.style.boxShadow = "0 0 0 3px rgba(37,99,235,0.1)"; }}
                  onBlur={(e) => { e.target.style.border = "1.5px solid #CBD5E1"; e.target.style.boxShadow = "none"; }}
                />
              </div>
            )}

            <div className="mb-5">
              <label htmlFor="login-email" className="block text-sm font-semibold mb-2" style={{ color: "#374151" }}>Email address</label>
              <input
                id="login-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@acme.com"
                className="w-full px-4 py-3 rounded-xl text-sm focus:outline-none transition-shadow duration-150"
                style={{ border: "1.5px solid #CBD5E1", color: "#0F172A", background: "white" }}
                onFocus={(e) => { e.target.style.border = "1.5px solid #2563EB"; e.target.style.boxShadow = "0 0 0 3px rgba(37,99,235,0.1)"; }}
                onBlur={(e) => { e.target.style.border = "1.5px solid #CBD5E1"; e.target.style.boxShadow = "none"; }}
              />
            </div>

            <div className="mb-6">
              <div className="flex items-center justify-between mb-2">
                <label htmlFor="login-password" className="block text-sm font-semibold" style={{ color: "#374151" }}>Password</label>
              </div>
              <div className="relative">
                <input
                  id="login-password"
                  type={showPw ? "text" : "password"}
                  autoComplete={mode === "login" ? "current-password" : "new-password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === "login" ? "Enter your password" : "At least 6 characters"}
                  className="w-full px-4 py-3 pr-12 rounded-xl text-sm focus:outline-none transition-shadow duration-150"
                  style={{ border: "1.5px solid #CBD5E1", color: "#0F172A", background: "white" }}
                  onFocus={(e) => { e.target.style.border = "1.5px solid #2563EB"; e.target.style.boxShadow = "0 0 0 3px rgba(37,99,235,0.1)"; }}
                  onBlur={(e) => { e.target.style.border = "1.5px solid #CBD5E1"; e.target.style.boxShadow = "none"; }}
                />
                <button
                  type="button"
                  onClick={() => setShowPw(!showPw)}
                  aria-label={showPw ? "Hide password" : "Show password"}
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                  style={{ color: "#64748B" }}
                >
                  {showPw ? Icon.eyeOff : Icon.eye}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full flex items-center justify-center gap-2.5 py-3.5 rounded-xl text-sm font-semibold text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 transition-all duration-150"
              style={{ background: loading ? "#93C5FD" : "linear-gradient(135deg,#2563EB 0%,#1D4ED8 100%)", boxShadow: loading ? "none" : "0 4px 12px rgba(37,99,235,0.3)", cursor: loading ? "not-allowed" : "pointer" }}
            >
              {loading ? (
                <>
                  <svg className="animate-spin" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><circle cx="12" cy="12" r="10" strokeOpacity="0.25" /><path d="M12 2a10 10 0 0 1 10 10" /></svg>
                  {mode === "login" ? "Signing in…" : "Creating account…"}
                </>
              ) : (
                <><span aria-hidden>{Icon.shield}</span> {mode === "login" ? "Sign In" : "Create Account"}</>
              )}
            </button>
          </form>

          <p className="text-center text-xs mt-5" style={{ color: "#64748B" }}>
            {mode === "login" ? "Don't have an account? " : "Already have an account? "}
            <button
              type="button"
              onClick={() => { setMode(mode === "login" ? "register" : "login"); setError(""); }}
              className="font-semibold text-blue-600 hover:underline focus:outline-none focus-visible:underline"
            >
              {mode === "login" ? "Create one" : "Sign in"}
            </button>
          </p>
        </div>

        <p className="text-center text-xs mt-6" style={{ color: "#64748B" }}>
          Protected by PhishScan &copy; 2026 Acme Corp. All rights reserved.
        </p>
      </div>
    </div>
  );
}

// ─── MFA Screen ───────────────────────────────────────────────────────────────
function MFAScreen({ userId, onSuccess, onBack }: { userId: number; onSuccess: (user: CurrentUser) => void; onBack: () => void }) {
  const [digits, setDigits] = useState(["", "", "", "", "", ""]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const refs = useRef<(HTMLInputElement | null)[]>([]);
     const API_BASE = (import.meta.env.VITE_API_URL ?? "http://localhost:3001").replace(/\/+$/, "");

  const submitCode = async (code: string) => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`${API_BASE}/api/verify-login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, code }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Incorrect code. Please try again.");
        setLoading(false);
        setDigits(["", "", "", "", "", ""]);
        refs.current[0]?.focus();
        return;
      }
      onSuccess(data.user);
    } catch {
      setError("Couldn't reach the server. Make sure the backend is running (npm run server).");
      setLoading(false);
    }
  };

  const handleChange = (i: number, val: string) => {
    if (!/^\d*$/.test(val)) return;
    const next = [...digits];
    next[i] = val.slice(-1);
    setDigits(next);
    setError("");
    if (val && i < 5) refs.current[i + 1]?.focus();
    if (next.every((d) => d !== "") && next.join("").length === 6) {
      submitCode(next.join(""));
    }
  };

  const handleKeyDown = (i: number, e: React.KeyboardEvent) => {
    if (e.key === "Backspace" && !digits[i] && i > 0) {
      const next = [...digits];
      next[i - 1] = "";
      setDigits(next);
      refs.current[i - 1]?.focus();
    }
    if (e.key === "ArrowLeft" && i > 0) refs.current[i - 1]?.focus();
    if (e.key === "ArrowRight" && i < 5) refs.current[i + 1]?.focus();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (digits.some((d) => !d)) { setError("Please enter all 6 digits."); return; }
    submitCode(digits.join(""));
  };

  return (
    <div className="min-h-screen flex items-center justify-center px-4" style={{ background: "#F8FAFC" }}>
      <div className="w-full" style={{ maxWidth: 420 }}>
        <div className="flex flex-col items-center mb-8">
          <div className="flex items-center justify-center rounded-2xl mb-4" style={{ width: 56, height: 56, background: "linear-gradient(135deg,#2563EB 0%,#1D4ED8 100%)" }}>
            <span style={{ color: "white" }}>{Icon.shield}</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-gray-900">Two-factor authentication</h1>
          <p className="text-sm mt-1 text-center" style={{ color: "#64748B" }}>Enter the 6-digit code from your authenticator app.</p>
        </div>

        <div className="ps-auth-card rounded-2xl bg-white p-8 shadow-sm" style={{ border: "1px solid #E2E8F0" }}>
          <form onSubmit={handleSubmit} noValidate>
            {error && (
              <div role="alert" className="flex items-center gap-2.5 px-4 py-3 rounded-xl mb-5 text-sm font-medium" style={{ background: "#FEF2F2", border: "1px solid #FECACA", color: "#DC2626" }}>
                <span aria-hidden>{Icon.warning}</span>
                {error}
              </div>
            )}

            <div className="ps-otp flex gap-3 justify-center mb-6" role="group" aria-label="6-digit verification code">
              {digits.map((d, i) => (
                <input
                  key={i}
                  ref={(el) => { refs.current[i] = el; }}
                  type="text"
                  inputMode="numeric"
                  maxLength={1}
                  value={d}
                  onChange={(e) => handleChange(i, e.target.value)}
                  onKeyDown={(e) => handleKeyDown(i, e)}
                  aria-label={`Digit ${i + 1}`}
                  className="text-center text-xl font-bold rounded-xl focus:outline-none transition-all duration-150"
                  style={{
                    width: 48, height: 56,
                    border: `2px solid ${d ? "#2563EB" : "#CBD5E1"}`,
                    background: d ? "#EFF6FF" : "white",
                    color: "#0F172A",
                    fontFamily: "'JetBrains Mono', monospace",
                  }}
                  onFocus={(e) => { e.target.style.border = "2px solid #2563EB"; e.target.style.boxShadow = "0 0 0 3px rgba(37,99,235,0.1)"; }}
                  onBlur={(e) => { e.target.style.border = `2px solid ${d ? "#2563EB" : "#CBD5E1"}`; e.target.style.boxShadow = "none"; }}
                />
              ))}
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full flex items-center justify-center gap-2.5 py-3.5 rounded-xl text-sm font-semibold text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 transition-all duration-150"
              style={{ background: loading ? "#93C5FD" : "linear-gradient(135deg,#2563EB 0%,#1D4ED8 100%)", boxShadow: loading ? "none" : "0 4px 12px rgba(37,99,235,0.3)", cursor: loading ? "not-allowed" : "pointer" }}
            >
              {loading ? (
                <><svg className="animate-spin" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><circle cx="12" cy="12" r="10" strokeOpacity="0.25" /><path d="M12 2a10 10 0 0 1 10 10" /></svg> Verifying&hellip;</>
              ) : (
                <><span aria-hidden>{Icon.check}</span> Verify Code</>
              )}
            </button>

            <div className="flex items-center justify-between mt-4">
              <button type="button" onClick={onBack} className="text-sm font-medium text-blue-600 hover:underline focus:outline-none focus-visible:underline flex items-center gap-1">
                <span aria-hidden>{Icon.chevronLeft}</span> Back
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}

// ─── Scan logic ────────────────────────────────────────────────────────────────
// Text-based file types we can actually read and analyze the content of.
const READABLE_TYPES = [".eml", ".msg", ".txt"];
const isReadableFile = (filename: string) => READABLE_TYPES.some((ext) => filename.toLowerCase().endsWith(ext));

type ScanInputType = "file" | "text";

async function runScan(content: string, filename: string, inputType: ScanInputType) {
  trackScanStarted(inputType);
  // A pasted email's name comes from its subject, not a real file, so skip filename checks.
  const baseAnalysis = analyzeContent(content, inputType === "file" ? filename : "");
  const aiReview = await fetchAiReview(content);
  const analysis = { ...mergeWithAi(baseAnalysis, aiReview), textTruncated: !!aiReview?.truncated };
  // Without a full AI review, "no warning signs" isn't enough to call it safe.
  const result: ScanResult = (!aiReview || aiReview.truncated) && analysis.tier === "safe" ? "incomplete" : analysis.tier;
  trackScanCompleted({
    risk_tier: result,
    score: analysis.score,
    indicator_count: analysis.indicators.length,
    input_type: inputType,
  });
  return { result, analysis };
}

// ─── Upload Screen ─────────────────────────────────────────────────────────────
function UploadScreen({
  onScan, beginScan, hc, reduceMotion, recentScans,
}: {
  beginScan: () => () => boolean;
  onScan: (result: ScanResult, filename: string, analysis: AnalysisResult, content: string, inputType: ScanInputType) => void;
  hc: boolean;
  reduceMotion: boolean;
  recentScans: { id: number; name: string; status: string; time: string }[];
}) {
  const [tab, setTab] = useState<UploadTab>("file");
  const [dragOver, setDragOver] = useState(false);
  const [droppedFile, setDroppedFile] = useState<File | null>(null);
  const [pasteText, setPasteText] = useState("");
  const [scanning, setScanning] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const contentBg = hc ? "#111827" : "#F8FAFC";
  const cardBg = hc ? "#1F2937" : "white";
  const borderColor = hc ? "#374151" : "#E2E8F0";
  const textPrimary = hc ? "#F9FAFB" : "#111827";
  const textSecondary = hc ? "#9CA3AF" : "#64748B";

  const RECENT = recentScans;

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const f = e.dataTransfer.files[0];
    if (f) setDroppedFile(f);
  };

  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (f) setDroppedFile(f);
  };

  const readFileAsText = (file: File): Promise<string> =>
    new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result ?? ""));
      reader.onerror = () => resolve("");
      reader.readAsText(file);
    });

  const handleScan = async () => {
    const canScanNow = (tab === "file" && droppedFile) || (tab === "text" && pasteText.trim());
    if (!canScanNow) return;

    setScanning(true);
    const stillSignedIn = beginScan();
    let content = "";
    let filename = "";

    if (tab === "text") {
      content = pasteText;
      filename = pastedScanName(pasteText);
    } else if (droppedFile) {
      filename = droppedFile.name;
      if (isReadableFile(filename)) {
        content = await readFileAsText(droppedFile);
      }
      // For .pdf/.png/.jpg we can't read text content in-browser without an
      // extra parsing library, so analysis falls back to filename-only signals
      // and AnalysisResult.checkedContent will be false.
    }

    const inputType: ScanInputType = tab === "text" ? "text" : "file";
    const { result, analysis } = await runScan(content, filename, inputType);
    if (!stillSignedIn()) return;
    setScanning(false);
    onScan(result, filename, analysis, content, inputType);
  };

  const canScan = (tab === "file" && droppedFile) || (tab === "text" && pasteText.trim().length > 0);


  return (
    <div className="max-w-3xl mx-auto ps-page px-8 py-10">
      <div className="mb-8">
        <h1 className="text-2xl font-bold tracking-tight mb-1" style={{ color: textPrimary }}>New Phishing Scan</h1>
        <p className="text-sm" style={{ color: textSecondary }}>Upload an email or file, or paste raw text, to detect phishing indicators and assess risk.</p>
      </div>

      {/* Tab toggle */}
      <div className="mb-5 inline-flex rounded-xl p-1" style={{ background: hc ? "#1F2937" : "#F1F5F9" }}>
        {(["file", "text"] as UploadTab[]).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            aria-pressed={tab === t}
            className="px-5 py-2 rounded-lg text-sm font-semibold transition-all duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            style={{
              background: tab === t ? (hc ? "#374151" : "white") : "transparent",
              color: tab === t ? (hc ? "white" : "#0F172A") : (hc ? textSecondary : "#475569"),
              boxShadow: tab === t ? "0 1px 3px rgba(0,0,0,0.08)" : "none",
            }}
          >
            {t === "file" ? "Upload File" : "Paste Text"}
          </button>
        ))}
      </div>

      {/* Drop zone or textarea */}
      {tab === "file" ? (
        <>
          <input ref={fileInputRef} type="file" accept=".eml,.msg,.txt,.png,.jpg,.jpeg,.pdf" className="sr-only" onChange={handleFileInput} aria-label="Browse files" />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={handleDrop}
            aria-label={droppedFile ? `Selected file: ${droppedFile.name}. Click to change.` : "Click or drag and drop a file to upload"}
            className="ps-dropzone w-full flex flex-col items-center justify-center rounded-2xl mb-5 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 transition-all duration-200"
            style={{
              border: `2.5px dashed ${dragOver ? "#2563EB" : (droppedFile ? "#10B981" : (hc ? "#4B5563" : "#CBD5E1"))}`,
              background: dragOver ? "rgba(37,99,235,0.04)" : (droppedFile ? (hc ? "rgba(16,185,129,0.08)" : "#F0FDF4") : (hc ? "#1F2937" : "#FAFBFD")),
              minHeight: 200,
              padding: "2.5rem",
              cursor: "pointer",
              transition: reduceMotion ? "none" : undefined,
            }}
          >
            {droppedFile ? (
              <>
                <div className="flex items-center justify-center rounded-2xl mb-4" style={{ width: 56, height: 56, background: "#D1FAE5" }}>
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#059669" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>
                </div>
                <p className="text-sm font-bold mb-1" style={{ color: "#065F46", fontFamily: "'JetBrains Mono', monospace" }}>{droppedFile.name}</p>
                <p className="text-xs" style={{ color: "#047857" }}>File ready &mdash; click to replace</p>
              </>
            ) : (
              <>
                <div className="flex items-center justify-center rounded-2xl mb-4" style={{ width: 56, height: 56, background: dragOver ? "rgba(37,99,235,0.1)" : (hc ? "#374151" : "#EFF6FF") }}>
                  <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke={dragOver ? "#2563EB" : "#3B82F6"} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="17 8 12 3 7 8" /><line x1="12" y1="3" x2="12" y2="15" /></svg>
                </div>
                <p className="text-sm font-semibold mb-1" style={{ color: textPrimary }}>Drag &amp; drop your email or file here</p>
                <p className="text-xs" style={{ color: textSecondary }}>or <span className="text-blue-600 font-semibold">click to browse</span></p>
                <div className="flex flex-wrap gap-2 mt-5 justify-center">
                  {[".eml", ".msg", ".txt", ".png", ".jpg", ".pdf"].map((ext) => (
                    <span key={ext} className="px-2.5 py-1 rounded-md text-xs font-medium" style={{ background: hc ? "#374151" : "#E2E8F0", color: hc ? "#D1D5DB" : "#475569", fontFamily: "'JetBrains Mono', monospace" }}>{ext}</span>
                  ))}
                </div>
              </>
            )}
          </button>
        </>
      ) : (
        <div className="rounded-2xl overflow-hidden mb-5" style={{ border: `1.5px solid ${borderColor}` }}>
          <div className="px-4 py-2.5 flex items-center gap-2" style={{ background: hc ? "#1F2937" : "#F8FAFC", borderBottom: `1px solid ${borderColor}` }}>
            <span aria-hidden style={{ color: textSecondary }}>{Icon.file}</span>
            <span className="text-xs font-medium" style={{ color: textSecondary }}>Paste raw email headers, message body, or any suspicious text</span>
          </div>
          <textarea
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            placeholder="Paste email content here&#8230;"
            aria-label="Email or message text to scan"
            className="w-full resize-none text-sm focus:outline-none"
            rows={10}
            style={{ padding: "1rem", fontFamily: "'JetBrains Mono', monospace", fontSize: 12, lineHeight: 1.8, background: cardBg, color: textPrimary }}
          />
        </div>
      )}

      {/* Info callout */}
      <div className="rounded-xl p-4 mb-6 flex gap-3" style={{ background: hc ? "rgba(37,99,235,0.15)" : "#EFF6FF", border: `1px solid ${hc ? "rgba(37,99,235,0.35)" : "#DBEAFE"}` }}>
        <span className="flex-shrink-0 mt-0.5" style={{ color: "#3B82F6" }} aria-hidden>{Icon.info}</span>
        <div>
          <p className="text-xs font-bold mb-2" style={{ color: hc ? "#93C5FD" : "#1E40AF" }}>What PhishScan analyses</p>
          <div className="flex flex-wrap gap-x-5 gap-y-1.5">
            {["Checking the wording for warning signs", "Checking links in the text", "AI review"].map((item) => (
              <span key={item} className="text-xs flex items-center gap-1.5" style={{ color: hc ? "#93C5FD" : "#1E40AF" }}>
                <span aria-hidden>{Icon.check}</span>{item}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Scan button */}
      <div className="step-bar" aria-label="Scan steps">
        <span className="active">1. Add email</span>
        <span>2. Scan</span>
        <span>3. Review result</span>
      </div>
      <button
        onClick={handleScan}
        disabled={!canScan || scanning}
        className="w-full flex items-center justify-center gap-2.5 py-3.5 rounded-xl text-sm font-bold text-white mb-10 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
        style={{
          background: canScan ? "linear-gradient(135deg,#2563EB 0%,#1D4ED8 100%)" : (hc ? "#374151" : "#E2E8F0"),
          color: canScan ? "white" : (hc ? "#6B7280" : "#9CA3AF"),
          boxShadow: canScan ? "0 4px 14px rgba(37,99,235,0.3)" : "none",
          cursor: canScan ? "pointer" : "not-allowed",
          transition: reduceMotion ? "none" : "all 0.15s",
        }}
        aria-disabled={!canScan}
      >
        <span aria-hidden>{Icon.shield}</span>
        {scanning ? "Scanning…" : canScan ? "Scan for Phishing" : (tab === "file" ? "Add a file to scan" : "Paste content to scan")}
      </button>

      {/* Recent scans */}
      <div>
        <h2 className="text-sm font-bold mb-3" style={{ color: textPrimary }}>Recent Scans</h2>
        <div className="rounded-xl overflow-hidden" style={{ border: `1px solid ${borderColor}` }}>
          {RECENT.slice(0, 5).map((scan, i) => (
            <div
              key={scan.id ?? scan.name}
              className="ps-recent-row flex items-center gap-3 px-4 py-3.5"
              style={{ borderTop: i > 0 ? `1px solid ${hc ? "#1F2937" : "#F1F5F9"}` : "none", background: cardBg }}
            >
              <span className="flex items-center justify-center rounded-lg flex-shrink-0" style={{ width: 32, height: 32, background: hc ? "#374151" : "#F8FAFC" }} aria-hidden>{Icon.file}</span>
              <span className="flex-1 min-w-0 text-xs font-medium truncate" title={scan.name} style={{ fontFamily: "'JetBrains Mono', monospace", color: textPrimary }}>{scan.name}</span>
              <StatusBadge status={scan.status} />
              <span className="ps-recent-time text-xs flex-shrink-0" style={{ color: textSecondary }}>{scan.time}</span>
            </div>
          ))}
          {RECENT.length === 0 && (
            <div className="px-4 py-6 text-center" style={{ background: cardBg }}>
              <p className="text-xs" style={{ color: textSecondary }}>No scans yet — upload a file above to get started.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Scanning Screen ───────────────────────────────────────────────────────────
function ScanningScreen({
  filename, onDone, reduceMotion, hc, checkedContent, aiReviewed,
}: {
  checkedContent: boolean;
  aiReviewed: boolean;
  filename: string;
  onDone: () => void;
  reduceMotion: boolean;
  hc: boolean;
}) {
  const [progress, setProgress] = useState(0);
  const textPrimary = hc ? "#F9FAFB" : "#111827";
  const textSecondary = hc ? "#9CA3AF" : "#64748B";
  const cardBg = hc ? "#1F2937" : "white";
  const borderColor = hc ? "#374151" : "#E2E8F0";

  const tick = useCallback(() => {
    setProgress((p) => Math.min(100, p + (reduceMotion ? 20 : 0.9)));
  }, [reduceMotion]);

  const finished = progress >= 100;
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  useEffect(() => {
    if (finished) return;
    const interval = setInterval(tick, reduceMotion ? 200 : 25);
    return () => clearInterval(interval);
  }, [tick, reduceMotion, finished]);

  // One timer, cancelled if the user leaves this screen first.
  useEffect(() => {
    if (!finished) return;
    const timer = setTimeout(() => onDoneRef.current(), 600);
    return () => clearTimeout(timer);
  }, [finished]);

  const pct = Math.floor(progress);
  // Only the steps that actually ran for this scan.
  const steps = [
    ...(checkedContent ? ["Checking the wording for warning signs", "Checking links in the text"] : ["Checking the file name"]),
    ...(aiReviewed ? ["AI review"] : []),
  ];
  const checklist = steps.map((label, i) => ({
    label,
    startAt: (i * 98) / steps.length,
    doneAt: ((i + 1) * 98) / steps.length,
  }));
  const currentStep = checklist.find((s) => pct < s.doneAt) ?? checklist[checklist.length - 1];

  return (
    <div className="max-w-2xl mx-auto ps-page px-8 py-16 flex flex-col items-center">
      {/* Animated shield */}
      <div
        className="flex items-center justify-center rounded-full mb-8"
        style={{
          width: 80, height: 80,
          background: "linear-gradient(135deg,#2563EB 0%,#1D4ED8 100%)",
          boxShadow: reduceMotion ? "none" : "0 0 0 16px rgba(37,99,235,0.1)",
          animation: reduceMotion ? "none" : "pulse 2s infinite",
        }}
      >
        <span style={{ color: "white" }}>
          <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
          </svg>
        </span>
      </div>

      <h1 className="text-xl font-bold mb-1 text-center" style={{ color: textPrimary }}>Preparing your results&hellip;</h1>
      <p className="text-sm mb-2 text-center truncate max-w-full" title={filename} style={{ color: textSecondary, fontFamily: "'JetBrains Mono', monospace" }}>{filename}</p>
      <p className="text-sm font-medium mb-8 text-center" style={{ color: hc ? "#3B82F6" : "#2563EB" }} aria-live="polite" aria-atomic>{currentStep.label}</p>

      {/* Progress bar */}
      <div className="w-full rounded-full mb-2 overflow-hidden" style={{ height: 10, background: hc ? "#374151" : "#E2E8F0" }} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Results progress">
        <div
          className="h-full rounded-full"
          style={{
            width: `${pct}%`,
            background: "linear-gradient(90deg,#2563EB,#60A5FA)",
            transition: reduceMotion ? "none" : "width 0.04s linear",
          }}
        />
      </div>
      <div className="w-full flex justify-between text-xs mb-10" style={{ color: textSecondary }}>
        <span aria-hidden>{pct}% complete</span>
        <span aria-hidden>{pct < 100 ? "Loading…" : "Done"}</span>
      </div>

      {/* Checklist */}
      <div className="w-full rounded-2xl p-6" style={{ background: cardBg, border: `1px solid ${borderColor}` }}>
        <h2 className="text-sm font-bold mb-4" style={{ color: textPrimary }}>What was checked</h2>
        <ul className="space-y-3">
          {checklist.map((item) => {
            const done = pct >= item.doneAt;
            const active = !done && pct >= item.startAt;
            return (
              <li key={item.label} className="flex items-center gap-3">
                <span
                  className="flex items-center justify-center rounded-full flex-shrink-0"
                  style={{
                    width: 22, height: 22,
                    background: done ? "#D1FAE5" : (active ? "#EFF6FF" : (hc ? "#374151" : "#F1F5F9")),
                    border: active && !done ? "2px solid #3B82F6" : "none",
                    transition: reduceMotion ? "none" : "all 0.3s",
                  }}
                  aria-hidden
                >
                  {done ? (
                    <span style={{ color: "#059669" }}>{Icon.check}</span>
                  ) : active ? (
                    <svg className="animate-spin" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#3B82F6" strokeWidth="3"><circle cx="12" cy="12" r="10" strokeOpacity="0.25" /><path d="M12 2a10 10 0 0 1 10 10" /></svg>
                  ) : (
                    <span style={{ width: 8, height: 8, borderRadius: "50%", background: hc ? "#6B7280" : "#CBD5E1", display: "block" }} />
                  )}
                </span>
                <span
                  className="text-sm"
                  style={{
                    color: done ? (hc ? "#6EE7B7" : "#047857") : (active ? (hc ? "white" : "#0F172A") : textSecondary),
                    fontWeight: active || done ? 600 : 400,
                    transition: reduceMotion ? "none" : "color 0.3s",
                  }}
                  aria-live={active ? "polite" : undefined}
                >
                  {item.label}
                  {done && <span className="ml-2 text-xs" style={{ color: hc ? "#6EE7B7" : "#047857" }}>&#10003;</span>}
                </span>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

function TruncatedNotice({ hc }: { hc: boolean }) {
  return (
    <div className="flex items-start gap-3 mb-7 px-4 py-3 rounded-xl" role="note" style={{ background: hc ? "#1F2937" : "#F8FAFC", border: `1px solid ${hc ? "#374151" : "#E2E8F0"}` }}>
      <span className="flex-shrink-0 mt-0.5" style={{ color: hc ? "#CBD5E1" : "#475569" }} aria-hidden>{Icon.info}</span>
      <p className="text-sm leading-relaxed" style={{ color: hc ? "#F9FAFB" : "#111827" }}>
        This email was too long to read in full. Only the first part was checked, so there may be more warning signs.
      </p>
    </div>
  );
}

// Shown when a scan is flagged but there is no specific reason to list.
const NO_REASONS_TEXT = "We found some warning signs, but couldn't list them. Be careful with links and attachments.";

// ─── Shared: Copy report ─────────────────────────────────────────────────────
// Copies a plain-text summary to the clipboard. Nothing is sent anywhere.
function useCopyReport(rating: string, scanName: string, indicators?: Indicator[]) {
  const [copyMessage, setCopyMessage] = useState("");

  const copyReport = async () => {
    const reasons = indicators?.length
      ? indicators.map((i) => `- ${i.label}: ${i.explanation}`)
      : ["- No specific reasons could be listed."];
    const report = ["PhishScan report", `Scan: ${scanName}`, `Rating: ${rating}`, `Date: ${new Date().toLocaleString()}`, "Reasons:", ...reasons].join("\n");
    try {
      await navigator.clipboard.writeText(report);
      setCopyMessage("Copied");
    } catch {
      setCopyMessage("Couldn't copy. Your browser blocked access to the clipboard.");
    }
  };

  return { copyReport, copyMessage };
}

// ─── Shared: ExpandableIndicator ─────────────────────────────────────────────
function ExpandableIndicator({
  label, plain, technical, severity, hc, accentColor,
}: {
  label: string;
  plain: string;
  technical: string;
  severity: string;
  hc: boolean;
  accentColor: "red" | "amber";
}) {
  const [open, setOpen] = useState(false);

  const isRed = accentColor === "red";
  const styles = {
    bg: isRed ? (hc ? "#1a0000" : "#FFF5F5") : (hc ? "#1a1000" : "#FFFBEB"),
    border: isRed ? (hc ? "#5a1212" : "#FECACA") : (hc ? "#78350F" : "#FDE68A"),
    headingColor: isRed ? (hc ? "#FCA5A5" : "#991B1B") : (hc ? "#FCD34D" : "#92400E"),
    textColor: isRed ? (hc ? "#FCA5A5" : "#7F1D1D") : (hc ? "#FCD34D" : "#78350F"),
    tagBg: isRed ? (hc ? "#7F1D1D" : "#FEE2E2") : (hc ? "#78350F" : "#FEF3C7"),
    tagColor: isRed ? (hc ? "#FCA5A5" : "#B91C1C") : (hc ? "#FCD34D" : "#B45309"),
    techBg: isRed ? (hc ? "#2d0000" : "#FEF2F2") : (hc ? "#2d1a00" : "#FFFAEB"),
    linkColor: isRed ? (hc ? "#F87171" : "#DC2626") : (hc ? "#FBBF24" : "#B45309"),
    dotColor: isRed ? "#DC2626" : "#D97706",
  };
  const isCritical = severity === "critical";

  return (
    <div className="rounded-xl" style={{ background: styles.bg, border: `1px solid ${styles.border}`, overflow: "hidden" }}>
      <div className="px-5 py-4 flex gap-3">
        <span className="flex-shrink-0 mt-0.5" aria-hidden>
          {isCritical
            ? <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={styles.dotColor} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" /></svg>
            : <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={styles.dotColor} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" /><line x1="12" y1="9" x2="12" y2="13" /><line x1="12" y1="17" x2="12.01" y2="17" /></svg>
          }
        </span>
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2 mb-1.5">
            <p className="text-sm font-bold" style={{ color: styles.headingColor }}>{label}</p>
            <span className="px-1.5 py-0.5 rounded text-xs font-bold uppercase tracking-wide" style={{ background: styles.tagBg, color: styles.tagColor }}>{severity}</span>
          </div>
          <p className="text-sm leading-relaxed mb-2" style={{ color: styles.textColor }}>{plain}</p>
          <button
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            className="flex items-center gap-1 text-xs font-semibold focus:outline-none focus-visible:underline"
            style={{ color: styles.linkColor }}
          >
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" style={{ transform: open ? "rotate(90deg)" : "rotate(0)", transition: "transform 0.15s" }}><polyline points="9 18 15 12 9 6" /></svg>
            {open ? "Hide technical details" : "Show technical details"}
          </button>
        </div>
      </div>
      {open && (
        <div className="mx-5 mb-4 px-4 py-3 rounded-lg text-xs leading-relaxed" style={{ background: styles.techBg, border: `1px solid ${styles.border}`, fontFamily: "'JetBrains Mono', monospace", color: styles.textColor }}>
          {technical}
        </div>
      )}
    </div>
  );
}

// ─── High Risk Screen ──────────────────────────────────────────────────────────
type InteractionChoice = "link" | "file" | "info" | "none" | null;

const INTERACTION_NEXT_STEPS: Record<string, string[]> = {
  link: [
    "Close any browser tab or window that opened immediately.",
    "Do not enter a username, password, or any personal information on any page that loaded.",
    "Run a security scan on your device using your company antivirus software.",
    "Tell IT Security that you clicked a link. Use \"Copy report\" below and send it to them yourself.",
  ],
  file: [
    "Do not open the file if you have not already done so.",
    "If you already opened it, disconnect your device from the network (turn off Wi-Fi).",
    "Contact IT Security immediately — they will guide you through a malware scan.",
    "Tell IT Security that you downloaded a file. Use \"Copy report\" below and send it to them yourself.",
  ],
  info: [
    "Go to the real website (type the address yourself, do not click any link) and change your password now.",
    "Enable two-factor authentication on that account if you have not already.",
    "Check your other accounts that use the same password and change those too.",
    "Tell IT Security that you entered information. Use \"Copy report\" below and send it to them yourself.",
  ],
  none: [
    "Good — no further steps needed on your end.",
    "Consider telling IT Security so they can warn others. Use \"Copy report\" below and send it to them yourself.",
  ],
};

function HighRiskScreen({
  onBack, filename, hc, reduceMotion, indicators, emailText, aiSummary, truncated,
}: {
  truncated?: boolean;
  onBack: () => void;
  filename: string;
  hc: boolean;
  reduceMotion: boolean;
  indicators?: Indicator[];
  emailText: string;
  aiSummary?: string;
}) {
  const { copyReport, copyMessage } = useCopyReport("High Risk", filename, indicators);
  const [interaction, setInteraction] = useState<InteractionChoice>(null);
  const textPrimary = hc ? "#F9FAFB" : "#111827";
  const textSecondary = hc ? "#9CA3AF" : "#64748B";
  const cardBg = hc ? "#1F2937" : "white";
  const borderColor = hc ? "#374151" : "#E2E8F0";

  const interactionOptions: { id: InteractionChoice; label: string; icon: React.ReactNode }[] = [
    { id: "link", label: "I clicked a link", icon: <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" /><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" /></svg> },
    { id: "file", label: "I downloaded a file", icon: <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></svg> },
    { id: "info", label: "I entered information", icon: <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg> },
    { id: "none", label: "No, I did not interact", icon: <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg> },
  ];

  return (
    <div className="max-w-3xl mx-auto ps-page px-8 py-10">
      <button onClick={onBack} className="flex items-center gap-1.5 text-sm mb-6 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-md px-1" style={{ color: textSecondary }}>
        <span aria-hidden>{Icon.chevronLeft}</span> Back to Upload
      </button>

      {/* Banner */}
      <div className="ps-banner rounded-2xl px-6 py-5 mb-7 flex items-start gap-4" style={{ background: hc ? "#1a0000" : "#FEF2F2", border: `2px solid ${hc ? "#7F1D1D" : "#FCA5A5"}` }} role="alert" aria-label="High Risk result">
        <div className="flex items-center justify-center rounded-xl flex-shrink-0" style={{ width: 52, height: 52, background: hc ? "#7F1D1D" : "#FEE2E2" }}>
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#DC2626" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" /><line x1="12" y1="9" x2="12" y2="13" /><line x1="12" y1="17" x2="12.01" y2="17" /></svg>
        </div>
        <div className="flex-1">
          <div className="flex flex-wrap items-center gap-2.5 mb-1">
            <span className="px-2.5 py-0.5 rounded-full text-xs font-bold uppercase tracking-wide" style={{ background: "#DC2626", color: "white" }}>High Risk</span>
            {!!indicators?.length && (
              <span className="text-xs font-semibold" style={{ color: hc ? "#FCA5A5" : "#B91C1C" }}>{indicators.length} issue{indicators.length === 1 ? "" : "s"} found</span>
            )}
          </div>
          <h1 className="text-xl font-bold tracking-tight" style={{ color: hc ? "#FCA5A5" : "#991B1B" }}>This email is very likely a phishing attempt.</h1>
        </div>
      </div>

      {/* File row */}
      <div className="flex items-center gap-3 mb-7 px-4 py-3 rounded-xl" style={{ background: hc ? "#1F2937" : "#F8FAFC", border: `1px solid ${borderColor}` }}>
        <span aria-hidden style={{ color: textSecondary }}>{Icon.file}</span>
        <span className="text-xs font-medium flex-1 min-w-0 truncate" title={filename} style={{ fontFamily: "'JetBrains Mono', monospace", color: textPrimary }}>{filename}</span>
        <span className="text-xs flex-shrink-0" style={{ color: textSecondary }}>Scanned just now</span>
      </div>
      {truncated && <TruncatedNotice hc={hc} />}
      <GeminiPanel emailText={emailText} summary={aiSummary} rating="high-risk" reasons={indicators} hc={hc} />

      {/* ── Section 1: What to do ── */}
      <section aria-labelledby="what-to-do" className="mb-7">
        <div className="flex items-center gap-2 mb-3">
          <span className="flex items-center justify-center rounded-full w-6 h-6 text-xs font-bold flex-shrink-0" style={{ background: "#DC2626", color: "white" }} aria-hidden>1</span>
          <h2 id="what-to-do" className="text-base font-bold" style={{ color: textPrimary }}>What to do right now</h2>
        </div>
        <div className="rounded-2xl px-5 py-5" style={{ background: hc ? "#1a0000" : "#FFF5F5", border: `1px solid ${hc ? "#5a1212" : "#FECACA"}` }}>
          <ul className="space-y-3">
            {[
              "Do not click any links or download any attachments in this email.",
              "Do not enter your username, password, or any personal information on any website linked from this email.",
              "Tell IT Security about this email. The \"Copy report\" button below copies a summary you can send them.",
            ].map((step, i) => (
              <li key={i} className="flex items-start gap-3">
                <span className="flex items-center justify-center rounded-full flex-shrink-0 mt-0.5" style={{ width: 20, height: 20, background: hc ? "#7F1D1D" : "#FEE2E2" }} aria-hidden>
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#DC2626" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
                </span>
                <span className="text-sm leading-relaxed" style={{ color: hc ? "#FCA5A5" : "#7F1D1D" }}>{step}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* ── Section 2: Why flagged ── */}
      <section aria-labelledby="why-flagged" className="mb-7">
        <div className="flex items-center gap-2 mb-3">
          <span className="flex items-center justify-center rounded-full w-6 h-6 text-xs font-bold flex-shrink-0" style={{ background: "#DC2626", color: "white" }} aria-hidden>2</span>
          <h2 id="why-flagged" className="text-base font-bold" style={{ color: textPrimary }}>Why this was flagged</h2>
        </div>
        <div className="flex flex-col gap-2.5">
          {indicators?.map((ind, i) => (
            <ExpandableIndicator key={i} label={ind.label} plain={ind.explanation} technical={ind.technical} severity={ind.severity} hc={hc} accentColor="red" />
          ))}
          {!indicators?.length && (
            <p className="text-sm leading-relaxed" style={{ color: textPrimary }}>{NO_REASONS_TEXT}</p>
          )}
        </div>
      </section>

      {/* ── Section 3: Interaction question ── */}
      <section aria-labelledby="did-you-interact" className="mb-7">
        <div className="flex items-center gap-2 mb-3">
          <span className="flex items-center justify-center rounded-full w-6 h-6 text-xs font-bold flex-shrink-0" style={{ background: "#DC2626", color: "white" }} aria-hidden>3</span>
          <h2 id="did-you-interact" className="text-base font-bold" style={{ color: textPrimary }}>Did you already interact with this email?</h2>
        </div>
        <p className="text-sm mb-4" style={{ color: textSecondary }}>Select the option that applies. We will show you the right next steps.</p>
        <div className="grid grid-cols-2 gap-2.5 mb-4" role="group" aria-label="Interaction options">
          {interactionOptions.map(({ id, label, icon }) => {
            const selected = interaction === id;
            const isNone = id === "none";
            return (
              <button
                key={id}
                onClick={() => setInteraction(id)}
                aria-pressed={selected}
                className="flex items-center gap-2.5 px-4 py-3.5 rounded-xl text-sm font-semibold text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 transition-all duration-150"
                style={{
                  border: `2px solid ${selected ? (isNone ? "#059669" : "#DC2626") : (hc ? "#374151" : "#E2E8F0")}`,
                  background: selected ? (isNone ? (hc ? "#052e16" : "#F0FDF4") : (hc ? "#1a0000" : "#FFF5F5")) : (hc ? "#1F2937" : "white"),
                  color: selected ? (isNone ? (hc ? "#6EE7B7" : "#065F46") : (hc ? "#FCA5A5" : "#991B1B")) : textPrimary,
                }}
              >
                <span aria-hidden style={{ flexShrink: 0, color: selected ? (isNone ? "#059669" : "#DC2626") : textSecondary }}>{icon}</span>
                {label}
              </button>
            );
          })}
        </div>

        {/* Next steps reveal */}
        {interaction && (
          <div
            className="rounded-xl px-5 py-4"
            role="region"
            aria-label="Next steps"
            aria-live="polite"
            style={{
              background: interaction === "none" ? (hc ? "#052e16" : "#F0FDF4") : (hc ? "#1a0000" : "#FFF5F5"),
              border: `1px solid ${interaction === "none" ? (hc ? "#14532d" : "#BBF7D0") : (hc ? "#5a1212" : "#FECACA")}`,
              transition: reduceMotion ? "none" : "all 0.2s",
            }}
          >
            <p className="text-xs font-bold uppercase tracking-widest mb-3" style={{ color: interaction === "none" ? (hc ? "#6EE7B7" : "#065F46") : (hc ? "#FCA5A5" : "#991B1B") }}>
              Next steps
            </p>
            <ol className="space-y-2.5">
              {INTERACTION_NEXT_STEPS[interaction].map((step, i) => (
                <li key={i} className="flex items-start gap-3">
                  <span className="flex items-center justify-center rounded-full flex-shrink-0 text-xs font-bold mt-0.5" style={{ width: 20, height: 20, background: interaction === "none" ? (hc ? "#14532d" : "#D1FAE5") : (hc ? "#7F1D1D" : "#FEE2E2"), color: interaction === "none" ? (hc ? "#6EE7B7" : "#059669") : (hc ? "#FCA5A5" : "#DC2626") }} aria-hidden>{i + 1}</span>
                  <span className="text-sm leading-relaxed" style={{ color: interaction === "none" ? (hc ? "#6EE7B7" : "#065F46") : (hc ? "#FCA5A5" : "#7F1D1D") }}>{step}</span>
                </li>
              ))}
            </ol>
          </div>
        )}
      </section>

      <p className="text-xs mb-2 min-h-4" style={{ color: textSecondary }} role="status">{copyMessage}</p>

      {/* Actions */}
      <div className="flex gap-3">
        <button
          onClick={copyReport}
          className="flex-1 flex items-center justify-center gap-2.5 py-3.5 rounded-xl text-sm font-bold focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:ring-offset-2"
          style={{
            background: "linear-gradient(135deg,#DC2626 0%,#B91C1C 100%)",
            color: "white",
            boxShadow: "0 4px 12px rgba(220,38,38,0.3)",
            cursor: "pointer",
          }}
        >
          <span aria-hidden>{Icon.file}</span> Copy report
        </button>
        <button onClick={onBack} className="px-5 py-3.5 rounded-xl text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500" style={{ background: hc ? "#374151" : "#F1F5F9", color: hc ? "#D1D5DB" : "#475569", border: `1px solid ${hc ? "#4B5563" : "#E2E8F0"}` }}>
          New Scan
        </button>
      </div>
    </div>
  );
}

// ─── Suspicious Screen ─────────────────────────────────────────────────────────
function SuspiciousScreen({
  onBack, filename, hc, indicators, emailText, aiSummary, truncated,
}: {
  truncated?: boolean;
  onBack: () => void;
  filename: string;
  hc: boolean;
  indicators?: Indicator[];
  emailText: string;
  aiSummary?: string;
}) {
  const { copyReport, copyMessage } = useCopyReport("Suspicious", filename, indicators);
  const textPrimary = hc ? "#F9FAFB" : "#111827";
  const textSecondary = hc ? "#9CA3AF" : "#64748B";
  const borderColor = hc ? "#374151" : "#E2E8F0";

  return (
    <div className="max-w-3xl mx-auto ps-page px-8 py-10">
      <button onClick={onBack} className="flex items-center gap-1.5 text-sm mb-6 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-md px-1" style={{ color: textSecondary }}>
        <span aria-hidden>{Icon.chevronLeft}</span> Back to Upload
      </button>

      {/* Banner — amber, question-mark diamond icon */}
      <div className="ps-banner rounded-2xl px-6 py-5 mb-7 flex items-start gap-4" style={{ background: hc ? "#1a1000" : "#FFFBEB", border: `2px solid ${hc ? "#78350F" : "#FCD34D"}` }} role="alert" aria-label="Suspicious result">
        <div className="flex items-center justify-center rounded-xl flex-shrink-0" style={{ width: 52, height: 52, background: hc ? "#78350F" : "#FEF3C7" }}>
          {/* Distinct caution shape: question-mark in a diamond-ish shield */}
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#D97706" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M12 2L2 7l10 5 10-5-10-5z" /><path d="M2 17l10 5 10-5" /><path d="M2 12l10 5 10-5" />
          </svg>
        </div>
        <div className="flex-1">
          <div className="flex flex-wrap items-center gap-2.5 mb-1">
            <span className="px-2.5 py-0.5 rounded-full text-xs font-bold uppercase tracking-wide" style={{ background: "#B45309", color: "white" }}>Suspicious</span>
            {!!indicators?.length && (
              <span className="text-xs font-semibold" style={{ color: hc ? "#FCD34D" : "#92400E" }}>{indicators.length} caution signal{indicators.length === 1 ? "" : "s"} found</span>
            )}
          </div>
          <h1 className="text-xl font-bold tracking-tight" style={{ color: hc ? "#FCD34D" : "#92400E" }}>This email has some unusual characteristics.</h1>
        </div>
      </div>

      {/* File row */}
      <div className="flex items-center gap-3 mb-7 px-4 py-3 rounded-xl" style={{ background: hc ? "#1F2937" : "#F8FAFC", border: `1px solid ${borderColor}` }}>
        <span aria-hidden style={{ color: textSecondary }}>{Icon.file}</span>
        <span className="text-xs font-medium flex-1 min-w-0 truncate" title={filename} style={{ fontFamily: "'JetBrains Mono', monospace", color: textPrimary }}>{filename}</span>
        <span className="text-xs flex-shrink-0" style={{ color: textSecondary }}>Scanned just now</span>
      </div>
      {truncated && <TruncatedNotice hc={hc} />}
      <GeminiPanel emailText={emailText} summary={aiSummary} rating="suspicious" reasons={indicators} hc={hc} />

      {/* ── Section 1: Be cautious ── */}
      <section aria-labelledby="be-cautious" className="mb-7">
        <div className="flex items-center gap-2 mb-3">
          <span className="flex items-center justify-center rounded-full w-6 h-6 text-xs font-bold flex-shrink-0" style={{ background: "#B45309", color: "white" }} aria-hidden>1</span>
          <h2 id="be-cautious" className="text-base font-bold" style={{ color: textPrimary }}>Be cautious before acting</h2>
        </div>
        <div className="rounded-2xl px-5 py-5" style={{ background: hc ? "#1a1000" : "#FFFBEB", border: `1px solid ${hc ? "#78350F" : "#FDE68A"}` }}>
          <ul className="space-y-3">
            {[
              "Do not click any links until you have confirmed this email is genuine.",
              "Contact the sender directly using a phone number or email address you already trust — not the contact details in this email.",
              "If the email is asking you to log in or share information, visit the website by typing the address yourself rather than clicking a link.",
            ].map((step, i) => (
              <li key={i} className="flex items-start gap-3">
                <span className="flex items-center justify-center rounded-full flex-shrink-0 mt-0.5" style={{ width: 20, height: 20, background: hc ? "#78350F" : "#FEF3C7" }} aria-hidden>
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#D97706" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" /><line x1="12" y1="9" x2="12" y2="13" /><line x1="12" y1="17" x2="12.01" y2="17" /></svg>
                </span>
                <span className="text-sm leading-relaxed" style={{ color: hc ? "#FCD34D" : "#78350F" }}>{step}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* ── Section 2: Why flagged ── */}
      <section aria-labelledby="why-suspicious" className="mb-7">
        <div className="flex items-center gap-2 mb-3">
          <span className="flex items-center justify-center rounded-full w-6 h-6 text-xs font-bold flex-shrink-0" style={{ background: "#B45309", color: "white" }} aria-hidden>2</span>
          <h2 id="why-suspicious" className="text-base font-bold" style={{ color: textPrimary }}>Why this was flagged</h2>
        </div>
        {(indicators?.length ?? 0) > 1 && (
          <p className="text-sm mb-4" style={{ color: textSecondary }}>None of these signals alone confirms a phishing attempt, but together they are worth verifying before you act.</p>
        )}
        <div className="flex flex-col gap-2.5">
          {indicators?.map((ind, i) => (
            <ExpandableIndicator key={i} label={ind.label} plain={ind.explanation} technical={ind.technical} severity={ind.severity} hc={hc} accentColor="amber" />
          ))}
          {!indicators?.length && (
            <p className="text-sm leading-relaxed" style={{ color: textPrimary }}>{NO_REASONS_TEXT}</p>
          )}
        </div>
      </section>

      <p className="text-xs mb-2 min-h-4" style={{ color: textSecondary }} role="status">{copyMessage}</p>

      {/* Actions — secondary copy button, prominent return */}
      <div className="flex gap-3 flex-wrap">
        <button
          onClick={onBack}
          className="flex-1 flex items-center justify-center gap-2.5 py-3.5 rounded-xl text-sm font-bold focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
          style={{ background: "linear-gradient(135deg,#2563EB 0%,#1D4ED8 100%)", color: "white", boxShadow: "0 4px 12px rgba(37,99,235,0.25)" }}
        >
          <span aria-hidden>{Icon.chevronLeft}</span> Return to Upload
        </button>
        <button
          onClick={copyReport}
          className="flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
          style={{
            background: hc ? "#374151" : "white",
            color: hc ? "#FCD34D" : "#92400E",
            border: `1.5px solid ${hc ? "#78350F" : "#FDE68A"}`,
            cursor: "pointer",
          }}
        >
          <span aria-hidden style={{ flexShrink: 0 }}>{Icon.file}</span>
          Copy report
        </button>
      </div>
    </div>
  );
}

// ─── Safe / No Threats Detected Screen ────────────────────────────────────────
function SafeScreen({
  onBack, filename, hc, emailText, aiSummary, indicators,
}: {
  indicators?: Indicator[];
  onBack: () => void;
  filename: string;
  hc: boolean;
  emailText: string;
  aiSummary?: string;
}) {
  const textPrimary = hc ? "#F9FAFB" : "#111827";
  const textSecondary = hc ? "#9CA3AF" : "#64748B";
  const borderColor = hc ? "#374151" : "#E2E8F0";

  return (
    <div className="max-w-2xl mx-auto ps-page px-8 py-10">
      <button onClick={onBack} className="flex items-center gap-1.5 text-sm mb-6 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-md px-1" style={{ color: textSecondary }}>
        <span aria-hidden>{Icon.chevronLeft}</span> Back to Upload
      </button>

      {/* Banner */}
      <div className="ps-banner rounded-2xl px-6 py-5 mb-7 flex items-start gap-4" style={{ background: hc ? "#052e16" : "#F0FDF4", border: `2px solid ${hc ? "#14532d" : "#86EFAC"}` }} role="status" aria-label="No threats detected">
        <div className="flex items-center justify-center rounded-xl flex-shrink-0" style={{ width: 52, height: 52, background: hc ? "#14532d" : "#D1FAE5" }}>
          <span style={{ color: "#059669" }} aria-hidden>{Icon.shieldCheck}</span>
        </div>
        <div className="flex-1">
          <div className="flex flex-wrap items-center gap-2.5 mb-1">
            <span className="px-2.5 py-0.5 rounded-full text-xs font-bold uppercase tracking-wide" style={{ background: "#047857", color: "white" }}>No Threats Detected</span>
          </div>
          <h1 className="text-xl font-bold tracking-tight" style={{ color: hc ? "#6EE7B7" : "#065F46" }}>This email looks safe.</h1>
        </div>
      </div>

      {/* File row */}
      <div className="flex items-center gap-3 mb-7 px-4 py-3 rounded-xl" style={{ background: hc ? "#1F2937" : "#F8FAFC", border: `1px solid ${borderColor}` }}>
        <span aria-hidden style={{ color: textSecondary }}>{Icon.file}</span>
        <span className="text-xs font-medium flex-1 min-w-0 truncate" title={filename} style={{ fontFamily: "'JetBrains Mono', monospace", color: textPrimary }}>{filename}</span>
        <span className="text-xs flex-shrink-0" style={{ color: textSecondary }}>Scanned just now</span>
      </div>
      <GeminiPanel emailText={emailText} summary={aiSummary} rating="safe" reasons={indicators} hc={hc} />

      {/* Why it looks safe — only real scan information */}
      <div className="rounded-2xl px-5 py-4 mb-6" style={{ background: hc ? "#052e16" : "#F0FDF4", border: `1px solid ${hc ? "#14532d" : "#D1FAE5"}` }}>
        <p className="text-sm leading-relaxed" style={{ color: textPrimary }}>
          {aiSummary && aiSummary.trim()
            ? aiSummary
            : "Our automated checks found no warning signs in this email. An AI review was not available for this scan."}
        </p>
      </div>

      {/* Stay alert reminder */}
      <div className="rounded-xl px-5 py-4 mb-8 flex items-start gap-3" style={{ background: hc ? "#1F2937" : "#F8FAFC", border: `1px solid ${borderColor}` }}>
        <span className="flex-shrink-0 mt-0.5" style={{ color: "#64748B" }} aria-hidden>{Icon.info}</span>
        <p className="text-sm leading-relaxed" style={{ color: textSecondary }}>
          No tool is perfect. If something still feels off, don&apos;t click links or open attachments, and check with the sender another way.
        </p>
      </div>

      {/* Single action */}
      <button
        onClick={onBack}
        className="w-full flex items-center justify-center gap-2.5 py-3.5 rounded-xl text-sm font-bold text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 focus-visible:ring-offset-2"
        style={{ background: "linear-gradient(135deg,#047857 0%,#065F46 100%)", boxShadow: "0 4px 12px rgba(5,150,105,0.3)" }}
      >
        <span aria-hidden>{Icon.chevronLeft}</span> Return to Upload
      </button>
    </div>
  );
}

// ─── Check Incomplete Screen ───────────────────────────────────────────────────
function IncompleteScreen({
  onBack, onRescanned, onSaveOnly, beginScan, filename, inputType, hc, emailText, truncated,
}: {
  inputType: ScanInputType;
  truncated: boolean;
  beginScan: () => () => boolean;
  onBack: () => void;
  onSaveOnly: (result: ScanResult, filename: string, analysis: AnalysisResult) => void;
  onRescanned: (result: ScanResult, filename: string, analysis: AnalysisResult, content: string, inputType: ScanInputType) => void;
  filename: string;
  hc: boolean;
  emailText: string;
}) {
  const [scanning, setScanning] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const textPrimary = hc ? "#F9FAFB" : "#111827";
  const textSecondary = hc ? "#9CA3AF" : "#64748B";
  const borderColor = hc ? "#374151" : "#E2E8F0";
  const panelBg = hc ? "#1F2937" : "#F8FAFC";

  const unreadable = inputType === "file" && !isReadableFile(filename);

  const scanAgain = async () => {
    setScanning(true);
    const stillSignedIn = beginScan();
    const { result, analysis } = await runScan(emailText, filename, inputType);
    if (!stillSignedIn()) return;
    // If the user left this page while waiting, record the scan but don't pull them back.
    if (!mounted.current) {
      onSaveOnly(result, filename, analysis);
      return;
    }
    setScanning(false);
    onRescanned(result, filename, analysis, emailText, inputType);
  };

  return (
    <div className="max-w-2xl mx-auto ps-page px-8 py-10">
      <button onClick={onBack} className="flex items-center gap-1.5 text-sm mb-6 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-md px-1" style={{ color: textSecondary }}>
        <span aria-hidden>{Icon.chevronLeft}</span> Back to Upload
      </button>

      {/* Banner — neutral slate */}
      <div className="ps-banner rounded-2xl px-6 py-5 mb-7 flex items-start gap-4" style={{ background: panelBg, border: `2px solid ${hc ? "#374151" : "#CBD5E1"}` }} role="status">
        <div className="flex items-center justify-center rounded-xl flex-shrink-0" style={{ width: 52, height: 52, background: hc ? "#374151" : "#E2E8F0", color: hc ? "#CBD5E1" : "#475569" }}>
          <span aria-hidden>{Icon.info}</span>
        </div>
        <div className="flex-1">
          <div className="flex flex-wrap items-center gap-2.5 mb-1">
            <span className="px-2.5 py-0.5 rounded-full text-xs font-bold uppercase tracking-wide" style={{ background: "#475569", color: "white" }}>Check incomplete</span>
          </div>
          <h1 className="text-xl font-bold tracking-tight" style={{ color: textPrimary }}>We couldn&apos;t fully check this email</h1>
        </div>
      </div>

      {/* File row */}
      <div className="flex items-center gap-3 mb-7 px-4 py-3 rounded-xl" style={{ background: panelBg, border: `1px solid ${borderColor}` }}>
        <span aria-hidden style={{ color: textSecondary }}>{Icon.file}</span>
        <span className="text-xs font-medium flex-1 min-w-0 truncate" title={filename} style={{ fontFamily: "'JetBrains Mono', monospace", color: textPrimary }}>{filename}</span>
        <span className="text-xs flex-shrink-0" style={{ color: textSecondary }}>Scanned just now</span>
      </div>

      <div className="rounded-xl px-5 py-4 mb-8" style={{ background: panelBg, border: `1px solid ${borderColor}` }}>
        <p className="text-sm leading-relaxed" style={{ color: textPrimary }}>
          {unreadable
            ? "We can't read the text inside this kind of file yet. Paste the email text instead, or don't open it unless you know who sent it."
            : truncated
            ? "This email is too long for us to check in full. Only the first part was reviewed, so we can't confirm it's safe. Don't click links or open attachments unless you're sure who sent it."
            : "Our AI review didn't finish, so we can't confirm it's safe. Don't click links or open attachments unless you're sure who sent it. Try scanning again."}
        </p>
      </div>

      {!unreadable && !truncated && (
        <button
          onClick={scanAgain}
          disabled={scanning}
          className="w-full flex items-center justify-center gap-2.5 py-3.5 rounded-xl text-sm font-bold text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
          style={{ background: "#475569", cursor: scanning ? "wait" : "pointer" }}
        >
          <span aria-hidden>{Icon.shield}</span> {scanning ? "Scanning…" : "Scan again"}
        </button>
      )}
    </div>
  );
}

// ─── Scan History Screen ───────────────────────────────────────────────────────
function HistoryScreen({ hc, recentScans }: { hc: boolean; recentScans: { id: number; name: string; status: string; time: string }[] }) {
  const [filter, setFilter] = useState<"all" | "high-risk" | "suspicious" | "safe" | "incomplete">("all");
  const textPrimary = hc ? "#F9FAFB" : "#111827";
  const textSecondary = hc ? "#9CA3AF" : "#64748B";
  const cardBg = hc ? "#1F2937" : "white";
  const borderColor = hc ? "#374151" : "#E2E8F0";
  const items = recentScans.filter((h) => filter === "all" || h.status === filter);

  return (
    <div className="max-w-3xl mx-auto ps-page px-8 py-10">
      <div className="ps-history-header mb-8 flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight mb-1" style={{ color: textPrimary }}>Scan History</h1>
          <p className="text-sm" style={{ color: textSecondary }}>All previous scans from your account, most recent first.</p>
        </div>
        <div className="ps-history-filters flex gap-2">
          {(["all", "high-risk", "suspicious", "safe", "incomplete"] as const).map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              aria-pressed={filter === f}
              className="px-3.5 py-2 rounded-lg text-xs font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 transition-colors duration-150"
              style={{
                background: filter === f ? "#2563EB" : (hc ? "#374151" : "#F1F5F9"),
                color: filter === f ? "white" : (hc ? "#D1D5DB" : "#475569"),
              }}
            >
              {f === "all" ? "All" : f === "high-risk" ? "High Risk" : f === "suspicious" ? "Suspicious" : f === "safe" ? "Safe" : "Incomplete"}
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-2xl overflow-hidden" style={{ border: `1px solid ${borderColor}` }}>
        <div className="ps-history-head grid px-5 py-3 text-xs font-bold uppercase tracking-wider" style={{ gridTemplateColumns: "1fr auto auto", gap: "1rem", background: hc ? "#111827" : "#F8FAFC", color: textSecondary, borderBottom: `1px solid ${borderColor}` }}>
          <span>File</span><span>Result</span><span className="ps-history-date">Date</span>
        </div>
        {items.map((item, i) => (
          <div key={item.id} className="ps-history-row grid px-5 py-4 items-center" style={{ gridTemplateColumns: "1fr auto auto", gap: "1rem", background: cardBg, borderTop: i > 0 ? `1px solid ${hc ? "#111827" : "#F8FAFC"}` : "none" }}>
            <div className="flex items-center gap-3 min-w-0">
              <span className="flex items-center justify-center rounded-lg flex-shrink-0" style={{ width: 32, height: 32, background: hc ? "#374151" : "#F1F5F9" }} aria-hidden>{Icon.file}</span>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold truncate" title={item.name} style={{ fontFamily: "'JetBrains Mono', monospace", color: textPrimary }}>{item.name}</p>
              </div>
            </div>
            <StatusBadge status={item.status} />
            <span className="ps-history-date text-xs whitespace-nowrap" style={{ color: textSecondary }}>{item.time}</span>
          </div>
        ))}
        {items.length === 0 && (
          <div className="px-5 py-12 text-center" style={{ background: cardBg }}>
            <p className="text-sm" style={{ color: textSecondary }}>No scans match this filter.</p>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Alerts Screen ─────────────────────────────────────────────────────────────
function AlertsScreen({ hc }: { hc: boolean }) {
  const [dismissed, setDismissed] = useState<number[]>([]);
  const textPrimary = hc ? "#F9FAFB" : "#111827";
  const textSecondary = hc ? "#9CA3AF" : "#64748B";
  const visible = ALERT_ITEMS.filter((a) => !dismissed.includes(a.id));

  const severityStyle = (s: string, hc: boolean) => {
    if (s === "critical") return { bg: hc ? "#3B0000" : "#FFF5F5", border: hc ? "#7F1D1D" : "#FECACA", dot: "#DC2626", tag: hc ? "#FCA5A5" : "#B91C1C", text: hc ? "#FCA5A5" : "#991B1B", label: "Critical" };
    if (s === "high") return { bg: hc ? "#3B1500" : "#FFFBEB", border: hc ? "#78350F" : "#FDE68A", dot: "#D97706", tag: hc ? "#FCD34D" : "#92400E", text: hc ? "#FCD34D" : "#92400E", label: "High" };
    if (s === "medium") return { bg: hc ? "#1e3a5f" : "#EFF6FF", border: hc ? "#1e40af" : "#BFDBFE", dot: "#3B82F6", tag: hc ? "#93C5FD" : "#1D4ED8", text: hc ? "#93C5FD" : "#1D4ED8", label: "Medium" };
    return { bg: hc ? "#1F2937" : "#F8FAFC", border: hc ? "#374151" : "#E2E8F0", dot: "#64748B", tag: hc ? "#9CA3AF" : "#475569", text: hc ? "#9CA3AF" : "#475569", label: "Info" };
  };

  return (
    <div className="max-w-3xl mx-auto ps-page px-8 py-10">
      <div className="mb-8">
        <p className="text-sm font-semibold mb-4" style={{ color: textPrimary }}>Sample alerts for demonstration. Your scans do not create alerts yet.</p>
        <h1 className="text-2xl font-bold tracking-tight mb-1" style={{ color: textPrimary }}>Alerts</h1>
        <p className="text-sm" style={{ color: textSecondary }}>{visible.filter((a) => !a.read).length} unread alert{visible.filter((a) => !a.read).length !== 1 ? "s" : ""}</p>
      </div>
      <div className="flex flex-col gap-3">
        {visible.map((alert) => {
          const s = severityStyle(alert.severity, hc);
          return (
            <div key={alert.id} className="rounded-2xl px-5 py-4 flex gap-4" style={{ background: s.bg, border: `1px solid ${s.border}`, opacity: alert.read ? 0.75 : 1 }}>
              <span className="w-2 h-2 rounded-full flex-shrink-0 mt-2" style={{ background: s.dot }} aria-hidden />
              <div className="flex-1 min-w-0">
                <div className="flex items-start justify-between gap-3 mb-1">
                  <p className="text-sm font-bold leading-tight" style={{ color: s.text }}>{alert.title}</p>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <span className="text-xs" style={{ color: textSecondary }}>{alert.time}</span>
                    <button
                      onClick={() => setDismissed((d) => [...d, alert.id])}
                      aria-label={`Dismiss alert: ${alert.title}`}
                      className="p-1 rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                      style={{ color: textSecondary }}
                    >
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
                    </button>
                  </div>
                </div>
                <p className="text-xs leading-relaxed" style={{ color: s.text }}>{alert.detail}</p>
                <div className="flex items-center gap-2 mt-2">
                  <span className="px-2 py-0.5 rounded-md text-xs font-bold uppercase tracking-wide" style={{ background: `${s.dot}22`, color: s.tag }}>{s.label}</span>
                  {!alert.read && <span className="text-xs font-semibold" style={{ color: s.tag }}>New</span>}
                </div>
              </div>
            </div>
          );
        })}
        {visible.length === 0 && (
          <div className="flex flex-col items-center py-16" style={{ color: textSecondary }}>
            <span aria-hidden className="mb-3 opacity-40">{Icon.bell}</span>
            <p className="text-sm font-medium">All alerts dismissed</p>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Settings Screen ───────────────────────────────────────────────────────────
// Defined outside SettingsScreen: a component defined inside another one is
// recreated on every render, which makes inputs inside it lose focus while typing.
function Section({ title, hc, children }: { title: string; hc: boolean; children: React.ReactNode }) {
  const borderColor = hc ? "#374151" : "#E2E8F0";
  return (
    <div className="rounded-2xl overflow-hidden mb-6" style={{ border: `1px solid ${borderColor}`, background: hc ? "#1F2937" : "white" }}>
      <div className="ps-section-pad px-6 py-4" style={{ borderBottom: `1px solid ${borderColor}`, background: hc ? "#111827" : "#F8FAFC" }}>
        <h2 className="text-xs font-bold uppercase tracking-widest" style={{ color: hc ? "#9CA3AF" : "#64748B" }}>{title}</h2>
      </div>
      <div>{children}</div>
    </div>
  );
}

function Row({ hc, children }: { hc: boolean; children: React.ReactNode }) {
  return <div className="ps-section-pad px-6 py-5" style={{ borderTop: `1px solid ${hc ? "#374151" : "#E2E8F0"}` }}>{children}</div>;
}

function SettingsScreen({
  settings, onSettings, hc, currentUser, onUserUpdate, onToast,
}: {
  settings: AppSettings;
  onSettings: (s: AppSettings) => void;
  hc: boolean;
  currentUser: CurrentUser | null;
  onUserUpdate: (u: CurrentUser) => void;
  onToast: (msg: string, type: "success" | "error" | "info") => void;
}) {
  const textPrimary = hc ? "#F9FAFB" : "#111827";
  const textSecondary = hc ? "#9CA3AF" : "#64748B";
  const cardBg = hc ? "#1F2937" : "white";
  const borderColor = hc ? "#374151" : "#E2E8F0";

  const [editingProfile, setEditingProfile] = useState(false);
  const [editName, setEditName] = useState(currentUser?.name ?? "");
  const [editRole, setEditRole] = useState(currentUser?.role ?? "");
  const [editAvatar, setEditAvatar] = useState<string | null>(currentUser?.avatar ?? null);
  const [savingProfile, setSavingProfile] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement>(null);
     const API_BASE = (import.meta.env.VITE_API_URL ?? "http://localhost:3001").replace(/\/+$/, "");

  const startEditing = () => {
    setEditName(currentUser?.name ?? "");
    setEditRole(currentUser?.role ?? "");
    setEditAvatar(currentUser?.avatar ?? null);
    setEditingProfile(true);
  };

  const handleAvatarPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setEditAvatar(String(reader.result ?? ""));
    reader.readAsDataURL(file);
  };

  const saveProfile = async () => {
    if (!currentUser) return;
    setSavingProfile(true);
    try {
      const res = await fetch(`${API_BASE}/api/users/${currentUser.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: editName, role: editRole, avatar: editAvatar }),
      });
      const data = await res.json();
      if (!res.ok) {
        onToast(data.error || "Failed to update profile.", "error");
        setSavingProfile(false);
        return;
      }
      onUserUpdate(data.user);
      onToast("Profile updated.", "success");
      setEditingProfile(false);
    } catch {
      onToast("Couldn't reach the server to save your profile.", "error");
    } finally {
      setSavingProfile(false);
    }
  };

  // ── Share-app QR code (encodes wherever this page is currently running) ──
  const [shareQrDataUrl, setShareQrDataUrl] = useState("");
  useEffect(() => {
    QRCode.toDataURL(window.location.origin, { width: 200, margin: 1 })
      .then(setShareQrDataUrl)
      .catch(() => { });
  }, []);

  const [mfaSettingUp, setMfaSettingUp] = useState(false);
  const [mfaSecret, setMfaSecret] = useState("");
  const [mfaQrDataUrl, setMfaQrDataUrl] = useState("");
  const [mfaCode, setMfaCode] = useState("");
  const [mfaError, setMfaError] = useState("");
  const [mfaBusy, setMfaBusy] = useState(false);

  const startMfaSetup = async () => {
    if (!currentUser) return;
    setMfaBusy(true);
    setMfaError("");
    try {
      const res = await fetch(`${API_BASE}/api/users/${currentUser.id}/2fa/setup`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        onToast(data.error || "Failed to start 2FA setup.", "error");
        return;
      }
      setMfaSecret(data.secret);
      const qr = await QRCode.toDataURL(data.otpauthUrl, { width: 220, margin: 1 });
      setMfaQrDataUrl(qr);
      setMfaSettingUp(true);
      setMfaCode("");
    } catch {
      onToast("Couldn't reach the server to start 2FA setup.", "error");
    } finally {
      setMfaBusy(false);
    }
  };

  const confirmMfaSetup = async () => {
    if (!currentUser) return;
    if (mfaCode.trim().length !== 6) {
      setMfaError("Enter the 6-digit code from your authenticator app.");
      return;
    }
    setMfaBusy(true);
    setMfaError("");
    try {
      const res = await fetch(`${API_BASE}/api/users/${currentUser.id}/2fa/verify-setup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: mfaCode.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMfaError(data.error || "Incorrect code. Please try again.");
        return;
      }
      onUserUpdate(data.user);
      onToast("Two-factor authentication enabled.", "success");
      setMfaSettingUp(false);
    } catch {
      setMfaError("Couldn't reach the server. Make sure the backend is running.");
    } finally {
      setMfaBusy(false);
    }
  };

  const disableMfa = async () => {
    if (!currentUser) return;
    setMfaBusy(true);
    try {
      const res = await fetch(`${API_BASE}/api/users/${currentUser.id}/2fa/disable`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        onToast(data.error || "Failed to disable 2FA.", "error");
        return;
      }
      onUserUpdate(data.user);
      onToast("Two-factor authentication turned off.", "info");
    } catch {
      onToast("Couldn't reach the server.", "error");
    } finally {
      setMfaBusy(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto ps-page px-8 py-10">
      <div className="mb-8">
        <h1 className="text-2xl font-bold tracking-tight mb-1" style={{ color: textPrimary }}>Settings</h1>
        <p className="text-sm" style={{ color: textSecondary }}>Personalise PhishScan to meet your accessibility and display preferences.</p>
      </div>

      <Section hc={hc} title="Accessibility — Text Size">
        <div className="ps-section-pad px-6 py-5">
          <p className="text-sm font-semibold mb-1" style={{ color: textPrimary }}>Text size</p>
          <p className="text-xs mb-4" style={{ color: textSecondary }}>Adjust the base font size across the entire application. Changes apply instantly.</p>
          <div className="ps-size-options flex gap-3">
            {([["standard", "Standard", "14–16px"], ["large", "Large", "17–19px"], ["xl", "Extra Large", "19–22px"]] as [FontSize, string, string][]).map(([val, label, desc]) => (
              <button
                key={val}
                onClick={() => onSettings({ ...settings, fontSize: val })}
                aria-pressed={settings.fontSize === val}
                className="flex-1 flex flex-col items-center py-4 px-3 rounded-xl border-2 transition-all duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                style={{
                  border: `2px solid ${settings.fontSize === val ? "#2563EB" : (hc ? "#4B5563" : "#E2E8F0")}`,
                  background: settings.fontSize === val ? (hc ? "rgba(37,99,235,0.15)" : "#EFF6FF") : "transparent",
                }}
              >
                <span className="font-bold mb-1" style={{ fontSize: val === "standard" ? 15 : val === "large" ? 18 : 22, color: settings.fontSize === val ? (hc ? "#93C5FD" : "#2563EB") : textPrimary }}>Aa</span>
                <span className="text-xs font-semibold" style={{ color: settings.fontSize === val ? (hc ? "#93C5FD" : "#2563EB") : textPrimary }}>{label}</span>
                <span className="text-xs mt-0.5" style={{ color: textSecondary, fontFamily: "'JetBrains Mono', monospace" }}>{desc}</span>
              </button>
            ))}
          </div>
        </div>
      </Section>

      <Section hc={hc} title="Accessibility — Display">
        <Row hc={hc}>
          <div className="ps-setting-row flex items-start justify-between gap-8">
            <div>
              <p className="text-sm font-semibold mb-1" style={{ color: textPrimary }}>High Contrast Mode</p>
              <p className="text-xs leading-relaxed" style={{ color: textSecondary }}>Increases colour contrast throughout the app for improved legibility on low-vision displays. Switches to a dark, high-contrast colour scheme.</p>
            </div>
            <Toggle checked={settings.highContrast} onChange={(v) => onSettings({ ...settings, highContrast: v })} label="High Contrast Mode" />
          </div>
        </Row>
        <Row hc={hc}>
          <div className="ps-setting-row flex items-start justify-between gap-8">
            <div>
              <p className="text-sm font-semibold mb-1" style={{ color: textPrimary }}>Reduce Motion</p>
              <p className="text-xs leading-relaxed" style={{ color: textSecondary }}>Disables animations, transitions, and spinning indicators. Recommended for users with vestibular disorders or motion sensitivity.</p>
            </div>
            <Toggle checked={settings.reduceMotion} onChange={(v) => onSettings({ ...settings, reduceMotion: v })} label="Reduce Motion" />
          </div>
        </Row>
      </Section>

      <Section hc={hc} title="Account">
        <Row hc={hc}>
          {!editingProfile ? (
            <div className="ps-wrap-row flex items-center justify-between">
              <div className="flex items-center gap-3">
                {currentUser?.avatar ? (
                  <img src={currentUser.avatar} alt="" className="rounded-full object-cover flex-shrink-0" style={{ width: 40, height: 40 }} />
                ) : (
                  <div className="flex items-center justify-center rounded-full text-sm font-bold flex-shrink-0" style={{ width: 40, height: 40, background: "linear-gradient(135deg,#6366F1,#8B5CF6)", color: "white" }}>
                    {currentUser ? currentUser.name.split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase() : "?"}
                  </div>
                )}
                <div>
                  <p className="text-sm font-semibold mb-0.5" style={{ color: textPrimary }}>{currentUser?.name ?? "—"}</p>
                  <p className="text-xs" style={{ color: textSecondary }}>{currentUser?.email ?? ""} &middot; {currentUser?.role ?? ""}</p>
                </div>
              </div>
              <button
                onClick={startEditing}
                className="px-4 py-2 rounded-lg text-xs font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                style={{ background: hc ? "#374151" : "#F1F5F9", color: hc ? "#D1D5DB" : "#475569", border: `1px solid ${borderColor}` }}
              >
                Edit profile
              </button>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              <div className="flex items-center gap-4">
                {editAvatar ? (
                  <img src={editAvatar} alt="" className="rounded-full object-cover flex-shrink-0" style={{ width: 56, height: 56 }} />
                ) : (
                  <div className="flex items-center justify-center rounded-full text-base font-bold flex-shrink-0" style={{ width: 56, height: 56, background: "linear-gradient(135deg,#6366F1,#8B5CF6)", color: "white" }}>
                    {editName ? editName.split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase() : "?"}
                  </div>
                )}
                <div>
                  <button
                    type="button"
                    onClick={() => avatarInputRef.current?.click()}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                    style={{ background: hc ? "#374151" : "#F1F5F9", color: textPrimary, border: `1px solid ${borderColor}` }}
                  >
                    Change photo
                  </button>
                  <input ref={avatarInputRef} type="file" accept="image/*" onChange={handleAvatarPick} className="hidden" />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1.5" style={{ color: textSecondary }}>Full name</label>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg text-sm focus:outline-none"
                  style={{ border: `1.5px solid ${borderColor}`, background: hc ? "#111827" : "white", color: textPrimary }}
                />
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1.5" style={{ color: textSecondary }}>Role / title</label>
                <input
                  type="text"
                  value={editRole}
                  onChange={(e) => setEditRole(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg text-sm focus:outline-none"
                  style={{ border: `1.5px solid ${borderColor}`, background: hc ? "#111827" : "white", color: textPrimary }}
                />
              </div>

              <div className="flex gap-2 justify-end">
                <button
                  onClick={() => setEditingProfile(false)}
                  disabled={savingProfile}
                  className="px-4 py-2 rounded-lg text-xs font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                  style={{ background: hc ? "#374151" : "#F1F5F9", color: hc ? "#D1D5DB" : "#475569", border: `1px solid ${borderColor}` }}
                >
                  Cancel
                </button>
                <button
                  onClick={saveProfile}
                  disabled={savingProfile}
                  className="px-4 py-2 rounded-lg text-xs font-semibold text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                  style={{ background: savingProfile ? "#93C5FD" : "#2563EB" }}
                >
                  {savingProfile ? "Saving…" : "Save changes"}
                </button>
              </div>
            </div>
          )}
        </Row>
        <Row hc={hc}>
          {!mfaSettingUp ? (
            <div className="ps-wrap-row flex items-center justify-between">
              <div>
                <p className="text-sm font-semibold mb-0.5" style={{ color: textPrimary }}>Two-factor authentication</p>
                <p className="text-xs" style={{ color: textSecondary }}>
                  {currentUser?.totpEnabled ? "Enabled with an authenticator app." : "Not yet set up for this account."}
                </p>
              </div>
              {currentUser?.totpEnabled ? (
                <div className="flex items-center gap-3">
                  <span className="flex items-center gap-1.5 text-xs font-bold" style={{ color: "#047857" }}>
                    <span aria-hidden>{Icon.check}</span> Active
                  </span>
                  <button
                    onClick={disableMfa}
                    disabled={mfaBusy}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                    style={{ background: hc ? "#374151" : "#F1F5F9", color: hc ? "#D1D5DB" : "#475569", border: `1px solid ${borderColor}` }}
                  >
                    Disable
                  </button>
                </div>
              ) : (
                <button
                  onClick={startMfaSetup}
                  disabled={mfaBusy || !currentUser}
                  className="px-4 py-2 rounded-lg text-xs font-semibold text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                  style={{ background: mfaBusy ? "#93C5FD" : "#2563EB" }}
                >
                  {mfaBusy ? "Starting…" : "Set up two-factor authentication"}
                </button>
              )}
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              <div>
                <p className="text-sm font-semibold mb-1" style={{ color: textPrimary }}>Scan this code</p>
                <p className="text-xs mb-3" style={{ color: textSecondary }}>Open Google Authenticator, Authy, or any authenticator app, and scan this QR code.</p>
                {mfaQrDataUrl && (
                  <img src={mfaQrDataUrl} alt="Scan with your authenticator app to set up two-factor authentication" className="rounded-lg mb-2" style={{ width: 180, height: 180, border: `1px solid ${borderColor}` }} />
                )}
                <p className="text-xs" style={{ color: textSecondary }}>
                  Can't scan? Enter this code manually: <span style={{ fontFamily: "'JetBrains Mono', monospace", color: textPrimary }}>{mfaSecret}</span>
                </p>
              </div>

              {mfaError && (
                <div role="alert" className="px-3 py-2 rounded-lg text-xs font-medium" style={{ background: hc ? "#1a0000" : "#FEF2F2", border: `1px solid ${hc ? "#5a1212" : "#FECACA"}`, color: hc ? "#FCA5A5" : "#DC2626" }}>
                  {mfaError}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold mb-1.5" style={{ color: textSecondary }}>Enter the 6-digit code from the app</label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, ""))}
                  placeholder="000000"
                  className="w-full px-3 py-2 rounded-lg text-sm focus:outline-none"
                  style={{ border: `1.5px solid ${borderColor}`, background: hc ? "#111827" : "white", color: textPrimary, fontFamily: "'JetBrains Mono', monospace", letterSpacing: "0.2em" }}
                />
              </div>

              <div className="flex gap-2 justify-end">
                <button
                  onClick={() => { setMfaSettingUp(false); setMfaError(""); }}
                  disabled={mfaBusy}
                  className="px-4 py-2 rounded-lg text-xs font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                  style={{ background: hc ? "#374151" : "#F1F5F9", color: hc ? "#D1D5DB" : "#475569", border: `1px solid ${borderColor}` }}
                >
                  Cancel
                </button>
                <button
                  onClick={confirmMfaSetup}
                  disabled={mfaBusy}
                  className="px-4 py-2 rounded-lg text-xs font-semibold text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                  style={{ background: mfaBusy ? "#93C5FD" : "#2563EB" }}
                >
                  {mfaBusy ? "Verifying…" : "Confirm & enable"}
                </button>
              </div>
            </div>
          )}
        </Row>
      </Section>

      <Section hc={hc} title="About">
        <Row hc={hc}>
          <div className="flex items-center gap-4">
            {shareQrDataUrl && (
              <img src={shareQrDataUrl} alt="QR code linking to this PhishScan instance" style={{ width: 96, height: 96, border: `1px solid ${borderColor}`, borderRadius: 8 }} />
            )}
            <div>
              <p className="text-sm font-semibold mb-0.5" style={{ color: textPrimary }}>Scan to open on your phone</p>
              <p className="text-xs leading-relaxed" style={{ color: textSecondary }}>
                Opens this exact page — {window.location.origin}
              </p>
            </div>
          </div>
        </Row>
      </Section>
    </div>
  );
}

// ─── App (root) ───────────────────────────────────────────────────────────────
export default function App() {
  const [view, setView] = useState<View>("login");
  const [currentUser, setCurrentUser] = useState<CurrentUser | null>(null);
  const [pendingMfaUserId, setPendingMfaUserId] = useState<number | null>(null);
  const [activeNav, setActiveNav] = useState("upload");
  const [scanResult, setScanResult] = useState<ScanResult>("high-risk");
  const [scanFilename, setScanFilename] = useState("upload.txt");
  const [scanInputType, setScanInputType] = useState<ScanInputType>("file");
  const [scanAnalysis, setScanAnalysis] = useState<AnalysisResult | null>(null);
  const [scanContent, setScanContent] = useState("");
  const [toast, setToast] = useState<{ msg: string; type: "success" | "error" | "info" } | null>(null);
  const [settings, setSettings] = useState<AppSettings>({ fontSize: "standard", highContrast: false, reduceMotion: false });
  const [recentScans, setRecentScans] = useState<{ id: number; name: string; status: string; time: string }[]>([]);

   const API_BASE = (import.meta.env.VITE_API_URL ?? "http://localhost:3001").replace(/\/+$/, "");
   
  const refreshScans = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE}/api/scans`);
      const data = await res.json();
      setRecentScans(
        data.map((s: any) => ({
          id: s.id,
          name: s.filename,
          status: s.risk_tier,
          time: new Date(s.created_at).toLocaleString(),
        }))
      );
    } catch {
      // Backend not running — fall back to an empty list rather than fake data.
      setRecentScans([]);
    }
  }, []);

  useEffect(() => {
    refreshScans();
  }, [refreshScans]);

  const { fontSize, highContrast: hc, reduceMotion } = settings;
  const fontSizePx = fontSize === "standard" ? 15 : fontSize === "large" ? 17 : 20;

  useEffect(() => {
    document.documentElement.style.fontSize = `${fontSizePx}px`;
  }, [fontSizePx]);

  // result_left: start a timer when a result is shown, and send once when the user leaves it
  // (new scan, another page, sign-out, or tab close/reload). Skipped if under 1 second.
  useEffect(() => {
    const RESULT_LEVELS: Partial<Record<View, ResultRiskLevel>> = {
      "high-risk": "High Risk",
      suspicious: "Suspicious",
      safe: "No Threats Detected",
    };
    const risk_level = RESULT_LEVELS[view];
    if (!risk_level) return;
    const shownAt = performance.now();
    let sent = false;
    const sendOnce = (useBeacon: boolean) => {
      if (sent) return;
      sent = true;
      const ms = performance.now() - shownAt;
      if (ms < 1000) return;
      trackResultLeft({ seconds_on_result: Math.round(ms / 1000), risk_level }, useBeacon);
    };
    const onPageHide = () => sendOnce(true);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      sendOnce(false);
    };
  }, [view]);

  const handleNav = (id: string) => {
    setActiveNav(id);
    if (id === "upload") setView("upload");
    else if (id === "history") setView("history");
    else if (id === "alerts") setView("alerts");
    else if (id === "settings") setView("settings");
  };

  // Called exactly once per finished scan.
  const saveScan = async (result: ScanResult, filename: string, analysis: AnalysisResult) => {
    try {
      const res = await fetch(`${API_BASE}/api/scans`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          filename,
          risk_tier: result,
          indicators: analysis.indicators.map((i) => i.label),
          reported: false,
        }),
      });
      await res.json();
      refreshScans();
    } catch {
      // Backend not running — the app still works locally, it just won't persist this scan.
    }
  };

  const handleScan = (result: ScanResult, filename: string, analysis: AnalysisResult, content: string, inputType: ScanInputType) => {
    saveScan(result, filename, analysis);
    setScanInputType(inputType);
    setScanContent(content);
    setScanResult(result);
    setScanFilename(filename);
    setScanAnalysis(analysis);
    setView("scanning");
  };

  const handleScanDone = () => setView(scanResult);

  // Goes up on every sign-out, so a scan started before it can tell it is out of date,
  // even if someone has signed in again since.
  const sessionRef = useRef(0);
  const beginScan = () => {
    const session = sessionRef.current;
    return () => sessionRef.current === session;
  };

  const handleLogout = () => {
    sessionRef.current += 1;
    setScanContent("");
    setScanAnalysis(null);
    setView("login");
    setActiveNav("upload");
    setCurrentUser(null);
  };

  const showToast = useCallback((msg: string, type: "success" | "error" | "info") => {
    setToast({ msg, type });
  }, []);

  const isAuth = !["login", "mfa"].includes(view);

  const crumbMap: Record<View, string> = {
    login: "Sign In", mfa: "Verify Identity", upload: "New Scan",
    scanning: "Scanning…", "high-risk": "Results — High Risk",
    suspicious: "Results — Suspicious", safe: "Results — No Threats", incomplete: "Results — Check Incomplete",
    history: "Scan History", alerts: "Alerts", settings: "Settings",
  };

  const contentBg = hc ? "#0D1117" : "#F8FAFC";
  const contentText = hc ? "#F9FAFB" : "#0F172A";

  return (
    <div
      style={{
        minHeight: "100vh",
        background: contentBg,
        color: contentText,
        fontFamily: "'Inter', system-ui, sans-serif",
      }}
    >
      {/* Global focus ring */}
      <style>{`
        @keyframes pulse { 0%,100%{box-shadow:0 0 0 0 rgba(37,99,235,0.4)} 50%{box-shadow:0 0 0 12px rgba(37,99,235,0)} }
        @keyframes spin { from{transform:rotate(0deg)} to{transform:rotate(360deg)} }
        .animate-spin { animation: spin 0.7s linear infinite; }
        ${reduceMotion ? "*, *::before, *::after { animation-duration: 0.001ms !important; transition-duration: 0.001ms !important; }" : ""}
      `}</style>

      {/* Login / MFA — no sidebar */}
      {view === "login" && (
        <LoginScreen
          onSuccess={(user) => { setCurrentUser(user); setView("upload"); setActiveNav("upload"); }}
          onMfaRequired={(userId) => { setPendingMfaUserId(userId); setView("mfa"); }}
        />
      )}
      {view === "mfa" && (
        <MFAScreen
          userId={pendingMfaUserId ?? 0}
          onSuccess={(user) => { setCurrentUser(user); setPendingMfaUserId(null); setView("upload"); setActiveNav("upload"); }}
          onBack={() => { setPendingMfaUserId(null); setView("login"); }}
        />
      )}

      {/* Authenticated layout */}
      {isAuth && (
        <div className="flex">
          <Sidebar activeNav={activeNav} onNav={handleNav} onLogout={handleLogout} hc={hc} currentUser={currentUser} />
          <main className="ps-main flex-1 overflow-y-auto" style={{ marginLeft: 240, minHeight: "100vh", background: contentBg }}>
            <MobileTopBar activeNav={activeNav} onNav={handleNav} onLogout={handleLogout} hc={hc} currentUser={currentUser} />
            <TopBar crumb={crumbMap[view]} hc={hc} />
            {view === "upload" && <UploadScreen onScan={handleScan} beginScan={beginScan} hc={hc} reduceMotion={reduceMotion} recentScans={recentScans} />}
            {view === "scanning" && <ScanningScreen checkedContent={scanAnalysis?.checkedContent ?? false} aiReviewed={scanAnalysis?.aiReviewed ?? false} filename={scanFilename} onDone={handleScanDone} reduceMotion={reduceMotion} hc={hc} />}
            {view === "high-risk" && <HighRiskScreen onBack={() => { setView("upload"); setActiveNav("upload"); }} filename={scanFilename} hc={hc} reduceMotion={reduceMotion} indicators={scanAnalysis?.indicators} truncated={scanAnalysis?.textTruncated} emailText={scanContent} aiSummary={scanAnalysis?.aiSummary} />}
            {view === "suspicious" && <SuspiciousScreen onBack={() => { setView("upload"); setActiveNav("upload"); }} filename={scanFilename} hc={hc} indicators={scanAnalysis?.indicators} truncated={scanAnalysis?.textTruncated} emailText={scanContent} aiSummary={scanAnalysis?.aiSummary} />}
            {view === "safe" && <SafeScreen indicators={scanAnalysis?.indicators} onBack={() => { setView("upload"); setActiveNav("upload"); }} filename={scanFilename} hc={hc} emailText={scanContent} aiSummary={scanAnalysis?.aiSummary} />}
            {view === "incomplete" && <IncompleteScreen onBack={() => { setView("upload"); setActiveNav("upload"); }} onRescanned={handleScan} onSaveOnly={saveScan} beginScan={beginScan} filename={scanFilename} inputType={scanInputType} hc={hc} emailText={scanContent} truncated={!!scanAnalysis?.textTruncated} />}
            {view === "history" && <HistoryScreen hc={hc} recentScans={recentScans} />}
            {view === "alerts" && <AlertsScreen hc={hc} />}
            {view === "settings" && <SettingsScreen settings={settings} onSettings={setSettings} hc={hc} currentUser={currentUser} onUserUpdate={setCurrentUser} onToast={showToast} />}
          </main>
        </div>
      )}

      {/* Toast */}
      {toast && <Toast message={toast.msg} type={toast.type} onDismiss={() => setToast(null)} />}
    </div>
  );
}
