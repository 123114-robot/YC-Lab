'use strict'
const assert=require('node:assert/strict')
require('./runtime')
const metric=require('./02-Metric/app'),guard=require('./03-Scrub/app')
const r=metric.run(['group,value\nExampleTeam,5','group,value,period\nExampleTeam,50,2026-07','group,period,value\nExampleTeam,2023-07,4\nExampleTeam,2024-07,5\nExampleTeam,2025-07,6'],{seasonal:true})
const text=[r.summary,r.summary].join('\n')
const n=text.split('ExampleTeam').length-1
assert(n>=4)
const cleaned=guard.maskSelected(text,'ExampleTeam')
assert(!cleaned.includes('ExampleTeam'))
assert.equal(new Set(cleaned.match(/\[MASK-\d+\]/g)).size,n)
console.log('Two synthetic management reports: all '+n+' repeated labels removed, unique mask IDs')
