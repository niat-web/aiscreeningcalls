import { Navigate } from "react-router-dom";
import { ShieldCheck, UserPlus, Server, Code2, Wrench } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { Toggle } from "@/components/ui/Toggle";
import { toast } from "@/components/ui/Toast";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { usePlatformConfig, useUpdatePlatformConfig, type PlatformConfig } from "@/hooks/usePlatform";

interface ConfigItem {
  key: keyof PlatformConfig;
  icon: typeof UserPlus;
  title: string;
  description: string;
}

const CONFIG_ITEMS: ConfigItem[] = [
  {
    key: "registrationEnabled",
    icon: UserPlus,
    title: "Public registration",
    description:
      "When on, anyone can create a workspace from the public /register page. When off, that page is disabled and only super-admins create organizations."
  },
  {
    key: "showInfraToOrgs",
    icon: Server,
    title: "Show infrastructure to organizations",
    description:
      "When off, Providers, AI Services and Provider Balances in Settings are visible only to super-admins — organization admins and managers won't see them."
  },
  {
    key: "showDeveloperApiToOrgs",
    icon: Code2,
    title: "Show Developer API to organizations",
    description:
      "When off, the API keys & webhooks (Developer) panel in Settings is visible only to super-admins."
  },
  {
    key: "maintenanceMode",
    icon: Wrench,
    title: "Maintenance mode",
    description:
      "When on, a maintenance banner is shown across the platform to every user."
  }
];

export default function PlatformConfigPage() {
  const { data: currentUser, isLoading: userLoading } = useCurrentUser();
  const { data: config, isLoading } = usePlatformConfig();
  const updateConfig = useUpdatePlatformConfig();

  // Guard: super-admins only.
  if (!userLoading && currentUser && !currentUser.isPlatformAdmin) {
    return <Navigate to="/dashboard" replace />;
  }

  function handleToggle(key: keyof PlatformConfig, value: boolean) {
    updateConfig.mutate(
      { [key]: value },
      {
        onSuccess: () => toast.success("Platform config updated."),
        onError: () => toast.error("Failed to update platform config.")
      }
    );
  }

  return (
    <div className="page-stack">
      <div className="page-header-row page-header-row--toolbar-safe">
        <PageHeader title="Platform Config" subtitle="Platform-wide governance controls" />
        <span className="plat-superadmin-tag">
          <ShieldCheck size={13} />
          <span>Super-admin</span>
        </span>
      </div>

      {isLoading || !config ? (
        <Card className="form-card">Loading config…</Card>
      ) : (
        <div className="plat-config-list">
          {CONFIG_ITEMS.map((item) => {
            const Icon = item.icon;
            const value = Boolean(config[item.key]);
            return (
              <Card key={item.key} className="form-card plat-config-row">
                <div className="plat-config-row__icon">
                  <Icon size={18} />
                </div>
                <div className="plat-config-row__text">
                  <h3>{item.title}</h3>
                  <p>{item.description}</p>
                </div>
                <Toggle
                  checked={value}
                  onChange={(checked) => handleToggle(item.key, checked)}
                  ariaLabel={item.title}
                />
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
