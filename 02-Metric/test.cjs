'use strict';
const assert = require('node:assert/strict');
require('../runtime.js');
const app = require('./app.js');
const samples = app.inputs.map(x=>x.sample);
const sample = app.run(samples);
const old = app.run(samples.slice(0,2));
assert.deepEqual(old, app.run([...samples.slice(0,2),'   ']));
assert.deepEqual(old.stats.map(x=>x[1]),[41100,41100,0,14600]);
assert.equal(old.headers.length,10);
assert.equal(sample.rows.length,old.rows.length);
assert.equal(sample.stats.at(-1)[1],3);
assert.equal(sample.rows.find(row=>row[0]==='南區').at(-1),'偏離固定值');
assert.equal(sample.rows.find(row=>row[0]==='退貨').at(-1),'不足五期');
assert.equal(sample.rows.find(row=>row[0]==='官網').at(-1),'無歷史');
assert.equal(sample.rows.find(row=>row[0]==='快閃店').at(-1),'本期缺席');
assert.ok(sample.rows.every(row=>row.length===sample.headers.length));
const one = (value,history,opts) => {
  const text = 'group,value\nx,'+value;
  const data = Array.isArray(history) ?
    'group,period,value\n'+history.map((v,i)=>'x,'+i+','+v).join('\n') : history;
  const r = app.run([text,text,data],opts);
  return {flag:r.flags[0], ...Object.fromEntries(r.headers.map((k,i)=>[k,r.rows[0][i]]))};
};
const a = one(100,[1,2,3,4,5]);
assert.equal(a.歷史中位數,3);
assert.equal(a.MAD,1);
assert.equal(a.偏離分數,65.426);
assert.equal(a.歷史判定,'異常偏高');
assert.equal(a.flag,true);
assert.equal(one(100,[1,2,3,4,5],{zLimit:66}).flag,false);
assert.equal(one(-100,[-5,-4,-3,-2,-1]).歷史判定,'異常偏低');
assert.equal(one(100,[1,2,3,4]).flag,false);
assert.equal(one(0,[0,0,0,0,0]).歷史判定,'維持固定值');
assert.equal(one(0.01,[0,0,0,0,0]).flag,true);
assert.equal(one(1,[0,0,0,0,2]).flag,false);
assert.equal(one(3,[0,0,0,0,2]).歷史判定,'超出歷史範圍');
assert.equal(one(0,[0,0,0,0.01,0.01,0.01]).歷史中位數,0.005);
const repeated = one(11,'期間,群組,數值\n1,x,3\n1,x,7\n2,x,10\n3,x,10\n4,x,10\n5,x,10');
assert.equal(repeated.歷史期數,5);
assert.equal(repeated.歷史判定,'偏離固定值');
assert.throws(()=>one(1,'group,period,value\nx,,1'),/期間/);
assert.throws(()=>one(1,'group,period,value\nx,1,NA'),/數值/);
assert.throws(()=>one(1,'group,value\nx,1'),/期間/);
assert.throws(()=>one(1,[1,2,3,4,5],{zLimit:0}),/門檻/);
console.log('Metric two-period compatibility and historical baseline checks passed.');
const view=sample.views[0];
assert.equal(view.title,'細分貢獻');
assert.equal(view.flags.length,view.rows.length);
assert.ok(view.rows.every(row=>row.length===view.headers.length));
assert.match(sample.summary,/1\. 「南區」 持平.*組內抵消 4000.*線上.*\+4000.*門市.*-4000.*中位數 9000/);
assert.match(sample.summary,/不同群組的增加與減少各抵消 7300/);
assert.deepEqual(view.rows.filter(r=>r[0]==='南區').map(r=>r.slice(5,9)),[[-4000,'50%',0,4000],[4000,'50%',0,4000]]);
assert.deepEqual(view.rows.find(r=>r[0]==='中區').slice(9,11),[1,2]);
assert.equal(app.run(['segment,value\nx,1','segment,value\nx,2']).views.length,0);
assert.throws(()=>app.run(['group,value\nx,1','group,segment,value\nx,a,1']),/細分/);
assert.throws(()=>app.run(['group,segment,value\nx,,1','group,segment,value\nx,a,1']),/細分/);
const split=app.run(['群組,細分,數值\nA,門市,0.30\nA,退貨,-0.20','group,channel,value\nA,線上,0.20\nA,退貨,-0.10'],{minDelta:100});
assert.equal(split.rows[0][4],0);
assert.equal(split.flags[0],true);
assert.ok(split.views[0].rows.every(r=>r[8]===0.3));
assert.deepEqual(split.views[0].rows.map(r=>r[2]),['消失','新增','增加']);
const quoted=app.run(['group,segment,value\n"East, West","X, Y",12','group,segment,value\n"East, West","X, Y",13']);
assert.equal(quoted.views[0].rows[0][1],'X, Y');
let seed=55;
const rand=()=>((seed=seed*16807%2147483647)%1000)-500;
for(let i=0;i<100;i++){
  const lines = ()=>Array.from({length:30},(_,k)=>[(k%3), (k%5), rand()]);
  const p = lines(), c=lines();
  const result=app.run([p,c].map(rows=>'group,segment,value\n'+rows.map(([g,s,n])=>[g,s,n/100].join(',')).join('\n')));
  for(const group of result.rows){
    const children=result.views[0].rows.filter(row=>row[0]===group[0]);
    assert.equal(children.length,5);
    const cents=children.map(row=>Math.round(row[5]*100));
    const sum=ns=>ns.reduce((a,b)=>a+b,0);
    assert.equal(sum(cents),Math.round(group[4]*100));
    assert.equal(Math.round(children[0][8]*100),Math.min(sum(cents.filter(n=>n>0)),-sum(cents.filter(n=>n<0)) || 0));
  }
}
console.log('Metric segment checks and 100 deterministic decomposition scenarios passed.');

