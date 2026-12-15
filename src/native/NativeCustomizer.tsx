import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import './native.css';
import {ColorPalette} from './ColorPalette.js';
import {readCustomColor,readHistoricalBodyColor} from './custom-colors.js';
import {useCategoryPager} from './useCategoryPager.js';
import {PreparationScheduler} from './preparation-scheduler.js';
import {pickerArtwork} from './picker-artwork.js';

export interface NativeOption {
  id: string;
  title: string;
  slot: string;
  selected: boolean;
  available: boolean;
  thumbnail?: string;
  color?: string;
  colors?: { id: string; title: string; color: string }[];
  colorOverride?: string;
}

export interface NativePreview {
  state: Uint8Array;
  catalog: NativeOption[][];
  presets: { id: string; title: string; thumbnail?: string | null }[];
  depth: number;
}

export interface NativeCommand {
  action: string;
  category?: number;
  value?: string | number;
  accessory?: string;
}

export interface NativeCustomizerProps {
  animation?: string;
  animationStatus?: string;
  onAnimationChange?: (animation: string) => void;
  onPrepare?: (category:number,value?:string) => void;
  onCustomColor?: (hex:string,target:'body'|{accessory:string})=>void;
  savedMessage?: string;
  preview: NativePreview | null;
  name: string;
  onNameChange: (name: string) => void;
  onCommand: (command: NativeCommand) => void;
  onSave: () => void;
  saving?: boolean;
  onClose: () => void;
  onBrowsePresets: () => void;
  renderer: ReactNode;
  busy: boolean;
  error: string;
}

type NativeCategory = 0 | 2 | 3 | 4 | 5;
type ThumbnailCategory = 'eyes' | 'eyewear' | 'accessory';
type ThumbnailRequest = { shape: string; category: ThumbnailCategory; option: string; dark: boolean; signal?: AbortSignal; priority?: boolean };
type ThumbnailImage = { draw: (canvas: HTMLCanvasElement) => void };
interface ThumbnailProvider { load: (request: ThumbnailRequest) => Promise<ThumbnailImage | null>; }

const CATEGORIES: { id: NativeCategory; title: string }[] = [
  { id: 0, title: 'Shape' }, { id: 2, title: 'Eyes' },
  { id: 3, title: 'Glasses' }, { id: 4, title: 'Accessories' },
  { id: 5, title: 'Motion' },
];
const ANIMATIONS = [
  ['signature','Character move'],['wave','Wave'],['working','Working'],['searching','Searching'],
  ['creating','Creating'],['thinking','Thinking'],['payment','Payment'],['needs-input','Needs input'],
  ['ready','Ready'],['paused','Paused'],['error','Error'],['idle','Idle'],
] as const;
const THUMBNAIL_CATEGORIES = { 2: 'eyes', 3: 'eyewear', 4: 'accessory' } as const;

const thumbnails: ThumbnailProvider = { load: request => pickerArtwork().then(provider => provider.load(request)) };

