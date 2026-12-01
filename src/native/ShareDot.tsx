import {useEffect,useId,useRef,useState} from 'react';
import {normalizeCreator} from '../community.js';
import type {SavedCharacter} from './library.js';

export function ShareDot({item,creator,published,onShare,onRemove,onClose,onViewCommunity}:{item:SavedCharacter;creator:string;published:boolean;onShare(creator:string):Promise<void>;onRemove():Promise<void>;onClose():void;onViewCommunity():void}){
  const dialog=useRef<HTMLDialogElement>(null),heading=useRef<HTMLHeadingElement>(null),title=useId(),description=useId();
  const [handle,setHandle]=useState(creator),[busy,setBusy]=useState(false),[error,setError]=useState(''),[shared,setShared]=useState(false);
  useEffect(()=>{const element=dialog.current,opener=document.activeElement;if(!element)return;element.showModal();heading.current?.focus({preventScroll:true});return()=>{element.close();if(opener instanceof HTMLElement&&opener.isConnected)opener.focus({preventScroll:true});};},[]);
  useEffect(()=>{if(shared)heading.current?.focus({preventScroll:true});},[shared]);
  async function submit(remove=false){setError('');setBusy(true);try{if(remove){await onRemove();onClose();}else{await onShare(normalizeCreator(handle));setShared(true);setBusy(false);}}catch(error){setError(error instanceof Error?error.message:'Could not share this dot.');setBusy(false);}}
  return <dialog ref={dialog} className="native-share-dialog" aria-labelledby={title} aria-describedby={description} onCancel={event=>{event.preventDefault();if(!busy)onClose();}} onClick={event=>{if(event.target===event.currentTarget&&!busy){const r=event.currentTarget.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)onClose();}}}>
    <img className="native-share-portrait" src={item.thumbnail} alt=""/>
    <h2 ref={heading} id={title} tabIndex={-1} autoFocus>{shared?'Shared with everyone':published?'Update your public dot?':`Share ${item.name}?`}</h2>
    <p id={description}>{shared?`${item.name} is now in the Community gallery. Anyone can discover it and customize a copy.`:'Show your dot in the community gallery. Your X handle is optional. Manage sharing from this browser.'}</p>
    {shared?<div className="native-share-actions"><button className="native-save" onClick={onViewCommunity}>View in Community</button><button className="native-text-button" onClick={onClose}>Done</button></div>:<form onSubmit={event=>{event.preventDefault();void submit();}}>
      <label htmlFor={`${title}-x`}>X handle <span>(optional)</span></label>
      <input id={`${title}-x`} value={handle} onChange={event=>setHandle(event.target.value)} placeholder="@yourname" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={80} disabled={busy}/>
      {error&&<p className="native-error" role="alert">{error}</p>}
      <button className="native-save" type="submit" disabled={busy}>{busy?'Saving…':published?'Update public dot':'Share publicly'}</button>
      <button className="native-text-button" type="button" disabled={busy} onClick={onClose}>{published?'Not now':'Keep private'}</button>
      {published&&<button className="native-text-button native-unshare" type="button" disabled={busy} onClick={()=>void submit(true)}>Remove from community</button>}
    </form>}
  </dialog>;
}
