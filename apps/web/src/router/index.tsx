import { lazy } from "react";
import { Navigate, createBrowserRouter } from "react-router-dom";
import { ProtectedRoutes } from "./protected-routes";
import { RoleGuard } from "./role-guard";

// All page components are lazy-loaded so each route ships as its own chunk.
// The browser only downloads the code for the route the user actually visits
// (previously the entire app — every page, including the heavy public landing
// page — shipped in a single bundle on first paint). Suspense boundaries live
// in App.tsx (catch-all for public routes) and AppLayout (keeps the sidebar
// persistent while an authenticated page chunk loads).
const LandingPage = lazy(() => import("@/pages/LandingPage"));
const LoginPage = lazy(() => import("@/pages/auth/LoginPage"));
const RegisterPage = lazy(() => import("@/pages/auth/RegisterPage"));
const DashboardPage = lazy(() => import("@/pages/dashboard/DashboardPage"));
const AgentsIndexPage = lazy(() => import("@/pages/agents/AgentsIndexPage"));
const AgentBuilderPage = lazy(() => import("@/pages/agents/AgentBuilderPage"));
const AgentsReadmePage = lazy(() => import("@/pages/agents/AgentsReadmePage"));
const CampaignsPage = lazy(() => import("@/pages/campaigns/CampaignsPage"));
const CampaignCreatePage = lazy(() => import("@/pages/campaigns/CampaignCreatePage"));
const CampaignDetailPage = lazy(() => import("@/pages/campaigns/CampaignDetailPage"));
const BatchesPage = lazy(() => import("@/pages/batches/BatchesPage"));
const BatchCreatePage = lazy(() => import("@/pages/batches/BatchCreatePage"));
const BatchDetailPage = lazy(() => import("@/pages/batches/BatchDetailPage"));
const CallHistoryPage = lazy(() => import("@/pages/calls/CallHistoryPage"));
const RatingsPage = lazy(() => import("@/pages/ratings/RatingsPage"));
const PlatformPage = lazy(() => import("@/pages/platform/PlatformPage"));
const OrgDetailPage = lazy(() => import("@/pages/platform/OrgDetailPage"));
const PlatformConfigPage = lazy(() => import("@/pages/platform/PlatformConfigPage"));
const PlatformResponsesPage = lazy(() => import("@/pages/platform/PlatformResponsesPage"));
const OrgStatsPage = lazy(() => import("@/pages/platform/OrgStatsPage"));
const RevenuePricingsPage = lazy(() => import("@/pages/platform/RevenuePricingsPage"));
const NumbersPage = lazy(() => import("@/pages/numbers/NumbersPage"));
const KnowledgeBasePage = lazy(() => import("@/pages/knowledge/KnowledgeBasePage"));
const TemplatesPage = lazy(() => import("@/pages/templates/TemplatesPage"));
const WhatsappCampaignsPage = lazy(() => import("@/pages/whatsapp/WhatsappCampaignsPage"));
const WhatsappCampaignCreatePage = lazy(() => import("@/pages/whatsapp/WhatsappCampaignCreatePage"));
const WhatsappCampaignDetailPage = lazy(() => import("@/pages/whatsapp/WhatsappCampaignDetailPage"));
const WhatsappQuickSendPage = lazy(() => import("@/pages/whatsapp/WhatsappQuickSendPage"));
const RecordingsPage = lazy(() => import("@/pages/recordings/RecordingsPage"));
const AddMoreFundsPage = lazy(() => import("@/pages/funds/AddMoreFundsPage"));
const SettingsPage = lazy(() => import("@/pages/settings/SettingsPage"));
const NotFoundPage = lazy(() => import("@/pages/NotFoundPage"));

// Documentation is a multi-page section sharing one DocsLayout + DocsContent
// module. Named exports are adapted to the default-export shape React.lazy
// expects. They resolve to a single shared "docs" chunk.
const DocsLayout = lazy(() =>
  import("@/pages/documentation/DocsLayout").then((m) => ({ default: m.DocsLayout }))
);
const DocsIntro = lazy(() =>
  import("@/pages/documentation/DocsContent").then((m) => ({ default: m.DocsIntro }))
);
const DocsGettingStarted = lazy(() =>
  import("@/pages/documentation/DocsContent").then((m) => ({ default: m.DocsGettingStarted }))
);
const DocsAgents = lazy(() =>
  import("@/pages/documentation/DocsContent").then((m) => ({ default: m.DocsAgents }))
);
const DocsCampaigns = lazy(() =>
  import("@/pages/documentation/DocsContent").then((m) => ({ default: m.DocsCampaigns }))
);
const DocsKnowledge = lazy(() =>
  import("@/pages/documentation/DocsContent").then((m) => ({ default: m.DocsKnowledge }))
);
const DocsWhatsapp = lazy(() =>
  import("@/pages/documentation/DocsContent").then((m) => ({ default: m.DocsWhatsapp }))
);
const DocsCalls = lazy(() =>
  import("@/pages/documentation/DocsContent").then((m) => ({ default: m.DocsCalls }))
);
const DocsDeveloper = lazy(() =>
  import("@/pages/documentation/DocsContent").then((m) => ({ default: m.DocsDeveloper }))
);
const DocsPricing = lazy(() =>
  import("@/pages/documentation/DocsContent").then((m) => ({ default: m.DocsPricing }))
);

