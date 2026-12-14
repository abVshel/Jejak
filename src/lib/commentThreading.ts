const REPLY_TAG_REGEX = /^\s*\[\[REPLY:([^\]\s]+)\]\]\s*/i;

export interface ThreadableCommentProfile {
  username?: string | null;
}

export interface ThreadableComment {
  id: string;
  spot_id: string;
  user_id: string;
  parent_id?: string | null;
  content: string;
  created_at: string;
  profiles?: ThreadableCommentProfile | ThreadableCommentProfile[] | null;
}

export interface FlattenedReplyNode<T extends ThreadableComment> {
  comment: T;
  cleanContent: string;
  rootParentId: string;
  directParentId: string;
  replyToUsername: string | null;
  isNestedReply: boolean;
}

export interface CommentThreadGroup<T extends ThreadableComment> {
  root: T;
  cleanContent: string;
  replies: FlattenedReplyNode<T>[];
}

export function isMissingParentIdColumnError(
  error: { code?: string; message?: string } | null | undefined
): boolean {
  if (!error) return false;
  const msg = error.message?.toLowerCase() ?? '';
  if (msg.includes('parent_id')) {
    return true;
  }
  return error.code === '42703' || error.code === 'PGRST204';
}

export function extractFallbackReplyParentId(
  content?: string | null
): string | null {
  if (typeof content !== 'string') return null;
  const match = REPLY_TAG_REGEX.exec(content);
  if (!match || !match[1]) return null;
  const rawId = match[1].trim();
  return rawId.length > 0 ? rawId : null;
}

export function getCleanCommentContent(content?: string | null): string {
  if (typeof content !== 'string') return '';
  return content.replace(REPLY_TAG_REGEX, '').trim();
}

export function prependFallbackReplyTag(
  parentId: string,
  cleanContent: string
): string {
  const clean = getCleanCommentContent(cleanContent);
  return `[[REPLY:${parentId}]] ${clean}`;
}

export function resolveCommentParentId(comment: {
  parent_id?: string | null;
  content?: string | null;
}): string | null {
  if (
    typeof comment.parent_id === 'string' &&
    comment.parent_id.trim().length > 0
  ) {
    return comment.parent_id.trim();
  }
  return extractFallbackReplyParentId(comment.content);
}

function getCommentAuthorName(comment: ThreadableComment): string {
  if (!comment.profiles) return 'Penjelajah';
  const profileObj = Array.isArray(comment.profiles)
    ? comment.profiles[0]
    : comment.profiles;
  const name = profileObj?.username?.trim();
  return name && name.length > 0 ? name : 'Penjelajah';
}

/**
 * Collects `rootId` followed by nested descendant IDs grouped by BFS depth level
 * (`levels[0] = [rootId]`, `levels[1] = direct replies`, ...), checking both
 * `parent_id` and fallback `[[REPLY:<id>]]` tags.
 */
export function collectDescendantCommentLevels<
  T extends { id: string; parent_id?: string | null; content?: string | null },
>(comments: readonly T[], rootId: string): string[][] {
  if (!rootId) return [];

  const childrenByParent = new Map<string, string[]>();
  for (const item of comments) {
    const parentId = resolveCommentParentId(item);
    if (!parentId) continue;
    const bucket = childrenByParent.get(parentId);
    if (bucket) {
      bucket.push(item.id);
    } else {
      childrenByParent.set(parentId, [item.id]);
    }
  }

  const visited = new Set<string>([rootId]);
  const levels: string[][] = [[rootId]];
  let currentLevel: string[] = [rootId];

  while (currentLevel.length > 0) {
    const nextLevel: string[] = [];
    for (const parentId of currentLevel) {
      const children = childrenByParent.get(parentId);
      if (!children) continue;
      for (const childId of children) {
        if (!visited.has(childId)) {
          visited.add(childId);
          nextLevel.push(childId);
        }
      }
    }
    if (nextLevel.length > 0) {
      levels.push(nextLevel);
    }
    currentLevel = nextLevel;
  }

  return levels;
}

/**
 * Recursively collects `rootId` and all descendant reply/sub-reply comment IDs.
 */
