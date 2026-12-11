import { prisma } from "../../db/prisma.js";

export interface InboundCallContext {
  callId: string;
  agentId: string;
  organizationId: string;
  fromNumber: string;
  toNumber: string;
  providerCallId?: string;
  /** The agent's "Noise Cancellation" switch (decides Plivo's add-on). */
  noiseCancellation: boolean;
}

export interface InboundResolveInput {
  toNumber: string;
  fromNumber: string;
  providerCallId?: string;
  provider?: string;
}

function normalizeE164(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return trimmed;
  if (trimmed.startsWith("+")) return trimmed;
  return `+${trimmed.replace(/[^0-9]/g, "")}`;
}

export class InboundCallService {
  async resolveAgentForNumber(toNumber: string): Promise<{
    agentId: string;
    organizationId: string;
    phoneNumberId: string;
  } | null> {
    const candidates = [toNumber, normalizeE164(toNumber)].filter(
      (v, i, arr) => v && arr.indexOf(v) === i
    );

    let phoneRow = null;
    for (const candidate of candidates) {
      phoneRow = await prisma.phoneNumber.findFirst({
        where: { phoneNumber: candidate, isActive: true }
      });
      if (phoneRow) break;
    }
    if (!phoneRow) return null;

    const agentByLink = await prisma.agent.findFirst({
      where: {
        inboundNumberId: phoneRow.id,
        organizationId: phoneRow.organizationId
      }
    });
    if (agentByLink) {
      return {
        agentId: agentByLink.id,
        organizationId: phoneRow.organizationId,
        phoneNumberId: phoneRow.id
      };
    }

    if (phoneRow.assignedAgentId) {
      const fallback = await prisma.agent.findFirst({
        where: {
          id: phoneRow.assignedAgentId,
          organizationId: phoneRow.organizationId
        }
      });
      if (fallback) {
        return {
          agentId: fallback.id,
          organizationId: phoneRow.organizationId,
          phoneNumberId: phoneRow.id
        };
      }
    }

    return null;
  }

  async createInboundCall(input: InboundResolveInput): Promise<InboundCallContext | null> {
    const match = await this.resolveAgentForNumber(input.toNumber);
    if (!match) return null;

    const agent = await prisma.agent.findUnique({
      where: { id: match.agentId },
      select: { telephonyProvider: true, noiseCancellation: true }
    });
    if (!agent) return null;

    const call = await prisma.call.create({
      data: {
        organizationId: match.organizationId,
        agentId: match.agentId,
        targetName: "Inbound Caller",
        targetPhone: input.fromNumber,
        telephonyProvider: input.provider ?? agent.telephonyProvider ?? "plivo",
        providerCallId: input.providerCallId ?? null,
        status: "in-progress",
        subStatus: "inbound",
        answeredAt: new Date()
      }
    });

    return {
      callId: call.id,
      agentId: match.agentId,
      organizationId: match.organizationId,
      fromNumber: input.fromNumber,
      toNumber: input.toNumber,
      providerCallId: input.providerCallId,
      noiseCancellation: agent.noiseCancellation === true
    };
  }
}

export const inboundCallService = new InboundCallService();
