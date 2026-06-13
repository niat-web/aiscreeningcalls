// Shared conversation message shape used by the LLM services (Gemini) and the
// media bridge. Kept provider-neutral so it doesn't live inside any one
// provider's service file.
export interface ConversationMessage {
  role: "user" | "assistant" | "system";
  content: string;
}
