import type { ReactElement } from "react";
import { Navigate, createBrowserRouter } from "react-router-dom";
import { lazyWithReload } from "@/lib/chunkReload";
import { ProtectedRoutes } from "./protected-routes";
import { RoleGuard } from "./role-guard";
import { useAuthStore } from "@/stores/authStore";

// Guard for pages that only make sense when signed OUT (the landing page).
// A token in localStorage is shared across every tab of the same browser, so
// if the user is already logged in on another tab and opens the root `/` link,
// we skip the landing page and send them straight to the dashboard. We gate on
// the token (not `isAuthenticated`, which only flips true after the /me fetch)
// so the redirect is immediate with no home-page flash.
function PublicOnlyRoute({ children }: { children: ReactElement }): ReactElement {
  const token = useAuthStore((state) => state.token);
  if (token) {
    return <Navigate to="/dashboard" replace />;
  }
  return children;
}
import { DocsLayout } from "@/pages/documentation/DocsLayout";
import {
  DocsAgents,
  DocsAnnouncementAgent,
  DocsApiKeys,
  DocsBatches,
  DocsCalls,
  DocsCampaigns,
  DocsConversationAgent,
  DocsGettingStarted,
  DocsGoogleCalendar,
  DocsIntegrations,
  DocsIntegrationsComingSoon,
  DocsIntro,
  DocsKnowledge,
  DocsPricing,
  DocsRatings,
  DocsRecordings,
  DocsTemplates,
  DocsWebhooks,
  DocsWhatsapp
} from "@/pages/documentation/DocsContent";
import { DocsAgentPrompts } from "@/pages/documentation/DocsAgentPrompts";

