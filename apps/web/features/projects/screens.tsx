"use client";
// Client entry points for the project pages: each builds the browser API client with the
// session's CSRF token.
import { useMemo } from "react";
import { createApiClient } from "@acube/api-client";
import { ClientsProjects, type DirectoryCan, type DirectoryTab } from "./directory";
import { MyProjects } from "./my-projects";
import { PmDashboard } from "./pm-dashboard";
import { ResourcePlanner } from "./planner";
import { StaffingQueue } from "./staffing";
import { IncomeView } from "./income";
import { ProjectDetail } from "./project-detail";
import { ProjectSettingsView } from "./project-settings";

function useApi(csrfToken: string) {
  return useMemo(() => createApiClient({ getCsrfToken: () => csrfToken }), [csrfToken]);
}

export function ProjectSettingsScreen({ csrfToken, canManage, canViewPlanner }: { csrfToken: string; canManage: boolean; canViewPlanner: boolean }) {
  return <ProjectSettingsView api={useApi(csrfToken)} canManage={canManage} canViewPlanner={canViewPlanner} />;
}

export function ProjectsScreen({ csrfToken, ...props }: { csrfToken: string; tab: DirectoryTab; today: string; initialQuery: string; can: DirectoryCan }) {
  return <ClientsProjects api={useApi(csrfToken)} {...props} />;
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
  canExportHours?: boolean;
}) {
  return <ProjectDetail api={useApi(csrfToken)} {...props} />;
}

export function MyProjectsScreen({ csrfToken, today, canExport = false }: { csrfToken: string; today: string; canExport?: boolean }) {
  return <MyProjects api={useApi(csrfToken)} today={today} canExport={canExport} />;
}

export function PmDashboardScreen({ csrfToken, today, week }: { csrfToken: string; today: string; week?: string }) {
  return <PmDashboard api={useApi(csrfToken)} today={today} initialWeek={week} />;
}

export function ResourcePlannerScreen({ csrfToken, today, month, canEdit, canRequest }: { csrfToken: string; today: string; month?: string; canEdit: boolean; canRequest?: boolean }) {
  return <ResourcePlanner api={useApi(csrfToken)} today={today} initialMonth={month} canEdit={canEdit} canRequest={canRequest} />;
}

// Z-36 (D-26 (8)): the company's project income.
export function IncomeScreen({ csrfToken, today, canExport }: { csrfToken: string; today: string; canExport: boolean }) {
  return <IncomeView api={useApi(csrfToken)} today={today} canExport={canExport} />;
}

// D-61 (d): HR's queue of project managers' staffing requests.
export function StaffingQueueScreen({ csrfToken }: { csrfToken: string }) {
  return <StaffingQueue api={useApi(csrfToken)} />;
}
