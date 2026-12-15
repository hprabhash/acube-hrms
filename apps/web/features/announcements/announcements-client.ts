// Browser calls for announcements (HR-013; IMP-115, IMP-116). Every answer goes through the
// shared result mapping (lib/api-result.ts). A create carries an Idempotency-Key and an edit the
// post's version as If-Match.
import type { ApiClient, Schemas } from "@acube/api-client";
import { call } from "@/lib/api-result";

export type Post = Schemas["Announcement"];
export type PostStatus = Schemas["AnnouncementStatus"];
export type Posts = Schemas["Announcements"];
export type FeedPost = Schemas["FeedAnnouncement"];
export type Feed = Schemas["AnnouncementFeed"];
export type Audience = Schemas["AnnouncementAudience"];
export type PostInput = Schemas["AnnouncementInput"];

const key = () => ({ "Idempotency-Key": crypto.randomUUID() });
const post = (announcementId: string) => ({ params: { path: { announcementId } } });

// ---- Everyone's feed ----
export const myFeed = (api: ApiClient) => call<Feed>(() => api.GET("/announcements"));
export const markRead = (api: ApiClient, announcementId: string) =>
  call<FeedPost>(() => api.POST("/announcements/{announcementId}/read", post(announcementId)));

// ---- HR ----
export const listPosts = (api: ApiClient, status?: PostStatus) =>
  call<Posts>(() => api.GET("/hr/announcements", { params: { query: status ? { status } : {} } }));
export const createPost = (api: ApiClient, body: PostInput) =>
  call<Post>(() => api.POST("/hr/announcements", { params: { header: key() }, body }));
export const updatePost = (api: ApiClient, announcementId: string, version: string, body: PostInput) =>
  call<Post>(() => api.PUT("/hr/announcements/{announcementId}", { params: { path: { announcementId }, header: { "If-Match": version } }, body }));
export const publishPost = (api: ApiClient, id: string) => call<Post>(() => api.POST("/hr/announcements/{announcementId}/publish", post(id)));
export const pinPost = (api: ApiClient, id: string) => call<Post>(() => api.POST("/hr/announcements/{announcementId}/pin", post(id)));
export const unpinPost = (api: ApiClient, id: string) => call<Post>(() => api.POST("/hr/announcements/{announcementId}/unpin", post(id)));
export const archivePost = (api: ApiClient, id: string) => call<Post>(() => api.POST("/hr/announcements/{announcementId}/archive", post(id)));
export const restorePost = (api: ApiClient, id: string) => call<Post>(() => api.POST("/hr/announcements/{announcementId}/restore", post(id)));
