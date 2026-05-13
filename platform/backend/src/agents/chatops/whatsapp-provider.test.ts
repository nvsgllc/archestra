import { createHmac } from "node:crypto";
import { describe, expect, test, vi } from "vitest";
import WhatsAppProvider, { truncateWhatsAppText } from "./whatsapp-provider";

const APP_SECRET = "test-app-secret";

function createProvider() {
  return new WhatsAppProvider({
    enabled: true,
    accessToken: "test-access-token",
    phoneNumberId: "123456789",
    verifyToken: "verify-token",
    appSecret: APP_SECRET,
    graphApiVersion: "v20.0",
    displayPhoneNumber: "+15551234567",
  });
}

function createSignature(body: string): string {
  return `sha256=${createHmac("sha256", APP_SECRET).update(body).digest("hex")}`;
}

function makeWebhookPayload(overrides: Record<string, unknown> = {}) {
  return {
    object: "whatsapp_business_account",
    entry: [
      {
        changes: [
          {
            value: {
              messaging_product: "whatsapp",
              metadata: {
                display_phone_number: "+15551234567",
                phone_number_id: "123456789",
              },
              contacts: [
                {
                  profile: { name: "Test Sender" },
                  wa_id: "15550001111",
                },
              ],
              messages: [
                {
                  from: "15550001111",
                  id: "wamid.test-message-id",
                  timestamp: "1710000000",
                  type: "text",
                  text: { body: " hello from whatsapp " },
                },
              ],
              ...overrides,
            },
          },
        ],
      },
    ],
  };
}

describe("WhatsAppProvider", () => {
  test("requires app secret for configured state", () => {
    expect(createProvider().isConfigured()).toBe(true);
    const provider = new WhatsAppProvider({
      enabled: true,
      accessToken: "token",
      phoneNumberId: "phone-id",
      verifyToken: "verify-token",
      appSecret: "",
    });
    expect(provider.isConfigured()).toBe(false);
  });

  test("validates Meta x-hub-signature-256 using raw body", async () => {
    const provider = createProvider();
    const body = JSON.stringify(makeWebhookPayload());

    await expect(
      provider.validateWebhookRequest(body, {
        "x-hub-signature-256": createSignature(body),
      }),
    ).resolves.toBe(true);

    await expect(
      provider.validateWebhookRequest(body, {
        "x-hub-signature-256": createSignature(`${body}tampered`),
      }),
    ).resolves.toBe(false);
  });

  test("handles webhook verification challenge", () => {
    const provider = createProvider();

    expect(
      provider.handleValidationChallenge({
        "hub.mode": "subscribe",
        "hub.verify_token": "verify-token",
        "hub.challenge": "challenge-value",
      }),
    ).toBe("challenge-value");

    expect(
      provider.handleValidationChallenge({
        "hub.mode": "subscribe",
        "hub.verify_token": "wrong-token",
        "hub.challenge": "challenge-value",
      }),
    ).toBeNull();
  });

  test("parses WhatsApp text webhook into IncomingChatMessage", async () => {
    const provider = createProvider();

    const message = await provider.parseWebhookNotification(
      makeWebhookPayload(),
    );

    expect(message).toMatchObject({
      messageId: "wamid.test-message-id",
      channelId: "15550001111",
      workspaceId: "123456789",
      threadId: "15550001111",
      senderId: "15550001111",
      senderName: "Test Sender",
      text: "hello from whatsapp",
      rawText: " hello from whatsapp ",
      isThreadReply: false,
      metadata: {
        channelType: "im",
        phoneNumberId: "123456789",
        displayPhoneNumber: "+15551234567",
        messagingProduct: "whatsapp",
      },
    });
    expect(message?.timestamp.toISOString()).toBe("2024-03-09T16:00:00.000Z");
  });

  test("ignores non-text messages", async () => {
    const provider = createProvider();

    await expect(
      provider.parseWebhookNotification(
        makeWebhookPayload({
          messages: [
            {
              from: "15550001111",
              id: "wamid.image",
              timestamp: "1710000000",
              type: "image",
            },
          ],
        }),
      ),
    ).resolves.toBeNull();
  });

  test("sends text replies via WhatsApp Cloud API", async () => {
    const provider = createProvider();
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ messages: [{ id: "wamid.reply" }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const message = await provider.parseWebhookNotification(
      makeWebhookPayload(),
    );
    if (!message) throw new Error("expected parsed message");

    await expect(
      provider.sendReply({
        originalMessage: message,
        text: "reply body",
        footer: "🤖 Agent",
      }),
    ).resolves.toBe("wamid.reply");

    expect(fetchMock).toHaveBeenCalledWith(
      "https://graph.facebook.com/v20.0/123456789/messages",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          Authorization: "Bearer test-access-token",
          "Content-Type": "application/json",
        }),
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to: "15550001111",
          type: "text",
          text: {
            preview_url: false,
            body: "reply body\n\n🤖 Agent",
          },
        }),
      }),
    );

    fetchMock.mockRestore();
  });

  test("truncates WhatsApp text messages to platform limit", () => {
    expect(truncateWhatsAppText("a".repeat(4096))).toHaveLength(4096);
    const truncated = truncateWhatsAppText("a".repeat(4097));
    expect(truncated).toHaveLength(4096);
    expect(truncated.endsWith("...")).toBe(true);
  });
});