function NativeThumbnail({ provider, shape, category, option, active }: {
  provider: ThumbnailProvider;
  shape: string;
  category: ThumbnailCategory;
  option: NativeOption;
  active: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'missing'>('loading');
  useEffect(() => {
    const controller = new AbortController();
    let current = true;
    // Keep the previous thumbnail visible until its replacement is decoded.
    void provider.load({ shape, category, option: option.id || 'none', dark: true, signal: controller.signal, priority: active }).then(image => {
      if (!current || !canvas.current) return;
      if (!image) { setStatus('missing'); return; }
      canvas.current.width = canvas.current.height = Math.round(94 * window.devicePixelRatio);
      image.draw(canvas.current);
      setStatus('ready');
    }).catch(() => { if (current) setStatus('missing'); });
    return () => { current = false; controller.abort(); };
  }, [provider, shape, category, option.id, active]);
  return <span className="native-thumbnail" aria-hidden="true">
    <canvas ref={canvas} className={status === 'ready' ? 'native-thumbnail-canvas' : 'native-thumbnail-canvas native-hidden'} />
    {status === 'loading' && <span className="native-thumbnail-loading" />}
    {status === 'missing' && <span className="native-option-fallback">{option.title}</span>}
  </span>;
}

/** Catalog-driven controls with a split character preview. */
export function NativeCustomizer({ preview, name, onNameChange, onCommand, onSave, onClose, onBrowsePresets, renderer, busy, saving=false, error, onCustomColor, savedMessage, animation='signature', animationStatus, onAnimationChange, onPrepare }: NativeCustomizerProps) {
  const categories = onAnimationChange ? CATEGORIES : CATEGORIES.slice(0,-1);
  const [category, setCategory] = useState<NativeCategory>(0);
  const prepareRef = useRef(onPrepare); prepareRef.current = onPrepare;
  // The pager already waits for its spring to finish. A short quiet period is
  // enough here; the renderer also gates fitting on idle input and readiness.
  const [preparation] = useState(() => new PreparationScheduler((category,value) => prepareRef.current?.(category,value),100));
  useEffect(() => () => preparation.clear(), [preparation]);
  const categoryIndex = categories.findIndex(tab => tab.id === category);
  const pager = useCategoryPager(categoryIndex, index => setCategory(categories[index].id), categories.length, moving => preparation.interaction(moving));
  const tabs = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    const row = tabs.current;
    if (!row) return;
    const wheel = (event: WheelEvent) => {
      // Horizontal trackpad gestures stay native; ordinary mouse wheels also
      // move the tab strip when there is hidden content in that direction.
      if (event.ctrlKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? row.clientWidth : 1;
      const next = Math.max(0, Math.min(row.scrollWidth - row.clientWidth, row.scrollLeft + event.deltaY * unit));
      if (next !== row.scrollLeft) { event.preventDefault(); row.scrollLeft = next; }
    };
    row.addEventListener('wheel', wheel, { passive: false });
    return () => row.removeEventListener('wheel', wheel);
  }, []);
  useLayoutEffect(() => {
    const row = tabs.current;
    if (!row) return;
    const reveal = () => {
      const selected = row.querySelector<HTMLButtonElement>('[aria-selected="true"]');
      if (!selected) return;
      const bounds = row.getBoundingClientRect(), item = selected.getBoundingClientRect();
      if (item.left < bounds.left) row.scrollLeft += item.left - bounds.left;
      else if (item.right > bounds.right) row.scrollLeft += item.right - bounds.right;
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(row);
    return () => observer.disconnect();
  }, [category]);
  const catalog = preview?.catalog ?? [];
  const selectedShape = catalog[0]?.find(option => option.selected)?.id ?? '';
  const customBodyColor = preview ? readCustomColor(preview.state,'body') : null;
  const bodyColor = customBodyColor ?? catalog[1]?.find(option => option.selected)?.color ?? (preview?readHistoricalBodyColor(preview.state):null) ?? undefined;
  const selectedAccessory = catalog[4]?.find(option => option.selected);
  const selectedAccessories = (catalog[4] ?? []).filter(option => option.selected);
  const disabled = busy || !preview;
  useEffect(()=>{
    preparation.request(!disabled?category:-1);
  },[category,disabled,preview?.state]);
  useEffect(()=>{if(category===5&&!disabled)onPrepare?.(5,'@intent');},[category,disabled,preview?.state]);

  function changeCategory(event: KeyboardEvent<HTMLDivElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    const index = categories.findIndex(tab => tab.id === category);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? categories.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + categories.length) % categories.length;
    event.preventDefault();
    pager.goTo(next, true);
    tabs.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus({ preventScroll: true });
  }

  return <section className="native-customizer" aria-label="Customize character" aria-busy={busy&&Boolean(preview)} onScrollCapture={()=>preparation.defer()} onKeyDown={event => { if (event.key === 'Escape'&&!saving) onClose(); }}>
    <div className="native-controls">
      <div className="native-controls-header">
        {<button className="native-icon-button" type="button" aria-label="Back to characters" disabled={saving} onClick={onBrowsePresets}>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M19 12H5m7-7-7 7 7 7" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>}
        <div ref={tabs} className="native-tabs" role="tablist" aria-label="Character features" onKeyDown={changeCategory}>
          {categories.map((tab,index) => <button key={tab.id} id={`${id}-${tab.id}-tab`} role="tab" type="button" aria-selected={category === tab.id} aria-controls={`${id}-${tab.id}`} tabIndex={category === tab.id ? 0 : -1} onClick={() => pager.goTo(index)}>{tab.title}</button>)}
        </div>
      </div>
      <div ref={pager.ref} className="native-options-pager" role="group" aria-label="Character options" tabIndex={-1}>
       <div ref={pager.trackRef} className="native-options-track">
       {categories.map(tab => {
        const active=category===tab.id;
        const options=(catalog[tab.id]??[]).filter(option=>option.available||(tab.id===4&&option.selected));
        return <div key={tab.id} id={`${id}-${tab.id}`} className="native-options-page" role="tabpanel" aria-labelledby={`${id}-${tab.id}-tab`} aria-hidden={!active} tabIndex={active?0:-1}>
        <div className="native-options-scroll">
        {tab.id===5?<>
          <div className="native-option-grid native-motion-grid" role="group" aria-label="Animations">
            {ANIMATIONS.map(([value,title])=><button key={value} type="button" className={`native-option native-motion-option${animation===value?' is-selected':''}`} aria-label={title} aria-pressed={animation===value} tabIndex={active?0:-1} disabled={disabled} onClick={()=>onAnimationChange?.(value)}>{title}</button>)}
          </div>
          <p className="native-motion-hint">Used in Saved and Community. Click the character to replay.</p>
          <span className="native-color-sr-only" role="status">{animationStatus==='busy'?'The animation is still playing.':animationStatus==='unavailable'?'This animation is unavailable for this character.':animationStatus==='playing'?'Playing animation.':animationStatus==='idle'?'Animation stopped.':''}</span>
        </>:<div className="native-option-grid" role="group" aria-label={tab.title} aria-busy={busy}>
          {tab.id === 4 && <button type="button" className={`native-option${!selectedAccessory ? ' is-selected' : ''}`} aria-label="None" aria-pressed={!selectedAccessory} disabled={disabled} tabIndex={active?0:-1} onClick={() => { selectedAccessories.forEach(accessory => onCommand({ action: 'select', category: 4, value: accessory.id })); }}>{<NativeThumbnail active={active} provider={thumbnails} shape={selectedShape} category="accessory" option={{ id: 'none', title: 'None', slot: '', selected: !selectedAccessory, available: true }} />}</button>}
          {options.map(option => <button key={option.id} type="button" className={`native-option${option.selected ? ' is-selected' : ''}`} aria-label={option.title} aria-pressed={option.selected} title={option.title} disabled={disabled} tabIndex={active?0:-1} onPointerEnter={event=>{if(active&&event.pointerType==='mouse')preparation.prioritize(tab.id,option.id);}} onFocus={()=>{if(active)preparation.prioritize(tab.id,option.id);}} onPointerDown={event=>{if(active&&event.isPrimary&&event.button===0)preparation.prioritize(tab.id,option.id);}} onClick={() => onCommand({ action: 'select', category:tab.id, value: option.id })}>
            {tab.id === 0
              ? option.thumbnail
                ? <span className="native-shape-mask" aria-hidden="true" style={{ maskImage: `url("${option.thumbnail}")`, WebkitMaskImage: `url("${option.thumbnail}")`, backgroundColor: bodyColor }} />
                : <span className="native-option-fallback">{option.title}</span>
              : tab.id!==5&&<NativeThumbnail active={active} provider={thumbnails} shape={selectedShape} category={THUMBNAIL_CATEGORIES[tab.id]} option={option} />}
          </button>)}
        </div>}
        </div>
      {tab.id === 0 && preview && <div className="native-palette-region"><ColorPalette
        label="Body color" disabled={disabled} inactive={!active} value={bodyColor??'#F56BB2'} onChange={onCustomColor?hex=>onCustomColor(hex,'body'):undefined}
        options={(catalog[1] ?? []).filter(option => option.available && option.color).map(option => ({ id: option.id, title: option.title, color: option.color!, selected: option.selected && !customBodyColor }))}
        onSelect={value => onCommand({ action: 'select', category: 1, value })}
      /></div>}
      {tab.id === 4 && selectedAccessories.filter(option => option.colors?.length).map(option => <div className="native-palette-region" key={option.id}><ColorPalette
        label={`${option.title} color`} disabled={disabled} inactive={!active}
        value={(preview&&readCustomColor(preview.state,{accessory:option.id}))??option.colors?.find(c=>c.id===option.colorOverride)?.color??(option.colorOverride==='light_yellow'?'#FFD838':option.colors?.find(color=>color.id===(option.id==='three_lobe'?'pink':'charcoal'))?.color??'#242322')}
        onChange={onCustomColor?hex=>onCustomColor(hex,{accessory:option.id}):undefined}
        options={option.colors!.map(color => ({ ...color, selected: color.id === option.colorOverride && !(preview && readCustomColor(preview.state,{accessory:option.id})) }))}
        onSelect={value => onCommand({ action: 'color', accessory: option.id, value })}
      /></div>)}
       </div>;
       })}
       </div>
      </div>
      {error && <p className="native-error" role="alert">{error}</p>}
    </div>
    <div className="native-preview-panel">
      {<button className="native-icon-button native-close" type="button" aria-label="Close customizer" disabled={saving} onClick={onClose}>
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
      </button>}
      <input className="native-name" aria-label="Character name" disabled={saving} maxLength={32} value={name} onChange={event => onNameChange(event.target.value)} spellCheck={false} />
      {<div className="native-renderer" aria-busy={busy}>{renderer}</div>}
      <button className="native-save" type="button" disabled={disabled} onClick={onSave}>{saving?'Saving…':savedMessage||'Save'}</button>
    </div>
  </section>;
}
