import test from 'node:test';
import assert from 'node:assert/strict';
import {communityDisplayNames,legacyCommunityDisplayNames,normalizeCharacterName} from '../src/native/character-names.js';

test('optional sharing names retain their default and normalize whitespace and Unicode',()=>{
 assert.equal(normalizeCharacterName('','Felipe'),'Felipe');
 assert.equal(normalizeCharacterName('  Mint   cloud  '),'Mint cloud');
 assert.equal(normalizeCharacterName('Cafe\u0301'),'Café');
 assert.equal(normalizeCharacterName('✨ Mint'),'✨ Mint');
 for(const value of ['a'.repeat(33),'Mint\ncloud','Mint\0','Mint\x7f'])assert.throws(()=>normalizeCharacterName(value),/32 characters/);
 assert.throws(()=>normalizeCharacterName('',''));
});
test('duplicate gallery names get readable variants without taking a literal numbered name',()=>{
 const items=[{id:'7',name:'Mint'},{id:'9',name:'Mint'},{id:'8',name:'mint'},{id:'6',name:'Mint 2'},{id:'5',name:'Clover'}];
 const labels=legacyCommunityDisplayNames(items);
 assert.equal(labels.get('9'),'Mint');assert.equal(labels.get('8'),'mint 3');assert.equal(labels.get('7'),'Mint 4');assert.equal(labels.get('6'),'Mint 2');assert.equal(labels.get('5'),'Clover');
 assert.equal(new Set([...labels.values()].map(s=>s.toLowerCase())).size,items.length);
 assert.deepEqual([...legacyCommunityDisplayNames([...items].reverse())],[...labels],'feed or motion-update ordering cannot rename cards');
 assert.equal(items[0].name,'Mint','chosen names remain unmodified');
});
test('display variants stay within the name budget without splitting emoji',()=>{
 const long='✨'+'😀'.repeat(15)+'a';assert.equal(long.length,32);
 const labels=legacyCommunityDisplayNames([{id:'9',name:long},{id:'8',name:long},{id:'7',name:long}]);
 for(const value of labels.values()){assert.ok(value.length<=32);assert.equal(Buffer.from(value).toString(),value);}
 assert.ok(labels.get('8')?.endsWith(' 2'));assert.ok(labels.get('7')?.endsWith(' 3'));
});

test('stored display numbers never depend on which characters are currently loaded',()=>{
 const first={id:'9',name:'Mint',displayName:'Mint'},second={id:'8',name:'Mint',displayName:'Mint 2'},third={id:'7',name:'Mint',displayName:'Mint 3'};
 assert.equal(communityDisplayNames([third]).get(third.id),'Mint 3');assert.equal(communityDisplayNames([second,third,first]).get(third.id),'Mint 3');assert.equal(communityDisplayNames([third,second]).get(second.id),'Mint 2');
});
