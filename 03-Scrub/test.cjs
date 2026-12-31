const assert=require('node:assert/strict')
const app=require('./app.js')
const run=(raw,extra='')=>app.run([raw,extra])
const fixtures=[
 ['token="""test\\nextra\\ndummy"""','dummy'],
 [JSON.stringify({message:JSON.stringify({password:'nestedlogvalue'})}),'nestedlogvalue'],
 ['owner=demo+qa@example.org. next', 'demo+qa@example.org'],
 ['Authorization: Bearer sample-only', 'sample-only'],
 ['Basic exampledummy==', 'exampledummy'],
 ['電話 +886 912-345-678','912-345-678'],
 ['0912 345 678','0912'],
 ['key ghp_demo_token_1234','demo_token_1234'],
 ['{"password":"sample value","safe":32}', 'sample value'],
 ['{"api_key":"a\\"quoted\\"secret"}','quoted'],
 ['access_token = \'test-value\'','test-value'],
 ['api key : "demo-key"','demo-key'],
 ['密碼：測試用','測試用'],
 ['密码 = "測試用"','測試用'],
 ['"password","sample ""extra"" value"','value'],
 ['{"client_secret":\n "first\nsecond"}','second'],
 ['pwd=plain token="first\nsecond"','second'],
 ['password: |-\n  dummy\n  second\nsafe: yes','second'],
 ['token = "first\nunclosed','unclosed'],
 ['-----BEGIN PRIVATE KEY-----\ndummy\n-----END PRIVATE KEY-----','dummy'],
 ['-----BEGIN OPENSSH PRIVATE KEY-----\nexample','example'],
 ['status foo.bar* done','foo.bar*','foo.bar*'],
 ['ABCDEF','EF','ABCD\nCDEF'],
 ['a@sample.org','sample.org','sample'],
 ['x\r\ny\rpassword="first\r\nsecond"','second']
]
for(const [raw,forbidden,words] of fixtures){
 const out=run(raw,words)
 assert.ok(!JSON.stringify(out).includes(forbidden),forbidden)
 assert.ok(out.rows.length>0)
 assert.equal(out.masked.split('\n').length,raw.split(/\r\n?|\n/).length)
 assert.equal(out.rows.length,out.flags.length)
}
const multiple=run('api_key="example", password="fake", ok=123')
assert.equal(multiple.masked,'api_key=[MASK-1], password=[MASK-2], ok=123')
const multiline=run('plain\npassword: |\n  foo\n  bar\nok=1')
assert.equal(multiline.masked,'plain\npassword: [MASK-1]\n\n\nok=1')
assert.deepEqual(multiline.rows[0].slice(2),[2,4])
assert.equal(run('ABCDEF','ABCD\nCDEF').masked,'[MASK-1]')
assert.equal(run('foo=128, PASS, done').masked,'foo=128, PASS, done')
assert.equal(run('secret project, Secret','Secret').masked,'secret project, [MASK-1]')
assert.equal(app.run(app.inputs.map(x=>x.sample)).rows.length,5)
for(const args of [[' '],['x'.repeat(300001)],['raw','z'.repeat(129)],['raw',Array.from({length:51},(_,i)=>i).join('\n')],['a'.repeat(25001),'a']])assert.throws(()=>run(...args))
console.log('Scrub: '+fixtures.length+' masking fixtures, line ranges, overlap, safe text, sample and input limits passed.')
assert.equal(app.audit(run('password: demo').masked).length,0)
assert.equal(app.audit('password: [MASK-3] newtext').length,1)
assert.equal(app.audit('password: [MASK-2], token: bad').length,1)
assert.equal(app.audit('https://demo:fake@example.test/').length,1)
assert.equal(app.audit('https://sample.test?signature=demo').length,1)
assert.equal(app.audit('unchanged.example.org','unchanged').length,1)
assert.equal(app.run(['[MASK-1] a@b.co'],true).masked,'[MASK-1] [MASK-2]')
assert.deepEqual(app.benchmark().filter(x=>x[1]==='漏判'),[['未標示姓名','漏判']])
console.log('Draft recheck and illustrative benchmark passed, including the known unlabelled name miss.')
assert.equal(app.audit('[MASK-1]','MASK').length,0)
assert.equal(app.audit('basic salary').length,0)
assert.equal(app.audit('Basic VGVzdDp0ZXN0').length,1)
assert.equal(app.audit('Authorization: Basic abcdef').length,1)
assert.equal(app.benchmark().filter(x=>x[1]==='誤判').length,0)
const doc='{"event":123456789012345678901,"user":{"fullName":"demo","token":{"a":1}},"items":["a@example.org",true,null],"quote":"safe\\"word"}'
const jd=app.jsonDraft(doc,'','full_name')
assert.equal(jd.rows.length,3)
assert.ok(jd.masked.includes('123456789012345678901'))
assert.deepEqual(JSON.parse(jd.masked).items,['[MASK-3]',true,null])
assert.equal(app.jsonDraft(jd.masked,'','fullName',true).rows.length,0)
assert.equal(app.jsonDraft('{"x":"a\\u0040b.co"}').rows.length,1)
assert.throws(()=>app.jsonDraft('{"x":1,"x":2}'))
assert.throws(()=>app.jsonDraft('{"a@b.co":true}'))
assert.throws(()=>app.jsonDraft('{'))
assert.equal(app.jsonDraft('{"api_key":"a","x":1}').masked,'{"api_key":"[MASK-1]","x":1}')
console.log('JSON value masking, nested objects, audit, escaped input, duplicate keys and number preservation passed.')
const nd='{"token":"abc","id":90071992547409931}\r\n\r\n{"name":"王","n":"[MASK-1]"}\n'
const lines=app.jsonLines(nd,'','name')
assert.deepEqual(lines.rows.map(r=>r[2]),[1,3])
assert.equal(lines.masked,'{"token":"[MASK-2]","id":90071992547409931}\n\n{"name":"[MASK-3]","n":"[MASK-1]"}\n')
assert.equal(app.jsonLines(lines.masked,'','name',true).rows.length,0)
assert.throws(()=>app.jsonLines(nd+'oops'),/第 4 行/)
assert.throws(()=>app.jsonLines('{"t":1,"t":2}'),/重複/)
console.log('JSONL line numbers, precision, placeholder collisions, invalid records and re-scan passed')
assert.equal(app.maskSelected('小王 [MASK-1] 小王','小王'),'[MASK-2] [MASK-1] [MASK-3]')
assert.equal(app.maskSelected('M [MASK-1]','M'),'[MASK-2] [MASK-1]')
assert.throws(()=>app.maskSelected('x',''))
assert.throws(()=>app.maskSelected('x'.repeat(10001),'x'))
console.log('Selection replaces literal occurrences, preserves previous masks and caps expansion')
