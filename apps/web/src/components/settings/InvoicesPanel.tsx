import { useState } from "react";
import { FileText, Download, ReceiptText } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { toast } from "@/components/ui/Toast";
import { useInvoices, fetchInvoiceUrl } from "@/hooks/useInvoices";

function errorMessage(err: unknown): string {
  const anyErr = err as { response?: { data?: { message?: string } }; message?: string };
  return anyErr?.response?.data?.message ?? anyErr?.message ?? "Could not open the invoice. Please try again.";
}

export function InvoicesPanel() {
  const { data: invoices = [], isLoading } = useInvoices();
  // Key is `${month}:${mode}` so each button shows its own busy state.
  const [busy, setBusy] = useState<string | null>(null);

  async function handleView(month: string) {
    const key = `${month}:view`;
    setBusy(key);
    // Open the tab synchronously so the browser doesn't treat the later
    // (post-await) navigation as a blocked popup. We need the window handle to
    // set its URL afterwards, so we omit "noopener" (which makes window.open
    // return null) and instead drop the opener reference manually.
    const tab = window.open("", "_blank");
    if (tab) tab.opener = null;
    try {
      const { url } = await fetchInvoiceUrl(month, "view");
      if (tab) tab.location.href = url;
      else window.open(url, "_blank", "noopener,noreferrer");
    } catch (err) {
      if (tab) tab.close();
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function handleDownload(month: string, filename: string) {
    const key = `${month}:download`;
    setBusy(key);
    try {
      const res = await fetchInvoiceUrl(month, "download");
      const link = document.createElement("a");
      link.href = res.url;
      link.download = res.filename || filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="tab-stack">
      <Card className="form-card">
        <div className="section-title" style={{ marginBottom: 4 }}>
          Invoices
        </div>
        <div className="helper-text" style={{ fontSize: 13, marginBottom: 14 }}>
          Monthly usage statements for your workspace, billed at ₹4 / minute. Each invoice is generated
          as a PDF — view it in a new tab or download a copy.
        </div>

        {isLoading ? (
          <div className="helper-text" style={{ padding: 12 }}>
            Loading invoices…
          </div>
        ) : invoices.length === 0 ? (
          <EmptyState
            compact
            title="No invoices yet"
            description="Your first monthly invoice will be available at the start of next month."
          />
        ) : (
          <div className="data-table data-table--invoices">
            <div className="data-table__head data-table__head--invoices">
              <span>Month</span>
              <span style={{ textAlign: "right" }}>Invoice</span>
            </div>
            {invoices.map((inv) => {
              const viewBusy = busy === `${inv.month}:view`;
              const downloadBusy = busy === `${inv.month}:download`;
              return (
                <div key={inv.month} className="data-table__row data-table__row--invoices">
                  <span style={{ display: "flex", alignItems: "center", gap: 10, fontWeight: 600 }}>
                    <ReceiptText size={16} style={{ color: "var(--text-muted)" }} />
                    {inv.label}
                  </span>
                  <span style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 18 }}>
                    <button
                      type="button"
                      className="link-button"
                      onClick={() => handleView(inv.month)}
                      disabled={viewBusy}
                      style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
                    >
                      <FileText size={14} />
                      {viewBusy ? "Opening…" : "View PDF"}
                    </button>
                    <button
                      type="button"
                      className="link-button"
                      onClick={() => handleDownload(inv.month, `invoice-${inv.month}.pdf`)}
                      disabled={downloadBusy}
                      style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
                    >
                      <Download size={14} />
                      {downloadBusy ? "Preparing…" : "Download PDF"}
                    </button>
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}
