import {
  listTaskComments,
  type CommentWithAuthor,
} from "@/lib/actions/comments";

type CommentResult = { comments: CommentWithAuthor[]; error?: string };

type CacheEntry = {
  promise: Promise<CommentResult>;
  result?: CommentResult;
};

const cache = new Map<string, CacheEntry>();

export function peekTaskComments(taskId: string): CommentWithAuthor[] | undefined {
  const result = cache.get(taskId)?.result;
  if (!result || result.error) return undefined;
  return result.comments;
}

export function seedTaskComments(taskId: string, comments: CommentWithAuthor[]) {
  const result = { comments };
  cache.set(taskId, { promise: Promise.resolve(result), result });
}

export function prefetchTaskComments(taskId: string): Promise<CommentResult> {
  const existing = cache.get(taskId);
  if (existing) return existing.promise;

  const entry: CacheEntry = {
    promise: listTaskComments(taskId)
      .then((result) => {
        entry.result = result;
        return result;
      })
      .catch((error: unknown) => {
        cache.delete(taskId);
        return {
          comments: [],
          error:
            error instanceof Error ? error.message : "Could not load comments.",
        };
      }),
  };
  cache.set(taskId, entry);
  return entry.promise;
}