export function collectDescendantCommentIds<
  T extends { id: string; parent_id?: string | null; content?: string | null },
>(comments: readonly T[], rootId: string): string[] {
  return collectDescendantCommentLevels(comments, rootId).flat();
}

/**
 * Filters out `targetCommentId` along with all descendant replies/sub-replies
 * referencing it via `parent_id` or fallback `[[REPLY:<id>]]`.
 */
export function removeCommentBranch<
  T extends { id: string; parent_id?: string | null; content?: string | null },
>(comments: readonly T[], targetCommentId: string): T[] {
  if (comments.length === 0 || !targetCommentId) {
    return [...comments];
  }
  const removeSet = new Set(
    collectDescendantCommentIds(comments, targetCommentId)
  );
  return comments.filter(
    (comment) =>
      !removeSet.has(comment.id) &&
      resolveCommentParentId(comment) !== targetCommentId
  );
}

/**
 * Groups comments chronologically into 1-level indented threads (`root` + `replies`).
 * Orphan replies whose parent comment is missing are ignored so deleted threads
 * never promote dangling replies into root comments.
 * Replies to replies (depth 2+) are flattened under the same root parent while
 * retaining `replyToUsername` / `isNestedReply` metadata.
 */
export function buildCommentThreads<T extends ThreadableComment>(
  comments: readonly T[]
): CommentThreadGroup<T>[] {
  if (comments.length === 0) return [];

  const chronological = [...comments].sort(
    (a, b) =>
      new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
  );

  const byId = new Map<string, T>();
  for (const item of chronological) {
    byId.set(item.id, item);
  }

  const rootGroupById = new Map<string, CommentThreadGroup<T>>();
  const orderedGroups: CommentThreadGroup<T>[] = [];
  const pendingReplies: T[] = [];

  for (const item of chronological) {
    const directParentId = resolveCommentParentId(item);
    if (!directParentId) {
      const group: CommentThreadGroup<T> = {
        root: item,
        cleanContent: getCleanCommentContent(item.content),
        replies: [],
      };
      rootGroupById.set(item.id, group);
      orderedGroups.push(group);
    } else if (byId.has(directParentId)) {
      pendingReplies.push(item);
    }
  }

  for (const reply of pendingReplies) {
    const directParentId = resolveCommentParentId(reply);
    if (!directParentId) continue;

    // Walk up ancestor chain safely to resolve the top-level root comment ID.
    let cursorId: string = directParentId;
    const visited = new Set<string>([reply.id]);

    while (cursorId && !visited.has(cursorId)) {
      visited.add(cursorId);
      const cursorNode = byId.get(cursorId);
      if (!cursorNode) break;
      const nextParent = resolveCommentParentId(cursorNode);
      if (!nextParent || !byId.has(nextParent)) {
        break;
      }
      cursorId = nextParent;
    }

    const rootGroup = rootGroupById.get(cursorId);
    if (!rootGroup) {
      // Ancestor tidak berujung ke root komentar yang valid (mis. induknya sudah terhapus).
      continue;
    }

    const directParentNode = byId.get(directParentId);
    const isNestedReply = directParentId !== rootGroup.root.id;
    const replyToUsername = directParentNode
      ? getCommentAuthorName(directParentNode)
      : null;

    rootGroup.replies.push({
      comment: reply,
      cleanContent: getCleanCommentContent(reply.content),
      rootParentId: rootGroup.root.id,
      directParentId,
      replyToUsername,
      isNestedReply,
    });
  }

  return orderedGroups;
}

/**
 * Returns only comments belonging to valid (non-orphaned) comment threads.
 */
export function filterValidThreadedComments<T extends ThreadableComment>(
  comments: readonly T[]
): T[] {
  if (comments.length === 0) return [];
  const threads = buildCommentThreads(comments);
  const validIds = new Set<string>();
  for (const group of threads) {
    validIds.add(group.root.id);
    for (const reply of group.replies) {
      validIds.add(reply.comment.id);
    }
  }
  return comments.filter((comment) => validIds.has(comment.id));
}
