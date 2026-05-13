import { createHmac, timingSafeEqual } from "node:crypto";
import logger from "@/logging";
import type {
  AddApprovalRequestFormOptions,
  ChatOpsProvider,
  ChatOpsProviderType,
  ChatReplyOptions,
  ChatThreadMessage,
  ChatThreadMessageFile,
  DiscoveredChannel,
  IncomingChatMessage,
  ThreadHistoryParams,
  UpdateApprovalRequestOptions,
  WhatsAppDbConfig,
} from "@/types";

/**
 * WhatsApp ChatOps provider using the official Meta WhatsApp Cloud API.
 *
 * This intentionally avoids Baileys/QR-login state and Redis. Provider config is
 * stored through the existing DB-backed ChatOpsConfigModel secret path.
 */
class WhatsAppProvider implements ChatOpsProvider {
  readonly providerId: ChatOpsProviderType = "whatsapp";
  readonly displayName = "WhatsApp";

  private config: WhatsAppDbConfig;

  constructor(whatsAppConfig: WhatsAppDbConfig) {
    this.config = whatsAppConfig;
  }

  isConfigured(): boolean {
    return (
      this.config.enabled &&
      Boolean(this.config.accessToken) &&
      Boolean(this.config.phoneNumberId) &&
      Boolean(this.config.verifyToken) &&
      Boolean(this.config.appSecret)
    );
  }

  async initialize(): Promise<void> {
    if (!this.isConfigured()) {
      logger.info("[WhatsAppProvider] Not configured, skipping initialization");
      return;
    }
    logger.info("[WhatsAppProvider] Initialized");
  }

  async cleanup(): Promise<void> {
    logger.info("[WhatsAppProvider] Cleaned up");
  }

  validateVerifyToken(token: string | undefined): boolean {
    return Boolean(token) && token === this.config.verifyToken;
  }

  async validateWebhookRequest(
    rawBody: unknown,
    headers: Record<string, string | string[] | undefined>,
  ): Promise<boolean> {
    const appSecret = this.config.appSecret;
    if (!appSecret) {
      logger.warn("[WhatsAppProvider] App secret is not configured");
      return false;
    }

    const signature = getHeader(headers, "x-hub-signature-256");
    if (!signature?.startsWith("sha256=")) {
      logger.warn("[WhatsAppProvider] Missing signature header");
      return false;
    }

    const body =
      typeof rawBody === "string" ? rawBody : JSON.stringify(rawBody);
    const expectedSignature = `sha256=${createHmac("sha256", appSecret)
      .update(body)
      .digest("hex")}`;

    try {
      const sigBuffer = Buffer.from(signature, "utf8");
      const expectedBuffer = Buffer.from(expectedSignature, "utf8");
      if (sigBuffer.length !== expectedBuffer.length) return false;
      return timingSafeEqual(sigBuffer, expectedBuffer);
    } catch {
      return false;
    }
  }

  handleValidationChallenge(payload: unknown): unknown | null {
    const query = payload as {
      "hub.mode"?: string;
      "hub.verify_token"?: string;
      "hub.challenge"?: string;
    };
    if (
      query?.["hub.mode"] === "subscribe" &&
      this.validateVerifyToken(query["hub.verify_token"]) &&
      query["hub.challenge"]
    ) {
      return query["hub.challenge"];
    }
    return null;
  }

  async parseWebhookNotification(
    payload: unknown,
  ): Promise<IncomingChatMessage | null> {
    const body = payload as WhatsAppWebhookPayload;
    if (body.object !== "whatsapp_business_account") return null;

    const value = body.entry?.[0]?.changes?.[0]?.value;
    const message = value?.messages?.find(
      (candidate) => candidate.type === "text",
    );
    if (!value || !message?.text?.body || !message.from || !message.id) {
      return null;
    }

    const contact = value.contacts?.find(
      (candidate) => candidate.wa_id === message.from,
    );
    const phoneNumberId =
      value.metadata?.phone_number_id ?? this.config.phoneNumberId;

    return {
      messageId: message.id,
      channelId: message.from,
      workspaceId: phoneNumberId,
      threadId: message.from,
      senderId: message.from,
      senderName: contact?.profile?.name || message.from,
      text: message.text.body.trim(),
      rawText: message.text.body,
      timestamp: message.timestamp
        ? new Date(Number.parseInt(message.timestamp, 10) * 1000)
        : new Date(),
      isThreadReply: false,
      metadata: {
        channelType: "im",
        phoneNumberId,
        displayPhoneNumber: value.metadata?.display_phone_number,
        messagingProduct: value.messaging_product,
      },
    };
  }

