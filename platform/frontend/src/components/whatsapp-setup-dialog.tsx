"use client";

import { type archestraApiTypes, DocsPage } from "@shared";
import { ExternalLink, Info } from "lucide-react";
import * as React from "react";
import { useState } from "react";
import { CopyButton } from "@/components/copy-button";
import { ExternalDocsLink } from "@/components/external-docs-link";
import { SetupDialog } from "@/components/setup-dialog";
import { StepCard } from "@/components/step-card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useChatOpsStatus } from "@/lib/chatops/chatops.query";
import { useUpdateWhatsAppChatOpsConfig } from "@/lib/chatops/chatops-config.query";
import { usePublicBaseUrl } from "@/lib/config/config.query";
import { getFrontendDocsUrl } from "@/lib/docs/docs";
import { useAppName } from "@/lib/hooks/use-app-name";

type WhatsAppConfigBody = NonNullable<
  archestraApiTypes.UpdateWhatsAppChatOpsConfigData["body"]
>;

interface WhatsAppSetupDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function WhatsAppSetupDialog({
  open,
  onOpenChange,
}: WhatsAppSetupDialogProps) {
  const docsUrl = getFrontendDocsUrl(DocsPage.PlatformWhatsApp);
  const configuredAppName = useAppName();
  const publicBaseUrl = usePublicBaseUrl();
  const mutation = useUpdateWhatsAppChatOpsConfig();
  const { data: chatOpsProviders } = useChatOpsStatus();
  const whatsapp = chatOpsProviders?.find((p) => p.id === "whatsapp");
  const creds = whatsapp?.credentials;

  const [saving, setSaving] = useState(false);
  const [accessToken, setAccessToken] = useState("");
  const [phoneNumberId, setPhoneNumberId] = useState("");
  const [verifyToken, setVerifyToken] = useState("");
  const [appSecret, setAppSecret] = useState("");
  const [graphApiVersion, setGraphApiVersion] = useState("");
  const [displayPhoneNumber, setDisplayPhoneNumber] = useState("");

  const hasAccessToken = Boolean(accessToken || creds?.accessToken);
  const hasPhoneNumberId = Boolean(phoneNumberId || creds?.phoneNumberId);
  const hasVerifyToken = Boolean(verifyToken || creds?.verifyToken);
  const hasAppSecret = Boolean(appSecret || creds?.appSecret);
  const canSave =
    hasAccessToken && hasPhoneNumberId && hasVerifyToken && hasAppSecret;

  const handleOpenChange = (value: boolean) => {
    onOpenChange(value);
    if (!value) {
      setAccessToken("");
      setPhoneNumberId("");
      setVerifyToken("");
      setAppSecret("");
      setGraphApiVersion("");
      setDisplayPhoneNumber("");
    }
  };

  const webhookUrl = `${publicBaseUrl}/api/webhooks/chatops/whatsapp`;
  const effectiveGraphApiVersion = graphApiVersion || creds?.graphApiVersion;

  const steps = React.useMemo(
    () => [
      <StepCreateWhatsAppApp key="create-app" stepNumber={1} />,
      <StepConfigureWebhook
        key="configure-webhook"
        stepNumber={2}
        webhookUrl={webhookUrl}
        verifyToken={verifyToken}
        onVerifyTokenChange={setVerifyToken}
        appSecret={appSecret}
        onAppSecretChange={setAppSecret}
      />,
      <StepCloudApiCredentials
        key="credentials"
        stepNumber={3}
        accessToken={accessToken}
        onAccessTokenChange={setAccessToken}
        phoneNumberId={phoneNumberId}
        onPhoneNumberIdChange={setPhoneNumberId}
        graphApiVersion={graphApiVersion}
        onGraphApiVersionChange={setGraphApiVersion}
        displayPhoneNumber={displayPhoneNumber}
        onDisplayPhoneNumberChange={setDisplayPhoneNumber}
      />,
      <StepSubscribeAndConnect
        key="subscribe-and-connect"
        stepNumber={4}
        configuredAppName={configuredAppName}
      />,
    ],
    [
      accessToken,
      appSecret,
      configuredAppName,
      displayPhoneNumber,
      graphApiVersion,
      phoneNumberId,
      verifyToken,
      webhookUrl,
    ],
  );

  const lastStepAction = {
    label: saving ? "Connecting..." : "Connect",
    disabled: saving || !canSave,
    loading: saving,
    onClick: async () => {
      setSaving(true);
      try {
        const body: WhatsAppConfigBody = {
          enabled: true,
          ...(accessToken && { accessToken }),
          ...(phoneNumberId && { phoneNumberId }),
          ...(verifyToken && { verifyToken }),
          ...(appSecret && { appSecret }),
          ...(effectiveGraphApiVersion && {
            graphApiVersion: effectiveGraphApiVersion,
          }),
          ...(displayPhoneNumber && { displayPhoneNumber }),
        };
        const updateResult = await mutation.mutateAsync(body);
        if (updateResult?.success) {
          handleOpenChange(false);
        }
      } finally {
        setSaving(false);
      }
    },
  };

  return (
    <SetupDialog
      open={open}
      onOpenChange={handleOpenChange}
      title="Setup WhatsApp"
      description={
        <>
          Follow these steps to connect your {configuredAppName} agents to
          WhatsApp Cloud API.
          {docsUrl && (
            <>
              {" "}
              Find out more in our{" "}
              <ExternalDocsLink
                href={docsUrl}
                className="text-primary underline hover:no-underline"
              >
                documentation
              </ExternalDocsLink>
              .
            </>
          )}
        </>
      }
      steps={steps}
      lastStepAction={lastStepAction}
    />
  );
}

