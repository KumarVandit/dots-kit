import {useRef,type KeyboardEvent} from 'react';

export type LibraryTab='saved'|'community'|'characters';
const TABS=[['saved','Saved'],['community','Community'],['characters','Characters']] as const;

export function LibraryTabs({value,onChange}:{value:LibraryTab;onChange(value:LibraryTab):void}){
  const buttons=useRef<(HTMLButtonElement|null)[]>([]);
  function select(index:number){onChange(TABS[index][0]);buttons.current[index]?.focus();buttons.current[index]?.scrollIntoView({block:'nearest',inline:'nearest'});}
  function keyDown(event:KeyboardEvent,index:number){
    const next=event.key==='ArrowRight'?(index+1)%TABS.length:event.key==='ArrowLeft'?(index+TABS.length-1)%TABS.length:event.key==='Home'?0:event.key==='End'?TABS.length-1:null;
    if(next===null)return;event.preventDefault();select(next);
  }
  return <div className="native-tabs native-library-tabs" role="tablist" aria-label="Character collections">{TABS.map(([id,label],index)=><button key={id} ref={element=>{buttons.current[index]=element;}} id={`library-tab-${id}`} role="tab" aria-selected={value===id} aria-controls={`library-panel-${id}`} tabIndex={value===id?0:-1} onKeyDown={event=>keyDown(event,index)} onClick={()=>onChange(id)}>{label}</button>)}</div>;
}
