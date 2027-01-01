import type {TargetIdentity} from "./core.ts";

// A colon can belong to a title, to the separator, or to the work itself.
// Count every matching boundary before deciding whether its work is valid.
export function dispatchTarget(targets: readonly TargetIdentity[], text: string) {
  const request = text.match(/^(?:请)?(派工给|派发给|交给|让|授权)\s*(.+)$/u);
  if (!request) return;
  const [,verb,body] = request;
  // A narrow natural-language review form still needs a unique complete
  // recipient and an explicit commit. Preserve the entire work verbatim.
  if (verb === "让" && !body.includes("执行：") && !body.includes("执行:")) {
    const forms = body.startsWith("已选的") ? [body, body.slice("已选的".length)] : [body];
    const candidates: {id:string; work:string}[] = [];
    for (const natural of forms) for (const {id,title} of targets) {
      for (const name of id === title ? [id] : [id,title]) {
        if (!name || !natural.startsWith(name)) continue;
        const work = natural.slice(name.length).trimStart();
        if (/^审(?:查|核|阅)?(?:提交|指定提交)\s*[0-9a-f]{7,40}(?=$|[\s，,。；;！!])/iu.test(work))
          candidates.push({id, work});
      }
    }
    if (candidates.length === 1) return candidates[0];
    if (candidates.length > 1) return;
  }
  const delimiter = verb === "让" || verb === "授权" ? /^执行\s*[：:]/u : /^[：:]/u;
  let match: {id:string; work:string} | undefined;
  for (const {id,title} of targets) {
    for (const name of id === title ? [id] : [id,title]) {
      if (!name || !body.startsWith(name)) continue;
      const tail = body.slice(name.length).trimStart();
      const separator = tail.match(delimiter);
      if (!separator) continue;
      if (match) return;
      match = {id, work:tail.slice(separator[0].length).trimStart()};
    }
  }
  return match;
}

const informationOnly = /^(?:只|仅|纯)(?:需(?:要)?|要|是|作)?(?:信息通知|通知|汇报|查看|查询|询问|监督|关注|供参考|(?:查|问|看)(?:进展|进度|状态|情况))/u;
const refusal = /(?:暂?不(?:要|用|必|得|许|授权)?|别|勿|禁止|无需|暂缓|暂停|拒绝)(?:执行|派工|做|开工|动手)/gu;
const wholeTask = /^(?:(?:这|此|该|本|任何|所有)?(?:个|项|件|条)?(?:任务|工作|操作|动作|事|指令))?(?:了|吧)?$/u;
const openingMarks = /^[「『【“‘"'\[]+/u;
const closingMarks = /[」』】”’"'\]]+$/u;

// A dispatch verb cannot override a refusal elsewhere in the work. Classify
// clauses on a separate copy so every permitted constraint survives verbatim.
export function withholdsExecution(work: string): boolean {
  const clauses = work.replace(/\s+/gu,"").split(/[，,。.!！；;：:、（）()]+/u).filter(Boolean);
  return clauses.some((part,index) => {
    // Quotation marks can surround the entire clause or just its directive.
    const clause = part.replace(openingMarks,"").replace(closingMarks,"")
      .replace(/^(?:请)?(?:先|现在|目前|暂时|本次|这次)?/u,"").replace(openingMarks,"");
    if (informationOnly.test(clause)) return true;
    for (const match of clause.matchAll(refusal)) {
      // A prohibition by itself grants no work. After a concrete task,
      // “不要执行部署脚本” limits that task, while “不要执行” cancels it.
      if (index === 0 && match.index === 0) return true;
      if (wholeTask.test(clause.slice(match.index + match[0].length))) return true;
    }
    return false;
  });
}

// Separate the user's instruction to MISHU from the original work. Only
// recognize it at a sentence boundary on an already explicit assignment.
export function assignmentScope(text: string) {
  const finish = text.match(/(?:^|[，,。；;])\s*(?:做到完成|直至完成|直到完成|完成(?:以|之)?后|做完)\s*(?:再)?(?:通知我|告诉我|向我汇报|给我汇报)[。！!]?$/u);
  if (!finish) return {work:text};
  const work = text.slice(0,finish.index).trim();
  if (!work || /(?:只做一轮|仅限一轮|不要继续|不得继续|不要持续|禁止持续)/u.test(work)) return;
  return {work,goal:true as const};
}

export function singleTurnNotice(title: string) {
  return "【" + title.replace(/\s+/gu," ").slice(0,160) +
    "】这个对话只能执行一轮。我会按原要求派一轮并继续监督，遇到阻塞先汇报，等您决定。";
}