function StepCreateWhatsAppApp({ stepNumber }: { stepNumber: number }) {
  return (
    <TwoColumnStep stepNumber={stepNumber} title="Create a Meta app">
      <ol className="space-y-3">
        <InstructionItem number={1}>
          Go to{" "}
          <StepLink href="https://developers.facebook.com/apps/">
            Meta for Developers
          </StepLink>{" "}
          and create or open an app with the <strong>WhatsApp</strong> product
          enabled.
        </InstructionItem>
        <InstructionItem number={2}>
          In <strong>WhatsApp</strong> &rarr; <strong>API Setup</strong>, add or
          select a business phone number that will send agent replies.
        </InstructionItem>
        <InstructionItem number={3}>
          Keep this page open — the next steps use values from API Setup and App
          settings.
        </InstructionItem>
      </ol>
    </TwoColumnStep>
  );
}

function StepConfigureWebhook({
  stepNumber,
  webhookUrl,
  verifyToken,
  onVerifyTokenChange,
  appSecret,
  onAppSecretChange,
}: {
  stepNumber: number;
  webhookUrl: string;
  verifyToken: string;
  onVerifyTokenChange: (value: string) => void;
  appSecret: string;
  onAppSecretChange: (value: string) => void;
}) {
  return (
    <TwoColumnStep stepNumber={stepNumber} title="Configure WhatsApp webhook">
      <ol className="space-y-4">
        <InstructionItem number={1}>
          In <strong>WhatsApp</strong> &rarr; <strong>Configuration</strong>,
          set the Callback URL to:
          <CopyableValue value={webhookUrl} />
        </InstructionItem>
        <InstructionItem number={2}>
          Create a verify token, paste it in Meta, and save the same value here.
          <Field
            id="whatsapp-verify-token"
            label="Verify Token"
            type="password"
            placeholder="A secret string you choose"
            value={verifyToken}
            onChange={onVerifyTokenChange}
          />
        </InstructionItem>
        <InstructionItem number={3}>
          Copy the app secret from <strong>App settings</strong> &rarr;{" "}
          <strong>Basic</strong>.
          <Field
            id="whatsapp-app-secret"
            label="App Secret"
            type="password"
            placeholder="Meta app secret"
            value={appSecret}
            onChange={onAppSecretChange}
          />
        </InstructionItem>
      </ol>
    </TwoColumnStep>
  );
}

