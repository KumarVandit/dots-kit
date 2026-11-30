import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { addSavedColor, DEFAULT_CUSTOM_COLOR, hexToHSV, hsvToHex, normalizeHex, readSavedColors, removeSavedColor, SAVED_COLORS_KEY, writeSavedColors, type HSV } from './colors.js';

export interface ColorPaletteProps {
  options: {id:string; title:string; color:string; selected:boolean}[];
  onSelect(id:string):void;
  value: string;
  disabled?: boolean;
  inactive?: boolean;
  label: string;
  onChange?: (hex:string)=>void;
}
const COLORS_CHANGED = 'dots-kit:colors-change';
const clamp = (value: number) => Math.max(0, Math.min(1, value));

/** One scrollable swatch row for built-in and saved colors. */
export function ColorPalette({options,onSelect,value,disabled=false,inactive=false,label,onChange}:ColorPaletteProps) {
  const normalized = normalizeHex(value) ?? DEFAULT_CUSTOM_COLOR;
  const [colors, setColors] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const [editingColor,setEditingColor]=useState<string|null>(null);
  const palette=useRef<HTMLDivElement>(null);
  const wheel=useRef<HTMLButtonElement>(null);
  const [hsv, setHSV] = useState(() => hexToHSV(normalized));
  const [text, setText] = useState(normalized);
  const [position, setPosition] = useState({ left: 0, top: 0 });
  const trigger = useRef<HTMLButtonElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const square = useRef<HTMLDivElement>(null);
  const emitted = useRef<string | null>(null);
  const id = useId();
  const hex = hsvToHex(hsv);
  useEffect(()=>{if(inactive)setOpen(false);},[inactive]);

  useEffect(() => {
    const sync = () => setColors(readSavedColors());
    const storage = (event: StorageEvent) => { if (event.key === SAVED_COLORS_KEY || event.key === null) sync(); };
    sync();
    window.addEventListener(COLORS_CHANGED, sync);
    window.addEventListener('storage', storage);
    return () => { window.removeEventListener(COLORS_CHANGED, sync); window.removeEventListener('storage', storage); };
  }, []);

  useEffect(() => {
    // Preserve the selected hue at black/white instead of snapping to red after
    // the controlled value comes back from the native renderer.
    if (normalized !== emitted.current) { setHSV(hexToHSV(normalized)); setText(normalized); }
  }, [normalized]);

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const anchor = trigger.current?.getBoundingClientRect(), box = popover.current?.getBoundingClientRect();
      if (!anchor || !box) return;
      const margin = 12;
      const left = Math.max(margin, Math.min(window.innerWidth - box.width - margin, anchor.right - box.width));
      const below = anchor.bottom + 8;
      const top = Math.max(margin, Math.min(window.innerHeight - box.height - margin, below + box.height <= window.innerHeight - margin ? below : anchor.top - box.height - 8));
      setPosition({ left, top });
    };
    place(); square.current?.focus();
    window.addEventListener('resize', place); window.addEventListener('scroll', place, true);
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: globalThis.PointerEvent) => {
      const target = event.target as Node;
      if (!popover.current?.contains(target) && !trigger.current?.contains(target)) setOpen(false);
    };
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault(); event.stopPropagation(); setOpen(false); trigger.current?.focus();
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', escape, true);
    return () => { document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', escape, true); };
  }, [open]);

  function apply(next: HSV, updateText = true) {
    setHSV(next);
    const color = hsvToHex(next);
    emitted.current = color;
    if (updateText) setText(color);
    onChange?.(color);
  }
  function persist(next: string[]) {
    setColors(writeSavedColors(next));
    window.dispatchEvent(new Event(COLORS_CHANGED));
  }
  function point(event: PointerEvent<HTMLDivElement>) {
    if (!onChange) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    event.preventDefault();
    apply({ ...hsv, s: clamp((event.clientX - bounds.left) / bounds.width), v: 1 - clamp((event.clientY - bounds.top) / bounds.height) });
  }
  function squareKey(event: KeyboardEvent<HTMLDivElement>) {
    if (!onChange || event.altKey || event.metaKey || event.ctrlKey) return;
    const step = event.shiftKey ? .1 : .01;
    const changes: Record<string, HSV> = {
      ArrowLeft: { ...hsv, s: clamp(hsv.s - step) }, ArrowRight: { ...hsv, s: clamp(hsv.s + step) },
      ArrowDown: { ...hsv, v: clamp(hsv.v - step) }, ArrowUp: { ...hsv, v: clamp(hsv.v + step) },
      Home: { ...hsv, s: 0 }, End: { ...hsv, s: 1 },
    };
    if (changes[event.key]) { event.preventDefault(); event.stopPropagation(); apply(changes[event.key]); }
  }

  function close() {
    setOpen(false);
    requestAnimationFrame(()=>{
      const target=trigger.current?.isConnected?trigger.current:palette.current?.querySelector<HTMLButtonElement>('.native-swatch');target?.focus();
    });
  }
  function edit(button:HTMLButtonElement,color:string) {
    if(!onChange)return;
    trigger.current=button;setEditingColor(color);setHSV(hexToHSV(color));setText(color);setOpen(true);
  }
  useLayoutEffect(()=>{
    if(open)return;
    const row=palette.current,selected=row?.querySelector<HTMLButtonElement>('[aria-pressed="true"]');
    if(!row||!selected)return;
    const bounds=row.getBoundingClientRect(),item=selected.getBoundingClientRect();
    if(item.left<bounds.left+8)row.scrollLeft+=item.left-bounds.left-8;
    else if(item.right>bounds.right-8)row.scrollLeft+=item.right-bounds.right+8;
  },[normalized,colors,open]);
  useEffect(()=>{
    const row=palette.current;if(!row)return;
    const wheel=(event:WheelEvent)=>{
      if(event.ctrlKey||Math.abs(event.deltaX)>=Math.abs(event.deltaY))return;
      const next=Math.max(0,Math.min(row.scrollWidth-row.clientWidth,row.scrollLeft+event.deltaY));
      if(next!==row.scrollLeft){event.preventDefault();row.scrollLeft=next;}
    };
    row.addEventListener('wheel',wheel,{passive:false});return()=>row.removeEventListener('wheel',wheel);
  },[]);
  const known=new Set(options.map(option=>normalizeHex(option.color)));
  const custom=onChange?colors.filter(color=>!known.has(color)):[];
  if(onChange&&!known.has(normalized)&&!custom.includes(normalized))custom.push(normalized);
  const swatchKey=JSON.stringify([Boolean(onChange),options.map(option=>option.id),custom]);
  useLayoutEffect(()=>{
    const row=palette.current;if(!row)return;
    let frame=0;
    const update=()=>{
      frame=0;
      const bounds=row.getBoundingClientRect(),overflowing=row.scrollWidth>row.clientWidth;
      // At rest the end swatch centers are 28px from the edge. Start inside
      // that inset, so scrolling into the 24px band has no activation jump.
      const updates=[...row.querySelectorAll<HTMLElement>('.native-swatch')].map(swatch=>{
        const box=swatch.getBoundingClientRect(),center=(box.left+box.right)/2;
        const proximity=overflowing?clamp(1-Math.min(center-bounds.left,bounds.right-center)/24):0;
        const softness=proximity*proximity*(3-2*proximity);
        return {swatch,blur:`${(softness*3).toFixed(3)}px`};
      });
      for(const {swatch,blur} of updates){
        if(swatch.style.getPropertyValue('--swatch-blur')!==blur)swatch.style.setProperty('--swatch-blur',blur);
      }
    };
    const schedule=()=>{if(!frame)frame=requestAnimationFrame(update);};
    update();row.addEventListener('scroll',schedule,{passive:true});
    const observer=new ResizeObserver(schedule);observer.observe(row);
    return()=>{row.removeEventListener('scroll',schedule);observer.disconnect();cancelAnimationFrame(frame);};
  },[swatchKey]);
  const anySelected=options.some(option=>option.selected);
  return <>
    <div className="native-palette-viewport">
    <div className="native-palette-clip">
    <div ref={palette} className="native-palette" role="group" aria-label={label} onKeyDown={event=>{
      const buttons=[...event.currentTarget.querySelectorAll<HTMLButtonElement>('.native-swatch')],index=buttons.indexOf(event.target as HTMLButtonElement);
      if(index<0||!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
      event.preventDefault();const next=event.key==='Home'?0:event.key==='End'?buttons.length-1:(index+(event.key==='ArrowRight'?1:-1)+buttons.length)%buttons.length;
      buttons[next]?.focus();buttons[next]?.scrollIntoView({block:'nearest',inline:'nearest'});
    }}>
      {onChange&&<button ref={wheel} type="button" className="native-swatch" disabled={disabled} tabIndex={inactive?-1:0}
        aria-label={`Choose custom ${label.toLowerCase()}`} title="Choose a custom color" aria-haspopup="dialog"
        aria-expanded={open&&trigger.current===wheel.current} aria-controls={open&&trigger.current===wheel.current?id:undefined}
        onClick={event=>edit(event.currentTarget,normalized)}>
        <span className="native-swatch-clip"><span className="native-swatch-fill native-swatch-wheel"/></span>
      </button>}
      {options.map(option=>{
        const selected=option.selected||(!anySelected&&normalizeHex(option.color)===normalized);
        return <button key={option.id} type="button" className={`native-swatch${selected?' is-selected':''}`} aria-label={option.title} aria-pressed={selected} tabIndex={inactive?-1:0}
          title={selected&&onChange?`Edit ${option.title} color`:option.title} disabled={disabled}
          onClick={event=>{if(selected&&onChange)edit(event.currentTarget,normalized);else onSelect(option.id);}}
          onContextMenu={event=>{if(onChange){event.preventDefault();edit(event.currentTarget,normalizeHex(option.color)??normalized);}}}
        ><span className="native-swatch-clip"><span className="native-swatch-fill" style={{backgroundColor:option.color}}/></span></button>;
      })}
      {custom.map(color=><button key={color} type="button" className={`native-swatch${normalized===color?' is-selected':''}`} aria-label={normalized===color?`Edit color ${color}`:`Use color ${color}`} aria-pressed={normalized===color} tabIndex={inactive?-1:0}
        title={normalized===color?`Edit color ${color}`:color} disabled={disabled}
        onClick={event=>{if(normalized===color)edit(event.currentTarget,color);else {emitted.current=color;onChange?.(color);}}}
        onContextMenu={event=>{event.preventDefault();edit(event.currentTarget,color);}}
      ><span className="native-swatch-clip"><span className="native-swatch-fill" style={{backgroundColor:color}}/></span></button>)}
    </div>
    </div>
    </div>
    {open && !inactive && createPortal(<div ref={popover} id={id} className="native-color-popover" role="dialog" aria-label={`${label} picker`} style={position} onKeyDown={event => event.stopPropagation()}>
      <div className="native-color-popover-header"><span>{label}</span><button type="button" aria-label="Close color picker" onClick={() => { close(); }}>×</button></div>
      <div ref={square} className="native-color-square" role="slider" tabIndex={onChange ? 0 : -1} aria-label={`${label} saturation and brightness`} aria-describedby={`${id}-hint`} aria-disabled={!onChange} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(hsv.s * 100)} aria-valuetext={`Saturation ${Math.round(hsv.s * 100)}%, brightness ${Math.round(hsv.v * 100)}%`} style={{ backgroundColor: hsvToHex({ h: hsv.h, s: 1, v: 1 }) }} onPointerDown={event => {
        if (!event.isPrimary || event.button !== 0 || !onChange) return;
        event.currentTarget.setPointerCapture(event.pointerId); point(event);
      }} onPointerMove={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) point(event); }} onPointerUp={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); }} onPointerCancel={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); }} onKeyDown={squareKey}>
        <span className="native-color-square-cursor" style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, backgroundColor: hex }} />
      </div>
      <span id={`${id}-hint`} className="native-color-sr-only">Left and right adjust saturation. Up and down adjust brightness. Hold Shift for larger steps.</span>
      <label className="native-color-hue-label"><span className="native-color-sr-only">{label} hue</span><input className="native-color-hue" aria-label={`${label} hue`} type="range" min={0} max={360} step={1} value={hsv.h} disabled={!onChange} onChange={event => apply({ ...hsv, h: Number(event.target.value) })} /></label>
      <div className="native-color-value-row"><span className="native-color-value-preview" style={{ backgroundColor: hex }} /><label className="native-color-hex-label"><span className="native-color-sr-only">{label} hex</span><input aria-label={`${label} hex`} value={text} maxLength={7} spellCheck={false} autoComplete="off" disabled={!onChange} aria-invalid={!normalizeHex(text)} onChange={event => {
        setText(event.target.value);
        const color = normalizeHex(event.target.value);
        if (color) apply(hexToHSV(color), false);
      }} onBlur={() => setText(normalizeHex(text) ?? hex)} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); setText(normalizeHex(text) ?? hex); } }} /></label></div>
      <button className="native-color-save" type="button" disabled={!onChange || !normalizeHex(text)} onClick={() => { persist(addSavedColor(editingColor?removeSavedColor(readSavedColors(),editingColor):readSavedColors(),hex)); close(); }}>Save color</button>
      {editingColor && colors.includes(editingColor) && <button className="native-color-delete" type="button" onClick={()=>{
        persist(removeSavedColor(readSavedColors(),editingColor));
        if(normalized===editingColor && !options.some(option=>normalizeHex(option.color)===editingColor) && options[0])onSelect(options[0].id);
        close();
      }}>Delete color</button>}
    </div>, document.body)}
  </>;
}
