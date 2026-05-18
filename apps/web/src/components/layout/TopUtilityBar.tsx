import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { BadgeIndianRupee, BookOpen, CircleHelp, Compass, Info, PlayCircle } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { toast } from "@/components/ui/Toast";
import { useWallet } from "@/hooks/useWallet";
import { useCurrentUser } from "@/hooks/useCurrentUser";

const WALLET_INFO_TEXT =
  "Your account credits are usage-based and never expire — you're charged " +
  "only ₹6 per call-minute, and any unused balance always carries over.";

export function TopUtilityBar() {
  const navigate = useNavigate();
  const { data: currentUser } = useCurrentUser();
  const { data: wallet } = useWallet();
  const [helpOpen, setHelpOpen] = useState(false);
  const helpWrapRef = useRef<HTMLDivElement | null>(null);

  const isPlatformAdmin = Boolean(currentUser?.isPlatformAdmin);

  // Close the Help menu on any outside click.
  useEffect(() => {
    function onClick(event: MouseEvent) {
      if (!helpWrapRef.current?.contains(event.target as Node)) setHelpOpen(false);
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

  // Super-admins are not a paying organization — show only Help.
  if (isPlatformAdmin) {
    return (
      <div className="top-utility-bar">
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

  return (
    <div className="top-utility-bar">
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