function StepCloudApiCredentials({
  stepNumber,
  accessToken,
  onAccessTokenChange,
  phoneNumberId,
  onPhoneNumberIdChange,
  graphApiVersion,
  onGraphApiVersionChange,
  displayPhoneNumber,
  onDisplayPhoneNumberChange,
}: {
  stepNumber: number;
  accessToken: string;
  onAccessTokenChange: (value: string) => void;
  phoneNumberId: string;
  onPhoneNumberIdChange: (value: string) => void;
  graphApiVersion: string;
  onGraphApiVersionChange: (value: string) => void;
  displayPhoneNumber: string;
  onDisplayPhoneNumberChange: (value: string) => void;
}) {
  return (
    <TwoColumnStep stepNumber={stepNumber} title="Add Cloud API credentials">
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">
          From <strong>WhatsApp</strong> &rarr; <strong>API Setup</strong>, copy
          the permanent access token and phone number ID. Temporary tokens
          expire and should only be used for testing.
        </p>
        <Field
          id="whatsapp-access-token"
          label="Access Token"
          type="password"
          placeholder="EAAB..."
          value={accessToken}
          onChange={onAccessTokenChange}
        />
        <Field
          id="whatsapp-phone-number-id"
          label="Phone Number ID"
          placeholder="123456789012345"
          value={phoneNumberId}
          onChange={onPhoneNumberIdChange}
        />
        <div className="grid grid-cols-2 gap-3">
          <Field
            id="whatsapp-graph-api-version"
            label="Graph API Version"
            placeholder="v20.0"
            value={graphApiVersion}
            onChange={onGraphApiVersionChange}
          />
          <Field
            id="whatsapp-display-phone-number"
            label="Display Phone Number"
            placeholder="+1 555 0100"
            value={displayPhoneNumber}
            onChange={onDisplayPhoneNumberChange}
          />
        </div>
      </div>
    </TwoColumnStep>
  );
}

function StepSubscribeAndConnect({
  stepNumber,
  configuredAppName,
}: {
  stepNumber: number;
  configuredAppName: string;
}) {
  return (
    <TwoColumnStep
      stepNumber={stepNumber}
      title={`Subscribe messages and connect ${configuredAppName}`}
    >
      <ol className="space-y-3">
        <InstructionItem number={1}>
          In the WhatsApp webhook configuration, subscribe to the{" "}
          <strong>messages</strong> webhook field.
        </InstructionItem>
        <InstructionItem number={2}>
          Send a test message to the configured WhatsApp business phone number.
        </InstructionItem>
        <InstructionItem number={3}>
          Click <strong>Connect</strong>. {configuredAppName} will save these
          Cloud API credentials and start accepting WhatsApp webhooks.
        </InstructionItem>
      </ol>
    </TwoColumnStep>
  );
}

function TwoColumnStep({
  stepNumber,
  title,
  children,
}: {
  stepNumber: number;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className="grid flex-1 gap-4"
      style={{ gridTemplateColumns: "1fr 1fr" }}
    >
      <StepCard stepNumber={stepNumber} title={title}>
        {children}
      </StepCard>
      <div className="flex flex-col justify-center rounded-lg border bg-muted/20 p-6">
        <Info className="mb-3 h-8 w-8 text-muted-foreground" />
        <h4 className="mb-2 font-medium">WhatsApp Cloud API</h4>
        <p className="text-sm text-muted-foreground">
          This setup uses Meta's official WhatsApp Cloud API webhooks. It does
          not require QR-code login or a linked consumer WhatsApp session.
        </p>
      </div>
    </div>
  );
}

function InstructionItem({
  number,
  children,
}: {
  number: number;
  children: React.ReactNode;
}) {
  return (
    <li className="flex gap-3 text-sm leading-relaxed">
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium">
        {number}
      </span>
      <span className="flex-1 pt-0.5">{children}</span>
    </li>
  );
}

function Field({
  id,
  label,
  type = "text",
  placeholder,
  value,
  onChange,
}: {
  id: string;
  label: string;
  type?: "text" | "password";
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="mt-3 space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type={type}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

function CopyableValue({ value }: { value: string }) {
  return (
    <div className="mt-2 flex items-center gap-2 rounded-md border bg-background px-3 py-2">
      <code className="min-w-0 flex-1 truncate text-xs">{value}</code>
      <CopyButton text={value} />
    </div>
  );
}

function StepLink({
  href,
  children,
}: {
  href: string;
  children: React.ReactNode;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 text-primary underline hover:no-underline"
    >
      {children}
      <ExternalLink className="h-3 w-3" />
    </a>
  );
}
