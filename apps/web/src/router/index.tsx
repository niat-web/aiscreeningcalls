import { Navigate, createBrowserRouter } from "react-router-dom";
import { ProtectedRoutes } from "./protected-routes";
import LandingPage from "@/pages/LandingPage";
import LoginPage from "@/pages/auth/LoginPage";
import RegisterPage from "@/pages/auth/RegisterPage";
import DashboardPage from "@/pages/dashboard/DashboardPage";
import AgentsIndexPage from "@/pages/agents/AgentsIndexPage";
import AgentBuilderPage from "@/pages/agents/AgentBuilderPage";
import AgentsReadmePage from "@/pages/agents/AgentsReadmePage";
import CampaignsPage from "@/pages/campaigns/CampaignsPage";
import CampaignCreatePage from "@/pages/campaigns/CampaignCreatePage";
import CampaignDetailPage from "@/pages/campaigns/CampaignDetailPage";
import BatchesPage from "@/pages/batches/BatchesPage";
import BatchCreatePage from "@/pages/batches/BatchCreatePage";
import BatchDetailPage from "@/pages/batches/BatchDetailPage";
import CallHistoryPage from "@/pages/calls/CallHistoryPage";
import RatingsPage from "@/pages/ratings/RatingsPage";
import { DocsLayout } from "@/pages/documentation/DocsLayout";
import {
  DocsIntro,
  DocsGettingStarted,
  DocsAgents,
  DocsCampaigns,
  DocsKnowledge,
  DocsWhatsapp,
  DocsCalls,
  DocsDeveloper,
  DocsPricing
} from "@/pages/documentation/DocsContent";
import PlatformPage from "@/pages/platform/PlatformPage";
import OrgDetailPage from "@/pages/platform/OrgDetailPage";
import PlatformConfigPage from "@/pages/platform/PlatformConfigPage";
import PlatformResponsesPage from "@/pages/platform/PlatformResponsesPage";
import RevenuePricingsPage from "@/pages/platform/RevenuePricingsPage";
import NumbersPage from "@/pages/numbers/NumbersPage";
import KnowledgeBasePage from "@/pages/knowledge/KnowledgeBasePage";
import TemplatesPage from "@/pages/templates/TemplatesPage";
import WhatsappCampaignsPage from "@/pages/whatsapp/WhatsappCampaignsPage";
import WhatsappCampaignCreatePage from "@/pages/whatsapp/WhatsappCampaignCreatePage";
import WhatsappCampaignDetailPage from "@/pages/whatsapp/WhatsappCampaignDetailPage";
import WhatsappQuickSendPage from "@/pages/whatsapp/WhatsappQuickSendPage";
import RecordingsPage from "@/pages/recordings/RecordingsPage";
import AddMoreFundsPage from "@/pages/funds/AddMoreFundsPage";
import SettingsPage from "@/pages/settings/SettingsPage";
import NotFoundPage from "@/pages/NotFoundPage";
import { RoleGuard } from "./role-guard";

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
      { path: "/settings/balances", element: <RoleGuard allowedRoles={["admin"]}><SettingsPage tab="balances" /></RoleGuard> },
      { path: "/settings/providers", element: <RoleGuard allowedRoles={["admin"]}><SettingsPage tab="providers" /></RoleGuard> },
      { path: "/settings/ai-services", element: <RoleGuard allowedRoles={["admin"]}><SettingsPage tab="ai-services" /></RoleGuard> },
      { path: "/settings/storage", element: <RoleGuard allowedRoles={["admin"]}><SettingsPage tab="storage" /></RoleGuard> },
      { path: "/settings/team", element: <RoleGuard allowedRoles={["admin"]}><SettingsPage tab="team" /></RoleGuard> },
      { path: "/settings/developer", element: <RoleGuard allowedRoles={["admin"]}><SettingsPage tab="developer" /></RoleGuard> },
      { path: "/platform", element: <PlatformPage /> },
      { path: "/revenue-pricings", element: <RevenuePricingsPage /> },
      { path: "/platform/config", element: <PlatformConfigPage /> },
      { path: "/platform/responses", element: <PlatformResponsesPage /> },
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
