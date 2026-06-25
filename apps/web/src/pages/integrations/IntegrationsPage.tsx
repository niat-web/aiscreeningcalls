import { PageHeader } from "@/components/ui/PageHeader";
import { GoogleCalendarManager } from "@/components/integrations/GoogleCalendarManager";

export default function IntegrationsPage() {
  return (
    <div className="page-stack">
      <PageHeader
        title="Integrations"
        subtitle="Connect external services. Google Calendar auto-creates interview events with a Meet link after a call is rated."
      />
      <GoogleCalendarManager />
    </div>
  );
}
