// The caller must authorize an assignment separately. A question has no
// caller-provided body and can never forward target or model instructions.
export function handoffPrompt(input: {kind:"inquiry"} | {kind:"assignment"; work:string}): string {
  if (input.kind === "inquiry")
    return "「仅信息通知」请只根据本对话已有事实说明当前进展、未决事项和下一步。不要执行工作、解决问题或代答审批。";
  // Allow a 4000-character objective plus the original intervention limits.
  // Never clip a constraint to fit a handoff.
  if (input.kind !== "assignment" || typeof input.work !== "string" || !input.work.trim() || input.work.length > 4600)
    throw new RangeError("Expected one bounded assignment");
  return "「授权执行」仅限以下工作。原生审批由用户决定，遇到阻塞请停下说明。\n" + input.work;
}

// Accept only the redacted display fields of an already correlated answer.
// Never pass the underlying receipt, native binding or delivery credentials.
export function inquirySupplement(reply: {
  id:string; title:string; question:string; askedAt:string; text:string; truncated?:boolean;
}): string {
  return "【" + reply.title.slice(0,200) + " · " + reply.id + "】补报「" + reply.question.slice(0,1200)
    + "」（" + reply.askedAt + "）\nAgent 自报：" + reply.text.slice(0,1600)
    + (reply.truncated || reply.text.length > 1600 ? "（回信已截断）" : "");
}
