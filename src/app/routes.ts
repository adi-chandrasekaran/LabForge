import { createBrowserRouter, Navigate } from "react-router";
import { createElement } from "react";
import Root from "./Root";
import HomePage from "./pages/HomePage";
import ProfilePage from "./pages/ProfilePage";
import CalculatorPage from "./pages/CalculatorPage";
import TeamsPage from "./pages/TeamsPage";
import { COLLABORATION_ENABLED } from "./collaboration";
import WorkflowDraftsPage from "./pages/WorkflowDraftsPage";

export const router = createBrowserRouter([
  {
    path: "/",
    Component: Root,
    HydrateFallback: () => "Loading LabForge…",
    children: [
      { index: true, Component: HomePage },
      { path: "workflow", lazy: async () => ({ Component: (await import("./pages/WorkflowPage")).default }) },
      { path: "standardized-workflows", lazy: async () => ({ Component: (await import("./pages/StandardizedWorkflowsPage")).default }) },
      { path: "projects", lazy: async () => ({ Component: (await import("./pages/ProjectsPage")).default }) },
      { path: "docs", lazy: async () => ({ Component: (await import("./pages/DocsPage")).default }) },
      { path: "profile", Component: ProfilePage },
      { path: "calculator", Component: CalculatorPage },
      ...(COLLABORATION_ENABLED ? [{ path: "teams", Component: TeamsPage }] : []),
      ...(!COLLABORATION_ENABLED ? [{ path: "teams/*", element: createElement(Navigate, { to: "/", replace: true }) }] : []),
      { path: "workflow-drafts", Component: WorkflowDraftsPage },
      { path: "assistant", lazy: async () => ({ Component: (await import("./pages/ResearchAssistantPage")).default }) },
      { path: "change-review", lazy: async () => ({ Component: (await import("./pages/ChangeReviewPage")).default }) },
      { path: "research-library", lazy: async () => ({ Component: (await import("./pages/ResearchLibraryPage")).default }) },
      { path: "records/:kind/:id", lazy: async () => ({ Component: (await import("./pages/LabForgeRecordPage")).default }) },
      { path: "nmr-data", lazy: async () => ({ Component: (await import("./pages/NMRDataPage")).default }) },
    ],
  },
]);
