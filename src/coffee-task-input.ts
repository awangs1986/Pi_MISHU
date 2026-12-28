/** The plugin hides mechanical configured identities; Host remains the authority. */
export function prepareTaskInput(
  body: Record<string, unknown>,
  configured: readonly {id:string;binding:string}[],
): Record<string, unknown> {
  if(body.operation!=='register')return body;
  for(const field of ['operationId','targetId','purpose','scope','summary','nextStep']){
    if(typeof body[field]!=='string'||!(body[field] as string).trim()){
      throw new Error(`tasks/register 缺少 ${field}。补齐该字段后继续同一事项；已有 operationId 必须保留，无需重新 setup。`);
    }
  }
  const matches=configured.filter(target=>target.id===body.targetId);
  if(matches.length!==1||typeof matches[0].binding!=='string'||!matches[0].binding){
    throw new Error('tasks/register 的 targetId 必须精确对应一个已配置联系人。刷新 directory 核对 ID；不能按标题猜测或加入未授权对象。');
  }
  const binding=matches[0].binding;
  if(body.binding!==undefined&&body.binding!==binding){
    throw new Error('tasks/register 提供的 binding 与当前已配置联系人不一致，未保存。刷新 directory 核对同一对象；不能静默替换旧绑定或扩大授权。');
  }
  // A supplied stale identity is never repaired. Omission is resolved only from
  // the status fetched for this exact call; Host checks again after this return.
  return {...body,binding};
}

/**
 * Execution authority on the wire. A Host that reports `status.manager` issues
 * per-message credentials and receives a version 2 quote; an older Host keeps
 * the version 1 free-text authorizationRef (filled with the same quote).
 */
export function authorizationFields(quote:unknown,hostIssued:boolean):Record<string,unknown>{
  if(typeof quote!=='string'||!quote.trim())return {};
  const value=quote.trim().slice(0,200);
  return hostIssued?{version:2,authorization:{quote:value}}:{authorizationRef:value};
}

/** Only static, actionable Host errors cross into model context; raw failures may
 * contain filesystem paths, credential values or third-party response text. */
export function taskRejectionHint(value:unknown):string|undefined {
  if(typeof value!=='string')return undefined;
  const hints:Record<string,string>={
    'Exact configured target and binding required':'targetId 与 binding 必须对应同一个已配置联系人；刷新 directory 核对，不要更换事项或 operationId。',
    'A stable operationId is required':'缺少稳定 operationId；为本事项指定一次，重试沿用同一个值。',
    'Task requires purpose, scope, summary and nextStep':'补齐 purpose、scope、summary、nextStep 后继续同一事项，保留 operationId。',
    'Task revision conflict; reload before editing':'简报 revision 已变化；tasks/get 读取当前版本后纠正本次请求，保留原事项，不重复注册。',
    'Task unavailable in this secretary':'当前秘书无法访问这个 taskId；tasks/list 核对当前授权范围，不能尝试其他账号或秘书。',
    'Native run cannot be proven; observation was not registered':'未能证明该 runId，观察尚未登记；刷新 directory 核对同一次运行，不能猜测或发送目标 prompt。',
    'MISHU authorization changed':'当前授权已改变；刷新 status，停止使用旧范围。仅在用户确实需要改变配置时再运行 setup。',
    'operationId already belongs to different content':'该 operationId 已对应其他内容；读取已有事项核对，不能用新 ID 重复同一个已受理操作。',
  };
  if(Object.hasOwn(hints,value))return hints[value];
  // Host-issued authorization (grant) failures are static Chinese guidance written by the Host.
  if(/^(?:没有当前用户消息的 Host 授权凭证|授权原话|本轮用户消息的授权次数已用完)/.test(value)&&value.length<=300)return value;
  if(value.startsWith('Execution requires version 2 Host authorization')||value==='Dispatch version 2 requires authorization.quote')return 'authorizationQuote 必须逐字摘录用户本轮消息中表达授权的原话（1–200 字），不要改写，也不要引用历史回复或目标回信。';
  if(value==='Execution authorization requires the current direct user request')return '只有用户本轮亲自发送的消息可以授权执行；汇报运行和历史回复不能授权。';
  const invalid=/^Invalid (purpose|scope|summary|nextStep); maximum (\d{1,4}) characters$/.exec(value);
  if(invalid)return `${invalid[1]} 必须是非空文本且不超过 ${invalid[2]} 个字符；修正后沿用同一 operationId。`;
  return undefined;
}

const boundTaskFields={
  get:['taskId'],
  observe:['operationId','taskId','expectedRevision','runId'],
  update:['operationId','taskId','expectedRevision','purpose','scope','summary','nextStep'],
  stop:['operationId','taskId','expectedRevision'],
  dispatch:['taskId','expectedRevision','messageId','text','authorizationQuote','retryOf'],
} as const;

/** A saved brief owns routing for every operation on that brief. Redundant
 * identities need a fresh scoped task read AND the currently configured contact. */
export async function prepareBoundTaskInput(
  input:Record<string,unknown>,
  configured:readonly {id:string;binding:string}[],
  readTask:(taskId:string)=>Promise<Record<string,unknown>>,
):Promise<Record<string,unknown>|undefined> {
  if(typeof input.operation!=='string'||!Object.hasOwn(boundTaskFields,input.operation))return undefined;
  const operation=input.operation as keyof typeof boundTaskFields,fields=boundTaskFields[operation];
  const allowed:readonly string[]=['action','operation',...fields,'targetId','binding'];
  if(Object.keys(input).some(key=>!allowed.includes(key))){
    throw Error(`tasks/${operation} 仅接受 ${fields.join('、')}；不要加入其他操作字段。保留原 taskId、操作身份和阶段，不要新建任务或改用 send。`);
  }
  const body:Record<string,unknown>={...input,version:1};delete body.action;
  if(input.targetId===undefined&&input.binding===undefined)return body;
  if(typeof input.taskId!=='string'||!input.taskId)throw Error(`tasks/${operation} 需要已保存的 taskId；先读取原任务简报。`);
  const response=await readTask(input.taskId),task=response.task;
  if(!task||typeof task!=='object'||Array.isArray(task))throw Error(`tasks/${operation} 未能读取原任务简报，操作未提交；使用 tasks/get 核对同一 taskId。`);
  const brief=task as Record<string,unknown>;
  const contacts=configured.filter(contact=>contact.id===brief.targetId);
  if(brief.taskId!==input.taskId||typeof brief.targetId!=='string'||typeof brief.binding!=='string'||!brief.binding||contacts.length!==1||contacts[0].binding!==brief.binding){
    throw Error(`tasks/${operation} 原简报与当前授权联系人不一致，操作未提交；读取原任务并核对授权，不能静默更换目标。`);
  }
  if((input.targetId!==undefined&&input.targetId!==brief.targetId)||(input.binding!==undefined&&input.binding!==brief.binding)){
    throw Error(`tasks/${operation} 附带的 targetId 或 binding 与原简报冲突，操作未提交；用 tasks/get 核对原 taskId，不能改派其他对象。`);
  }
  delete body.targetId;delete body.binding;return body;
}
