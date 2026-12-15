import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { NativeCommand, NativePreview } from './NativeCustomizer.js';
import {CharacterSession} from './character-session.js';

export interface NativeReply { preview?: NativePreview; state?: Uint8Array; png?: Uint8Array; error?: boolean; rejected?: boolean; cancelled?: boolean; reaction?: number; }
export interface PreviewAnimationEvent { animation: string; animationStatus: 'playing' | 'busy' | 'unavailable' | 'idle'; }
export interface NativeCharacterHandle {
  command(command: NativeCommand & { state?: Uint8Array; seed?: bigint; visible?: boolean; thumbnails?: boolean; port?:MessagePort; animation?:string }, transfer?:Transferable[]): Promise<NativeReply>;
}
export interface InspectionView {
  mode: 'play' | 'orbit' | 'pan';
  zoom: number; yaw: number; pitch: number; panX: number; panY: number;
}
interface Props {
  active?: boolean;
  inspection?: InspectionView;
  onInspectionChange?: (view: InspectionView) => void;
  onAnimation?: (event: PreviewAnimationEvent) => void;
  onActivate?: () => void;
  initialState: Uint8Array;
  activity?: number;
  onPreview(preview: NativePreview): void;
  onBusy(busy: boolean): void;
  onError(message: string): void;
}