assert.throws(()=>require('./app').run(['segment,channel,value\nG,A,1','segment,channel,value\nG,A,2']),/群組/)
const {model}=require('./dashboard.js');
const north=model(sample,'北區');
assert.deepEqual(north.points.map(p=>p.value),[17100,18200,17500,18400,18000,17600,13000]);
assert.equal(north.group.baseline,17800);
assert.equal(north.group.vsBaseline,-4800);
assert.equal(model(sample,'南區').group.offset,4000);
assert.equal(model(sample,'官網').group.previous,null);
assert.equal(model(sample,'快閃店').group.current,null);
assert.equal(model(old,'其他').points[0].value,0);
assert.equal(north.tables.length,4);
assert.deepEqual(north.tables[1].rows,sample.rows);
assert.deepEqual(north.tables[2].rows,sample.views[0].rows);
const sparse=app.run(['group,value\nx,1\ny,2','group,value\nx,0\ny,3',
  'group,period,value\nx,P10,4\nx,P1,0\nx,P10,-5\ny,P2,3']);
const sparseModel=model(sparse,'x');
assert.deepEqual(sparse.trends.periods,['P1','P2','P10']);
assert.deepEqual(sparseModel.group.obs.map(x=>x.value),[0,-1]);
assert.deepEqual(sparseModel.points.map(x=>x.gap),[false,true,true]);
assert.deepEqual(sparseModel.tables[0].rows,[['P1',0,1],['P10',-1,2]]);
assert.equal(sparseModel.group.baseline,null);
assert.equal(sparseModel.group.current,0);
const large=app.run(['group,value\nA,2','group,value\nA,3',
  'group,period,value\n'+Array.from({length:1001},(_,i)=>'A,P'+i+','+i).join('\n')]);
const long=model(large,'A');
assert.equal(long.tables[0].total,1001);
assert.equal(long.tables[0].rows.length,1000);
assert.equal(long.tables[0].rows[0][1],1);
assert.equal(long.points.length,25);
assert.equal(long.group.baseline,500);
assert.equal(long.group.vsBaseline,-497);
assert.throws(()=>model(large,'missing'),/找不到/);
console.log('Metric v0.5: sparse historical data, true zero vs absent, group evidence, segments, sorted trends and printable report data passed.');

