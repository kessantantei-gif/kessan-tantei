import { supabaseAdmin } from "@/lib/supabase";
import { summarizeComments } from "@/lib/news-engine";
import type { BoardComment } from "@/components/company-board";

type Reaction = {
  comment_id: string;
  reaction_type: "like" | "report";
  clerk_user_id?: string | null;
};

export async function loadBoard(ticker: string, userId: string | null) {
  const { data: commentsData, error: commentsError } = await supabaseAdmin
    .from("company_comments")
    .select("id, ticker, nickname, body, created_at, clerk_user_id, reply_to_id, deleted_at")
    .eq("ticker", ticker)
    .order("created_at", { ascending: false })
    .limit(50);

  if (commentsError) throw new Error("コメント取得失敗");
  const rawComments = commentsData ?? [];
  const commentIds = rawComments.map((comment) => comment.id);

  const { data: reactionsData, error: reactionsError } =
    commentIds.length > 0
      ? await supabaseAdmin
          .from("company_comment_reactions")
          .select("comment_id, reaction_type, clerk_user_id")
          .in("comment_id", commentIds)
      : { data: [] as Reaction[], error: null };

  if (reactionsError) throw new Error("リアクション取得失敗");
  const reactionCounts = new Map<string, { like: number; report: number }>();
  const myReactions = new Set<string>();

  for (const reaction of (reactionsData ?? []) as Reaction[]) {
    const current = reactionCounts.get(reaction.comment_id) ?? {
      like: 0,
      report: 0,
    };

    if (reaction.reaction_type === "like") current.like += 1;
    if (reaction.reaction_type === "report") current.report += 1;

    if (userId && reaction.clerk_user_id === userId) {
      myReactions.add(`${reaction.comment_id}:${reaction.reaction_type}`);
    }

    reactionCounts.set(reaction.comment_id, current);
  }

  const comments = rawComments.map((comment) => {
    const counts = reactionCounts.get(comment.id) ?? { like: 0, report: 0 };

    const own = Boolean(userId) && comment.clerk_user_id === userId;
    const hidden = Boolean(comment.deleted_at) || (!own && counts.report >= 3);
    return {
      ...comment,
      body: hidden ? "" : comment.body,
      clerk_user_id: own ? userId : undefined,
      likeCount: counts.like,
      reportCount: counts.report,
      likedByMe: myReactions.has(`${comment.id}:like`),
      reportedByMe: myReactions.has(`${comment.id}:report`),
    };
  }) as BoardComment[];

  const boardSummary = summarizeComments(
    comments.filter((comment) => !comment.deleted_at)
  );

  return { comments, boardSummary };
}