  async sendReply(options: ChatReplyOptions): Promise<string> {
    const phoneNumberId =
      (options.originalMessage.metadata?.phoneNumberId as string | undefined) ||
      this.config.phoneNumberId;
    const text = options.footer
      ? `${options.text}\n\n${options.footer}`
      : options.text;

    const response = await fetch(
      `${this.getGraphApiBaseUrl()}/${phoneNumberId}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.config.accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to: options.originalMessage.channelId,
          type: "text",
          text: {
            preview_url: false,
            body: truncateWhatsAppText(text),
          },
        }),
      },
    );

    const responseBody = (await response.json().catch(() => ({}))) as {
      messages?: Array<{ id?: string }>;
      error?: { message?: string };
    };

    if (!response.ok) {
      throw new Error(
        `WhatsApp Cloud API send failed (${response.status}): ${
          responseBody.error?.message ?? response.statusText
        }`,
      );
    }

    return responseBody.messages?.[0]?.id ?? "";
  }

  async addApprovalRequestForm(
    options: AddApprovalRequestFormOptions,
  ): Promise<void> {
    await this.sendReply({
      originalMessage: options.originalMessage,
      text: `Approval requested for \`${options.toolName}\`. Interactive WhatsApp approvals are not supported yet.`,
    });
  }

  async updateApprovalRequest(
    _options: UpdateApprovalRequestOptions,
  ): Promise<void> {
    // WhatsApp foundation only sends text messages; interactive approval updates are future work.
  }

  async getThreadHistory(
    _params: ThreadHistoryParams,
  ): Promise<ChatThreadMessage[]> {
    return [];
  }

  async getUserEmail(_userId: string): Promise<string | null> {
    return null;
  }

  async getChannelName(channelId: string): Promise<string | null> {
    return channelId;
  }

  parseInteractivePayload(_payload: unknown): null {
    return null;
  }

  async sendAgentSelectionCard(params: {
    message: IncomingChatMessage;
    agents: { id: string; name: string }[];
    isWelcome: boolean;
  }): Promise<void> {
    const agentList = params.agents
      .map((agent, index) => `${index + 1}. ${agent.name}`)
      .join("\n");
    await this.sendReply({
      originalMessage: params.message,
      text: `${
        params.isWelcome
          ? "Please ask an administrator to assign a default agent for this WhatsApp conversation."
          : "Available agents:"
      }\n${agentList}`,
    });
  }

  getWorkspaceId(): string | null {
    return this.config.phoneNumberId || null;
  }

  getWorkspaceName(): string | null {
    return this.config.displayPhoneNumber || null;
  }

  hasMissingScopes(): boolean {
    return false;
  }

  async notifyMissingScopes(_message: IncomingChatMessage): Promise<void> {
    // WhatsApp Cloud API does not expose Slack-style scope drift checks here.
  }

  async downloadFiles(_files: ChatThreadMessageFile[]): Promise<[]> {
    return [];
  }

  async discoverChannels(
    _context: unknown,
  ): Promise<DiscoveredChannel[] | null> {
    return null;
  }

  private getGraphApiBaseUrl(): string {
    const version = this.config.graphApiVersion || "v20.0";
    return `https://graph.facebook.com/${version}`;
  }
}

function truncateWhatsAppText(text: string): string {
  // WhatsApp text message body limit is 4096 characters.
  return text.length > 4096 ? `${text.slice(0, 4093)}...` : text;
}

function getHeader(
  headers: Record<string, string | string[] | undefined>,
  name: string,
): string | undefined {
  const lowerName = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === lowerName) {
      return Array.isArray(value) ? value[0] : value;
    }
  }
  return undefined;
}

interface WhatsAppWebhookPayload {
  object?: string;
  entry?: Array<{
    changes?: Array<{
      value?: {
        messaging_product?: string;
        metadata?: {
          display_phone_number?: string;
          phone_number_id?: string;
        };
        contacts?: Array<{
          wa_id?: string;
          profile?: { name?: string };
        }>;
        messages?: Array<{
          from?: string;
          id?: string;
          timestamp?: string;
          type?: string;
          text?: { body?: string };
        }>;
      };
    }>;
  }>;
}

export { truncateWhatsAppText };
export default WhatsAppProvider;
