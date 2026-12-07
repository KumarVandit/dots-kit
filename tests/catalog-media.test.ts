import test from'node:test';import assert from'node:assert/strict';import{readFileSync}from'node:fs';import{createHash}from'node:crypto';import{catalogMedia}from'../src/native/catalog-media.js';
const catalog=JSON.parse(readFileSync(new URL('../public/dots-kit/catalog.json',import.meta.url),'utf8')),manifest=JSON.parse(readFileSync(new URL('../public/dots-kit/catalog-media.json',import.meta.url),'utf8'));
test('every catalog character, including More characters, has a verified animated movie and lossless 512px poster',()=>{
 assert.equal(Object.keys(manifest).length,catalog.presets.length);assert.equal(catalog.presets.length,108);
 for(const preset of catalog.presets){const media=manifest[preset.id];assert.deepEqual(catalogMedia(preset.id),media);assert.equal(media.width,512);assert.equal(media.height,512);assert.equal(media.fps,30);assert.equal(media.frames,180);assert.ok(['look-around','nod','float','sway','bounce'].includes(media.motion));assert.ok(media.uniqueSampledFrames>=12,`${preset.id} must visibly move`);
  const png=readFileSync(new URL('../public'+media.poster,import.meta.url)),video=readFileSync(new URL('../public'+media.video,import.meta.url));assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');assert.equal(png.readUInt32BE(16),512);assert.equal(png.readUInt32BE(20),512);assert.equal(video.toString('ascii',4,8),'ftyp');
  assert.equal(createHash('sha256').update(png).digest('hex'),media.posterSHA256);assert.equal(createHash('sha256').update(video).digest('hex'),media.videoSHA256);
 }
 assert.equal(catalogMedia('missing'),undefined);
});

test('delivery variants keep all animation frames and exceed the displayed pixel density',async()=>{
 const {galleryDeliverySide}=await import('../src/native/catalog-media.js');
 assert.equal(galleryDeliverySide(150,2),320);assert.equal(galleryDeliverySide(104,3),320);
 assert.equal(galleryDeliverySide(180,3),512);assert.equal(galleryDeliverySide(280,2),512);
 for(const media of Object.values(manifest) as any[]){
  assert.ok(media.preview);assert.ok(media.compact);
  assert.equal(media.preview.width,384);assert.equal(media.preview.height,384);assert.equal(media.preview.fps,30);assert.equal(media.preview.frames,180);
  assert.ok(media.preview.ssim>=.997);assert.ok(media.compact.ssim>=.997);
  assert.equal(media.compact.width,320);assert.equal(media.compact.height,320);assert.equal(media.compact.fps,30);assert.equal(media.compact.frames,180);
  const compact=readFileSync(new URL('../public'+media.compact.video,import.meta.url));assert.equal(createHash('sha256').update(compact).digest('hex'),media.compact.videoSHA256);
  const video=readFileSync(new URL('../public'+media.preview.video,import.meta.url));assert.equal(video.toString('ascii',4,8),'ftyp');
  assert.equal(createHash('sha256').update(video).digest('hex'),media.preview.videoSHA256);

 }
});
