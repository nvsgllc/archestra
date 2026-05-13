import { archestraApiSdk } from "@shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import type React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { handleApiError } from "@/lib/utils";
import {
  useUpdateChatOpsConfigInQuickstart,
  useUpdateWhatsAppChatOpsConfig,
} from "./chatops-config.query";

type ArchestraApiSdkWithWhatsApp = typeof archestraApiSdk & {
  updateWhatsAppChatOpsConfig: ReturnType<typeof vi.fn>;
};

const archestraApiSdkWithWhatsApp =
  archestraApiSdk as ArchestraApiSdkWithWhatsApp;

vi.mock("@shared", async () => {
  const actual = await vi.importActual("@shared");
  return {
    ...actual,
    archestraApiSdk: {
      updateChatOpsConfigInQuickstart: vi.fn(),
      updateWhatsAppChatOpsConfig: vi.fn(),
      refreshChatOpsChannelDiscovery: vi.fn().mockResolvedValue({}),
    },
  };
});

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock("@/lib/utils", async () => {
  const actual = await vi.importActual("@/lib/utils");
  return {
    ...actual,
    handleApiError: vi.fn(),
  };
});

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

describe("useUpdateChatOpsConfigInQuickstart", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns data on success", async () => {
    vi.mocked(
      archestraApiSdk.updateChatOpsConfigInQuickstart,
    ).mockResolvedValue({
      data: { success: true },
    } as Awaited<
      ReturnType<typeof archestraApiSdk.updateChatOpsConfigInQuickstart>
    >);

    const { result } = renderHook(() => useUpdateChatOpsConfigInQuickstart(), {
      wrapper: createWrapper(),
    });

    const mutationResult = await result.current.mutateAsync({
      enabled: true,
      appId: "test-app-id",
      appSecret: "test-secret",
      tenantId: "test-tenant",
    });

    expect(mutationResult).toEqual({ success: true });
    expect(handleApiError).not.toHaveBeenCalled();
  });

  it("returns null and handles API errors", async () => {
    const apiError = {
      error: {
        message: "Only available in quickstart mode",
        type: "api_authorization_error" as const,
      },
    };

    vi.mocked(
      archestraApiSdk.updateChatOpsConfigInQuickstart,
    ).mockResolvedValue({
      data: undefined,
      error: apiError,
    } as Awaited<
      ReturnType<typeof archestraApiSdk.updateChatOpsConfigInQuickstart>
    >);

    const { result } = renderHook(() => useUpdateChatOpsConfigInQuickstart(), {
      wrapper: createWrapper(),
    });

    const mutationResult = await result.current.mutateAsync({
      enabled: true,
      appId: "test-app-id",
      appSecret: "test-secret",
      tenantId: "test-tenant",
    });

    expect(mutationResult).toBeNull();
    expect(handleApiError).toHaveBeenCalledWith(apiError);
  });
});

describe("useUpdateWhatsAppChatOpsConfig", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("updates WhatsApp config and returns data on success", async () => {
    vi.mocked(
      archestraApiSdkWithWhatsApp.updateWhatsAppChatOpsConfig,
    ).mockResolvedValue({
      data: { success: true },
    });

    const { result } = renderHook(() => useUpdateWhatsAppChatOpsConfig(), {
      wrapper: createWrapper(),
    });

    const mutationResult = await result.current.mutateAsync({
      enabled: true,
      accessToken: "test-access-token",
      phoneNumberId: "123456789",
      verifyToken: "test-verify-token",
      appSecret: "test-app-secret",
      graphApiVersion: "v20.0",
      displayPhoneNumber: "+15555550100",
    });

    expect(mutationResult).toEqual({ success: true });
    expect(
      archestraApiSdkWithWhatsApp.updateWhatsAppChatOpsConfig,
    ).toHaveBeenCalledWith({
      body: {
        enabled: true,
        accessToken: "test-access-token",
        phoneNumberId: "123456789",
        verifyToken: "test-verify-token",
        appSecret: "test-app-secret",
        graphApiVersion: "v20.0",
        displayPhoneNumber: "+15555550100",
      },
    });
    expect(handleApiError).not.toHaveBeenCalled();
  });

  it("returns null and handles WhatsApp API errors", async () => {
    const apiError = {
      error: {
        message: "WhatsApp configuration requires credentials",
        type: "api_validation_error" as const,
      },
    };

    vi.mocked(
      archestraApiSdkWithWhatsApp.updateWhatsAppChatOpsConfig,
    ).mockResolvedValue({
      data: undefined,
      error: apiError,
    });

    const { result } = renderHook(() => useUpdateWhatsAppChatOpsConfig(), {
      wrapper: createWrapper(),
    });

    const mutationResult = await result.current.mutateAsync({ enabled: true });

    expect(mutationResult).toBeNull();
    expect(handleApiError).toHaveBeenCalledWith(apiError);
  });
});
