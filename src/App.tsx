import {lazy,Suspense,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {NativeCharacter,type NativeCharacterHandle,type InspectionView,type PreviewAnimationEvent} from './native/NativeCharacter.js';
import {NativeCustomizer,type NativeCommand,type NativePreview} from './native/NativeCustomizer.js';
import {decodeAppearance,encodeAppearance,readNativeSave,writeNativeSave,clearNativeSave} from './native/state.js';
import {MAX_CHARACTERS,PORTRAIT_VERSION,encodeLibraryThumbnail,readCharacterLibrary,renameSavedCharacter,persistCharacterLibrary,hydrateCharacterLibrary,type SavedCharacter} from './native/library.js';
import {applyCustomColor,readCustomColor,clearCustomColor,isNamedAppearance,readHistoricalBodyColor} from './native/custom-colors.js';
import './native/studio.css';
import defaultAppearance from '../public/dots-kit/default-appearance.json';
import {ShareDot} from './native/ShareDot.js';
import {removeLibraryPortrait} from './native/portrait-storage.js';
import {communityRequest,isCommunityDot,mergeCommunityMotion,newShareKey,readShareKeys,writeShareKey,publishShareKey,type CommunityDot,type ShareKey} from './community.js';
import landingPresets from '../public/dots-kit/landing-presets.json';
import {communityDisplayNames,normalizeCharacterName} from './native/character-names.js';
import {catalogMedia} from './native/catalog-media.js';
import {galleryDiagnostics} from './native/gallery-diagnostics.js';
import {preloadRuntime} from './native/preload-runtime.js';
import type {LibraryTab} from './native/LibraryTabs.js';
import {LibraryPager} from './native/LibraryPager.js';
import {MotionGallery,GalleryPortrait} from './native/StarterPortrait.js';
import {OpeningPortrait,catalogOpeningPortrait,warmOpeningPortrait} from './native/OpeningPortrait.js';
import {useGalleryMotions} from './native/useGalleryMotions.js';
import {clipKey,clipDataUrl,recordGalleryClip,type GalleryClip,type MotionAppearance} from './native/gallery-motion.js';
import {GALLERY_MOTION_VERSION,GALLERY_ACTIVITY_KINDS,galleryAnimation,isWideGalleryMotion,type GalleryAnimation} from './native/gallery-animation.js';

type Preset={id:string;title:string;appearance:string;thumbnail?:string;animation?:GalleryAnimation};
type View='editor'|'characters';
const PREVIEW_VIEW:InspectionView={mode:'orbit',zoom:1,yaw:0,pitch:0,panX:0,panY:0};
const DEFAULT_PRESET_COUNT=landingPresets.length;
// Defined by Vite, and always false for a production build.
declare const __PHOTO_DOT_EXPERIMENT__:boolean;
const PHOTO_DOT_EXPERIMENT=__PHOTO_DOT_EXPERIMENT__;
const PhotoDot=PHOTO_DOT_EXPERIMENT?lazy(()=>import('../experiments/photo-dot/PhotoDot.js').then(module=>({default:module.PhotoDot}))):null;

function PresetTile({preset,thumbnail,hidden=false,onVisible,onSelect,onPrepare}:{preset:Preset;thumbnail?:string|null;hidden?:boolean;onPrepare():void;onVisible(id:string,visible:boolean):void;onSelect():void}) {
 const element=useRef<HTMLButtonElement>(null);
 const prepare=()=>{onPrepare();warmOpeningPortrait(preset.id);};
 useEffect(()=>{if(!element.current||preset.thumbnail)return;const observer=new IntersectionObserver(([entry])=>onVisible(preset.id,entry.isIntersecting),{rootMargin:'120px'});observer.observe(element.current);return()=>{observer.disconnect();onVisible(preset.id,false);};},[preset.id,preset.thumbnail]);
 return <button ref={element} hidden={hidden} inert={hidden} className="native-preset-card" onPointerEnter={event=>{if(event.pointerType==='mouse')prepare();}} onFocus={prepare} onClick={onSelect} aria-label={`Customize ${preset.title}`}>{thumbnail?<GalleryPortrait starterId={preset.id} thumbnail={thumbnail} prewarm={hidden}/>:<span className="native-preset-portrait"><span className="native-preset-loading"/></span>}<span>{preset.title}</span></button>;
}

export default function App(){
 useEffect(()=>{if(import.meta.env.DEV&&new URLSearchParams(location.search).has('gallery-stats'))return galleryDiagnostics();},[]);
 const [view,setView]=useState<View>('characters'),[name,setName]=useState('dot'),[initialState,setInitialState]=useState<Uint8Array|null>(null);
 const [shareItem,setShareItem]=useState<SavedCharacter|null>(null),[shareKeys,setShareKeys]=useState<Record<string,ShareKey>>(readShareKeys),[community,setCommunity]=useState<CommunityDot[]>([]),[communityError,setCommunityError]=useState(''),[communityTarget,setCommunityTarget]=useState<string|null>(null);
 const [photoOpen,setPhotoOpen]=useState(false);
 const communityNames=useMemo(()=>communityDisplayNames(community),[community]);
 const [preview,setPreview]=useState<NativePreview|null>(null),[presets,setPresets]=useState<Preset[]>(landingPresets),[busy,setBusy]=useState(true),[error,setError]=useState('');
 const catalogByAppearance=useMemo(()=>new Map(presets.map(preset=>[preset.appearance,preset.id])),[presets]);
 const [engineStarted,setEngineStarted]=useState(false);
 const [galleryTab,setGalleryTab]=useState<LibraryTab>('characters'),[openingPortrait,setOpeningPortrait]=useState<string|null>(null),[galleryMoving,setGalleryMoving]=useState(false);
 const [isOpening,setIsOpening]=useState(false);
 const [library,setLibrary]=useState<SavedCharacter[]>(readCharacterLibrary),[all,setAll]=useState(false),[savedMessage,setSavedMessage]=useState('');
 const [savingMotion,setSavingMotion]=useState(false),[galleryPrepared,setGalleryPrepared]=useState(false);
 const saveCapture=useRef<AbortController>(undefined);
 const [inspection,setInspection]=useState<InspectionView>(PREVIEW_VIEW),[bounds,setBounds]=useState({left:-2000,top:0,width:512,height:512});
 const [animation,setAnimation]=useState('idle'),[galleryMotion,setGalleryMotion]=useState<GalleryAnimation>('idle'),[animationStatus,setAnimationStatus]=useState('');
 const [activity,setActivity]=useState(0);
 const activityRef=useRef(0),pendingAnimation=useRef<string|null>(null);
 const native=useRef<NativeCharacterHandle>(null),slot=useRef<HTMLDivElement>(null),defaults=useRef<Uint8Array|null>(null),currentId=useRef<string|null>(null);
 const visiblePresets=useRef(new Map<string,boolean>()),colorTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined),savedTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
 const latestPreview=useRef(preview);latestPreview.current=preview;
 const latestLibrary=useRef(library);latestLibrary.current=library;
 const failedPortraits=useRef(new Set<string>());
 const uploadingMotions=useRef(new Set<string>());
 const saving=useRef(false);
 const motionQueue=useGalleryMotions({enabled:(view==='characters'||Boolean(shareItem))&&!galleryMoving&&!savingMotion&&!photoOpen,ready:Boolean(preview)&&!busy,native,needRenderer:prepareCharacter,complete:(item,clip)=>{for(const saved of latestLibrary.current)if(clipKey(saved)===clipKey(item))void uploadSharedMotion(saved,clip);}});
 const savedMotionKeys=useMemo(()=>library.map(item=>`${item.id}:${clipKey(item)}`).join('\n'),[library]);
 useEffect(()=>{motionQueue.syncSaved(latestLibrary.current);},[motionQueue,savedMotionKeys]);
 useEffect(()=>()=>saveCapture.current?.abort(),[]);
 const [portraitAttempt,setPortraitAttempt]=useState(0);
 useEffect(()=>{const controller=new AbortController();
   // The tiny initial appearance ships with the app; gallery metadata must not
   // delay mounting the engine or restoring a locally saved character.
   defaults.current=decodeAppearance(defaultAppearance.state);
   const candidate=readNativeSave(),items=readCharacterLibrary(),match=items.find(item=>item.appearance===candidate?.appearance&&item.name===candidate?.name),saved=match?candidate:null;
   if(candidate&&!match)clearNativeSave();setLibrary(items);void hydrateCharacterLibrary(items).then(hydrated=>{if(!controller.signal.aborted)setLibrary(current=>current.map(item=>{const restored=hydrated.find(value=>value.id===item.id&&value.appearance===item.appearance);return !item.thumbnail&&restored?restored:item;}));});setShareKeys(readShareKeys());setName(saved?.name??'dot');setInitialState(saved?decodeAppearance(saved.appearance):defaults.current.slice());currentId.current=match?.id??null;
   void fetch('/dots-kit/catalog.json',{signal:controller.signal}).then(r=>{if(!r.ok)throw new Error('The character library could not load.');return r.json();}).then(catalog=>setPresets(catalog.presets.map((preset:Preset)=>({...preset,thumbnail:catalogMedia(preset.id)?.poster??landingPresets.find(item=>item.id===preset.id)?.thumbnail})))).catch(error=>{if(!controller.signal.aborted)setError(error.message);});
   return()=>{controller.abort();clearTimeout(colorTimer.current);clearTimeout(savedTimer.current);};},[]);
 useEffect(()=>{if(view!=='characters')return;let active=true;void communityRequest('GET').then(reply=>{if(active){setCommunity((reply.items??[]).filter(isCommunityDot));setCommunityError('');}}).catch(()=>{if(active)setCommunityError('Community dots couldn’t load.');});return()=>{active=false;};},[view]);
 useEffect(()=>{
   if(view!=='characters'||galleryTab!=='community'||!communityTarget||galleryMoving)return;
   const frame=requestAnimationFrame(()=>{const card=document.getElementById(`community-${communityTarget}`);if(!card)return;card.querySelector('button')?.focus({preventScroll:true});const scroller=card.closest<HTMLElement>('.native-library-content');if(scroller)scroller.scrollTo({top:scroller.scrollTop+card.getBoundingClientRect().top-scroller.getBoundingClientRect().top-(scroller.clientHeight-card.clientHeight)/2,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});});
   return()=>cancelAnimationFrame(frame);
 },[view,communityTarget,galleryTab,galleryMoving]);
 useLayoutEffect(()=>{if(view==='characters'){setBounds({left:-2000,top:0,width:512,height:512});return;}const element=slot.current;if(!element)return;const measure=()=>{const r=element.getBoundingClientRect();setBounds({left:r.left,top:r.top,width:Math.max(1,r.width),height:Math.max(1,r.height)});};measure();const observer=new ResizeObserver(measure);observer.observe(element);window.addEventListener('resize',measure);window.addEventListener('scroll',measure,true);return()=>{observer.disconnect();window.removeEventListener('resize',measure);window.removeEventListener('scroll',measure,true);};},[view,initialState]);
 useEffect(()=>{if(view!=='characters'||!preview?.presets.length)return;for(const[id,visible]of visiblePresets.current)if(visible)void native.current?.command({action:'preset-thumbnail',value:id,visible:true}).catch(()=>{});},[view,preview?.presets.length]);
 useEffect(()=>{
   if(view!=='characters'||busy||!preview)return;
   const item=library.find(value=>value.thumbnailVersion!==PORTRAIT_VERSION&&!failedPortraits.current.has(value.id+value.appearance));
   if(!item)return;
   let cancelled=false;
   void (async()=>{
     try {
       const reply=await native.current?.command({action:'library-thumbnail',state:decodeAppearance(item.appearance)});
       if(!reply?.png)throw new Error('Preview unavailable.');
       const thumbnail=await encodeLibraryThumbnail(reply.png);
       if(cancelled||latestLibrary.current!==library)return;
       const next=library.map<SavedCharacter>(value=>value.id===item.id?{...value,thumbnail,thumbnailVersion:PORTRAIT_VERSION}:value);
       // A quota failure keeps the upgraded portrait in memory and the saved character intact.
       try{await persistCharacterLibrary(next,undefined,undefined,()=>!cancelled&&latestLibrary.current===library);}catch{}
       if(cancelled||latestLibrary.current!==library)return;
       setLibrary(next);
     }catch{
       if(!cancelled){failedPortraits.current.add(item.id+item.appearance);setPortraitAttempt(value=>value+1);}
     }
   })();
   return()=>{cancelled=true;};
 },[view,library,busy,Boolean(preview),portraitAttempt]);
 async function execute(request:NativeCommand&{state?:Uint8Array;visible?:boolean}){if(!native.current)return;setError('');try{const reply=await native.current.command(request);if(reply.rejected)setError('That combination is unavailable.');return reply;}catch(error){setBusy(false);setError(error instanceof Error?error.message:'Could not update the character.');}}
 const colorRevision=useRef(0),pendingTint=useRef<{hex:string;target:'body'|{accessory:string}}|null>(null);
 async function command(request:NativeCommand){
   clearTimeout(colorTimer.current);pendingTint.current=null;const version=++colorRevision.current;setBusy(true);setSavedMessage('');
   try {
     const state=latestPreview.current?.state;
     const target=request.action==='select'&&request.category===1?'body':request.action==='color'&&request.accessory?{accessory:request.accessory}:null;
     if(state&&target&&readCustomColor(state,target)){
       const reply=await execute({action:'restore',state:clearCustomColor(state,target)});
       if(reply?.cancelled||version!==colorRevision.current)return;
     }
     await execute(request);
   }catch(error){setBusy(false);setError(error instanceof Error?error.message:'Could not apply color.');}
 }
 async function applyTint(tint:{hex:string;target:'body'|{accessory:string}},version:number){
   try {
     let state=latestPreview.current?.state;if(!state)return;
     if(isNamedAppearance(state)){
       const body=latestPreview.current?.catalog[1]?.find(item=>item.selected);
       const originalBody=body?.color??readHistoricalBodyColor(state);
       if(tint.target!=='body'&&!originalBody)throw new Error('Choose a body color before recoloring this character.');
       const reply=await execute({action:'select',category:1,value:body?.id==='pink'?'blue':'pink'});
       if(reply?.cancelled||version!==colorRevision.current)return;
       if(!reply?.preview||reply.rejected)throw new Error('Could not customize this character.');
       state=reply.preview.state;
       if(tint.target!=='body'&&originalBody)state=applyCustomColor(state,originalBody,'body');
     }
     if(version!==colorRevision.current)return;
     await execute({action:'restore',state:applyCustomColor(state,tint.hex,tint.target)});
   }catch(error){setError(error instanceof Error?error.message:'Could not apply color.');}
 }
 function customColor(hex:string,target:'body'|{accessory:string}){
   clearTimeout(colorTimer.current);setSavedMessage('');pendingTint.current={hex,target};const version=++colorRevision.current;
   colorTimer.current=setTimeout(()=>{const tint=pendingTint.current;pendingTint.current=null;if(tint)void applyTint(tint,version);},120);
 }
 function visible(id:string,value:boolean){if(visiblePresets.current.get(id)===value)return;visiblePresets.current.set(id,value);void native.current?.command({action:'preset-thumbnail',value:id,visible:value}).catch(()=>{});}
 function prepareOptions(category:number,value?:string){void native.current?.command({action:'prepare-options',category,value}).catch(()=>{});}
 function animationEvent(event:PreviewAnimationEvent){setAnimation(event.animation);setAnimationStatus(event.animationStatus);}
 function animationBusy(value:boolean){setBusy(value);if(!value){setIsOpening(false);setOpeningPortrait(null);}if(!value&&pendingAnimation.current){const next=pendingAnimation.current;pendingAnimation.current=null;void execute({action:'preview-animation',value:next});}}
 function playAnimation(value:string){
   setGalleryMotion(galleryAnimation(value));setAnimation(value);
   const next=GALLERY_ACTIVITY_KINDS[value]??0;
   // Only cross between the reaction and activity renderers. Starting a new
   // activity on the current renderer preserves its scene, clock and canvas.
   const switching=Boolean(next)!==Boolean(activityRef.current);
   activityRef.current=next;
   if(switching){pendingAnimation.current=value;setAnimation(value);setActivity(next);setBusy(true);}
   else void execute({action:'preview-animation',value});
 }
 function browseCharacters(){clearTimeout(colorTimer.current);pendingTint.current=null;colorRevision.current++;pendingAnimation.current=null;activityRef.current=0;setActivity(0);setAnimation('idle');setAnimationStatus('');setIsOpening(false);setOpeningPortrait(null);setView('characters');}
 function prepareCharacter(item:{appearance:string}){preloadRuntime();if(!engineStarted&&!galleryMoving){setInitialState(decodeAppearance(item.appearance));setEngineStarted(true);}}
 function openAppearance(state:Uint8Array,portrait?:string,motion:GalleryAnimation='idle'){clearTimeout(colorTimer.current);pendingTint.current=null;colorRevision.current++;const kind=GALLERY_ACTIVITY_KINDS[motion]??0;activityRef.current=kind;setActivity(kind);pendingAnimation.current=motion;setAnimation(motion);setGalleryMotion(motion);setCommunityTarget(null);setInspection({...PREVIEW_VIEW});setView('editor');setBusy(true);setIsOpening(true);setError('');setSavedMessage('');clearTimeout(savedTimer.current);setOpeningPortrait(portrait??null);preloadRuntime();setInitialState(state);setEngineStarted(true);}
 function load(preset:Preset){clearTimeout(colorTimer.current);currentId.current=null;setName(preset.title);openAppearance(decodeAppearance(preset.appearance),catalogOpeningPortrait(preset.id)??preset.thumbnail??preview?.presets.find(item=>item.id===preset.id)?.thumbnail??undefined,galleryAnimation(preset.animation));}
 function newDot(){if(!defaults.current)return;currentId.current=null;setName('dot');openAppearance(defaults.current.slice());}
 function openSaved(item:SavedCharacter){load({id:item.id,title:item.name,appearance:item.appearance,thumbnail:item.thumbnail,animation:item.animation});currentId.current=item.id;}
 function openShare(item:SavedCharacter){setCommunityTarget(null);if(!item.thumbnail||item.thumbnailVersion!==PORTRAIT_VERSION){openSaved(item);setSavedMessage('Save to share');}else{motionQueue.retain(item);setShareItem(item);}}
 async function removePublic(localId:string){const key=readShareKeys()[localId];if(!key?.published)return;await communityRequest('DELETE',{id:key.id},key.token);const next={...key,published:false};writeShareKey(localId,next);setShareKeys(keys=>({...keys,[localId]:next}));setCommunity(items=>items.filter(item=>item.id!==key.id));}
 async function deleteSaved(id:string){try{await removePublic(id);const next=library.filter(item=>item.id!==id);await persistCharacterLibrary(next);void removeLibraryPortrait(id);motionQueue.release(id);setLibrary(next);if(currentId.current===id){currentId.current=null;clearNativeSave();}}catch{setError('Could not remove this dot. Please try again.');}}
 async function uploadSharedMotion(item:SavedCharacter,clip:GalleryClip){
   const key=readShareKeys()[item.id];if(!key?.published||key.motionKey===clip.key||community.some(dot=>dot.id===key.id&&dot.motion&&dot.motionVersion===GALLERY_MOTION_VERSION&&clipKey(dot)===clipKey(item)))return;
   const identity=key.id+clip.key;if(uploadingMotions.current.has(identity))return;uploadingMotions.current.add(identity);
   try{const reply=await communityRequest('PATCH',{id:key.id,appearance:item.appearance,animation:galleryAnimation(item.animation),motion:await clipDataUrl(clip.video),motionPoster:clip.poster,motionVersion:GALLERY_MOTION_VERSION},key.token);if(reply.item&&isCommunityDot(reply.item)){setCommunity(items=>mergeCommunityMotion(items,reply.item!));const latest=readShareKeys()[item.id],current=latestLibrary.current.find(value=>value.id===item.id);if(current&&clipKey(current)===clip.key&&latest?.id===key.id&&latest.published){const uploaded={...latest,motionKey:clip.key};writeShareKey(item.id,uploaded);setShareKeys(keys=>({...keys,[item.id]:uploaded}));}}}
   catch{uploadingMotions.current.delete(identity);/* Retry from the persisted cache on the next gallery visit. */}
 }
 async function share(creator:string,requestedName:string,replaceId?:string){
   if(!shareItem?.thumbnail)throw new Error('Save your dot before sharing it.');
   const chosenName=normalizeCharacterName(requestedName,shareItem.name);
   const keys=readShareKeys(),previous=keys[shareItem.id];
   if(replaceId&&previous?.published&&previous.id!==replaceId)throw new Error('Remove this dot’s current public share before replacing another.');
   const owned=replaceId?Object.values(keys).find(key=>key.id===replaceId&&key.creator.toLowerCase()===creator.toLowerCase()):undefined;
   if(replaceId&&!owned)throw new Error('Use the browser that shared the previous dot to replace it.');
   if(chosenName!==shareItem.name){
     await renameSavedCharacter(shareItem.id,chosenName);
     setLibrary(items=>items.map(item=>item.id===shareItem.id?{...item,name:chosenName}:item));setShareItem(item=>item?{...item,name:chosenName}:item);
     if(currentId.current===shareItem.id){setName(chosenName);const saved=readNativeSave();if(saved?.appearance===shareItem.appearance){try{writeNativeSave({...saved,name:chosenName});}catch{/* The library already holds the new name. */}}}
   }
   const clip=await motionQueue.waitForSaved(shareItem);
   const [thumbnail,motionPoster]=await Promise.all([fetch(shareItem.thumbnail).then(response=>response.blob()),fetch(clip.poster).then(response=>response.blob())]);
   const key={...(owned??previous??newShareKey()),creator};writeShareKey(shareItem.id,key);setShareKeys(keys=>({...keys,[shareItem.id]:key}));
   const reply=await communityRequest('POST',{id:key.id,name:chosenName,appearance:shareItem.appearance,thumbnail,creator,consent:true,animation:galleryAnimation(shareItem.animation),motion:clip.video,motionPoster,motionVersion:GALLERY_MOTION_VERSION},key.token);
   if(!reply.item||!isCommunityDot(reply.item))throw new Error('Could not confirm this public dot. Please try again.');
   const published={...key,published:true,motionKey:reply.item.motion&&reply.item.motionVersion===GALLERY_MOTION_VERSION?clipKey(shareItem):undefined};setShareKeys(publishShareKey(shareItem.id,published));setCommunity(items=>[reply.item!,...items.filter(item=>item.id!==key.id&&(!creator||item.creator.toLowerCase()!==creator.toLowerCase()))]);setSavedMessage('Shared');
   return reply.item.displayName??chosenName;
 }
 function viewSharedDot(){if(!shareItem)return;const key=readShareKeys()[shareItem.id];if(!key?.published)return;setShareItem(null);setAll(false);setGalleryTab('community');browseCharacters();setCommunityTarget(key.id);}
 async function save(){clearTimeout(colorTimer.current);if(!preview||saving.current)return;saving.current=true;setSavingMotion(true);try{
   const tint=pendingTint.current;pendingTint.current=null;if(tint)await applyTint(tint,colorRevision.current);
   const result=await execute({action:'snapshot'});if(!result?.state||!result.png)throw new Error('The character is still preparing. Try saving again.');
   const appearance=encodeAppearance(result.state),safeName=name.trim()||'dot';
   const existing=currentId.current??library.find(item=>item.appearance===appearance&&item.name===safeName)?.id;
   if(!existing&&library.length>=MAX_CHARACTERS)throw new Error('Your library is full. Delete a saved character first.');
   const portrait=await execute({action:'library-thumbnail',state:result.state});
   if(!portrait?.png)throw new Error('Could not prepare a high-resolution preview. Try saving again.');
   const thumbnail=await encodeLibraryThumbnail(portrait.png);
   const item:SavedCharacter={id:existing??crypto.randomUUID(),name:safeName,appearance,thumbnail,thumbnailVersion:PORTRAIT_VERSION,animation:galleryMotion};
   const next=existing?library.map(value=>value.id===existing?item:value):[...library,item];await persistCharacterLibrary(next);try{writeNativeSave({version:1,name:safeName,appearance});}catch{/* The library is durable even when the last-open preference is full. */}setLibrary(next);currentId.current=item.id;setName(safeName);
   let clip=await motionQueue.cached(item);
   if(!clip){if(!native.current)throw new Error('The animation renderer is not ready.');await motionQueue.pauseCaptures();const controller=saveCapture.current=new AbortController();clip=await recordGalleryClip(native.current,item,controller.signal);}
   await motionQueue.rememberSaved(item,clip);setSavedMessage('Saved');clearTimeout(savedTimer.current);savedTimer.current=setTimeout(()=>setSavedMessage(''),1600);
   setShareItem(item);
 }catch(error){setSavedMessage('');setError(error instanceof Error?error.message:'Could not save locally.');}finally{saving.current=false;saveCapture.current=undefined;setSavingMotion(false);}}
 const renderer=<div ref={slot} className="native-slot-anchor"/>;
 const shown=all?presets:presets.slice(0,DEFAULT_PRESET_COUNT+12);
 return <main className={`native-studio native-view-${view}`}>
  {view==='editor'&&<NativeCustomizer preview={preview} name={name} onNameChange={setName} onCommand={request=>void command(request)} onPrepare={prepareOptions} onSave={()=>void save()} onClose={browseCharacters} onBrowsePresets={browseCharacters} renderer={renderer} busy={busy||savingMotion} saving={savingMotion} error={error} onCustomColor={customColor} savedMessage={savedMessage} animation={animation} animationStatus={animationStatus} onAnimationChange={playAnimation}/>}
  {view==='characters'&&<section className="native-library" aria-label="Characters"><header>{PHOTO_DOT_EXPERIMENT?<button className="native-text-button" onClick={()=>setPhotoOpen(true)}>From photo</button>:<span aria-hidden="true"/>}<h1>Characters</h1><button className="native-text-button" onPointerEnter={preloadRuntime} onFocus={preloadRuntime} onClick={newDot} disabled={!initialState}>New dot</button></header>
   <LibraryPager value={galleryTab} onChange={setGalleryTab} onMotionChange={setGalleryMoving}>
   <MotionGallery collection="saved" active={galleryTab==='saved'} moving={galleryMoving||photoOpen} queue={motionQueue} backgroundReady={galleryPrepared} onPrepared={()=>setGalleryPrepared(true)}>
    {library.length===0?<p className="native-library-empty">Your saved dots will appear here.</p>:<div className="native-library-grid native-saved-grid">{library.map((item,index)=><div className="native-saved-card" data-motion-wide={isWideGalleryMotion(item.animation)||undefined} key={item.id}><button className="native-preset-card" onPointerEnter={event=>{if(event.pointerType==='mouse')preloadRuntime();}} onFocus={preloadRuntime} onClick={()=>openSaved(item)} aria-label={`Edit ${item.name}`}><GalleryPortrait starterId={galleryAnimation(item.animation)==='idle'?catalogByAppearance.get(item.appearance):undefined} thumbnail={item.thumbnail??''} item={item} prewarm={index<12} priority={index<6}/><span>{item.name}</span></button><button className="native-delete-character" aria-label={`Delete ${item.name}`} title={`Delete ${item.name}`} onClick={()=>void deleteSaved(item.id)}>×</button><button className="native-text-button native-saved-share" aria-label={`${shareKeys[item.id]?.published?'Manage public':'Share'} ${item.name}`} onClick={()=>openShare(item)}>{shareKeys[item.id]?.published?'Shared':'Share'}</button></div>)}</div>}
   </MotionGallery>
   <MotionGallery collection="community" active={galleryTab==='community'} moving={galleryMoving||photoOpen} queue={motionQueue} backgroundReady={galleryPrepared} onPrepared={()=>setGalleryPrepared(true)}>
    {community.length>0?<section className="native-community" aria-label="Community dots"><div className="native-library-grid">{community.map((item,index)=><article className="native-community-card" data-motion-wide={isWideGalleryMotion(item.animation)||undefined} key={item.id} id={`community-${item.id}`} data-revealed={communityTarget===item.id||undefined}><button className="native-preset-card" onPointerEnter={event=>{if(event.pointerType==='mouse')preloadRuntime();}} onFocus={preloadRuntime} onClick={()=>load({id:item.id,title:communityNames.get(item.id)??item.name,appearance:item.appearance,thumbnail:item.thumbnail,animation:item.animation})} aria-label={`Customize ${communityNames.get(item.id)??item.name}`}><GalleryPortrait starterId={galleryAnimation(item.animation)==='idle'?catalogByAppearance.get(item.appearance):undefined} thumbnail={item.thumbnail} priority={index<6} prewarm={index<12} item={item} motion={item.motionVersion===GALLERY_MOTION_VERSION?item.motion:undefined} motionPoster={item.motionVersion===GALLERY_MOTION_VERSION?item.motionPoster:undefined}/><span>{communityNames.get(item.id)??item.name}</span></button>{item.creator&&<a className="native-creator" href={`https://x.com/${item.creator}`} target="_blank" rel="noopener noreferrer">@{item.creator}</a>}</article>)}</div></section>:<p className="native-library-empty">{communityError||'Shared dots will appear here.'}</p>}
   </MotionGallery>
   <MotionGallery collection="characters" queue={motionQueue} active={galleryTab==='characters'} moving={galleryMoving||photoOpen} onPrepared={()=>setGalleryPrepared(true)}>
    <div id="native-preset-grid" className="native-library-grid">{shown.map((preset,index)=><PresetTile key={preset.id} preset={preset} hidden={!all&&index>=DEFAULT_PRESET_COUNT} thumbnail={preset.thumbnail??preview?.presets.find(item=>item.id===preset.id)?.thumbnail} onPrepare={preloadRuntime} onVisible={visible} onSelect={()=>load(preset)}/>)}</div>{presets.length>DEFAULT_PRESET_COUNT&&<button className="native-text-button native-more-characters" aria-expanded={all} aria-controls="native-preset-grid" onClick={()=>setAll(value=>!value)}>{all?'Fewer characters':'More characters'}</button>}
   </MotionGallery></LibraryPager>{error&&<p className="native-error" role="alert">{error}</p>}
  </section>}
  {engineStarted&&initialState&&<div className="native-engine-layer" style={bounds} data-opening={isOpening||undefined} aria-hidden={view==='characters'}><NativeCharacter ref={native} active={view==='editor'||(!preview&&!galleryMoving)} initialState={initialState} activity={activity} inspection={view==='editor'?inspection:undefined} onInspectionChange={setInspection} onAnimation={animationEvent} onActivate={()=>{if(view==='editor'&&!busy)playAnimation(animation);}} onPreview={setPreview} onBusy={animationBusy} onError={setError}/>{isOpening&&openingPortrait&&<OpeningPortrait source={openingPortrait} side={Math.max(bounds.width,bounds.height)/2}/>}{isOpening&&!openingPortrait&&<span className="native-engine-loading" role="status">Loading</span>}</div>}
  {!initialState&&error&&<p className="native-startup-error" role="alert">{error}</p>}
  {shareItem&&<ShareDot key={shareItem.id} item={shareItem} creator={shareKeys[shareItem.id]?.creator??''} published={Boolean(shareKeys[shareItem.id]?.published)} onShare={share} onRemove={()=>removePublic(shareItem.id)} onClose={()=>setShareItem(null)} onViewCommunity={viewSharedDot}/>}
  {PHOTO_DOT_EXPERIMENT&&PhotoDot&&photoOpen&&<Suspense fallback={null}><PhotoDot onClose={()=>setPhotoOpen(false)} onCreate={state=>{clearTimeout(colorTimer.current);pendingTint.current=null;currentId.current=null;setName('dot');setPhotoOpen(false);openAppearance(state);}}/></Suspense>}
 </main>;
}
