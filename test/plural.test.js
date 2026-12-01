import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { validateInput, pluralCategory, auditPlural, pluralPlan, CATEGORIES, CLDR, POLICY_HASH, requestFor, hash } from '../src/model.js';
import { CONFIG, id } from '../src/mock.js';
const example = JSON.parse(await readFile(new URL('../examples/plural.json', import.meta.url), 'utf8'));
const fixture = () => structuredClone(example);

test('CLDR49 examples distinguish integer categories including teen and hundred exceptions', () => {
  const cases = [
    [0,'other','many','zero'],[1,'one','one','one'],[2,'other','few','two'],[3,'other','few','few'],[4,'other','few','few'],[5,'other','many','few'],
    [10,'other','many','few'],[11,'other','many','many'],[12,'other','many','many'],[14,'other','many','many'],[20,'other','many','many'],
    [21,'other','one','many'],[22,'other','few','many'],[25,'other','many','many'],[99,'other','many','many'],[100,'other','many','other'],
    [101,'other','one','other'],[102,'other','few','other'],[103,'other','few','few'],[110,'other','many','few'],[111,'other','many','many'],
    [1000000000,'other','many','other'],[999999999,'other','many','many']
  ];
  for(const [count,...expected] of cases) for(const [index,locale] of ['en','ru','ar'].entries()) assert.equal(pluralCategory(locale,count),expected[index],`${locale} ${count}`);
  assert.equal(CLDR.release,'49');assert.equal(CLDR.sha256,'166cc4c4d7f45a3888c781e4e48974aab40f50bd42e592eacdcc79419f280353');
});

test('decimal-string suffix oracle covers10001 integers and upper-bound residue cases without Intl', () => {
  const expected = (locale,n) => {
    const text = String(n);
    if(locale==='en') return text==='1'?'one':'other';
    if(locale==='ru') {
      if(/1$/.test(text)&&!/11$/.test(text)) return 'one';
      if(/[234]$/.test(text)&&!/1[234]$/.test(text)) return 'few';
      return 'many';
    }
    if(['0','1','2'].includes(text)) return ['zero','one','two'][n];
    const ending=text.slice(-2).padStart(2,'0');
    if(/^(0[3-9]|10)$/.test(ending))return 'few';
    if(/^(1[1-9]|[2-9][0-9])$/.test(ending))return 'many';
    return 'other';
  };
  const counts=[...Array.from({length:10001},(_,i)=>i),...Array.from({length:1001},(_,i)=>1000000000-i)];
  for(const n of counts)for(const locale of ['en','ru','ar'])assert.equal(pluralCategory(locale,n),expected(locale,n),`${locale} ${n}`);
});

test('all192 branch subsets classify strict coverage, redundant categories and every sample fallback', () => {
  const required={en:['one','other'],ru:['one','few','many','other'],ar:[...CATEGORIES]};
  for(const locale of ['en','ru','ar'])for(let mask=0;mask<64;mask++){
    const input=fixture();input.locales=[{id:'selected',label:'Selected',reference:'Declared build',locale}];
    const branches=Object.fromEntries(CATEGORIES.filter((_,i)=>(mask>>i)&1).map(category=>[category,category]));
    input.messages=[{id:'message',branches}];const a=auditPlural(input,'selected'),m=a.messages[0];
    const missing=required[locale].filter(category=>!Object.hasOwn(branches,category));
    assert.deepEqual(m.missingCategories,missing);assert.equal(a.auditStatus,missing.length?'failed':'passed');
    assert.deepEqual(m.unusedCategories,CATEGORIES.filter(category=>Object.hasOwn(branches,category)&&!required[locale].includes(category)));
    for(const s of m.samples){const direct=Object.hasOwn(branches,s.category);assert.equal(s.selectedBranch,direct?s.category:Object.hasOwn(branches,'other')?'other':null);assert.equal(s.fallback,!direct&&Object.hasOwn(branches,'other'));}
    for(const {category,count} of a.categoryWitnesses)assert.equal(pluralCategory(locale,count),category);
  }
});

test('Russian other is mandatory fallback despite being unreachable for the supported integers', () => {
  const input=fixture(),a=auditPlural(input,'russian');assert.equal(a.auditStatus,'passed');assert.deepEqual(a.reachableCategories,['one','few','many']);assert.deepEqual(a.requiredCategories,['one','few','many','other']);
  assert.equal(a.messages[0].otherIsFallbackOnly,true);assert.deepEqual(a.messages[0].unusedCategories,[]);
  delete input.messages[0].branches.other;const failed=auditPlural(input,'russian');assert.deepEqual(failed.messages[0].missingCategories,['other']);assert.equal(failed.counts.unresolvedSamples,0);assert.equal(failed.auditStatus,'failed');
});

test('fallback is visible without excusing a missing explicit category', () => {
  const input=fixture();input.messages=[{id:'fallback',branches:{other:'fallback text'}}];input.counts=[1,1,2];
  const a=auditPlural(input,'english');assert.equal(a.auditStatus,'failed');assert.equal(a.counts.fallbackSamples,2);assert.deepEqual(a.messages[0].samples,[{count:1,category:'one',selectedBranch:'other',fallback:true},{count:1,category:'one',selectedBranch:'other',fallback:true},{count:2,category:'other',selectedBranch:'other',fallback:false}]);
});

