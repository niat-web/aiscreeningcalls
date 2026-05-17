// Per-organization "amount paid" flags for the Revenue & Pricing page.
//
// Persisted in localStorage on the super-admin's device — the same approach
// as the provider-cost config on that page. An organization's plan amount is
// only counted as received revenue once it is marked paid here.

const STORAGE_KEY = "revenue-paid-orgs-v1";

/** The set of organization IDs whose amount has been marked paid. */
export function getPaidOrgIds(): Set<string> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return new Set(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    return new Set();
  }
}

/** Mark an organization's amount as paid (or unpaid). */
export function setPaidOrg(orgId: string, paid: boolean): void {
  const ids = getPaidOrgIds();
  if (paid) ids.add(orgId);
  else ids.delete(orgId);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...ids]));
  } catch {
    /* ignore — storage unavailable */
  }
}
