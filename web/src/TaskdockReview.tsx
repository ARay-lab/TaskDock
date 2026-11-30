import { useTaskboardI18n } from "./i18n";
import { useRef, useState } from "react";
import { createComment, getTask, releaseTask, setTaskdockStatus } from "./api";
import type { Task } from "./types";

export function TaskdockReview({ task, onChanged, showActions = false }: {
  task: Task; onChanged: (task: Task) => void; showActions?: boolean;
}) {
  const { text } = useTaskboardI18n();
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const saving = useRef(false);
  const canReview = showActions && task.status === "in_review";

  async function submit(action: "comment" | "accept" | "return") {
    if (saving.current || (action !== "accept" && !comment.trim())) return;
    saving.current = true;
    setBusy(true); setError(""); setMessage("");
    let commentSaved = false;
    try {
      if (comment.trim()) {
        await createComment(task.id, comment.trim());
        commentSaved = true;
        setComment("");
        onChanged(await getTask(task.id));
      }
      if (action === "comment") {
        setMessage(text("评论已保存，可在历史中查看", "Comment saved to activity history"));
        return;
      }
      let current = task;
      if (action === "return" && current.claimedBy) current = await releaseTask(current);
      onChanged(await setTaskdockStatus(current, action === "accept" ? "done" : "todo"));
      setMessage(action === "accept" ? text("已确认完成", "Accepted as complete") : text("已退回待办，Agent 可重新认领；原成果和修改意见已保留", "Returned to To do and available to claim. Previous results and feedback are retained."));
    } catch (cause) {
      setError(`${commentSaved ? text("评论已保存，但后续操作未完成：", "Comment saved, but the next action failed: ") : ""}${cause instanceof Error ? cause.message : text("保存失败", "Could not save")}`);
    } finally {
      saving.current = false; setBusy(false);
    }
  }

  return <form className="taskdock-review" aria-busy={busy} onSubmit={(event) => { event.preventDefault(); void submit("comment"); }}>
    <h3>{canReview ? text("验收与反馈", "Review and feedback") : text("发表评论", "Post comment")}</h3>
    {canReview && <p>{text("成果符合要求时确认完成；需要修改时，请填写具体意见后退回。", "Accept the results if they meet the requirements, or describe the changes needed and send them back.")}</p>}
    <label>{canReview ? text("评论或修改意见", "Comment or requested changes") : text("评论", "Comment")}<textarea value={comment} onChange={(event) => setComment(event.target.value)} rows={3} maxLength={100000} disabled={busy} placeholder={canReview ? text("说明需要修改的内容和预期结果…", "Describe what needs to change and the expected result…") : text("记录反馈或补充说明…", "Add feedback or context…")} /></label>
    <div className="taskdock-review-actions">
      <button type="submit" disabled={busy || !comment.trim()}>{text("发表评论", "Post comment")}</button>
      {canReview && <>
        <button type="button" disabled={busy || !comment.trim()} onClick={() => void submit("return")}>{text("退回修改", "Request changes")}</button>
        <button className="taskdock-review-accept" type="button" disabled={busy} onClick={() => void submit("accept")}>{text("确认完成", "Accept as complete")}</button>
      </>}
    </div>
    {busy && <p role="status">{text("保存中…", "Saving…")}</p>}
    {message && <p role="status">{message}</p>}
    {error && <p className="agentboard-error" role="alert">{error}</p>}
  </form>;
}
