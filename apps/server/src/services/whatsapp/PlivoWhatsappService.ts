/**
 * Thin client around Plivo's WhatsApp Messages API.
 *
 * Separate from the voice telephony service so any change here can't break
 * the voice call path. Uses the same `auth_id` + `auth_token` (Plivo issues
 * one credential pair per account) but a different endpoint and payload
 * shape.
 *
 * Docs: https://api.plivo.com/v1/Account/{auth_id}/Messages/
 *       https://docs.plivo.com/whatsapp/sending-template-messages
 */

export interface WhatsappTemplateParam {
  type: "text";
  text: string;
}

export interface WhatsappTemplateComponent {
  type: "body" | "header" | "button";
  parameters?: WhatsappTemplateParam[];
}

export interface PlivoAuth {
  authId: string;
  authToken: string;
}

export interface SendTemplateInput {
  /** Plivo account credentials (resolved per-org from TelephonyConfig) */
  auth: PlivoAuth;
  /** Source WhatsApp number, e.g. "+919542763698" */
  src: string;
  /** Destination phone number in E.164 format */
  dst: string;
  /** Approved template name (must match Plivo template name exactly) */
  templateName: string;
  /** Language code, e.g. "en", "hi" */
  language?: string;
  /** Variable values in order — array of strings for {{1}}, {{2}}, etc. */
  variables?: string[];
  /** Optional webhook URL for delivery status (queued/sent/delivered/read/failed) */
  callbackUrl?: string;
}

export interface SendTemplateResult {
  messageUuid: string;
  rawResponse: unknown;
}

export interface PlivoTemplateInfo {
  name: string;
  language: string;
  category: string;
  status: string; // "APPROVED" | "PENDING" | "REJECTED" | etc.
  components: unknown[];
}

/**
 * Builds the Basic-auth header Plivo expects: `Basic base64(authId:token)`.
 */
function authHeader(auth: PlivoAuth): string {
  if (!auth.authId || !auth.authToken) {
    throw new Error(
      "Plivo credentials missing — configure them in Settings → Providers (Telephony)."
    );
  }
  const raw = `${auth.authId}:${auth.authToken}`;
  return `Basic ${Buffer.from(raw).toString("base64")}`;
}

export class PlivoWhatsappService {
  /**
   * Sends one template message via Plivo. Returns the messageUuid Plivo
   * issues, which we persist on the WhatsappRecipient row so the delivery
   * webhook can match the callback to the correct recipient later.
   */
  async sendTemplate(input: SendTemplateInput): Promise<SendTemplateResult> {
    const { authId, authToken } = input.auth;
    if (!authId || !authToken) {
      throw new Error("Plivo authId/authToken missing — set them in Settings → Providers.");
    }

    // Plivo's send endpoint is /Message/ (singular). Plural /Messages/ returns 404.
    const url = `https://api.plivo.com/v1/Account/${authId}/Message/`;

    const components: WhatsappTemplateComponent[] = [];
    if (input.variables && input.variables.length > 0) {
      components.push({
        type: "body",
        parameters: input.variables.map((v) => ({ type: "text", text: String(v) }))
      });
    }

    // Plivo expects language as a plain string ("en"), not Meta's { code: "en" }.
    const body: Record<string, unknown> = {
      src: input.src,
      dst: input.dst,
      type: "whatsapp",
      template: {
        name: input.templateName,
        language: input.language ?? "en",
        ...(components.length > 0 ? { components } : {})
      }
    };

    if (input.callbackUrl) {
      body.url = input.callbackUrl;
      body.method = "POST";
    }

    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: authHeader(input.auth)
      },
      body: JSON.stringify(body)
    });

    const text = await response.text();
    let parsed: unknown;
    try {
      parsed = text ? JSON.parse(text) : {};
    } catch {
      parsed = { raw: text };
    }

    if (!response.ok) {
      const errMsg =
        (parsed as { error?: string; message?: string })?.error ??
        (parsed as { message?: string })?.message ??
        `Plivo WhatsApp send failed (HTTP ${response.status})`;
      throw new Error(errMsg);
    }

    // Plivo returns `{ message_uuid: ["uuid1"], api_id, message }` for
    // single-destination sends, OR `{ message_uuid: ["..."] }` for batch.
    const muList = (parsed as { message_uuid?: string[] }).message_uuid ?? [];
    const muStr = (parsed as { message_uuid?: string }).message_uuid;
    const messageUuid = Array.isArray(muList) ? muList[0] : (muStr ?? "");

    return { messageUuid, rawResponse: parsed };
  }

  /**
   * Returns approved templates available on this Plivo account. Used by the
   * "create campaign" UI to populate the template selector. Filters out
   * rejected / pending templates so users can't pick something that'll
   * fail at send time.
   */
  async listApprovedTemplates(
    auth: PlivoAuth,
    opts?: {
      wabaId?: string;
      category?: "UTILITY" | "MARKETING" | "AUTHENTICATION";
    }
  ): Promise<PlivoTemplateInfo[]> {
    if (!auth.authId || !auth.authToken) {
      throw new Error("Plivo authId/authToken missing — set them in Settings → Providers.");
    }

    // Plivo's template API path. If a WABA id is provided, filter to that
    // business account; otherwise return templates across all WABAs on
    // this account.
    const params = new URLSearchParams();
    if (opts?.wabaId) params.set("waba_id", opts.wabaId);
    params.set("limit", "100");
    const url = `https://api.plivo.com/v1/Account/${auth.authId}/WhatsApp/Templates/?${params}`;

    const response = await fetch(url, {
      method: "GET",
      headers: {
        Authorization: authHeader(auth)
      }
    });

    if (!response.ok) {
      // Don't throw — the dashboard should still load even if Plivo's
      // template API is temporarily unreachable. Caller can show "no
      // templates available — check Plivo connection".
      console.warn(
        `[whatsapp] Failed to list templates from Plivo: HTTP ${response.status}`
      );
      return [];
    }

    const data = (await response.json()) as { objects?: unknown[] };
    const list = Array.isArray(data.objects) ? data.objects : [];

    return list
      .map((t) => {
        const tt = t as Record<string, unknown>;
        return {
          name: String(tt.name ?? tt.template_name ?? ""),
          language: String(tt.language ?? tt.language_code ?? "en"),
          category: String(tt.category ?? "").toUpperCase(),
          status: String(tt.status ?? "").toUpperCase(),
          components: (tt.components as unknown[]) ?? []
        } satisfies PlivoTemplateInfo;
      })
      .filter((t) => t.name && t.status === "APPROVED")
      .filter((t) => (opts?.category ? t.category === opts.category : true));
  }
}

export const plivoWhatsappService = new PlivoWhatsappService();
