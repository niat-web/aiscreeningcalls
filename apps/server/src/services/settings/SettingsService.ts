import { env } from "../../config/env.js";

export class SettingsService {
  async getProviderSettings() {
    if (env.PLIVO_AUTH_ID || env.PLIVO_AUTH_TOKEN) {
      return { activeProvider: "plivo" };
    }
    return { activeProvider: "" };
  }
}