/** The frame owns rendering, skinning, gestures and cleanup. */
export const NativeCharacter = forwardRef<NativeCharacterHandle, Props>(function NativeCharacter(props, ref) {
  const runtimeVersion = document.querySelector<HTMLMetaElement>('meta[name="dots-runtime"]')?.content;
  const frame = useRef<HTMLIFrameElement>(null);
  const [geometry, setGeometry] = useState({ side: 0, fit: 1 });
  const geometryRef = useRef(geometry); geometryRef.current = geometry;
  const [session] = useState(() => new CharacterSession());
  const latest = useRef(props); latest.current = props;
  const inspectionEcho = useRef<InspectionView | undefined>(undefined);
  const appearance = useRef(props.initialState);
  const loadingAppearance = useRef<Uint8Array|null>(props.initialState);
  const nextId = useRef(0);
  const pending = useRef(new Map<number, { resolve(reply: NativeReply): void; reject(error: Error): void; timeout: ReturnType<typeof setTimeout> }>());
  const loaded = useRef(false);
  const post = (message: Record<string, unknown>, transfer:Transferable[]=[]) => frame.current?.contentWindow?.postMessage({ ...message, ownerId: session.id }, location.origin,transfer);
  const start = () => {
    if(session.enter(latest.current.initialState,Boolean(latest.current.activity))){
      // Returning editor -> avatar -> editor must not accept an old editor's
      // delayed fit, catalog or animation reply just because its mode matches.
      for(const request of pending.current.values()){clearTimeout(request.timeout);request.resolve({cancelled:true});}
      pending.current.clear();
      loadingAppearance.current=appearance.current;
    }
    post({
    type: 'orbit-character', presentation: latest.current.activity ? 'avatar' : 'editor',
    active: latest.current.active !== false && !document.hidden, reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
    state: appearance.current, requestReady: true, framing: 'activity',
    ...(latest.current.activity ? { activity: { kind: latest.current.activity, turnId: 'dots-kit' } } : {}),
  }); post({ type: 'orbit-character-inspection', view: latest.current.inspection ?? {}, viewportScale: geometryRef.current.fit, externalActivation: Boolean(latest.current.onActivate) }); };
  const command = (request: NativeCommand & { state?: Uint8Array; seed?: bigint; visible?: boolean; thumbnails?: boolean; port?:MessagePort; animation?:string }, transfer:Transferable[]=[]) => new Promise<NativeReply>((resolve, reject) => {
    const id = ++nextId.current;
    const timeout = setTimeout(() => { pending.current.delete(id); reject(new Error('The character is still preparing. Try again in a moment.')); }, 20000);
    pending.current.set(id, { resolve, reject, timeout });
    post({ type: 'orbit-character-editor', id, ...request }, transfer);
  });
  useImperativeHandle(ref, () => ({ command }), []);

  useEffect(() => {
    const parent = frame.current?.parentElement;
    if (!parent) return;
    const resize = () => {
      const rect = parent.getBoundingClientRect();
      const min = Math.max(1,Math.min(rect.width,rect.height)), max = Math.max(min,rect.width,rect.height);
      setGeometry(props.inspection ? {side:max,fit:min/max} : {side:min,fit:1});
    };
    resize();
    const observer = new ResizeObserver(resize); observer.observe(parent);
    return () => observer.disconnect();
  }, [Boolean(props.inspection)]);

  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (event.origin !== location.origin || event.source !== frame.current?.contentWindow || !event.data || typeof event.data !== 'object') return;
      const message = event.data;
      if (message.type === 'orbit-character' && message.status === 'loaded') { loaded.current = true; start(); return; }
      if (!session.accepts(message)) return;
      if (message.type === 'orbit-character' && message.status === 'startup-stage' && frame.current) {
        // Keep startup diagnostics inspectable without adding interface chrome.
        const timings = JSON.parse(frame.current.dataset.startup ?? '{}');
        timings[message.stage] = { ms: Math.round(message.durationMs), runtime: message.runtime, ...message.diagnostics };
        frame.current.dataset.startup = JSON.stringify(timings);
      }
      if(message.type==='orbit-character'&&message.status==='edit-timing'&&frame.current){
        const edits=JSON.parse(frame.current.dataset.edits??'[]');edits.push(message.timing);frame.current.dataset.edits=JSON.stringify(edits.slice(-30));frame.current.dataset.editCount=String(Number(frame.current.dataset.editCount??0)+1);
      }
      if(message.type==='orbit-character'&&message.status==='preparation-warmup'&&frame.current){frame.current.dataset.warmup=JSON.stringify(message.progress);frame.current.dataset.prepared=String(message.progress.completed);}
      if(message.type==='orbit-character'&&message.status==='opening-warmup'&&frame.current){frame.current.dataset.openingWarmup=JSON.stringify({...JSON.parse(frame.current.dataset.openingWarmup??'{}'),...message.progress});}
      if (message.type === 'orbit-character-inspection' && message.view) { inspectionEcho.current=message.view; if(frame.current)frame.current.dataset.inspection=JSON.stringify(message.view); latest.current.onInspectionChange?.(message.view); }
      if (message.type === 'orbit-character-animation') latest.current.onAnimation?.(message as PreviewAnimationEvent);
      if (message.type === 'orbit-character-activate') latest.current.onActivate?.();
      if (message.type === 'orbit-character') {
        if (message.status === 'failed') { latest.current.onBusy(false); latest.current.onError(`The native character could not start (${message.reason ?? 'renderer'}). Reload to retry.`); }
        if (message.status === 'ready') {
          const expected=loadingAppearance.current;
          if(expected&&(!(message.state instanceof Uint8Array)||message.state.length!==expected.length||!expected.every((byte,index)=>byte===message.state[index])))return;
          loadingAppearance.current=null;
          void command({ action: 'catalog', thumbnails: false }).catch(error => latest.current.onError(error.message));
        }
      }
      if (message.type === 'orbit-character-editor') {
        if (message.preview && !loadingAppearance.current) {
          const preview = message.preview as NativePreview;
          appearance.current = preview.state;
          latest.current.onPreview(preview);
          latest.current.onBusy(Boolean((preview as NativePreview & { preparation?: { pending?: boolean } }).preparation?.pending));
        }
        const request = pending.current.get(message.id);
        if (request) {
          clearTimeout(request.timeout); pending.current.delete(message.id);
          if (message.error) request.reject(new Error('The native character is still preparing. Please try again.'));
          else request.resolve(message);
        }
      }
    };
    const visibility = () => {
      if (!loaded.current) return;
      post({ type: 'orbit-character', presentation: latest.current.activity ? 'avatar' : 'editor', active: latest.current.active !== false && !document.hidden, reducedMotion: media.matches });
    };
    const media = matchMedia('(prefers-reduced-motion: reduce)');
    window.addEventListener('message', receive);
    document.addEventListener('visibilitychange', visibility);
    media.addEventListener('change', visibility);
    return () => {
      post({ type: 'orbit-character-dispose' });
      window.removeEventListener('message', receive);
      document.removeEventListener('visibilitychange', visibility);
      media.removeEventListener('change', visibility);
      for (const request of pending.current.values()) { clearTimeout(request.timeout); request.reject(new Error('Character closed.')); }
      pending.current.clear();
    };
  }, []);

  useEffect(()=>{
    if(appearance.current===props.initialState)return;
    // A new gallery selection can arrive during startup, resize or a paused
    // scene. The owner-state handshake accepts it in all of those phases;
    // editor commands reject it until the previous scene is ready.
    appearance.current=props.initialState;loadingAppearance.current=props.initialState;
    latest.current.onBusy(true);if(loaded.current)start();
  },[props.initialState]);
  useEffect(() => { if (loaded.current) { latest.current.onBusy(true); start(); } }, [props.activity]);
  useEffect(() => { if (loaded.current) post({type:'orbit-character',presentation:latest.current.activity?'avatar':'editor',active:props.active!==false&&!document.hidden,reducedMotion:matchMedia('(prefers-reduced-motion: reduce)').matches}); },[props.active]);
  // Parent state mirrors the live camera; sending that same value back can
  // rewind a newer pointer event during a fast drag.
  useEffect(() => { if (loaded.current && props.inspection!==inspectionEcho.current) post({ type:'orbit-character-inspection',view:props.inspection??{} }); }, [props.inspection]);
  useEffect(() => { if (loaded.current) post({ type:'orbit-character-inspection',viewportScale:geometry.fit,externalActivation:Boolean(props.onActivate) }); }, [geometry.fit,Boolean(props.onActivate)]);

  return <iframe ref={frame} className="native-character-frame" style={{ position: 'absolute', width: geometry.side || undefined, height: geometry.side || undefined, left: '50%', top: '50%', transform: 'translate(-50%, -50%)' }} src={`/dots-kit/renderer/frame.html${runtimeVersion?`?runtime=${runtimeVersion}`:''}`} title={props.inspection?.mode === 'orbit' ? "Character preview. Click to animate; drag to rotate; Shift or right-drag to move; scroll or pinch to zoom; double-click to reset." : props.inspection?.mode === 'pan' ? "Character preview. Drag to move; scroll or pinch to zoom; double-click to reset." : "Interactive native character. Drag to play."} onLoad={() => {
    // Chromium otherwise paints an opaque default background when an iframe's
    // color scheme disagrees with its embedding page.
    if (frame.current?.contentDocument) {
      const scheme = getComputedStyle(frame.current).colorScheme;
      frame.current.contentDocument.documentElement.style.colorScheme = scheme;
      frame.current.contentDocument.body.style.colorScheme = scheme;
    }
    loaded.current = true; start();
  }} />;
});