// Most page components are lazy-loaded so each route ships as its own chunk.
// The browser only downloads the code for the route the user actually visits
// (previously the entire app — every page, including the heavy public landing
// page — shipped in a single bundle on first paint). Suspense boundaries live
// in App.tsx (catch-all for public routes) and AppLayout (keeps the sidebar
// persistent while an authenticated page chunk loads).
// Documentation is imported eagerly so docs navigation swaps content inside the
// mounted docs shell without a first-click Suspense flash.
const LandingPage = lazyWithReload(() => import("@/pages/LandingPage"));
const GetStartedPage = lazyWithReload(() => import("@/pages/GetStartedPage"));
const LoginPage = lazyWithReload(() => import("@/pages/auth/LoginPage"));
const RegisterPage = lazyWithReload(() => import("@/pages/auth/RegisterPage"));
const DashboardPage = lazyWithReload(() => import("@/pages/dashboard/DashboardPage"));
const AgentsIndexPage = lazyWithReload(() => import("@/pages/agents/AgentsIndexPage"));
const AgentBuilderPage = lazyWithReload(() => import("@/pages/agents/AgentBuilderPage"));
const AgentGeneratorPage = lazyWithReload(() => import("@/pages/agents/AgentGeneratorPage"));
const AgentsReadmePage = lazyWithReload(() => import("@/pages/agents/AgentsReadmePage"));
const CampaignsPage = lazyWithReload(() => import("@/pages/campaigns/CampaignsPage"));
const CampaignCreatePage = lazyWithReload(() => import("@/pages/campaigns/CampaignCreatePage"));
const CampaignDetailPage = lazyWithReload(() => import("@/pages/campaigns/CampaignDetailPage"));
const BatchesPage = lazyWithReload(() => import("@/pages/batches/BatchesPage"));
const BatchCreatePage = lazyWithReload(() => import("@/pages/batches/BatchCreatePage"));
const BatchDetailPage = lazyWithReload(() => import("@/pages/batches/BatchDetailPage"));
const CallHistoryPage = lazyWithReload(() => import("@/pages/calls/CallHistoryPage"));
const RatingsPage = lazyWithReload(() => import("@/pages/ratings/RatingsPage"));
const AnalyticsPage = lazyWithReload(() => import("@/pages/analytics/AnalyticsPage"));
const CandidateReportPage = lazyWithReload(() => import("@/pages/public/CandidateReportPage"));
const AgentReportPage = lazyWithReload(() => import("@/pages/public/AgentReportPage"));
const PlatformPage = lazyWithReload(() => import("@/pages/platform/PlatformPage"));
const OrgDetailPage = lazyWithReload(() => import("@/pages/platform/OrgDetailPage"));
const PlatformConfigPage = lazyWithReload(() => import("@/pages/platform/PlatformConfigPage"));
const PlatformResponsesPage = lazyWithReload(() => import("@/pages/platform/PlatformResponsesPage"));
const PlatformCallsPage = lazyWithReload(() => import("@/pages/platform/PlatformCallsPage"));
const PlatformApiTrackingPage = lazyWithReload(() => import("@/pages/platform/PlatformApiTrackingPage"));
const OrgStatsPage = lazyWithReload(() => import("@/pages/platform/OrgStatsPage"));
const RevenuePricingsPage = lazyWithReload(() => import("@/pages/platform/RevenuePricingsPage"));
const NumbersPage = lazyWithReload(() => import("@/pages/numbers/NumbersPage"));
const KnowledgeBasePage = lazyWithReload(() => import("@/pages/knowledge/KnowledgeBasePage"));
const TemplatesPage = lazyWithReload(() => import("@/pages/templates/TemplatesPage"));
const WhatsappCampaignsPage = lazyWithReload(() => import("@/pages/whatsapp/WhatsappCampaignsPage"));
const WhatsappCampaignCreatePage = lazyWithReload(() => import("@/pages/whatsapp/WhatsappCampaignCreatePage"));
const WhatsappCampaignDetailPage = lazyWithReload(() => import("@/pages/whatsapp/WhatsappCampaignDetailPage"));
const WhatsappQuickSendPage = lazyWithReload(() => import("@/pages/whatsapp/WhatsappQuickSendPage"));
const RecordingsPage = lazyWithReload(() => import("@/pages/recordings/RecordingsPage"));
const KeypadActivityPage = lazyWithReload(() => import("@/pages/keypad/KeypadActivityPage"));
const AddMoreFundsPage = lazyWithReload(() => import("@/pages/funds/AddMoreFundsPage"));
const SettingsPage = lazyWithReload(() => import("@/pages/settings/SettingsPage"));
const IntegrationsPage = lazyWithReload(() => import("@/pages/integrations/IntegrationsPage"));
const NotFoundPage = lazyWithReload(() => import("@/pages/NotFoundPage"));

