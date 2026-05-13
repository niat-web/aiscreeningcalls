import type { TelephonyProvider } from "@screening/shared";
import type { ITelephonyProvider } from "./ITelephonyProvider.js";
import { PlivoProvider } from "./PlivoProvider.js";
import type { ResolvedTelephonyCredential } from "../credentials/CredentialResolver.js";
import { resolveTelephonyCredential } from "../credentials/CredentialResolver.js";

/**
 * Build a telephony provider from resolved credentials (DB or env fallback).
 * Throws if the credential is missing required fields.
 * Plivo is the only supported telephony provider.
 */
export function createTelephonyProviderFromCredential(
  cred: ResolvedTelephonyCredential
): ITelephonyProvider {
  return new PlivoProvider(cred.authId ?? "", cred.authToken ?? "");
}

/**
 * Resolve the org's default Plivo credential and build a provider instance.
 * Used by webhook handlers that don't carry an agent-level credentialId.
 */
export async function createDefaultTelephonyProvider(
  organizationId: string,
  provider: TelephonyProvider
): Promise<ITelephonyProvider> {
  const cred = await resolveTelephonyCredential(organizationId, provider, null);
  return createTelephonyProviderFromCredential(cred);
}
