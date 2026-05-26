export interface OutboundCallRequest {
  to: string;
  from: string;
  callId: string;
  mediaStreamUrl: string;
  // When true, ask the telephony provider to record the call. The provider
  // wires up a recording-callback URL so the recorded audio lands in our S3
  // via the recording webhook. Should only be set when BOTH the platform
  // master switch AND the agent's per-agent toggle are enabled.
  record?: boolean;
}

export interface ITelephonyProvider {
  makeOutboundCall(request: OutboundCallRequest): Promise<{ providerCallId: string }>;
  hangupCall(providerCallId: string): Promise<void>;
  fetchCallStatus(providerCallId: string): Promise<{ status: string }>;
  fetchRecording(providerCallId: string): Promise<{ recordingUrl?: string }>;
}
