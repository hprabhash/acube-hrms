"use client";
// Client entry points for the employee pages: each builds the browser API client with the
// session's CSRF token.
import { useMemo, type ReactNode } from "react";
import { BankAccountImport, EmployeeImport } from "./employee-import";
import { createApiClient } from "@acube/api-client";
import { EmployeeAttendance } from "@/features/attendance/employee-attendance";
import { EmployeeLeave } from "@/features/leave/employee-leave";
import { DocumentsPanel } from "@/features/files/documents";
import { EmployeeSeparation } from "@/features/exits/employee-separation";
import { HeldAssets } from "@/features/assets/held-assets";
import { EmployeeDirectory, EmployeeProfile } from "./employees";
import { AadhaarCard } from "./aadhaar";
import { FamilyPanel } from "./family";
import { EducationPanel } from "./education";
import { SkillsPanel } from "./skills";
import { TravelPanel } from "./travel";
import { MyBankAccounts, MyProfileView, type MyRecordSection } from "./my-profile";
import type { SkillsView } from "./skills-client";

function useApi(csrfToken: string) {
  return useMemo(() => createApiClient({ getCsrfToken: () => csrfToken }), [csrfToken]);
}

export function DirectoryScreen({
  csrfToken,
  canViewRecords,
  canManage,
  startAdding,
  header,
  canExport = false,
  canAnnounce = false,
  canManageDocuments = false,
  canManageUsers = false,
}: {
  csrfToken: string;
  canViewRecords: boolean;
  canManage: boolean;
  /** UX-B-013: the bulk actions' rights. */
  canAnnounce?: boolean;
  canManageDocuments?: boolean;
  canManageUsers?: boolean;
  startAdding?: boolean;
  header?: { title: string; description?: ReactNode; actions?: ReactNode };
  /** D-75: the directory export, for employees.export holders. */
  canExport?: boolean;
}) {
  return (
    <EmployeeDirectory
      api={useApi(csrfToken)}
      canViewRecords={canViewRecords}
      canManage={canManage}
      startAdding={startAdding}
      header={header}
      canExport={canExport}
      canAnnounce={canAnnounce}
      canManageDocuments={canManageDocuments}
      canManageUsers={canManageUsers}
    />
  );
}

export function ProfileScreen({
  csrfToken,
  canViewLeave = false,
  canManageLeave = false,
  canViewAttendance = false,
  canManageAttendance = false,
  canViewDocuments = false,
  canManageDocuments = false,
  canManageExits = false,
  canViewAssets = false,
  canViewDirectory = false,
  year,
  today,
  timeZone,
  ...rights
}: {
  csrfToken: string;
  employeeId: string;
  canManage: boolean;
  canInvite: boolean;
  canViewBank: boolean;
  canManageBank: boolean;
  canViewLeave?: boolean;
  canManageLeave?: boolean;
  canViewAttendance?: boolean;
  /** attendance.manage: change the shift and record night-work consent (IMP-147). */
  canManageAttendance?: boolean;
  canViewDocuments?: boolean;
  canManageDocuments?: boolean;
  /** exits.manage: the Separation tab with HR's "Initiate separation" (IMP-126). */
  canManageExits?: boolean;
  /** assets.view or assets.manage: the Assets tab, the devices the person holds now (Z-37a, D-27 (5)). */
  canViewAssets?: boolean;
  /** employees.directory.view: the Overview's Team panel reads the person's department (UX-B-019). */
  canViewDirectory?: boolean;
  year: number;
  today: string;
  timeZone: string;
}) {
  const api = useApi(csrfToken);
  return (
    <EmployeeProfile
      api={api}
      {...rights}
      canViewDirectory={canViewDirectory}
      today={today}
      leave={
        canViewLeave
          ? (p) => <EmployeeLeave api={api} employeeId={p.id} name={p.name} year={year} canManage={canManageLeave} />
          : undefined
      }
      attendance={canViewAttendance ? (p) => <EmployeeAttendance api={api} employeeId={p.id} today={today} timeZone={timeZone} canManage={canManageAttendance} /> : undefined}
      documents={
        canViewDocuments || canManageDocuments
          ? (p) => <DocumentsPanel api={api} scope={{ kind: "employee", employeeId: p.id }} canUpload={canManageDocuments} timeZone={timeZone} />
          : undefined
      }
      assets={canViewAssets ? (p) => <HeldAssets api={api} scope={{ kind: "employee", employeeId: p.id, name: p.name }} today={today} /> : undefined}
      separation={canManageExits ? (p) => <EmployeeSeparation api={api} employeeId={p.id} name={p.name} manages /> : undefined}
      aadhaar={(p) => <AadhaarCard key={p.id} api={api} scope={{ kind: "employee", employeeId: p.id, name: p.name }} timeZone={timeZone} />}
      family={(p) => <FamilyPanel key={p.id} api={api} scope={{ kind: "employee", employeeId: p.id, name: p.name }} timeZone={timeZone} canManage={rights.canManage} />}
      education={(p) => <EducationPanel key={p.id} api={api} scope={{ kind: "employee", employeeId: p.id, name: p.name }} />}
      skills={(p, onChanged: (next: SkillsView) => void) => <SkillsPanel key={p.id} api={api} scope={{ kind: "employee", employeeId: p.id, name: p.name }} onChanged={onChanged} />}
      travel={(p) => <TravelPanel key={p.id} api={api} scope={{ kind: "employee", employeeId: p.id, name: p.name }} />}
    />
  );
}

/** My profile's Overview, Personal and Employment: the hero and the section, from one read. */
export function MyProfileScreen({
  csrfToken,
  section,
  name,
  company,
  today,
  canViewDirectory,
}: {
  csrfToken: string;
  section: MyRecordSection;
  name: string;
  company: string;
  today: string;
  /** employees.directory.view: the Overview's Team panel. */
  canViewDirectory?: boolean;
}) {
  return <MyProfileView api={useApi(csrfToken)} section={section} name={name} company={company} today={today} canViewDirectory={canViewDirectory} />;
}

export function MyBankScreen({ csrfToken, timeZone }: { csrfToken: string; timeZone: string }) {
  const api = useApi(csrfToken);
  return (
    <div className="grid min-w-0 gap-4">
      <MyBankAccounts api={api} />
      <AadhaarCard api={api} scope={{ kind: "me" }} timeZone={timeZone} />
      <TravelPanel api={api} scope={{ kind: "me" }} />
    </div>
  );
}

export function MyEducationScreen({ csrfToken }: { csrfToken: string }) {
  return <EducationPanel api={useApi(csrfToken)} scope={{ kind: "me" }} />;
}

export function MySkillsScreen({ csrfToken }: { csrfToken: string }) {
  return <SkillsPanel api={useApi(csrfToken)} scope={{ kind: "me" }} />;
}

export function MyFamilyScreen({ csrfToken, timeZone }: { csrfToken: string; timeZone: string }) {
  return <FamilyPanel api={useApi(csrfToken)} scope={{ kind: "me" }} timeZone={timeZone} />;
}

export function MyDocumentsScreen({ csrfToken, timeZone }: { csrfToken: string; timeZone: string }) {
  return <DocumentsPanel api={useApi(csrfToken)} scope={{ kind: "me" }} canUpload timeZone={timeZone} />;
}

// The employee import (Z-43a, D-37).
export function EmployeeImportScreen({ csrfToken }: { csrfToken: string }) {
  return <EmployeeImport api={useApi(csrfToken)} />;
}

export function BankAccountImportScreen({ csrfToken }: { csrfToken: string }) {
  return <BankAccountImport api={useApi(csrfToken)} />;
}
