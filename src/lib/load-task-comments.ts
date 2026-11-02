import { profileAvatarPublicUrl } from "@/lib/profile-avatar";
import type { createClient } from "@/lib/supabase/server";
import type { TaskCommentAttachment } from "@/types/database";

type SupabaseClient = Awaited<ReturnType<typeof createClient>>;

export type CommentAuthor = {
  id: string;
  email: string;
  full_name: string | null;
  deleted_at: string | null;
  avatar_url: string | null;
};

export type CommentWithAuthor = {
  id: string;
  task_id: string;
  parent_id: string | null;
  body: string;
  created_by: string;
  created_at: string;
  author: CommentAuthor | null;
  attachments: TaskCommentAttachment[];
};

type ProfileRow = {
  id: string;
  email: string;
  full_name: string | null;
  deleted_at?: string | null;
  avatar_path: string | null;
  updated_at?: string;
};

type CommentRow = {
  id: string;
  task_id: string;
  parent_id: string | null;
  body: string;
  created_by: string;
  created_at: string;
  profiles: ProfileRow | ProfileRow[] | null;
  task_comment_attachments: TaskCommentAttachment[] | null;
};

function mapAuthor(profile: ProfileRow | null | undefined): CommentAuthor | null {
  if (!profile) return null;
  const baseUrl = profile.deleted_at
    ? null
    : profileAvatarPublicUrl(profile.avatar_path);
  const avatarUrl = baseUrl
    ? `${baseUrl}?v=${encodeURIComponent(profile.updated_at ?? "")}`
    : null;
  return {
    id: profile.id,
    email: profile.email,
    full_name: profile.full_name,
    deleted_at: profile.deleted_at ?? null,
    avatar_url: avatarUrl,
  };
}

function attachmentList(
  value: TaskCommentAttachment[] | TaskCommentAttachment | null | undefined,
) {
  if (!value) return [];
  const list = Array.isArray(value) ? value : [value];
  return list.sort((a, b) => a.created_at.localeCompare(b.created_at));
}

function mapComment(row: CommentRow): CommentWithAuthor {
  const profile = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles;
  const attachments = attachmentList(row.task_comment_attachments);
  return {
    id: row.id,
    task_id: row.task_id,
    parent_id: row.parent_id,
    body: row.body,
    created_by: row.created_by,
    created_at: row.created_at,
    author: mapAuthor(profile),
    attachments,
  };
}

export async function loadTaskComments(
  supabase: SupabaseClient,
  taskId: string,
): Promise<{ comments: CommentWithAuthor[]; error?: string }> {
  const { data, error } = await supabase
    .from("task_comments")
    .select(
      "id, task_id, parent_id, body, created_by, created_at, profiles!task_comments_created_by_fkey(id, email, full_name, deleted_at, avatar_path, updated_at), task_comment_attachments(id, comment_id, file_path, file_name, content_type, size_bytes, uploaded_by, created_at)",
    )
    .eq("task_id", taskId)
    .order("created_at", { ascending: true });

  if (error) {
    return { comments: [], error: error.message };
  }

  return {
    comments: ((data ?? []) as unknown as CommentRow[]).map(mapComment),
  };
}
