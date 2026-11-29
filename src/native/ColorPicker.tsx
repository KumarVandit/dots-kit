import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { addSavedColor, DEFAULT_CUSTOM_COLOR, hexToHSV, hsvToHex, normalizeHex, readSavedColors, removeSavedColor, SAVED_COLORS_KEY, writeSavedColors, type HSV } from './colors.js';
import './colors.css';

export interface ColorPickerProps {
  value: string;
  disabled?: boolean;
  label: string;
  onChange(hex: string): void;
}
const COLORS_CHANGED = 'dots-kit:colors-change';
const clamp = (value: number) => Math.max(0, Math.min(1, value));

/** Saved custom colors and a matching HSV picker. */
export function ColorPicker({ value, disabled = false, label, onChange }: ColorPickerProps) {
  const normalized = normalizeHex(value) ?? DEFAULT_CUSTOM_COLOR;
  const [colors, setColors] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [hsv, setHSV] = useState(() => hexToHSV(normalized));
  const [text, setText] = useState(normalized);
  const [position, setPosition] = useState({ left: 0, top: 0 });
  const trigger = useRef<HTMLButtonElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const square = useRef<HTMLDivElement>(null);
  const emitted = useRef<string | null>(null);
  const id = useId();
  const hex = hsvToHex(hsv);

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
    onChange(color);
  }
  function persist(next: string[]) {
    setColors(writeSavedColors(next));
    window.dispatchEvent(new Event(COLORS_CHANGED));
  }
  function point(event: PointerEvent<HTMLDivElement>) {
    if (disabled) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    event.preventDefault();
    apply({ ...hsv, s: clamp((event.clientX - bounds.left) / bounds.width), v: 1 - clamp((event.clientY - bounds.top) / bounds.height) });
  }
  function squareKey(event: KeyboardEvent<HTMLDivElement>) {
    if (disabled || event.altKey || event.metaKey || event.ctrlKey) return;
    const step = event.shiftKey ? .1 : .01;
    const changes: Record<string, HSV> = {
      ArrowLeft: { ...hsv, s: clamp(hsv.s - step) }, ArrowRight: { ...hsv, s: clamp(hsv.s + step) },
      ArrowDown: { ...hsv, v: clamp(hsv.v - step) }, ArrowUp: { ...hsv, v: clamp(hsv.v + step) },
      Home: { ...hsv, s: 0 }, End: { ...hsv, s: 1 },
    };
    if (changes[event.key]) { event.preventDefault(); event.stopPropagation(); apply(changes[event.key]); }
  }

  return <div className="native-custom-colors">
    <div className="native-custom-color-row" role="group" aria-label={`Custom ${label.toLowerCase()} colors`}>
      {colors.map(color => editing
        ? <button key={color} type="button" className="native-custom-swatch native-custom-swatch-delete" style={{ '--swatch': color } as CSSProperties} aria-label={`Delete color ${color}`} title={`Delete ${color}`} disabled={disabled} onClick={() => persist(removeSavedColor(readSavedColors(), color))}><span /><span className="native-custom-delete-mark" aria-hidden="true">×</span></button>
        : <button key={color} type="button" className={`native-custom-swatch${normalized === color ? ' is-selected' : ''}`} aria-label={`Use color ${color}`} aria-pressed={normalized === color} title={color} disabled={disabled} onClick={() => { emitted.current = color; onChange(color); setHSV(hexToHSV(color)); setText(color); }}><span style={{ backgroundColor: color }} /></button>)}
      <button ref={trigger} type="button" className="native-custom-color-trigger" disabled={disabled} aria-label={`Choose custom ${label.toLowerCase()} color`} aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => {
        if (!open) { setHSV(hexToHSV(normalized)); setText(normalized); }
        setOpen(current => !current);
      }}><span aria-hidden="true">+</span> Custom</button>
      {colors.length > 0 && <button className="native-custom-color-edit" type="button" aria-pressed={editing} disabled={disabled} onClick={() => setEditing(current => !current)}>{editing ? 'Done' : 'Edit colors'}</button>}
    </div>
    {open && createPortal(<div ref={popover} id={id} className="native-color-popover" role="dialog" aria-label={`${label} color picker`} style={position} onKeyDown={event => event.stopPropagation()}>
      <div className="native-color-popover-header"><span>{label}</span><button type="button" aria-label="Close color picker" onClick={() => { setOpen(false); trigger.current?.focus(); }}>×</button></div>
      <div ref={square} className="native-color-square" role="slider" tabIndex={disabled ? -1 : 0} aria-label={`${label} saturation and brightness`} aria-describedby={`${id}-hint`} aria-disabled={disabled} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(hsv.s * 100)} aria-valuetext={`Saturation ${Math.round(hsv.s * 100)}%, brightness ${Math.round(hsv.v * 100)}%`} style={{ backgroundColor: hsvToHex({ h: hsv.h, s: 1, v: 1 }) }} onPointerDown={event => {
        if (!event.isPrimary || event.button !== 0 || disabled) return;
        event.currentTarget.setPointerCapture(event.pointerId); point(event);
      }} onPointerMove={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) point(event); }} onPointerUp={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); }} onPointerCancel={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); }} onKeyDown={squareKey}>
        <span className="native-color-square-cursor" style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, backgroundColor: hex }} />
      </div>
      <span id={`${id}-hint`} className="native-color-sr-only">Left and right adjust saturation. Up and down adjust brightness. Hold Shift for larger steps.</span>
      <label className="native-color-hue-label"><span className="native-color-sr-only">{label} hue</span><input className="native-color-hue" aria-label={`${label} hue`} type="range" min={0} max={360} step={1} value={hsv.h} disabled={disabled} onChange={event => apply({ ...hsv, h: Number(event.target.value) })} /></label>
      <div className="native-color-value-row"><span className="native-color-value-preview" style={{ backgroundColor: hex }} /><label className="native-color-hex-label"><span className="native-color-sr-only">{label} hex</span><input aria-label={`${label} hex`} value={text} maxLength={7} spellCheck={false} autoComplete="off" disabled={disabled} aria-invalid={!normalizeHex(text)} onChange={event => {
        setText(event.target.value);
        const color = normalizeHex(event.target.value);
        if (color) apply(hexToHSV(color), false);
      }} onBlur={() => setText(normalizeHex(text) ?? hex)} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); setText(normalizeHex(text) ?? hex); } }} /></label></div>
      <button className="native-color-save" type="button" disabled={disabled || !normalizeHex(text)} onClick={() => { persist(addSavedColor(readSavedColors(), hex)); setEditing(false); setOpen(false); trigger.current?.focus(); }}>Save color</button>
    </div>, document.body)}
  </div>;
}
