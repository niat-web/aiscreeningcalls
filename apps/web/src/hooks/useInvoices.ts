import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

export interface InvoiceMonth {
  month: string; // "YYYY-MM"
  label: string; // "May 2026"
}

export interface InvoiceUrlResponse {
  url: string;
  filename: string;
  month: string;
  label: string;
  total: number;
  currency: string;
}

/**
 * Months that have an invoice — from the org's signup month up to last month
 * (the current in-progress month is excluded). Powers the Settings → Invoices
 * page. Newest first.
 */
export function useInvoices() {
  return useQuery({
    queryKey: ["invoices"],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const res = await api.get<{ invoices: InvoiceMonth[] }>("/invoices");
      return res.data.invoices;
    }
  });
}

/**
 * Generate (server-side, stored as an S3 blob) the invoice for a month and get
 * back a short-lived presigned URL. `view` → inline (open in a new tab);
 * `download` → attachment (force save).
 */
export async function fetchInvoiceUrl(month: string, mode: "view" | "download"): Promise<InvoiceUrlResponse> {
  const res = await api.get<InvoiceUrlResponse>(`/invoices/${month}`, { params: { mode } });
  return res.data;
}
