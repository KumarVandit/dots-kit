import test from 'node:test';import assert from 'node:assert/strict';
import {galleryPlaybackPosition,alignGalleryVideo}from'../src/native/gallery-playback.js';
test('the gallery clock advances across unmounts and gives characters different phases',()=>{
 const one=galleryPlaybackPosition('Mint',6,10000),later=galleryPlaybackPosition('Mint',6,11500);
 assert.ok(Math.abs((one+1.5)%6-later)<.000001);assert.equal(galleryPlaybackPosition('Mint',6,10000),one);assert.notEqual(one,galleryPlaybackPosition('Clover',6,10000));
 for(const duration of [0,Infinity,NaN])assert.equal(galleryPlaybackPosition('Mint',duration),0);
});
test('video alignment waits for metadata, avoids tiny seeks, and restores a resumed timeline',()=>{
 const player={readyState:0,duration:6,currentTime:0};alignGalleryVideo(player as HTMLVideoElement,'Mint');assert.equal(player.currentTime,0);
 player.readyState=1;alignGalleryVideo(player as HTMLVideoElement,'Mint');const position=player.currentTime;assert.ok(position>=0&&position<6);
 alignGalleryVideo(player as HTMLVideoElement,'Mint');assert.ok(Math.abs(player.currentTime-position)<.01);
});

test('catalog players start at encoded keyframes without lowering image quality',()=>{
 const player={readyState:1,duration:6,currentTime:-1};alignGalleryVideo(player as HTMLVideoElement,'Mint',1);
 assert.ok(Number.isInteger(player.currentTime));assert.ok(player.currentTime>=0&&player.currentTime<6);
});
