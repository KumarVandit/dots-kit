import {useEffect,useId,useRef,useState} from 'react';
import './photo.css';
import {matchPhoto} from './photo-match-client.js';
import {photoDotAppearance,type PhotoStyle} from './photo-match.js';

export function PhotoDot({onCreate,onClose}:{onCreate(state:Uint8Array):void;onClose():void}){
 const dialog=useRef<HTMLDialogElement>(null),heading=useRef<HTMLHeadingElement>(null),input=useRef<HTMLInputElement>(null),image=useRef<HTMLImageElement>(null),capture=useRef<AbortController>(undefined),id=useId();
 const [photo,setPhoto]=useState<string>(),[style,setStyle]=useState<PhotoStyle>('simple'),[ready,setReady]=useState(false),[busy,setBusy]=useState(false),[stage,setStage]=useState(''),[error,setError]=useState('');
 useEffect(()=>{const element=dialog.current,opener=document.activeElement;if(!element)return;element.showModal();heading.current?.focus({preventScroll:true});return()=>{capture.current?.abort();element.close();if(opener instanceof HTMLElement&&opener.isConnected)opener.focus({preventScroll:true});};},[]);
 useEffect(()=>()=>{if(photo)URL.revokeObjectURL(photo);},[photo]);
 function choose(file?:File){if(!file)return;capture.current?.abort();setBusy(false);setError('');setReady(false);
  if(!['image/jpeg','image/png','image/webp','image/avif'].includes(file.type)){setError('Choose a JPG, PNG, WebP, or AVIF photo.');return;}
  if(file.size>15*1024*1024){setError('Choose a photo smaller than 15 MB.');return;}
  setPhoto(URL.createObjectURL(file));
 }
 async function create(){if(!image.current||!ready||busy)return;const controller=capture.current=new AbortController();setBusy(true);setError('');setStage('Preparing photo matcher…');
  try{const match=await matchPhoto(image.current,controller.signal,setStage);if(!controller.signal.aborted)onCreate(photoDotAppearance(match,style));}
  catch(error){if(!controller.signal.aborted){setError(error instanceof Error?error.message:'Could not match this photo.');setBusy(false);setStage('');}}
 }
 return <dialog ref={dialog} className="native-share-dialog native-photo-dialog" aria-labelledby={id} aria-describedby={`${id}-description`} onCancel={event=>{event.preventDefault();onClose();}} onClick={event=>{if(event.target===event.currentTarget){const r=event.currentTarget.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)onClose();}}}>
  <h2 id={id} ref={heading} tabIndex={-1}>Make a dot from a photo</h2>
  <p id={`${id}-description`}>A shape and palette inspired by your photo. Everything stays editable.</p>
  <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,image/avif" hidden aria-label="Portrait photo" onChange={event=>{choose(event.target.files?.[0]);event.target.value='';}}/>
  <button type="button" className="native-photo-file" disabled={busy} onClick={()=>input.current?.click()} onDragOver={event=>event.preventDefault()} onDrop={event=>{event.preventDefault();if(!busy)choose(event.dataTransfer.files[0]);}} aria-label={photo?'Choose another photo':'Choose a photo'}>
   {photo?<img ref={image} src={photo} alt="Your selected portrait" onLoad={event=>{const img=event.currentTarget;if(img.naturalWidth*img.naturalHeight>40000000){setError('Choose a smaller photo, up to 40 megapixels.');setReady(false);}else setReady(true);}} onError={()=>{setReady(false);setError('This photo could not be opened. Try a JPG, PNG, or WebP.');}}/>:<span>Choose a photo</span>}
  </button>
  <p className="native-photo-privacy">Your photo stays on this device.</p>
  <fieldset className="native-photo-styles" disabled={busy}><legend>Style</legend><div>{(['simple','playful','classic'] as const).map(value=><button key={value} type="button" aria-pressed={style===value} onClick={()=>setStyle(value)}>{value[0].toUpperCase()+value.slice(1)}</button>)}</div></fieldset>
  {error&&<p className="native-error" role="alert">{error}</p>}
  <p className="native-photo-status" role="status" aria-live="polite">{busy?stage:' '}</p>
  <div className="native-share-actions"><button className="native-save" type="button" disabled={!ready||busy} onClick={()=>void create()}>{busy?'Making dot…':'Make dot'}</button><button className="native-text-button" type="button" onClick={onClose}>Cancel</button></div>
 </dialog>;
}
