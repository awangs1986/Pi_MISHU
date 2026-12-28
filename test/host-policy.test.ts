import assert from 'node:assert/strict';
import test from 'node:test';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

test('Host policy loads in plain Node without Pi or Harness initialization', () => {
  const result=execFileSync(process.execPath,['--input-type=module','-e',`
    import {registerHooks} from 'node:module';
    registerHooks({resolve(specifier,context,next){
      if(specifier.startsWith('@earendil-works/')||specifier==='pi-coffee-harness')throw Error('Native Pi initialization in Host policy');
      return next(specifier,context);
    }});
    const p=await import('pi-coffee-mishu/host-policy');
    const role=p.secretaryInstructions({enabled:true,allowInstructions:true,targets:[]});
    if(!role.includes('Codex')||!role.includes('自动提醒不可用'))throw Error('Source capability guidance changed');
    const tool=p.mishuToolDefinition(role);
    if(tool.name!=='mishu'||!tool.inputSchema.properties.action.enum.includes('queue')||tool.inputSchema.properties.action.enum.includes('setup'))throw Error('Tool scope changed');
    if(p.classifyQuick('请看看进度').intent!=='overview')throw Error('Quick classification lost');
    const reply=p.quickReply('进度',{rows:[],panel:[],now:0},{enabled:true,maxLength:12});
    if(reply.kind!=='reply'||reply.list.length!==0)throw Error('Empty overview changed');
    if(p.DEFAULT_WATCH_CONFIG.rules.find(r=>r.id==='done').notify.batchSec!==60)throw Error('Default batching changed');
    const report=p.formatReportFacts({purpose:'验证任务',scope:'test',state:'reply-available',fact:'result',truncated:true,latestReplyTruncated:null,nextStep:''});
    if(!report.includes('已有回信，待用户验收')||!report.includes('所有工具均禁止')||!report.includes('"truncated":true'))throw Error('Report contract changed');
    console.log('host-policy-ok');
  `],{cwd:fileURLToPath(new URL('../',import.meta.url)),encoding:'utf8'});
  assert.match(result,/host-policy-ok/);
});

test('independent pure Host policy formats bounded contact guidance and collaboration presentation',async()=>{
 const p=await import('pi-coffee-mishu/host-policy');
 assert.equal(p.formatFollowupContact({purpose:'验证登录',text:'请补充测试结果'}),'已获用户明确授权的有限信息联系（只在既有事项内，不授权执行）。事项：验证登录\n用户问题：请补充测试结果\n请只回复这项问题；没有补充事实时说明没有新增，不执行新任务。');
 assert.deepEqual(p.collaborationPresentation({purpose:'验证登录',state:'reported',pendingQuestions:0}),{stateLabel:'已回报',destinationLabel:'原秘书 · 验证登录',remainingResponsibility:'等待用户阅读或验收；已汇报不等于验收'});
 assert.equal(p.collaborationPresentation({purpose:'A',state:'waiting-user',pendingQuestions:1}).remainingResponsibility,'等待这个事项的明确回答');
});

test('memory language recognizes explicit save-to-memory wording without weakening current-user authority',async()=>{
 const {memoryUserIntent}=await import('../src/host-policy.mjs');
 assert.equal(memoryUserIntent('请把原文“每次回复先写 FIRST_PREF_ONE”作为一条偏好保存到 MISHU 私有记忆。','save'),true);
 assert.equal(memoryUserIntent('Save this preference to memory.','save'),true);
 assert.equal(memoryUserIntent('这次请简短回答。','save'),false);
 assert.equal(memoryUserIntent('请保存到私有记忆。','delete'),false);
 assert.equal(memoryUserIntent('忘记刚才的偏好。','delete'),true);
});
