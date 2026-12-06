import {useEffect,useId,useRef,useState} from 'react';
import {normalizeCreator,CommunityHandleConflict,readShareKeys,type ExistingCommunityDot} from '../community.js';
import {normalizeCharacterName} from './character-names.js';
import type {SavedCharacter} from './library.js';

export function ShareDot({item,creator,published,onShare,onRemove,onClose,onViewCommunity}:{item:SavedCharacter;creator:string;published:boolean;onShare(creator:string,name:string,replaceId?:string):Promise<string>;onRemove():Promise<void>;onClose():void;onViewCommunity():void}){
  const dialog=useRef<HTMLDialogElement>(null),heading=useRef<HTMLHeadingElement>(null),title=useId(),description=useId();
  const [name,setName]=useState(item.name),[sharedName,setSharedName]=useState(item.name);
  const [handle,setHandle]=useState(creator),[busy,setBusy]=useState(false),[error,setError]=useState(''),[shared,setShared]=useState(false);
  const [replacement,setReplacement]=useState<ExistingCommunityDot|null>(null);
  useEffect(()=>{const element=dialog.current,opener=document.activeElement;if(!element)return;element.showModal();heading.current?.focus({preventScroll:true});return()=>{element.close();if(opener instanceof HTMLElement&&opener.isConnected)opener.focus({preventScroll:true});};},[]);
  useEffect(()=>{if(shared||replacement)heading.current?.focus({preventScroll:true});},[shared,replacement]);
  async function submit(remove=false,replaceId?:string){setError('');setBusy(true);try{if(remove){await onRemove();onClose();}else{const publishedName=await onShare(normalizeCreator(handle),normalizeCharacterName(name,item.name),replaceId);setSharedName(publishedName);setShared(true);setReplacement(null);setBusy(false);}}catch(error){if(error instanceof CommunityHandleConflict){const owned=Object.values(readShareKeys()).some(key=>key.id===error.existing.id);if(owned)setReplacement(error.existing);else setError(`@${error.existing.creator} already has a public dot. Use the browser that shared it to replace it.`);}else setError(error instanceof Error?error.message:'Could not share this dot.');setBusy(false);}}
  return <dialog ref={dialog} className="native-share-dialog" aria-labelledby={title} aria-describedby={description} onCancel={event=>{event.preventDefault();if(!busy)onClose();}} onClick={event=>{if(event.target===event.currentTarget&&!busy){const r=event.currentTarget.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)onClose();}}}>
    <img className="native-share-portrait" src={item.thumbnail} alt=""/>
    <h2 ref={heading} id={title} tabIndex={-1} autoFocus>{shared?'Shared with everyone':replacement?'Replace your public dot?':published?'Update your public dot?':'Share your dot?'}</h2>
    <p id={description}>{shared?`${sharedName} is now in the Community gallery. Anyone can discover it and customize a copy.`:replacement?`@${replacement.creator} already shared ${replacement.displayName??replacement.name}. Replace it with ${name.trim()||item.name}? Your saved characters will stay in your library.`:'Choose a name for Community, or keep this one. Your X handle is optional. Manage sharing from this browser.'}</p>
    {shared?<div className="native-share-actions"><button className="native-save" onClick={onViewCommunity}>View in Community</button><button className="native-text-button" onClick={onClose}>Done</button></div>:replacement?<div className="native-share-actions">{error&&<p className="native-error" role="alert">{error}</p>}<button className="native-save" disabled={busy} onClick={()=>void submit(false,replacement.id)}>{busy?'Replacing…':'Replace public dot'}</button><button className="native-text-button" disabled={busy} onClick={()=>{setReplacement(null);setError('');}}>Keep previous dot</button></div>:<form onSubmit={event=>{event.preventDefault();void submit();}}>
      <label htmlFor={`${title}-name`}>Name <span>(optional)</span></label>
      <input id={`${title}-name`} name="characterName" value={name} onChange={event=>setName(event.target.value)} placeholder={item.name} autoComplete="off" autoCapitalize="words" spellCheck={false} maxLength={32} disabled={busy}/>
      <label htmlFor={`${title}-x`}>X handle <span>(optional)</span></label>
      <input id={`${title}-x`} value={handle} onChange={event=>setHandle(event.target.value)} placeholder="@yourname" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={80} disabled={busy}/>
      {error&&<p className="native-error" role="alert">{error}</p>}
      <button className="native-save" type="submit" disabled={busy}>{busy?'Saving…':published?'Update public dot':'Share publicly'}</button>
      <button className="native-text-button" type="button" disabled={busy} onClick={onClose}>{published?'Not now':'Keep private'}</button>
      {published&&<button className="native-text-button native-unshare" type="button" disabled={busy} onClick={()=>void submit(true)}>Remove from community</button>}
    </form>}
  </dialog>;
}
