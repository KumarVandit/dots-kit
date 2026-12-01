import {Children,useEffect,type ReactNode} from 'react';
import {LibraryTabs,type LibraryTab} from './LibraryTabs.js';
import {useCategoryPager} from './useCategoryPager.js';

const PAGES:LibraryTab[]=['saved','community','characters'];

/** Keep each collection mounted, including its scroll position, during swipes. */
export function LibraryPager({value,onChange,onMotionChange,children}:{value:LibraryTab;onChange(value:LibraryTab):void;onMotionChange(moving:boolean):void;children:ReactNode}){
  const index=PAGES.indexOf(value);
  const pager=useCategoryPager(index,next=>onChange(PAGES[next]),PAGES.length,onMotionChange);
  useEffect(()=>{
    // Sharing can navigate here from outside the pager. Gesture updates already
    // publish this index and must never interrupt their own drag or spring.
    if(pager.ref.current?.dataset.page!==String(index))pager.goTo(index);
  },[index,pager.goTo]);
  return <>
    <LibraryTabs value={value} onChange={next=>pager.goTo(PAGES.indexOf(next))}/>
    <div ref={pager.ref} className="native-options-pager native-library-pager" role="group" aria-label="Character collections content" tabIndex={-1}>
      <div ref={pager.trackRef} className="native-options-track">
        {Children.toArray(children).map((page,index)=><div className="native-options-page" key={PAGES[index]}>{page}</div>)}
      </div>
    </div>
  </>;
}
