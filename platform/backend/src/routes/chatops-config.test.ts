import { vi } from "vitest";
import { ChatOpsChannelBindingModel, ChatOpsConfigModel } from "@/models";
import { createFastifyInstance } from "@/server";
import { beforeEach, describe, expect, test } from "@/test";
import type { User } from "@/types";
import chatopsRoutes from "./chatops";

const { getChatOpsProviderMock, reinitializeMock } = vi.hoisted(() => ({
  getChatOpsProviderMock: vi.fn(),
  reinitializeMock: vi.fn(),
}));

vi.mock("@/agents/chatops/chatops-manager", () => ({
  chatOpsManager: {
    reinitialize: reinitializeMock,
    getMSTeamsProvider: vi.fn(() => null),
    getSlackProvider: vi.fn(() => null),
    getWhatsAppProvider: vi.fn(() => null),
    getChatOpsProvider: getChatOpsProviderMock,
    processMessage: vi.fn(),
    getAccessibleChatopsAgents: vi.fn(),
  },
}));

vi.mock("botframework-connector", () => ({
  MicrosoftAppCredentials: class {
    getToken() {
      return Promise.resolve("mock-token");
    }
  },
}));

vi.mock("@slack/web-api", () => ({
  WebClient: class {
    auth = { test: () => Promise.resolve({ ok: true }) };
    apps = {
      connections: { open: () => Promise.resolve({ ok: true }) },
    };
  },
}));

async function createAppForUser(params: {
  user: User;
  organizationId: string;
}) {
  const app = createFastifyInstance();
  app.addHook("onRequest", async (request) => {
    (request as typeof request & { user: User }).user = params.user;
    (request as typeof request & { organizationId: string }).organizationId =
      params.organizationId;
  });
  await app.register(chatopsRoutes);
  return app;
}

describe("POST /api/chatops/bindings/dm WhatsApp", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getChatOpsProviderMock.mockReturnValue({
      getWorkspaceId: () => "phone-number-id",
      getWorkspaceName: () => "+15550100",
    });
  });

  test("rejects WhatsApp DM binding without an explicit phone number", async ({
    makeUser,
    makeOrganization,
    makeMember,
  }) => {
    const user = await makeUser({ email: "whatsapp@example.com" });
    const org = await makeOrganization();
    await makeMember(user.id, org.id);
    const app = await createAppForUser({ user, organizationId: org.id });

    const response = await app.inject({
      method: "POST",
      url: "/api/chatops/bindings/dm",
      payload: {
        provider: "whatsapp",
        agentId: null,
      },
    });

    expect(response.statusCode).toBe(400);
    expect(JSON.stringify(response.json())).toContain(
      "WhatsApp DM bindings require the user's WhatsApp phone number",
    );

    await app.close();
  });

  test("creates a WhatsApp DM binding keyed to the user's phone number", async ({
    makeUser,
    makeOrganization,
    makeMember,
    makeInternalAgent,
  }) => {
    const user = await makeUser({ email: "whatsapp@example.com" });
    const org = await makeOrganization();
    await makeMember(user.id, org.id, { role: "admin" });
    const agent = await makeInternalAgent({
      organizationId: org.id,
      name: "WhatsApp Agent",
      scope: "org",
    });
    const replacementAgent = await makeInternalAgent({
      organizationId: org.id,
      name: "Replacement WhatsApp Agent",
      scope: "org",
    });
    const app = await createAppForUser({ user, organizationId: org.id });

    const response = await app.inject({
      method: "POST",
      url: "/api/chatops/bindings/dm",
      payload: {
        provider: "whatsapp",
        agentId: agent.id,
        channelId: "+1 (555) 000-1111",
        workspaceId: "client-supplied-workspace",
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      provider: "whatsapp",
      channelId: "15550001111",
      workspaceId: "phone-number-id",
      workspaceName: "+15550100",
      isDm: true,
      dmOwnerEmail: user.email,
      agentId: agent.id,
    });

    const binding = await ChatOpsChannelBindingModel.findByChannel({
      provider: "whatsapp",
      channelId: "15550001111",
      workspaceId: "phone-number-id",
    });
    expect(binding).toMatchObject({
      isDm: true,
      dmOwnerEmail: user.email,
      agentId: agent.id,
    });

    const updateResponse = await app.inject({
      method: "POST",
      url: "/api/chatops/bindings/dm",
      payload: {
        provider: "whatsapp",
        agentId: replacementAgent.id,
        channelId: "+1 (555) 000-2222",
        workspaceId: "client-supplied-workspace-2",
      },
    });

    expect(updateResponse.statusCode).toBe(200);
    expect(updateResponse.json()).toMatchObject({
      provider: "whatsapp",
      channelId: "15550002222",
      workspaceId: "phone-number-id",
      dmOwnerEmail: user.email,
      agentId: replacementAgent.id,
    });

    const replacementBinding = await ChatOpsChannelBindingModel.findByChannel({
      provider: "whatsapp",
      channelId: "15550002222",
      workspaceId: "phone-number-id",
    });
    expect(replacementBinding).toMatchObject({
      id: binding?.id,
      dmOwnerEmail: user.email,
      agentId: replacementAgent.id,
    });

    await app.close();
  });
});