test('coverage remains complete without sample counts; extra unreachable categories are warnings', () => {
  const input=fixture();input.counts=[];const a=auditPlural(input,'english');assert.equal(a.auditStatus,'passed');assert.equal(a.counts.samples,0);assert.equal(a.counts.unusedBranches,4);assert.deepEqual(a.messages[0].unusedCategories,['few','many']);
});

test('retained Unicode and empty branch text remain opaque and do not enter the Question', () => {
  const input=fixture();input.messages=[{id:'content',branches:{one:'',other:' خاص\u200f\n{count, plural, one{x} other{y}}\t🙂 e\u0301 '}}];
  const before=structuredClone(input),normalized=validateInput(input);assert.deepEqual(normalized.messages,input.messages);assert.equal(auditPlural(input,'english').auditStatus,'passed');assert.deepEqual(input,before);
  const request=requestFor(input,CONFIG,'locale',id(1));assert.equal(request.data.messages_hash,hash(input.messages));assert.equal(request.data.policy_hash,POLICY_HASH);assert.ok(!JSON.stringify(request).includes('خاص'));assert.ok(!JSON.stringify(request).includes('plural, one'));assert.equal(request.options.length,4);
});

test('Unknown and unresolved choices withhold results; unsupported choices and categories fail', () => {
  assert.deepEqual(pluralPlan(fixture(),null),{status:'incomplete',analysis:null});assert.deepEqual(pluralPlan(fixture(),'unknown'),{status:'unknown',analysis:null});
  assert.equal(pluralPlan(fixture(),'english').status,'complete');assert.equal(pluralPlan(fixture(),'arabic').status,'failed');
  assert.throws(()=>pluralPlan(fixture(),'en'));assert.throws(()=>auditPlural(fixture(),'unknown'));
  for(const locale of ['EN','en-US','fr','constructor',null])assert.throws(()=>pluralCategory(locale,1));
  for(const n of [-1,-0,1.5,NaN,Infinity,1000000001,'1',1n,null])assert.throws(()=>pluralCategory('en',n));
});

test('strict shape, identities and bounds reject malformed input before state or network', () => {
  const mutations=[
    x=>x.extra=true,x=>x.messages=[],x=>x.messages[0].branches.zero=3,x=>x.messages[0].branches.invalid='text',x=>x.messages[0].branches['=1']='text',
    x=>x.messages.push(x.messages[0]),x=>x.messages[0].branches.one='\ud800',x=>x.messages[0].branches.one='x\u0000y',x=>x.messages[0].branches.one='x'.repeat(1025),
    x=>x.counts=[1.2],x=>x.counts=[-0],x=>x.counts=Array(1),x=>x.counts=Array(65).fill(1),x=>x.locales=[],x=>x.locales[1].id=x.locales[0].id,
    x=>x.locales[1].label=x.locales[0].label.toUpperCase(),x=>x.locales[1].locale=x.locales[0].locale,x=>x.locales[0].id='constructor',x=>x.locales[0].label='Unknown',x=>x.locales[0].locale='en-GB',
    x=>x.messages[0].branches=JSON.parse('{"__proto__":"bad"}'),x=>x.title+='\n',x=>x.messages[0].id+='\n',x=>x.locales[0].reference+='\n'
  ];
  for(const mutate of mutations){const input=fixture();mutate(input);assert.throws(()=>validateInput(input));}
});

test('1024-byte text limit uses UTF8 bytes, total input limit bounds aggregate text', () => {
  const input=fixture();input.messages=[{id:'one',branches:{one:'🙂'.repeat(256),other:''}}];assert.doesNotThrow(()=>validateInput(input));input.messages[0].branches.one+='a';assert.throws(()=>validateInput(input));
  const tooLarge=fixture();tooLarge.messages=Array.from({length:32},(_,i)=>({id:`m${i}`,branches:Object.fromEntries(CATEGORIES.map(c=>[c,'x'.repeat(1024)]))}));assert.throws(()=>validateInput(tooLarge),/64 KiB/);
});

test('maximum bounded analysis stays below1MiB with exact branch and sample counts', () => {
  const input=fixture();input.messages=Array.from({length:32},(_,i)=>({id:`m${i}`,branches:Object.fromEntries(CATEGORIES.map(c=>[c,'x'.repeat(280)]))}));input.counts=Array.from({length:64},(_,i)=>i);
  const a=auditPlural(input,'arabic');assert.equal(a.counts.messages,32);assert.equal(a.counts.samples,2048);assert.equal(a.counts.failed,0);assert.ok(Buffer.byteLength(JSON.stringify({source:validateInput(input),analysis:a},null,2))<1024*1024);
});

test('object key order does not change hashes; source text, counts and order changes do', () => {
  const input=fixture(),shuffled=fixture();shuffled.messages[0].branches=Object.fromEntries(Object.entries(shuffled.messages[0].branches).reverse());assert.equal(hash(validateInput(input)),hash(validateInput(shuffled)));
  for(const change of [x=>x.messages.reverse(),x=>x.counts.reverse(),x=>x.messages[0].branches.one+=' ',x=>x.locales.reverse()]){const other=fixture();change(other);assert.notEqual(hash(validateInput(input)),hash(validateInput(other)));}
});
