import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, BadgeIndianRupee, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { Textarea } from "@/components/ui/Textarea";
import { PageHeader } from "@/components/ui/PageHeader";
import { toast } from "@/components/ui/Toast";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useWallet, useSubmitFundRequest } from "@/hooks/useWallet";

const AMOUNT_PRESETS = [5000, 10000, 25000, 50000, 100000];

export default function AddMoreFundsPage() {
  const navigate = useNavigate();
  const { data: currentUser } = useCurrentUser();
  const { data: wallet } = useWallet();
  const submit = useSubmitFundRequest();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [amount, setAmount] = useState("");
  const [message, setMessage] = useState("");
  const [submitted, setSubmitted] = useState(false);

  // Pre-fill the contact fields from the signed-in user.
  useEffect(() => {
    if (currentUser) {
      setName((v) => v || currentUser.name || "");
      setEmail((v) => v || currentUser.email || "");
    }
  }, [currentUser]);

  const balanceLabel = new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2
  }).format(wallet?.balance ?? 0);

  function handleSubmit() {
    if (!name.trim()) { toast.error("Your name is required."); return; }
    if (!email.trim()) { toast.error("A valid email is required."); return; }
    submit.mutate(
      {
        name: name.trim(),
        email: email.trim(),
        phone: phone.trim() || undefined,
        requestedAmount: amount.trim() ? Number(amount) : undefined,
        message: message.trim() || undefined
      },
      {
        onSuccess: () => setSubmitted(true),
        onError: () => toast.error("Could not submit your request. Please try again.")
      }
    );
  }

  if (submitted) {
    return (
      <div className="page-stack">
        <Card className="form-card" style={{ maxWidth: 560, margin: "40px auto", textAlign: "center", padding: "40px 28px" }}>
          <div style={{ display: "flex", justifyContent: "center", marginBottom: 14 }}>
            <CheckCircle2 size={44} color="var(--green, #10b981)" />
          </div>
          <h2 style={{ margin: "0 0 8px", fontSize: 20 }}>Request received</h2>
          <p style={{ color: "var(--text-muted)", margin: "0 0 20px" }}>
            Thanks! Our team will reach out within one business day to add funds to your workspace.
          </p>
          <Button variant="primary" onClick={() => navigate("/dashboard")}>
            Back to Dashboard
          </Button>
        </Card>
      </div>
    );
  }

  return (
    <div className="page-stack fund-page">
      <button type="button" className="fund-back" onClick={() => navigate(-1)}>
        <ArrowLeft size={15} /> Back
      </button>

      <div className="fund-page__inner">
      <PageHeader
        title="Add more funds"
        subtitle="Share a few details and our team will reach out within one business day."
      />

      <Card className="form-card" style={{ maxWidth: 620 }}>
        <div
          className="balance-chip"
          style={{ marginBottom: 18, width: "fit-content" }}
        >
          <div className="balance-chip__icon">
            <BadgeIndianRupee size={16} />
          </div>
          <div>
            <span>CURRENT BALANCE</span>
            <strong>{balanceLabel}</strong>
          </div>
        </div>

        <div className="form-grid form-grid--2">
          <label className="field">
            <span>Full name</span>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" />
          </label>
          <label className="field">
            <span>Work email</span>
            <Input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@company.com"
            />
          </label>
          <label className="field">
            <span>Phone (optional)</span>
            <Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91…" />
          </label>
          <label className="field">
            <span>Amount you'd like to add (₹, optional)</span>
            <Input
              type="number"
              min={0}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="e.g. 10000"
            />
          </label>
        </div>

        <div className="fund-presets">
          {AMOUNT_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              className={`fund-preset${Number(amount) === preset ? " fund-preset--active" : ""}`}
              onClick={() => setAmount(String(preset))}
            >
              ₹{preset.toLocaleString("en-IN")}
            </button>
          ))}
        </div>

        <label className="field" style={{ marginTop: 14 }}>
          <span>Anything else? (optional)</span>
          <Textarea
            rows={4}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Tell us about your expected call volume or any questions."
          />
        </label>

        <div className="actions-inline actions-inline--end" style={{ marginTop: 16 }}>
          <Button variant="primary" onClick={handleSubmit} disabled={submit.isPending}>
            {submit.isPending ? "Submitting…" : "Submit request"}
          </Button>
        </div>

        <p className="fund-note">
          No payment is taken here — our team adds the funds to your workspace manually,
          usually within one business day.
        </p>
      </Card>
      </div>
    </div>
  );
}
