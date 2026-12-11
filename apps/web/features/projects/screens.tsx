"use client";
// Client entry points for the project pages: each builds the browser API client with the
// session's CSRF token.
import { useMemo } from "react";
import { createApiClient } from "@acube/api-client";
import { MyProjects } from "./my-projects";
import { ProjectDetail } from "./project-detail";
import { ClientsPanel, ProjectsPanel } from "./projects";

function useApi(csrfToken: string) {
  return useMemo(() => createApiClient({ getCsrfToken: () => csrfToken }), [csrfToken]);
}

export function ProjectsScreen({ csrfToken, tab, canManage, canManageClients }: { csrfToken: string; tab: "projects" | "clients"; canManage: boolean; canManageClients: boolean }) {
  const api = useApi(csrfToken);
  return tab === "clients" ? <ClientsPanel api={api} canManage={canManageClients} /> : <ProjectsPanel api={api} canManage={canManage} />;
}

export function ProjectDetailScreen({
  csrfToken,
  ...props
}: {
  csrfToken: string;
  projectId: string;
  today: string;
  canManage: boolean;
  canAssign: boolean;
  canViewRates: boolean;
  canSetRates: boolean;
}) {
  return <ProjectDetail api={useApi(csrfToken)} {...props} />;
}

export function MyProjectsScreen({ csrfToken, today }: { csrfToken: string; today: string }) {
  return <MyProjects api={useApi(csrfToken)} today={today} />;
}