export const router = createBrowserRouter([
  {
    path: "/",
    element: <LandingPage />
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
    element: <ProtectedRoutes />,
    children: [
      { path: "/dashboard", element: <DashboardPage /> },
      { path: "/agents", element: <RoleGuard allowedRoles={["admin", "manager"]}><AgentsIndexPage /></RoleGuard> },
      { path: "/agents/new", element: <RoleGuard allowedRoles={["admin", "manager"]}><AgentBuilderPage tab="agent" /></RoleGuard> },
      { path: "/agents/:agentId", element: <Navigate to="agent" replace /> },
      { path: "/agents/:agentId/agent", element: <RoleGuard allowedRoles={["admin", "manager"]}><AgentBuilderPage tab="agent" /></RoleGuard> },
      { path: "/agents/:agentId/llm", element: <RoleGuard allowedRoles={["admin", "manager"]}><AgentBuilderPage tab="llm" /></RoleGuard> },
      { path: "/agents/:agentId/audio", element: <RoleGuard allowedRoles={["admin", "manager"]}><AgentBuilderPage tab="audio" /></RoleGuard> },
      { path: "/agents/:agentId/engine", element: <RoleGuard allowedRoles={["admin", "manager"]}><AgentBuilderPage tab="engine" /></RoleGuard> },
      { path: "/agents/:agentId/call", element: <RoleGuard allowedRoles={["admin", "manager"]}><AgentBuilderPage tab="call" /></RoleGuard> },
      { path: "/agents/:agentId/analytics", element: <RoleGuard allowedRoles={["admin", "manager"]}><AgentBuilderPage tab="analytics" /></RoleGuard> },
      { path: "/agents/:agentId/inbound", element: <RoleGuard allowedRoles={["admin", "manager"]}><AgentBuilderPage tab="inbound" /></RoleGuard> },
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
      { path: "/numbers", element: <RoleGuard allowedRoles={["admin", "manager"]}><NumbersPage /></RoleGuard> },
      { path: "/knowledge-base", element: <RoleGuard allowedRoles={["admin", "manager"]}><KnowledgeBasePage /></RoleGuard> },
      { path: "/templates", element: <RoleGuard allowedRoles={["admin", "manager"]}><TemplatesPage /></RoleGuard> },
      { path: "/whatsapp", element: <RoleGuard allowedRoles={["admin", "manager", "recruiter", "viewer"]}><WhatsappCampaignsPage /></RoleGuard> },
      { path: "/whatsapp/new", element: <RoleGuard allowedRoles={["admin", "manager", "recruiter"]}><WhatsappCampaignCreatePage /></RoleGuard> },
      { path: "/whatsapp/send", element: <RoleGuard allowedRoles={["admin", "manager", "recruiter"]}><WhatsappQuickSendPage /></RoleGuard> },
      { path: "/whatsapp/:id", element: <RoleGuard allowedRoles={["admin", "manager", "recruiter", "viewer"]}><WhatsappCampaignDetailPage /></RoleGuard> },
      { path: "/recordings", element: <RoleGuard allowedRoles={["admin", "manager", "recruiter", "viewer"]}><RecordingsPage /></RoleGuard> },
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
      { path: "/platform", element: <PlatformPage /> },
      { path: "/revenue-pricings", element: <RevenuePricingsPage /> },
      { path: "/platform/config", element: <PlatformConfigPage /> },
      { path: "/platform/responses", element: <PlatformResponsesPage /> },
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
      { path: "campaigns", element: <DocsCampaigns /> },
      { path: "knowledge-base", element: <DocsKnowledge /> },
      { path: "whatsapp", element: <DocsWhatsapp /> },
      { path: "calls-ratings", element: <DocsCalls /> },
      { path: "developer", element: <DocsDeveloper /> },
      { path: "pricing", element: <DocsPricing /> },
      // Legacy link target kept working → new pricing page.
      { path: "pricing-cost", element: <Navigate to="/documentation/pricing" replace /> }
    ]
  },
  {
    element: <ProtectedRoutes withLayout={false} />,
    children: [
      { path: "/agents-readme/documentation", element: <AgentsReadmePage /> }
    ]
  },
  {
    path: "*",
    element: <NotFoundPage />
  }
]);
