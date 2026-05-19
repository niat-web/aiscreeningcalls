import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { BadgeIndianRupee, Bell, BookOpen, CircleHelp, Compass, Info, PlayCircle } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { toast } from "@/components/ui/Toast";
import { useWallet } from "@/hooks/useWallet";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { usePlatformLeads } from "@/hooks/usePlatform";

const WALLET_INFO_TEXT =
  "Balance is charged at ₹6 per call-minute — your plan's monthly minute " +
  "allowance plus any added funds, minus the minutes used this month.";

/** Compact "x ago" label for notification timestamps. */
function timeAgo(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

export function TopUtilityBar() {
  const navigate = useNavigate();
  const { data: currentUser } = useCurrentUser();
  const { data: wallet } = useWallet();
  const [helpOpen, setHelpOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const helpWrapRef = useRef<HTMLDivElement | null>(null);
  const notifWrapRef = useRef<HTMLDivElement | null>(null);

  const isPlatformAdmin = Boolean(currentUser?.isPlatformAdmin);

  // Responses/fund-request notifications are a super-admin concern — only
  // fetch (and only show the bell) for platform admins.
  const { data: leads = [] } = usePlatformLeads(isPlatformAdmin);
  const unverified = leads.filter((l) => l.status !== "verified");
  const unverifiedCount = unverified.length;

  // Close either menu on an outside click.
  useEffect(() => {
    function onClick(event: MouseEvent) {
      const t = event.target as Node;
      if (!helpWrapRef.current?.contains(t)) setHelpOpen(false);
      if (!notifWrapRef.current?.contains(t)) setNotifOpen(false);
    }
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  const balanceLabel = new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(wallet?.balance ?? 0);

  const helpMenu = helpOpen ? (
    <div className="help-menu" role="menu">
      <button
        type="button"
        onClick={() => { setHelpOpen(false); toast.info("Guided tour is coming soon."); }}
      >
        <Compass size={15} /> Take a Tour
      </button>
      <button
        type="button"
        onClick={() => { setHelpOpen(false); toast.info("Demo video is coming soon."); }}
      >
        <PlayCircle size={15} /> Watch Demo
      </button>
      <a
        href="/documentation"
        target="_blank"
        rel="noreferrer"
        onClick={() => setHelpOpen(false)}
      >
        <BookOpen size={15} /> Documentation
      </a>
    </div>
  ) : null;

  return (
    <div className="top-utility-bar">
      {/* Notifications — super-admin only. Badge counts unverified responses;
          verifying one on the Responses page removes it from the count. */}
      {isPlatformAdmin ? (
        <div className="notif-wrap" ref={notifWrapRef}>
          <Button
            className="icon-square"
            aria-label={`Notifications${unverifiedCount > 0 ? ` (${unverifiedCount} pending)` : ""}`}
            onClick={() => setNotifOpen((v) => !v)}
          >
            <Bell size={18} />
          </Button>
          {unverifiedCount > 0 ? (
            <span className="notif-badge">{unverifiedCount > 99 ? "99+" : unverifiedCount}</span>
          ) : null}
          {notifOpen ? (
            <div className="notif-menu" role="menu">
              <div className="notif-menu__head">
                <strong>Notifications</strong>
                {unverifiedCount > 0 ? <span>{unverifiedCount} pending</span> : null}
              </div>
              {unverifiedCount === 0 ? (
                <div className="notif-menu__empty">You're all caught up.</div>
              ) : (
                unverified.slice(0, 8).map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    className="notif-item"
                    onClick={() => { setNotifOpen(false); navigate("/platform/responses"); }}
                  >
                    <span className="notif-item__title">{n.name}</span>
                    <span className="notif-item__sub">
                      {n.requestType === "fund_request" ? "Add-funds request" : "New response"}
                      {" · "}
                      {timeAgo(n.createdAt)}
                    </span>
                  </button>
                ))
              )}
              {unverifiedCount > 0 ? (
                <button
                  type="button"
                  className="notif-menu__all"
                  onClick={() => { setNotifOpen(false); navigate("/platform/responses"); }}
                >
                  View all responses
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      <span className="wallet-info" tabIndex={0} aria-label="About this balance">
        <Info size={15} />
        <span className="wallet-info__pop">{WALLET_INFO_TEXT}</span>
      </span>
      <div className="balance-chip">
        <div className="balance-chip__icon">
          <BadgeIndianRupee size={16} />
        </div>
        <div>
          <span>BALANCE</span>
          <strong>{balanceLabel}</strong>
        </div>
      </div>
      <Button variant="primary" onClick={() => navigate("/add-more-funds")}>
        Add more funds
      </Button>
      <div className="help-menu-wrap" ref={helpWrapRef}>
        <Button
          className="icon-square"
          aria-label="Help"
          onClick={() => setHelpOpen((v) => !v)}
        >
          <CircleHelp size={18} />
        </Button>
        {helpMenu}
      </div>
    </div>
  );
}
