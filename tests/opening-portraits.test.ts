import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {catalogOpeningPortrait} from '../src/native/OpeningPortrait.js';
const root=new URL('../public/',import.meta.url);
const catalog=JSON.parse(readFileSync(new URL('dots-kit/catalog.json',root),'utf8'));
const manifest=JSON.parse(readFileSync(new URL('editor-portraits/v1/manifest.json',root),'utf8'));
test('every catalog character has an original-resolution transparent editor loading portrait',()=>{
 assert.equal(manifest.framing,'activity-half-size');assert.equal(Object.keys(manifest.entries).length,catalog.presets.length);
 for(const preset of catalog.presets){const entry=manifest.entries[preset.id],path=catalogOpeningPortrait(preset.id);assert.equal(path,entry.path);const png=readFileSync(new URL('.'+path,root));assert.equal(png.readUInt32BE(16),512,preset.id);assert.equal(png.readUInt32BE(20),512,preset.id);assert.equal(png[25],6,'RGBA portrait');assert.equal(createHash('sha256').update(png).digest('hex'),entry.sha256,preset.id);assert.ok(entry.transparentPixels>0&&entry.paintedPixels>0,preset.id);assert.equal(entry.transparentPixels+entry.paintedPixels,512*512,preset.id);}
 assert.equal(catalogOpeningPortrait('private-saved-dot'),undefined);assert.equal(catalogOpeningPortrait('toString'),undefined);
});
