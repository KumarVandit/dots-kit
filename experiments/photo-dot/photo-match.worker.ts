import {FaceLandmarker} from '@mediapipe/tasks-vision';
import {photoShape,photoColor} from './photo-match.js';

// Classic worker: MediaPipe's WASM loader uses importScripts. Only instantiated
// after Make dot; models, photos, and inference never enter the gallery path.
self.onmessage=async(event:MessageEvent<{image:ImageBitmap}>)=>{
 const {image}=event.data;let detector:FaceLandmarker|undefined;
 try{
  if(typeof OffscreenCanvas==='undefined')throw new Error('Photo matching is unavailable in this browser. Try a recent browser.');
  const base=new URL('/photo-match/v1/',self.location.origin).href;
  self.postMessage({stage:'Preparing photo matcher…'});
  detector=await FaceLandmarker.createFromOptions({wasmLoaderPath:base+'vision_wasm_internal.js',wasmBinaryPath:base+'vision_wasm_internal.wasm'},{baseOptions:{modelAssetPath:base+'face-landmarker.task',delegate:'CPU'},runningMode:'IMAGE',numFaces:2,minFaceDetectionConfidence:.6,minFacePresenceConfidence:.6,outputFaceBlendshapes:false,outputFacialTransformationMatrixes:false});
  self.postMessage({stage:'Matching shape and colors…'});
  const canvas=new OffscreenCanvas(image.width,image.height),context=canvas.getContext('2d',{willReadFrequently:true});
  if(!context)throw new Error('Photo matching is unavailable in this browser.');
  context.drawImage(image,0,0);const result=detector.detect(canvas),faces=result.faceLandmarks;
  if(!faces.length)throw new Error('No clear face found. Try a front-facing portrait.');
  if(faces.length>1)throw new Error('Choose a photo with just one person.');
  const points=faces[0],shape=photoShape(points,image.width,image.height),color=photoColor(context.getImageData(0,0,image.width,image.height).data,image.width,image.height,points);
  self.postMessage({match:{shape,color}});
 }catch(error){const message=error instanceof Error?error.message:'';self.postMessage({error:/^(No clear face|Choose a photo|Try a clear|Move closer|Photo matching is unavailable)/.test(message)?message:'Could not load the photo matcher. Check your connection and try again.'});}
 finally{image.close();detector?.close();}
};
