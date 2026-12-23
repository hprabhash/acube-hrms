// Browser calls for the help desk (HELP-001; IMP-117, IMP-118). Every answer goes through the
// shared result mapping (lib/api-result.ts). Raising a ticket carries an Idempotency-Key and saving
// the settings their version as If-Match.
import type { ApiClient, Schemas } from "@acube/api-client";
import { call } from "@/lib/api-result";

export type Ticket = Schemas["Ticket"];
export type TicketDetail = Schemas["TicketDetail"];
export type TicketMessage = Schemas["TicketMessage"];
export type TicketActivity = Schemas["TicketActivity"];
export type TicketPerson = Schemas["TicketPerson"];
export type TicketAction = Schemas["TicketAction"];
export type Category = Schemas["TicketCategory"];
export type Priority = Schemas["TicketPriority"];
export type Status = Schemas["TicketStatus"];
export type SlaState = Schemas["TicketSlaState"];
export type MyTickets = Schemas["MyTickets"];
export type TicketQueue = Schemas["TicketQueue"];
export type TicketInput = Schemas["TicketInput"];
export type HelpdeskSettings = Schemas["HelpdeskSettings"];
export type HelpdeskSettingsInput = Schemas["HelpdeskSettingsInput"];

const key = () => ({ "Idempotency-Key": crypto.randomUUID() });
const one = (ticketId: string) => ({ params: { path: { ticketId } } });

// ---- The requester ----
export const getMyTickets = (api: ApiClient) => call<MyTickets>(() => api.GET("/me/tickets"));
export const raiseTicket = (api: ApiClient, body: TicketInput) => call<TicketDetail>(() => api.POST("/me/tickets", { params: { header: key() }, body }));
export const closeTicket = (api: ApiClient, ticketId: string) => call<TicketDetail>(() => api.POST("/tickets/{ticketId}/close", one(ticketId)));

// ---- Either side ----
export const getTicket = (api: ApiClient, ticketId: string) => call<TicketDetail>(() => api.GET("/tickets/{ticketId}", one(ticketId)));
export const replyToTicket = (api: ApiClient, ticketId: string, body: string) =>
  call<TicketDetail>(() => api.POST("/tickets/{ticketId}/messages", { params: { path: { ticketId } }, body: { body } }));
export const reopenTicket = (api: ApiClient, ticketId: string) => call<TicketDetail>(() => api.POST("/tickets/{ticketId}/reopen", one(ticketId)));

// Z-44a (IMP-357): the requester rates a resolved or closed ticket once.
export const rateTicket = (api: ApiClient, ticketId: string, score: number, comment: string) =>
  call<TicketDetail>(() => api.POST("/tickets/{ticketId}/rating", { params: { path: { ticketId } }, body: comment ? { score, comment } : { score } }));

// ---- Handlers ----
export const getQueue = (api: ApiClient) => call<TicketQueue>(() => api.GET("/helpdesk/queue"));
export const assignTicket = (api: ApiClient, ticketId: string) => call<TicketDetail>(() => api.POST("/tickets/{ticketId}/assign", one(ticketId)));
export const askRequester = (api: ApiClient, ticketId: string, message: string) =>
  call<TicketDetail>(() => api.POST("/tickets/{ticketId}/ask", { params: { path: { ticketId } }, body: { message } }));
// Z-44a (IMP-357): an internal note, for the help desk only.
export const addTicketNote = (api: ApiClient, ticketId: string, body: string) =>
  call<TicketDetail>(() => api.POST("/tickets/{ticketId}/notes", { params: { path: { ticketId } }, body: { body } }));
export const resolveTicket = (api: ApiClient, ticketId: string, note: string) =>
  call<TicketDetail>(() => api.POST("/tickets/{ticketId}/resolve", { params: { path: { ticketId } }, body: note ? { note } : {} }));

// ---- Settings ----
export const getHelpdeskSettings = (api: ApiClient) => call<HelpdeskSettings>(() => api.GET("/helpdesk/settings"));
export const saveHelpdeskSettings = (api: ApiClient, version: string, body: HelpdeskSettingsInput) =>
  call<HelpdeskSettings>(() => api.PUT("/helpdesk/settings", { params: { header: { "If-Match": version } }, body }));