describe("PUT /api/chatops/config/ms-teams", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test("saves config to DB and reinitializes", async () => {
    const app = createFastifyInstance();
    await app.register(chatopsRoutes);

    const response = await app.inject({
      method: "PUT",
      url: "/api/chatops/config/ms-teams",
      payload: {
        enabled: true,
        appId: "dev-app-id",
        appSecret: "dev-app-secret",
        tenantId: "dev-tenant-id",
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ success: true });

    // Verify config was saved to DB
    const dbConfig = await ChatOpsConfigModel.getMsTeamsConfig();
    expect(dbConfig).toEqual({
      enabled: true,
      appId: "dev-app-id",
      appSecret: "dev-app-secret",
      tenantId: "dev-tenant-id",
      graphTenantId: "dev-tenant-id",
      graphClientId: "dev-app-id",
      graphClientSecret: "dev-app-secret",
    });

    expect(reinitializeMock).toHaveBeenCalledTimes(1);

    await app.close();
  });

  test("merges partial updates with existing DB config", async () => {
    // Seed initial config
    await ChatOpsConfigModel.saveMsTeamsConfig({
      enabled: true,
      appId: "initial-app-id",
      appSecret: "initial-secret",
      tenantId: "initial-tenant",
      graphTenantId: "initial-tenant",
      graphClientId: "initial-app-id",
      graphClientSecret: "initial-secret",
    });

    const app = createFastifyInstance();
    await app.register(chatopsRoutes);

    // Only update appId — other fields should be preserved
    const response = await app.inject({
      method: "PUT",
      url: "/api/chatops/config/ms-teams",
      payload: {
        appId: "updated-app-id",
      },
    });

    expect(response.statusCode).toBe(200);

    const dbConfig = await ChatOpsConfigModel.getMsTeamsConfig();
    expect(dbConfig?.appId).toBe("updated-app-id");
    expect(dbConfig?.appSecret).toBe("initial-secret");
    expect(dbConfig?.enabled).toBe(true);

    await app.close();
  });
});

describe("PUT /api/chatops/config/slack", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test("saves config to DB and reinitializes", async () => {
    const app = createFastifyInstance();
    await app.register(chatopsRoutes);

    const response = await app.inject({
      method: "PUT",
      url: "/api/chatops/config/slack",
      payload: {
        enabled: true,
        botToken: "xoxb-valid-token",
        appToken: "xapp-valid-token",
        signingSecret: "dev-signing-secret",
        connectionMode: "socket",
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ success: true });

    const dbConfig = await ChatOpsConfigModel.getSlackConfig();
    expect(dbConfig).toMatchObject({
      enabled: true,
      appLevelToken: "",
      signingSecret: "dev-signing-secret",
      connectionMode: "socket",
      appId: "",
    });
    expect(dbConfig?.botToken).toBeTruthy();

    expect(reinitializeMock).toHaveBeenCalledTimes(1);

    await app.close();
  });
});

describe("PUT /api/chatops/config/whatsapp", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test("saves WhatsApp config to DB and reinitializes", async () => {
    const app = createFastifyInstance();
    await app.register(chatopsRoutes);

    const response = await app.inject({
      method: "PUT",
      url: "/api/chatops/config/whatsapp",
      payload: {
        enabled: true,
        accessToken: "whatsapp-access-token",
        phoneNumberId: "1234567890",
        verifyToken: "verify-token",
        appSecret: "app-secret",
        graphApiVersion: "v20.0",
        displayPhoneNumber: "+1 555 0100",
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ success: true });

    const dbConfig = await ChatOpsConfigModel.getWhatsAppConfig();
    expect(dbConfig).toEqual({
      enabled: true,
      accessToken: "whatsapp-access-token",
      phoneNumberId: "1234567890",
      verifyToken: "verify-token",
      appSecret: "app-secret",
      graphApiVersion: "v20.0",
      displayPhoneNumber: "+1 555 0100",
    });
    expect(reinitializeMock).toHaveBeenCalledTimes(1);

    await app.close();
  });
});
