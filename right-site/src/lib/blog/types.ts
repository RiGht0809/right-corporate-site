export const BLOG_CATEGORIES = [
  "売却", "購入", "相続", "住み替え", "名古屋・地域情報", "不動産の基礎知識",
] as const;

export type BlogCategory = (typeof BLOG_CATEGORIES)[number];
export type BlogSource = { title: string; url: string; checkedAt: string };

export type BlogPost = {
  id: string;
  slug: string;
  title: string;
  excerpt: string;
  category: string;
  content: string;
  createdAt: string;
  updatedAt: string;
  publishedAt: string;
  sources: BlogSource[];
};

export type BlogDraft = Omit<BlogPost, "publishedAt"> & {
  publishedAt: string | null;
  status: "pending_review" | "rejected" | "published";
  revision: number;
  contentHash: string;
  origin: "manual" | "automation";
  workflowDate: string | null;
  reviewFeedback: string;
  revisionRequestedAt: string | null;
  notifiedRevision: number | null;
  notifiedContentHash: string | null;
  notifiedAt: string | null;
};

export type BlogDraftInput = {
  id?: string;
  slug: string;
  title: string;
  excerpt: string;
  category: BlogCategory;
  content: string;
  sources: BlogSource[];
  expectedRevision?: number;
};

export type BlogReviewResult = {
  outcome: "approved" | "rejected" | "revision_requested" | "duplicate";
  status: BlogDraft["status"];
  draftId: string;
  revision: number;
};

export type BlogReviewTarget = { draftId: string; revision: number; hash: string };

export type BlogNotificationClaim = {
  claimId: string;
  claimToken: string;
  draft: BlogDraft;
};