const evidence=sample.views.at(-1);
assert.equal(evidence.title,'歷史異常覆核');
assert.deepEqual(evidence.flags,[true,true,true,false,false,false,false]);
assert.equal(north.tables.at(-1).title,evidence.title);
assert.ok(evidence.rows.every(row=>row.length===evidence.headers.length));
assert.equal(evidence.rows.find(row=>row[0]==='南區')[5],'先核對細分歸類與反向變動');
assert.equal(evidence.rows.find(row=>row[0]==='退貨')[5],'補齊至少 1 個不同期別');
assert.equal(evidence.rows.find(row=>row[0]==='快閃店')[2],'—');
assert.equal(evidence.rows.find(row=>row[0]==='官網')[9],'—');
assert.deepEqual(evidence.rows.find(row=>row[0]==='南區').slice(9,11),[9000,9000]);
assert.equal(old.views.length,1);
assert.equal(sparse.views.length,1);
assert.equal(sparse.views[0].title,evidence.title);
function review(value,history,zLimit=3.5) {
  const text='group,value\nG,'+value;
  const rows=history.map((n,i)=>'G,P'+i+','+n);
  const result=app.run([text,text,'group,period,value\n'+rows.join('\n')],{zLimit});
  return result.views[0].rows[0];
}
assert.deepEqual(review(5,[1,2,3,4,5],1).slice(9,11),[1.5174,4.4826]);
assert.equal(review(5,[1,2,3,4,5],1).at(-1),'是');
assert.equal(review(5,[1,2,3,4,5],2).at(-1),'否');
assert.equal(review(0,[0,0,0,0,0]).at(-1),'否');
assert.equal(review(0.01,[0,0,0,0,0]).at(-1),'是');
assert.equal(review(-1,[-1,0,0,0,1]).at(-1),'否');
assert.equal(review(-2,[-1,0,0,0,1]).at(-1),'是');
assert.equal(review(-2,[-1,0,0,0]).at(-1),'否');
console.log('Metric v0.6: historical review evidence, separate triggers, sparse/zero handling and print coverage passed.');
const monthHistory='group,period,value\nA,2022-01,40\nA,2022-01,60\nA,2023-01,120\nA,2024-01,80\nA,2025-12,5000\nB,2024-01,3';
const beforeMonth='group,segment,value\nA,store,65\nA,web,65\nB,web,3';
const currentMonth='group,segment,value\nA,store,25\nA,web,105\nB,web,2';
const seasonalResult=app.run([beforeMonth,currentMonth,monthHistory],{seasonal:true});
const monthView=seasonalResult.views.at(-1);
assert.equal(monthView.title,'同月比較');
assert.ok(monthView.rows.every(r=>r.length===monthView.headers.length));
assert.deepEqual(monthView.rows[0].slice(0,8),['A','同月偏高','2026-01',130,3,100,30,'30%']);
assert.match(monthView.rows[0][8],/store.*-40.*50%.*web.*\+40.*50%/);
assert.deepEqual(monthView.flags,[true,false]);
assert.equal(monthView.rows[1][1],'不足三年');
assert.match(seasonalResult.summary,/管理摘要.*2026-01.*推算/);
assert.equal(model(seasonalResult,'A').tables.at(-1).title,'同月比較');
assert.equal(seasonalResult.views[0].rows.find(r=>r[0]==='A').at(-1),'組內互抵');
const month=(text,h=monthHistory,opts={})=>app.run(['group,value\nA,120','group,value,period\n'+text,h],{seasonal:1,...opts});
assert.equal(month('A,80,2026-01').views.at(-1).rows[0][1],'同月偏低');
assert.equal(month('A,120,2026-01').flags[0],true);
assert.equal(month('A,120,2026-02').flags[0],false);
assert.equal(month('A,120,2026-01',monthHistory,{minPct:21}).views.at(-1).flags[0],false);
const zeroHistory='group,period,value\nA,2023-01,0\nA,2024-01,0\nA,2025-01,0';
assert.deepEqual(month('A,120,2026-01',zeroHistory).views.at(-1).rows[0].slice(5,8),[0,120,'—']);
assert.throws(()=>month('A,120,2026-13'),/YYYY-MM/);
assert.throws(()=>month('A,120,2026-01\nB,100,2026-02'),/相同/);
assert.throws(()=>month('A,120,2025-12'),/未來/);
assert.throws(()=>month('A,120,2026-01',zeroHistory.replace('2024-01','2024-00')),/YYYY-MM/);
assert.throws(()=>month('A,120,2026-01',''),/需要歷史/);
console.log('Metric v0.7: same-month comparisons, sparse and zero baselines, rollover, segment driver attribution, invalid inputs and print coverage passed.');
for(const key of ['date','日期','month','月份','期間','期別','period']){
 const r=app.run(['group,value\nA,1','group,value,'+key+'\nA,2,2026-07','group,date,value\nA,2026-01,2'],{seasonal:true})
 assert.equal(r.views.at(-1).rows[0][2],'2026-07')
}
console.log('All seven target month headers matched explicit July over inferred February')
