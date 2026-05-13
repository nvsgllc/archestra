"use client";

import { DocsPage } from "@shared";
import { Info } from "lucide-react";
import { useState } from "react";
import Divider from "@/components/divider";
import { WhatsAppSetupDialog } from "@/components/whatsapp-setup-dialog";
import { useChatOpsStatus } from "@/lib/chatops/chatops.query";
import config from "@/lib/config/config";
import { useConfig, usePublicBaseUrl } from "@/lib/config/config.query";
import { getFrontendDocsUrl } from "@/lib/docs/docs";
import { useAppName } from "@/lib/hooks/use-app-name";
import { ChannelsSection } from "../_components/channels-section";
import { CollapsibleSetupSection } from "../_components/collapsible-setup-section";
import { CredentialField } from "../_components/credential-field";
import { LlmKeySetupStep } from "../_components/llm-key-setup-step";
import { SetupStep } from "../_components/setup-step";
import type { ProviderConfig } from "../_components/types";
import { useTriggerStatuses } from "../_components/use-trigger-statuses";

const whatsappProviderConfig: ProviderConfig = {
  provider: "whatsapp",
  providerLabel: "WhatsApp",
  providerIcon: "/icons/whatsapp.png",
  webhookPath: "/api/webhooks/chatops/whatsapp",
  docsUrl: getFrontendDocsUrl(DocsPage.PlatformWhatsApp),
  slashCommand: "message the configured WhatsApp number",
  requiresExplicitDmChannelId: true,
  dmChannelIdLabel: "Your WhatsApp phone number",
  dmChannelIdPlaceholder: "+1 555 000 1111",
  buildDeepLink: (binding) =>
    `https://wa.me/${encodeURIComponent(binding.channelId)}`,
};

export default function WhatsAppPage() {
  const configuredAppName = useAppName();
  const publicBaseUrl = usePublicBaseUrl();
  const [whatsAppSetupOpen, setWhatsAppSetupOpen] = useState(false);

  const { data: configData, isLoading: featuresLoading } = useConfig();
  const { data: chatOpsProviders, isLoading: statusLoading } =
    useChatOpsStatus();

  const whatsapp = chatOpsProviders?.find((p) => p.id === "whatsapp");
  const setupDataLoading = featuresLoading || statusLoading;
  const isLocalDev =
    configData?.features.isQuickstart || config.environment === "development";
  const { whatsapp: allStepsCompleted } = useTriggerStatuses();
  const webhookUrl = `${publicBaseUrl}/api/webhooks/chatops/whatsapp`;

  return (
    <div className="flex flex-col gap-4">
      <CollapsibleSetupSection
        allStepsCompleted={allStepsCompleted}
        isLoading={setupDataLoading}
        providerLabel="WhatsApp"
        docsUrl={getFrontendDocsUrl(DocsPage.PlatformWhatsApp)}
      >
        <div className="flex items-start gap-3 rounded-lg border border-blue-500/30 bg-blue-500/5 px-4 py-3">
          <Info className="h-5 w-5 text-blue-500 shrink-0 mt-0.5" />
          <div className="flex flex-col gap-1">
            <span className="font-medium text-sm">
              {configuredAppName}'s WhatsApp webhook must be reachable from the
              Internet
            </span>
            <span className="text-muted-foreground text-xs">
              Configure Meta's WhatsApp Cloud API webhook callback URL as{" "}
              <code className="bg-muted px-1 py-0.5 rounded text-xs">
                GET/POST {webhookUrl}
              </code>
              .
              {isLocalDev &&
                " For local development, expose the backend with ngrok or another public tunnel."}
            </span>
          </div>
        </div>
        <LlmKeySetupStep />
        <SetupStep
          title="Setup WhatsApp"
          description={`Configure WhatsApp Cloud API credentials and connect them to ${configuredAppName}`}
          done={!!whatsapp?.configured}
          ctaLabel="Setup WhatsApp"
          onAction={() => setWhatsAppSetupOpen(true)}
          doneActionLabel="Reconfigure"
          onDoneAction={() => setWhatsAppSetupOpen(true)}
        >
          <div className="flex items-center flex-wrap gap-4">
            <CredentialField
              label="Access Token"
              value={whatsapp?.credentials?.accessToken}
            />
            <CredentialField
              label="Phone Number ID"
              value={whatsapp?.credentials?.phoneNumberId}
            />
            <CredentialField
              label="Verify Token"
              value={whatsapp?.credentials?.verifyToken}
            />
            <CredentialField
              label="App Secret"
              value={whatsapp?.credentials?.appSecret}
            />
            <CredentialField
              label="Graph API Version"
              value={whatsapp?.credentials?.graphApiVersion}
              optional
            />
            <CredentialField
              label="Display Phone Number"
              value={whatsapp?.credentials?.displayPhoneNumber}
              optional
            />
          </div>
        </SetupStep>
      </CollapsibleSetupSection>

      {allStepsCompleted && (
        <>
          <Divider />
          <ChannelsSection providerConfig={whatsappProviderConfig} />
        </>
      )}

      <WhatsAppSetupDialog
        open={whatsAppSetupOpen}
        onOpenChange={setWhatsAppSetupOpen}
      />
    </div>
  );
}
