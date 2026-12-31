'use strict'
require('./runtime.js')
const assert=require('node:assert/strict')
const tr=require('./04-Trace/app.js')
const scrub=require('./03-Scrub/app.js')
const traceId='deaf'.repeat(8),spanId='cafe'.repeat(4)
function span(kind,status,method='POST'){
  return {kind,traceId,...(kind===3?{spanId}:{parentSpanId:spanId}),startTimeUnixNano:'9',endTimeUnixNano:'1000009',
    attributes:[{key:'http.method',value:{stringValue:method}},{key:'http.url',value:{stringValue:'https://sensitive-host/secret-path?session=hidden-ticket'}},{key:'http.status_code',value:{intValue:status}}]}
}
const pack=spans=>JSON.stringify({resourceSpans:spans.map(x=>({scopeSpans:[{spans:[x]}]}))})
const base=pack([span(3,200),span(2,200)])
function check(spans) {
 const raw=pack(spans)
 const r=tr.run([base,raw],{kind:'paired'})
 const minimized=tr.sanitizeInput(raw,'paired')
 const back=tr.run([base,minimized],{kind:'paired'})
 assert.deepEqual(r.pairAudit,back.pairAudit)
 assert.doesNotMatch(JSON.stringify([r.pairAudit,r.views[1],r.summary]),/secret-path|deafdeaf|cafecafe|sensitive-host|hidden-ticket/)
 assert.doesNotMatch(minimized,/deafdeaf|cafecafe|sensitive-host|hidden-ticket/)
 return r.pairAudit.actual
}
for(const c of [0,100,200,201,301,400,401,500,599])for(const s of [0,100,200,201,301,400,401,500,599]){
 const status=check([span(2,s),span(3,c)])
 const err=n=>!(n>=100&&n<400)
 assert.deepEqual(status,{matched:1,unpaired:0,clientOnly:0,serverOnly:0,statusMismatches:Number(c!==s),errorDifferences:Number(err(c)!==err(s)),clientErrors:Number(err(c)),serverErrors:Number(err(s))})
}
for(const spans of [[span(2,200),span(3,200),span(3,500)],[span(3,200),span(2,200),span(2,200)],
 [span(3,200),span(2,200,'GET')],[span(3,200),{...span(2,200),traceId:'e'.repeat(32)}],
 [{...span(3,200),spanId:'0'.repeat(16)},{...span(2,200),parentSpanId:'0'.repeat(16)}]]){
  const result=check(spans)
  assert.equal(result.unpaired,spans.length)
  assert.equal(result.matched,0)
}
const raw=[
 '{"customer":{"token":"ticket-secret","nested":["test@example.org",true]},"marker":"[MASK-2]"}',
 '',
 '{"password":{"info":"hidden-secret"},"stable":90071992547409999}',
 '{"custom_field":"private-label","arr":[{"authorization":"private-header"}]}',
 '{"url":"sensitive\\u0040example.org"}',''
].join('\r\n')
const output=scrub.jsonLines(raw,'','customField')
assert.doesNotMatch(JSON.stringify(output),/ticket-secret|example.org|hidden-secret|private-label|private-header|sensitive/)
assert.match(output.masked,/90071992547409999/)
assert.equal(output.masked.split('\n').length,6)
assert.deepEqual(output.rows.map(r=>r[2]),[1,1,3,4,4,5])
assert.equal(new Set(output.rows.map(r=>r[0])).size,6)
assert.ok(output.rows.every(r=>r[0]!=='[MASK-2]'))
assert.equal(scrub.jsonLines(output.masked,'','customField',true).rows.length,0)
for(const bad of ['{"token":"bad-secret"', 'null','true','[]','{"x":1,"\\u0078":"bad-secret"}','{"a":{"password":1,"password":2}}']){
 assert.throws(()=>scrub.jsonLines(raw+bad),e=>/第 6 行|重複/.test(e.message)&&!/bad-secret|ticket-secret/.test(e.message))
}
for(const line of output.masked.split('\n').filter(Boolean))assert.doesNotThrow(()=>JSON.parse(line))
console.log('Pairing: 81 status combinations and 5 ambiguous/unlinked conditions passed. JSONL: privacy, duplicate keys, malformed records, re-scan, blanks and exact integer preservation passed.')