export const router = createBrowserRouter([
  {
    path: "/",
    element: (
      <PublicOnlyRoute>
        <LandingPage />
      </PublicOnlyRoute>
    )
  },
  {
    path: "/get-started",
    element: (
      <PublicOnlyRoute>
        <GetStartedPage />
      </PublicOnlyRoute>
    )
  },
  {
    path: "/login",
    element: <LoginPage />
  },
  {
    path: "/register",
    element: <RegisterPage />
  },
  {
    path: "/agents-readme/documentation",
    element: <AgentsReadmePage />
  },
  // Public candidate report — NO authentication. Opened from the Ratings table
  // / shared link; reachable only with the call's UUID.
  {
    path: "/report/:callId",
    element: <CandidateReportPage />
  },
  // Public per-agent report — NO authentication. Opened from the agent setup
  // "Reports" button; reachable only with the agent's UUID.
  // Tab lives in the URL so Agent / Ratings / Stats are linkable, bookmarkable,
  // and survive a refresh. The bare path redirects to /agent so an existing
  // shared link still lands somewhere valid.
  {
    path: "/agent-report/:agentId",
    element: <Navigate to="agent" replace />
  },
  {
    path: "/agent-report/:agentId/:tab",
    element: <AgentReportPage />
  },
  // Stats drill-down: /stats/duration/1m, /stats/status/busy, etc. Rendered by
  // the same page so the sidebar and header stay put.
  {
    path: "/agent-report/:agentId/:tab/:drill/:value",
    element: <AgentReportPage />
  },
  {
    element: <ProtectedRoutes />,
    children: [
      { path: "/dashboard", element: <DashboardPage /> },
      { path: "/agents", element: <RoleGuard allowedRoles={["admin", "manager"]}><AgentsIndexPage /></RoleGuard> },
      { path: "/agents/new", element: <RoleGuard allowedRoles={["admin", "manager"]}><AgentBuilderPage tab="agent" /></RoleGuard> },
      { path: "/agent-builder", element: <RoleGuard allowedRoles={["admin", "manager"]}><AgentGeneratorPage /></RoleGuard> },
      { path: "/agents/:agentId", element: <Navigate to="agent" replace /> },
      { path: "/agents/:agentId/agent", element: <RoleGuard allowedRoles={["admin", "manager"]}><AgentBuilderPage tab="agent" /></RoleGuard> },
      { path: "/agents/:agentId/llm", element: <RoleGuard allowedRoles={["admin", "manager"]}><AgentBuilderPage tab="llm" /></RoleGuard> },
      { path: "/agents/:agentId/audio", element: <RoleGuard allowedRoles={["admin", "manager"]}><AgentBuilderPage tab="audio" /></RoleGuard> },
      { path: "/agents/:agentId/engine", element: <RoleGuard allowedRoles={["admin", "manager"]}><AgentBuilderPage tab="engine" /></RoleGuard> },
      { path: "/agents/:agentId/call", element: <RoleGuard allowedRoles={["admin", "manager"]}><AgentBuilderPage tab="call" /></RoleGuard> },
      { path: "/agents/:agentId/analytics", element: <RoleGuard allowedRoles={["admin", "manager"]}><AgentBuilderPage tab="analytics" /></RoleGuard> },
      { path: "/agents/:agentId/inbound", element: <RoleGuard allowedRoles={["admin", "manager"]}><AgentBuilderPage tab="inbound" /></RoleGuard> },
      { path: "/agents/:agentId/tools", element: <RoleGuard allowedRoles={["admin", "manager"]}><AgentBuilderPage tab="tools" /></RoleGuard> },
      { path: "/campaigns", element: <RoleGuard allowedRoles={["admin", "manager", "recruiter", "viewer"]}><CampaignsPage /></RoleGuard> },
      { path: "/campaigns/new", element: <RoleGuard allowedRoles={["admin", "manager", "recruiter"]}><CampaignCreatePage /></RoleGuard> },
      { path: "/campaigns/:campaignId", element: <Navigate to="overview" replace /> },
      { path: "/campaigns/:campaignId/overview", element: <RoleGuard allowedRoles={["admin", "manager", "recruiter", "viewer"]}><CampaignDetailPage tab="overview" /></RoleGuard> },
      { path: "/campaigns/:campaignId/calls", element: <RoleGuard allowedRoles={["admin", "manager", "recruiter", "viewer"]}><CampaignDetailPage tab="calls" /></RoleGuard> },
      { path: "/campaigns/:campaignId/students", element: <RoleGuard allowedRoles={["admin", "manager", "recruiter", "viewer"]}><CampaignDetailPage tab="students" /></RoleGuard> },
      { path: "/batches", element: <RoleGuard allowedRoles={["admin", "manager", "recruiter", "viewer"]}><BatchesPage /></RoleGuard> },
      { path: "/batches/new", element: <RoleGuard allowedRoles={["admin", "manager", "recruiter"]}><BatchCreatePage /></RoleGuard> },
      { path: "/batches/:batchId", element: <Navigate to="overview" replace /> },
      { path: "/batches/:batchId/overview", element: <RoleGuard allowedRoles={["admin", "manager", "recruiter", "viewer"]}><BatchDetailPage tab="overview" /></RoleGuard> },
      { path: "/batches/:batchId/items", element: <RoleGuard allowedRoles={["admin", "manager", "recruiter", "viewer"]}><BatchDetailPage tab="items" /></RoleGuard> },
      { path: "/calls", element: <RoleGuard allowedRoles={["admin", "manager", "recruiter", "viewer"]}><CallHistoryPage /></RoleGuard> },
      { path: "/calls/:callId", element: <RoleGuard allowedRoles={["admin", "manager", "recruiter", "viewer"]}><CallHistoryPage /></RoleGuard> },
      { path: "/ratings", element: <RoleGuard allowedRoles={["admin", "manager", "recruiter", "viewer"]}><RatingsPage /></RoleGuard> },
      { path: "/ratings/:callId", element: <RoleGuard allowedRoles={["admin", "manager", "recruiter", "viewer"]}><RatingsPage /></RoleGuard> },
      { path: "/analytics", element: <RoleGuard allowedRoles={["admin", "manager", "recruiter", "viewer"]}><AnalyticsPage /></RoleGuard> },
      { path: "/numbers", element: <RoleGuard allowedRoles={["admin", "manager"]}><NumbersPage /></RoleGuard> },
      { path: "/integrations", element: <RoleGuard allowedRoles={["admin", "manager"]}><IntegrationsPage /></RoleGuard> },
      { path: "/knowledge-base", element: <RoleGuard allowedRoles={["admin", "manager"]}><KnowledgeBasePage /></RoleGuard> },
      { path: "/templates", element: <RoleGuard allowedRoles={["admin", "manager"]}><TemplatesPage /></RoleGuard> },
      { path: "/whatsapp", element: <RoleGuard allowedRoles={["admin", "manager", "recruiter", "viewer"]}><WhatsappCampaignsPage /></RoleGuard> },
      { path: "/whatsapp/new", element: <RoleGuard allowedRoles={["admin", "manager", "recruiter"]}><WhatsappCampaignCreatePage /></RoleGuard> },
      { path: "/whatsapp/send", element: <RoleGuard allowedRoles={["admin", "manager", "recruiter"]}><WhatsappQuickSendPage /></RoleGuard> },
      { path: "/whatsapp/:id", element: <RoleGuard allowedRoles={["admin", "manager", "recruiter", "viewer"]}><WhatsappCampaignDetailPage /></RoleGuard> },
      { path: "/recordings", element: <RoleGuard allowedRoles={["admin", "manager", "recruiter", "viewer"]}><RecordingsPage /></RoleGuard> },
      { path: "/keypad", element: <RoleGuard allowedRoles={["admin", "manager", "recruiter", "viewer"]}><KeypadActivityPage /></RoleGuard> },
      { path: "/add-more-funds", element: <AddMoreFundsPage /> },
      { path: "/settings", element: <Navigate to="/settings/providers" replace /> },
      { path: "/settings/workspace", element: <RoleGuard allowedRoles={["admin"]}><SettingsPage tab="workspace" /></RoleGuard> },
      { path: "/settings/usage", element: <RoleGuard allowedRoles={["admin"]}><SettingsPage tab="usage" /></RoleGuard> },
      { path: "/settings/invoices", element: <RoleGuard allowedRoles={["admin"]}><SettingsPage tab="invoices" /></RoleGuard> },
      { path: "/settings/balances", element: <Navigate to="/settings/usage" replace /> },
      { path: "/settings/providers", element: <RoleGuard allowedRoles={["admin"]}><SettingsPage tab="providers" /></RoleGuard> },
      { path: "/settings/ai-services", element: <RoleGuard allowedRoles={["admin"]}><SettingsPage tab="ai-services" /></RoleGuard> },
      { path: "/settings/storage", element: <RoleGuard allowedRoles={["admin"]}><SettingsPage tab="storage" /></RoleGuard> },
      { path: "/settings/team", element: <RoleGuard allowedRoles={["admin"]}><SettingsPage tab="team" /></RoleGuard> },
      { path: "/settings/developer", element: <RoleGuard allowedRoles={["admin"]}><SettingsPage tab="developer" /></RoleGuard> },
      { path: "/settings/api-usage", element: <RoleGuard allowedRoles={["admin"]}><SettingsPage tab="api-usage" /></RoleGuard> },
      // Platform sections are real routes so they're linkable and survive a
      // refresh. The bare paths redirect to the default section rather than
      // 404ing, so existing links and bookmarks keep working.
      { path: "/platform", element: <Navigate to="/platform/organizations" replace /> },
      { path: "/platform/organizations", element: <PlatformPage /> },
      { path: "/platform/super-admins", element: <PlatformPage /> },
      { path: "/revenue-pricings", element: <RevenuePricingsPage /> },
      { path: "/platform/config", element: <PlatformConfigPage /> },
      { path: "/platform/responses", element: <PlatformResponsesPage /> },
      { path: "/platform/calls", element: <PlatformCallsPage /> },
      { path: "/platform/api-tracking", element: <Navigate to="/platform/api-tracking/keys" replace /> },
      { path: "/platform/api-tracking/:tab", element: <PlatformApiTrackingPage /> },
      { path: "/platform/org-stats", element: <OrgStatsPage /> },
      { path: "/platform/organizations/:orgId", element: <Navigate to="overview" replace /> },
      { path: "/platform/organizations/:orgId/overview", element: <OrgDetailPage section="overview" /> },
      { path: "/platform/organizations/:orgId/agents", element: <OrgDetailPage section="agents" /> },
      { path: "/platform/organizations/:orgId/team", element: <OrgDetailPage section="team" /> },
      { path: "/platform/organizations/:orgId/campaigns", element: <OrgDetailPage section="campaigns" /> },
      { path: "/platform/organizations/:orgId/batches", element: <OrgDetailPage section="batches" /> },
      { path: "/platform/organizations/:orgId/calls", element: <OrgDetailPage section="calls" /> },
      { path: "/platform/organizations/:orgId/ratings", element: <OrgDetailPage section="ratings" /> },
      { path: "/platform/organizations/:orgId/numbers", element: <OrgDetailPage section="numbers" /> },
      { path: "/platform/organizations/:orgId/templates", element: <OrgDetailPage section="templates" /> },
      { path: "/platform/organizations/:orgId/workspace", element: <OrgDetailPage section="workspace" /> }
    ]
  },
  // Public, multi-page documentation — NO authentication required. Each menu
  // item is its own route/page (SaaS-style), rendered inside the DocsLayout.
  {
    path: "/documentation",
    element: <DocsLayout />,
    children: [
      { index: true, element: <DocsIntro /> },
      { path: "getting-started", element: <DocsGettingStarted /> },
      { path: "agents", element: <DocsAgents /> },
      { path: "agent-types/announcement", element: <DocsAnnouncementAgent /> },
      { path: "agent-types/conversation", element: <DocsConversationAgent /> },
      { path: "integrations", element: <DocsIntegrations /> },
      { path: "integrations/google-calendar", element: <DocsGoogleCalendar /> },
      { path: "integrations/coming-soon", element: <DocsIntegrationsComingSoon /> },
      { path: "campaigns", element: <DocsCampaigns /> },
      { path: "batches", element: <DocsBatches /> },
      { path: "knowledge-base", element: <DocsKnowledge /> },
      { path: "agent-prompts", element: <DocsAgentPrompts /> },
      { path: "templates", element: <DocsTemplates /> },
      { path: "whatsapp", element: <DocsWhatsapp /> },
      { path: "calls", element: <DocsCalls /> },
      { path: "ratings", element: <DocsRatings /> },
      { path: "recordings", element: <DocsRecordings /> },
      { path: "api-keys", element: <DocsApiKeys /> },
      { path: "webhooks", element: <DocsWebhooks /> },
      { path: "calls-ratings", element: <Navigate to="/documentation/calls" replace /> },
      { path: "developer", element: <Navigate to="/documentation/api-keys" replace /> },
      { path: "pricing", element: <DocsPricing /> },
      // Legacy link target kept working → new pricing page.
      { path: "pricing-cost", element: <Navigate to="/documentation/pricing" replace /> }
    ]
  },
  {
    path: "*",
    element: <NotFoundPage />
  }
]);
