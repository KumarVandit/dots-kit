import {useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {Dot,type DotHandle} from '../src/react.js';
function Example(){
 const dot=useRef<DotHandle>(null),[mounted,setMounted]=useState(true),[status,setStatus]=useState('Loading');
 return <main>{mounted&&<Dot ref={dot} preset="blue_beret" onReady={()=>setStatus('Ready')} onError={setStatus}/>}<nav aria-label="SDK example controls"><button disabled={status==='Loading'||!mounted} onClick={()=>{void dot.current?.color('#42B8A5').catch(error=>setStatus(error.message));}}>Custom color</button><button disabled={!mounted} onClick={()=>dot.current?.setView({mode:'orbit',zoom:1.2})}>Orbit</button><button onClick={()=>{setMounted(false);setStatus('Removed');}}>Remove</button></nav><p role="status">{status}</p></main>;
}
createRoot(document.querySelector('#root')!).render(<Example/>);
