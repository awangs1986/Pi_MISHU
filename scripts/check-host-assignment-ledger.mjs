// Run on the C checkout AFTER applying the companion patch. Test actual DDL, not a SQL copy.
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const source=readFileSync(join(process.argv[2],'src/host/mishu-assignment.ts'),'utf8');
const sql=source.match(/db\.exec`/)?null:source.match(/db\.exec\(`(CREATE TABLE IF NOT EXISTS assignments [\s\S]*?)`\);/);
assert.ok(sql,'missing production table initializer');
const db=new DatabaseSync(':memory:');db.exec(sql[1]);
db.prepare("INSERT INTO assignments(id,sourceId,sourceBinding,requestId,original,targetId,targetBinding,revision,liveRevision,membershipEpoch,work,state,createdAt,engine) VALUES ('a','S','b','r','bounded','t','B',1,1,3,'w','reserved','2026-01-01T00:00:00Z','pi')").run();
const list=()=>db.prepare("SELECT state,verifiedRun FROM assignment_steps WHERE assignmentId='a' ORDER BY seq").all();
db.exec("BEGIN; UPDATE assignments SET state='held'; ROLLBACK");assert.equal(list().length,1);
db.exec("UPDATE assignments SET state='queued';UPDATE assignments SET state='queued'");
assert.deepEqual(list().map(e=>e.state),['reserved','queued']);
db.exec(sql[1]);assert.equal(list().at(-1).state,'held'); // a real restart records its move
db.exec("UPDATE assignments SET state='running',nativeRunId='run';UPDATE assignments SET state='settled'");
assert.equal(list().at(-1).verifiedRun,1);
for(let i=0;i<140;i++) db.prepare('UPDATE assignments SET state=?').run(i%2?'held':'queued');
assert.equal(list().length,128);
console.log('Host ledger: atomic rollback, no-op/replay, restart, run receipt and retention OK');
