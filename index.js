(()=>{'use strict';
const KEY='dw2-lt-v2',OLD='dw2-lt-v1',ID='dw2-lt-root';
let state={items:[],x:18,y:110,side:'right',visible:true,minimized:false,bgTunerEnabled:false},root,ball,tray,observer,scanTimer,drag=null,open=false;
const hidden=new Map(),tracked=new WeakSet();
try{const s=JSON.parse(localStorage.getItem(KEY)||'null');if(s)state={...state,...s};else{const old=JSON.parse(localStorage.getItem(OLD)||'null');if(old)state.x=old.x??18,state.y=old.y??110}}catch{}
if(state.wandHidden===true)state.minimized=true;delete state.wandHidden;
// Retain in-memory preferences if storage is blocked/full; never silently claim persistence.
let saveFailed=false,saveWarningTimer=0;
const save=()=>{try{localStorage.setItem(KEY,JSON.stringify(state));saveFailed=false;clearTimeout(saveWarningTimer);saveWarningTimer=0;return true;}catch(error){if(!saveFailed){saveFailed=true;console.warn('[DW2 Little Things] Preferences could not be saved:',error);saveWarningTimer=setTimeout(()=>{saveWarningTimer=0;if(saveFailed)notify('设置暂时无法保存到本机；当前效果仍可使用，但刷新可能丢失本次修改。请检查存储空间或权限。','warning');},0);}return false;}};
// Persist auto-floor settings in the existing Little Things key, never a second store.
// Module master switches use the existing dw2-lt-v2 store; keep older preferences intact.
state.floatEnabled=typeof state.floatEnabled==='boolean'?state.floatEnabled:state.visible!==false;
state.floorEnabled=state.floorEnabled!==false;
state.autoFloorEnabled=state.autoFloorEnabled===true;
state.autoFloorMode=state.autoFloorMode==='custom'?'custom':'50';
state.autoFloorCustom=Number.isSafeInteger(Number(state.autoFloorCustom))&&Number(state.autoFloorCustom)>=10&&Number(state.autoFloorCustom)<=5000?Number(state.autoFloorCustom):50;

// ============================================================
// DW2 · Little Things / Background Tuner
// Self-contained module adapted from the user's proven Lite v2.13.
// No TavernHelper, jQuery, injected script, or global touch listeners.
// ============================================================
const background=(()=>{
 const STORE='st_bg_lite_v212',THEME_KEY='st_bg_lite_v212_panel_theme';
 const PANEL='dw2-lt-bg-panel',OVERLAY='dw2-lt-bg-overlay';
 let active=false,watch=0,currentKey='',preview=false,panel=null;
 let values={bright:50,clarity:100},theme='night';
 const originalFilters=new Map();
 try{theme=localStorage.getItem(THEME_KEY)==='day'?'day':'night'}catch{}
 const byId=id=>document.getElementById(id);
 const clamp=n=>Math.max(0,Math.min(100,Number.isFinite(Number(n))?Number(n):50));
 const layers=()=>[byId('bg1'),byId('bg2')].filter(Boolean);
 function imageKey(){
  const items=layers().map((el,index)=>{
   const computed=getComputedStyle(el);
   return {image:computed.backgroundImage||'none',opacity:Number(computed.opacity)||0,index};
  });
  if(!items.length)return '__default__';
  items.sort((a,b)=>b.opacity-a.opacity || Number(b.image!=='none')-Number(a.image!=='none') || b.index-a.index);
  return items[0].image||'__default__';
 }
 function load(){
  values={bright:50,clarity:100};
  try{
   const data=JSON.parse(localStorage.getItem(STORE)||'{}')[currentKey]||{};
   if(data.bright!==undefined)values.bright=clamp(data.bright);
   if(data.clarity!==undefined)values.clarity=clamp(data.clarity);
  }catch{}
 }
 function persist(){
  try{
   const all=JSON.parse(localStorage.getItem(STORE)||'{}');
   all[currentKey]={bright:values.bright,clarity:values.clarity};
   localStorage.setItem(STORE,JSON.stringify(all));
  }catch{}
 }
 function ensureOverlay(){
  const anchor=byId('bg2')||byId('bg1');
  if(!anchor)return null;
  let node=byId(OVERLAY);
  if(!node){node=document.createElement('div');node.id=OVERLAY}
  if(node.previousElementSibling!==anchor)anchor.after(node);
  return node;
 }
 function keepNeutralFilter(){
  for(const el of layers()){
   // Claim a background layer once. If TT or another extension changes it later,
   // relinquish control instead of repeatedly overwriting the new owner's filter.
   if(originalFilters.has(el))continue;
   const value=el.style.getPropertyValue('filter'),priority=el.style.getPropertyPriority('filter');
   const record={value,priority,owned:false};
   originalFilters.set(el,record);
   if(priority==='important')continue;
   el.style.setProperty('filter','blur(0px)');
   record.owned=el.style.getPropertyValue('filter')==='blur(0px)'&&!el.style.getPropertyPriority('filter');
  }
 }

 // TT 2.5.1 iOS native backdrop experiment. Hold the CSS brightness until
 // native strips are published; only native strips use a dimmed local image.
 // Do not replace #bg1, chat metadata, or the selected wallpaper.
 let nativeTimer=0,nativeEpoch=0,nativeWanted='',nativeOwned=false,nativeChain=Promise.resolve(),nativeSlot=0;
 let nativeId='',nativePaintSource='',nativePaintBright=100;
 let nativeObserver=null,nativeReadTimer=0;
 let nativeDragging=false,nativeDragPointer=null;
 const nativeCache=new Map();
 function finishNativeDrag(event){
  if(!nativeDragging)return;
  if(event?.pointerId!=null&&nativeDragPointer!=null&&event.pointerId!==nativeDragPointer)return;
  nativeDragging=false;nativeDragPointer=null;
  window.removeEventListener('pointerup',finishNativeDrag,true);
  window.removeEventListener('pointercancel',finishNativeDrag,true);
  window.removeEventListener('blur',finishNativeDrag);
  if(active)apply();
 }
 function beginNativeDrag(event){
  if(!nativeHost()||event.button!==0)return;
  nativeDragging=true;nativeDragPointer=event.pointerId;
  // Cancel unsubmitted work; in-flight native commits cannot be cancelled.
  clearTimeout(nativeTimer);nativeTimer=0;
  nativeEpoch++;nativeWanted='';
  window.addEventListener('pointerup',finishNativeDrag,true);
  window.addEventListener('pointercancel',finishNativeDrag,true);
  window.addEventListener('blur',finishNativeDrag);
 }
 const nativeFolder='DW2-Backdrop-Cache';
 function nativeHost(){
  const tt=window.__TAURITAVERN__;
  const ios=/iPhone|iPad|iPod/i.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
  return ios&&Number(tt?.abiVersion)===2&&byId('bg1')?.classList.contains('tt-window-background')&&typeof tt.invoke?.safeInvoke==='function'?tt:null;
 }
 function nativeInput(){
  const bg=byId('bg1');
  if(!bg)return null;
  const style=getComputedStyle(bg),visible=style.display!=='none'&&style.visibility==='visible';
  const match=/^url\(["']?(.*?)["']?\)$/.exec(style.backgroundImage);
  let url=null;
  try{if(visible&&match){const u=new URL(match[1],location.href);if(u.origin===location.origin)url=u;}}catch{}
  const canvas=document.createElement('canvas');canvas.width=canvas.height=1;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='white';ctx.fillRect(0,0,1,1);
  ctx.fillStyle=getComputedStyle(document.body).backgroundColor;ctx.fillRect(0,0,1,1);
  const color=Array.from(ctx.getImageData(0,0,1,1).data).slice(0,3);
  return {url,color,size:style.backgroundSize,position:style.backgroundPosition,
   visible,source:style.backgroundImage,geometry:['x','y','width','height'].map(k=>bg.style.getPropertyValue('--tt-window-'+k)).join('|')};
 }
 function nativeCacheId(){
  if(nativeId)return nativeId;
  try{nativeId=localStorage.getItem('dw2-lt-native-bg-cache-id')||'';}catch{}
  if(!/^[a-z0-9]{16,64}$/.test(nativeId)){
   nativeId=Array.from(crypto.getRandomValues(new Uint8Array(12)),v=>v.toString(16).padStart(2,'0')).join('');
   try{localStorage.setItem('dw2-lt-native-bg-cache-id',nativeId)}catch{}
  }
  return nativeId;
 }
 async function dimNativeImage(tt,input,bright,epoch){
  const cacheKey=JSON.stringify([input.url.href,bright]);
  for(const entry of nativeCache.values())if(entry.key===cacheKey)return entry.path;
  const image=new Image();
  image.src=input.url.href;
  await image.decode();
  if(epoch!==nativeEpoch)return null;
  const scale=Math.min(1,1024/Math.max(image.naturalWidth,image.naturalHeight));
  const canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));
  canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
  const ctx=canvas.getContext('2d');
  ctx.drawImage(image,0,0,canvas.width,canvas.height);
  ctx.globalCompositeOperation='source-atop';
  ctx.fillStyle='rgba(0,0,0,'+(100-bright)/100+')';
  ctx.fillRect(0,0,canvas.width,canvas.height);
  const data=canvas.toDataURL('image/png').split(',')[1];
  canvas.width=canvas.height=1;
  if(!data||epoch!==nativeEpoch)return null;
  nativeSlot=1-nativeSlot;
  const filename='dw2-'+nativeCacheId()+'-'+nativeSlot;
  nativeCache.delete(nativeSlot);
  const uploaded=await tt.invoke.safeInvoke('upload_user_image',{image_base64:data,format:'png',filename,ch_name:nativeFolder});
  const expected='user/images/'+nativeFolder+'/'+filename+'.png';
  if(String(uploaded?.path||'').replace(/^\/+/,'')!==expected)throw Error('Unexpected native backdrop cache path');
  const path='/'+expected;
  nativeCache.set(nativeSlot,{key:cacheKey,path});
  return path;
 }
 function setBrightnessLayer(layer,bright,synchronized){
  if(!layer)return;
  if(synchronized)layer.style.setProperty('transition','none','important');
  else layer.style.removeProperty('transition');
  layer.style.setProperty('background-color','rgba(0, 0, 0, '+(100-bright)/100+')');
 }
 function paintNative(input,bright){
  nativePaintSource=input.source;nativePaintBright=bright;
  if(!active)return;
  const now=nativeInput();
  if(now?.source===input.source)setBrightnessLayer(byId(OVERLAY),bright,true);
 }
 function scheduleNative(force=false){
  const tt=nativeHost();
  if(!tt)return;
  let input;
  try{input=nativeInput()}catch(error){console.warn('[DW2 native backdrop] Read failed',error);return}
  if(!input)return;
  const bright=active&&!preview?values.bright:100;
  // This first test supports local still pictures in aspect-ratio-preserving
  // fitting modes only. Never upload external URLs or animate cached images.
  const supported=!!input.url&&/\.(jpe?g|png)$/i.test(input.url.pathname)&&/^(cover|contain|100% 100%)$/.test(input.size);
  const dim=bright<100&&supported;
  const hold=active&&supported;
  if(nativeDragging&&hold)return true;
  if(!dim&&!nativeOwned&&!nativeWanted)return false;
  const key=JSON.stringify([input.source,input.visible,input.size,input.position,input.geometry,input.color,dim?bright:100]);
  if(!force&&key===nativeWanted)return hold;
  nativeWanted=key;
  const epoch=++nativeEpoch;
  clearTimeout(nativeTimer);
  nativeTimer=setTimeout(()=>{
   nativeTimer=0;
   nativeChain=nativeChain.catch(()=>{}).then(async()=>{
    if(epoch!==nativeEpoch)return;
    let path=input.url?.pathname||null;
    if(dim){
     path=await dimNativeImage(tt,input,bright,epoch);
     if(!path||epoch!==nativeEpoch)return;
    }
    const snap=await tt.invoke.safeInvoke('get_window_snapshot');
    if(epoch!==nativeEpoch)return;
    const now=nativeInput();
    if(!now||now.source!==input.source||now.size!==input.size||now.position!==input.position||now.geometry!==input.geometry||now.visible!==input.visible||now.color.join()!==input.color.join()){
     scheduleNative(true);return;
    }
    if(!Number.isFinite(snap?.revision))throw Error('No native window revision');
    // Mark ownership before invoking so disable can restore even if the host
    // accepts a request and the bridge subsequently rejects.
    if(dim)nativeOwned=true;
    await tt.invoke.safeInvoke('set_window_backdrop',{request:{
     windowRevision:snap.revision,
     color:dim?input.color.map(v=>Math.round(v*bright/100)):input.color,
     wallpaper:{resourcePath:path,size:input.size,position:input.position}
    }});
    nativeOwned=dim;
    // A new request can arrive during native decoding. Match the brightness
    // actually published to this wallpaper, then let the queued request win.
    if(supported)paintNative(input,dim?bright:100);
    console.info('[DW2 native backdrop]',dim?'brightness '+bright+'%':'original restored');
   }).catch(error=>{
    console.warn('[DW2 native backdrop] Sync failed:',error);
    // Never freeze the slider's visible effect on bridge failure.
    if(epoch===nativeEpoch&&active&&supported)paintNative(input,bright);
   });
  },force?100:70);
  return hold;
 }
 function onNativeWindow(){if(active)scheduleNative(true)}

 function updateControls(){
  if(!panel)return;
  for(const [key,id] of [['bright','bright'],['clarity','clarity']]){
   const slider=byId('dw2-lt-bg-'+id);
   const number=byId('dw2-lt-bg-val-'+id);
   if(slider){slider.value=String(values[key]);slider.style.setProperty('--dw2-lt-range-percent',values[key]+'%')}
   if(number)number.textContent=String(values[key]);
  }
 }
 function apply(){
  if(!active)return;
  const layer=ensureOverlay();
  if(layer){
   const bright=preview?100:values.bright;
   const blur=preview?0:(100-values.clarity)*0.15;
   const held=scheduleNative();
   if(held){
    const source=nativeInput()?.source;
    setBrightnessLayer(layer,source===nativePaintSource?nativePaintBright:100,true);
   }else setBrightnessLayer(layer,bright,false);
   layer.style.setProperty('--dw2-lt-bg-backdrop',blur>0?'blur('+blur+'px)':'none');
  }
  keepNeutralFilter();
  updateControls();
 }
 function resetIndicators(){
  if(!panel)return;
  byId('dw2-lt-bg-preview')?.classList.remove('is-active');
  panel.querySelectorAll('.dw2-lt-bg-preset').forEach(el=>el.classList.remove('is-active'));
 }
 function readNewImage(){
  for(const [el,record] of originalFilters){
   if(!el.isConnected){originalFilters.delete(el);continue;}
   if(record.owned&&(el.style.getPropertyValue('filter')!=='blur(0px)'||el.style.getPropertyPriority('filter')))record.owned=false;
  }
  const next=imageKey();
  if(next!==currentKey){
   currentKey=next;
   preview=false;load();resetIndicators();
   byId(OVERLAY)?.remove();
   apply();
  }else{
   const anchor=byId('bg2')||byId('bg1');
   if(anchor&&(!byId(OVERLAY)||byId(OVERLAY).previousElementSibling!==anchor))apply();
   else if(layers().some(el=>!originalFilters.has(el)))apply();
  }
  scheduleNative();
 }
 function legacyRunning(){
  return !!(byId('st-bg-lite-v212-style')||byId('st-bg-lite-v212-overlay')||byId('st-bg-lite-v212-panel'));
 }
 function start(){
  if(active)return true;
  if(legacyRunning()){
   notify('检测到旧版 🌙背景调节脚本仍在运行，请先禁用旧脚本、刷新酒馆，再启用内置背景调节。','warning');
   return false;
  }
  active=true;
  window.addEventListener('tt-window-changed',onNativeWindow);
  currentKey=imageKey();
  load();
  apply();
  if(nativeHost()){
   nativeObserver=new MutationObserver(()=>{
    clearTimeout(nativeReadTimer);
    nativeReadTimer=setTimeout(()=>{if(active)readNewImage()},55);
   });
   for(const el of layers())nativeObserver.observe(el,{attributes:true,attributeFilter:['style','class']});
  }
  watch=window.setInterval(()=>{if(active&&document.visibilityState!=='hidden')readNewImage()},1500);
  return true;
 }
 function stop(){
  active=false;
  if(watch){clearInterval(watch);watch=0}
  nativeObserver?.disconnect();nativeObserver=null;clearTimeout(nativeReadTimer);nativeReadTimer=0;
  finishNativeDrag();
  panel?.remove();panel=null;
  byId(OVERLAY)?.remove();
  for(const [el,record] of originalFilters){
   if(record.owned&&el.isConnected&&el.style.getPropertyValue('filter')==='blur(0px)'&&!el.style.getPropertyPriority('filter')){
    if(record.value)el.style.setProperty('filter',record.value,record.priority);
    else el.style.removeProperty('filter');
   }
  }
  originalFilters.clear();
  preview=false;
  window.removeEventListener('tt-window-changed',onNativeWindow);
  scheduleNative(true);
 }
 function saveEnabled(flag){
  state.bgTunerEnabled=!!flag;save();
  const checkbox=byId('dw2-lt-bg-enabled');
  if(checkbox)checkbox.checked=!!flag;
 }
 function enable(){
  if(start()){saveEnabled(true);return true}
  saveEnabled(false);return false;
 }
 function disable(){stop();saveEnabled(false)}
 function setTheme(value){
  theme=value==='day'?'day':'night';
  if(panel){
   panel.dataset.theme=theme;
   panel.querySelectorAll('.dw2-lt-bg-theme-btn').forEach(b=>b.classList.toggle('is-active',b.dataset.panelTheme===theme));
  }
  try{localStorage.setItem(THEME_KEY,theme)}catch{}
 }
 function makePanel(){
  if(panel?.isConnected)return panel;
  const template=document.createElement('template');
  template.innerHTML="\n            <div id=\"dw2-lt-bg-panel\" data-theme=\"night\">\n                <div class=\"dw2-lt-bg-header\">\n                    <div class=\"dw2-lt-bg-title-wrap\">\n                        <span class=\"dw2-lt-bg-kicker\">\n                            BACKGROUND / ADJUST\n                        </span>\n                        <span class=\"dw2-lt-bg-title\">\n                            背景调节\n                        </span>\n                    </div>\n\n                    <div class=\"dw2-lt-bg-head-actions\">\n                        <div\n                            class=\"dw2-lt-bg-theme-switch\"\n                            aria-label=\"面板日夜模式\"\n                        >\n                            <button\n                                type=\"button\"\n                                class=\"dw2-lt-bg-theme-btn\"\n                                data-panel-theme=\"day\"\n                                title=\"日间面板\"\n                            >☼</button>\n\n                            <button\n                                type=\"button\"\n                                class=\"dw2-lt-bg-theme-btn\"\n                                data-panel-theme=\"night\"\n                                title=\"夜间面板\"\n                            >☾</button>\n                        </div>\n\n                        <button\n                            id=\"dw2-lt-bg-close\"\n                            class=\"dw2-lt-bg-close\"\n                            type=\"button\"\n                            title=\"关闭\"\n                            aria-label=\"关闭背景调节\"\n                        ><svg viewBox=\"0 0 24 24\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M6.5 6.5 17.5 17.5 M17.5 6.5 6.5 17.5\"></path></svg></button>\n                    </div>\n                </div>\n\n                <div class=\"dw2-lt-bg-control\">\n                    <div class=\"dw2-lt-bg-label\">\n                        <span class=\"dw2-lt-bg-name\">\n                            亮度调节\n                            <span\n                                class=\"dw2-lt-bg-value\"\n                                id=\"dw2-lt-bg-val-bright\"\n                            >50</span>\n                        </span>\n\n                        <span\n                            class=\"dw2-lt-bg-reset\"\n                            id=\"dw2-lt-bg-reset-bright\"\n                        >恢复</span>\n                    </div>\n\n                    <input\n                        type=\"range\"\n                        id=\"dw2-lt-bg-bright\"\n                        min=\"0\"\n                        max=\"100\"\n                        step=\"1\"\n                        value=\"50\"\n                    >\n\n                    <div class=\"dw2-lt-bg-hint\">\n                        <span>暗</span>\n                        <span>50</span>\n                        <span>亮</span>\n                    </div>\n                </div>\n\n                <div class=\"dw2-lt-bg-control\">\n                    <div class=\"dw2-lt-bg-label\">\n                        <span class=\"dw2-lt-bg-name\">\n                            清晰度调节\n                            <span\n                                class=\"dw2-lt-bg-value\"\n                                id=\"dw2-lt-bg-val-clarity\"\n                            >100</span>\n                        </span>\n\n                        <span\n                            class=\"dw2-lt-bg-reset\"\n                            id=\"dw2-lt-bg-reset-clarity\"\n                        >恢复</span>\n                    </div>\n\n                    <input\n                        type=\"range\"\n                        id=\"dw2-lt-bg-clarity\"\n                        min=\"0\"\n                        max=\"100\"\n                        step=\"1\"\n                        value=\"100\"\n                    >\n\n                    <div class=\"dw2-lt-bg-hint\">\n                        <span>柔</span>\n                        <span>50</span>\n                        <span>清</span>\n                    </div>\n                </div>\n\n                <div class=\"dw2-lt-bg-presets\">\n                    <button\n                        type=\"button\"\n                        class=\"dw2-lt-bg-preset\"\n                        data-preset=\"original\"\n                    >原图</button>\n\n                    <button\n                        type=\"button\"\n                        class=\"dw2-lt-bg-preset\"\n                        data-preset=\"night\"\n                    >夜间</button>\n\n                    <button\n                        type=\"button\"\n                        class=\"dw2-lt-bg-preset\"\n                        data-preset=\"soft\"\n                    >柔和</button>\n                </div>\n\n                <div class=\"dw2-lt-bg-footer\">\n                    <button\n                        type=\"button\"\n                        class=\"dw2-lt-bg-action\"\n                        id=\"dw2-lt-bg-preview\"\n                    >临时原图</button>\n\n                    <button\n                        type=\"button\"\n                        class=\"dw2-lt-bg-action\"\n                        id=\"dw2-lt-bg-reset-all\"\n                    >全部恢复</button>\n                </div>\n\n                <div class=\"dw2-lt-bg-memory\">\n                    当前背景独立记忆 · 自动保存\n                </div>\n            </div>\n        ";
  panel=template.content.firstElementChild;
  panel.dataset.theme=theme;
  document.body.append(panel);
  setTheme(theme);
  updateControls();
  panel.addEventListener('pointerdown',event=>{
   if(event.target.id==='dw2-lt-bg-bright')beginNativeDrag(event);
  });
  panel.addEventListener('change',event=>{
   if(event.target.id==='dw2-lt-bg-bright')finishNativeDrag();
  });
  panel.addEventListener('input',event=>{
   if(!event.target.matches('input[type="range"]'))return;
   preview=false;resetIndicators();
   values.bright=clamp(byId('dw2-lt-bg-bright')?.value);
   values.clarity=clamp(byId('dw2-lt-bg-clarity')?.value);
   apply();persist();
  });
  panel.addEventListener('click',event=>{
   const target=event.target.closest('button,.dw2-lt-bg-close,.dw2-lt-bg-reset');
   if(!target||!panel.contains(target))return;
   const id=target.id;
   if(id==='dw2-lt-bg-close'){panel.style.display='none';return}
   if(id==='dw2-lt-bg-reset-bright'){
    preview=false;resetIndicators();values.bright=50;
   }else if(id==='dw2-lt-bg-reset-clarity'){
    preview=false;resetIndicators();values.clarity=100;
   }else if(id==='dw2-lt-bg-reset-all'){
    preview=false;resetIndicators();values={bright:50,clarity:100};
   }else if(id==='dw2-lt-bg-preview'){
    preview=!preview;resetIndicators();target.classList.toggle('is-active',preview);
    apply();return;
   }else if(target.dataset.preset){
    preview=false;resetIndicators();
    if(target.dataset.preset==='original')values={bright:100,clarity:100};
    else if(target.dataset.preset==='night')values={bright:38,clarity:100};
    else if(target.dataset.preset==='soft')values={bright:60,clarity:78};
    target.classList.add('is-active');
   }else if(target.dataset.panelTheme){
    setTheme(target.dataset.panelTheme);return;
   }else return;
   apply();persist();
  });
  return panel;
 }
 function openPanel(){
  if(!active&&!enable())return false;
  if(!panel?.isConnected)makePanel();
  panel.style.display='flex';
  return true;
 }
 function init(){if(state.bgTunerEnabled&&!start())saveEnabled(false)}
 return {init,enable,disable,open:openPanel,stop,isActive:()=>active};
})();


// ============================================================
// Appearance manager: use TT's global fallback theme API.
// Chat/character bindings retain native priority. Opt-in, event driven.
// ============================================================
const appearance=(()=>{
 const MODES=['day','night','auto'];
 state.themeEnabled=state.themeEnabled===true;
 state.themeMode=MODES.includes(state.themeMode)?state.themeMode:'auto';
 state.themeDay=typeof state.themeDay==='string'?state.themeDay:'';
 state.themeNight=typeof state.themeNight==='string'?state.themeNight:'';
 state.themeStrategy=state.themeStrategy==='single'?'single':'pair';
 const defaults={day:{color:'#f5efe7',opacity:72,blur:18},night:{color:'#262426',opacity:50,blur:18}};
 const momentsDefaults={day:{color:'#e4e9e3',opacity:72,blur:18},night:{color:'#1e1e1e',opacity:50,blur:18}};
 const palettes={
  day:[
   {id:'pearl',name:'珍珠雾',color:'#f0ece6',opacity:76,blur:22},
   {id:'champagne',name:'香槟纱',color:'#e9d7bd',opacity:75,blur:20},
   {id:'rose',name:'烟粉笺',color:'#e6cfd5',opacity:77,blur:22},
   {id:'ice',name:'冰川蓝',color:'#cedfe5',opacity:76,blur:24},
   {id:'sage',name:'月桂绿',color:'#d5ded2',opacity:76,blur:21},
   {id:'lilac',name:'鸢尾雾',color:'#ddd6e9',opacity:77,blur:22}
  ],
  night:[
   {id:'obsidian',name:'黑曜雾',color:'#202328',opacity:54,blur:22},
   {id:'london',name:'伦敦烟',color:'#332d2b',opacity:45,blur:20},
   {id:'blue',name:'深海蓝',color:'#253543',opacity:55,blur:24},
   {id:'rosewood',name:'暮玫瑰',color:'#46323c',opacity:53,blur:22},
   {id:'forest',name:'松影绿',color:'#293b35',opacity:53,blur:22},
   {id:'violet',name:'紫夜纱',color:'#383346',opacity:55,blur:23}
  ]
 };
 const morandi={
  day:[
   {id:'m-mist',name:'雾霾蓝',color:'#b9c8ce',opacity:80,blur:22},
   {id:'m-rose',name:'藕灰粉',color:'#d6bfc5',opacity:81,blur:23},
   {id:'m-sage',name:'鼠尾草',color:'#bcc9ba',opacity:80,blur:22},
   {id:'m-oat',name:'燕麦灰',color:'#d5c9b8',opacity:80,blur:21},
   {id:'m-lilac',name:'灰紫藤',color:'#c9c1d1',opacity:81,blur:23},
   {id:'m-teal',name:'雾青瓷',color:'#b9cbca',opacity:80,blur:22}
  ],
  night:[
   {id:'m-mist',name:'暮雾蓝',color:'#465763',opacity:60,blur:22},
   {id:'m-rose',name:'灰豆沙',color:'#614b55',opacity:60,blur:23},
   {id:'m-sage',name:'苔影灰',color:'#47564c',opacity:60,blur:22},
   {id:'m-oat',name:'烟栗棕',color:'#5b5048',opacity:58,blur:21},
   {id:'m-lilac',name:'暮藤紫',color:'#51495e',opacity:60,blur:23},
   {id:'m-teal',name:'黛青灰',color:'#41565a',opacity:60,blur:22}
  ]
 };
 let paletteGroup='classic',paletteMode='',tab='theme';
 const paletteList=mode=>[...palettes[mode],...morandi[mode]];
 const clamp=(x,min,max)=>Math.max(min,Math.min(max,Math.round(x)));
 function cleanProfile(p){
  p=p&&typeof p==='object'?p:{};
  return {color:typeof p.color==='string'&&/^#[0-9a-f]{6}$/i.test(p.color)?p.color.toLowerCase():null,
   opacity:typeof p.opacity==='number'&&Number.isFinite(p.opacity)?clamp(p.opacity,25,100):null,
   blur:typeof p.blur==='number'&&Number.isFinite(p.blur)?clamp(p.blur,0,36):null};
 }
 const cleanProfiles=p=>({day:cleanProfile(p?.day),night:cleanProfile(p?.night)});
 // Legacy shared settings are retained verbatim as a recovery snapshot.
 const legacy=cleanProfiles(state.themeProfiles);
 const stored=state.themeProfilesByTheme;
 const profiles=Object.create(null);
 if(stored&&typeof stored==='object')for(const [k,v] of Object.entries(stored))if(k.length<=500)profiles[k]=cleanProfiles(v);
 if(!Object.prototype.hasOwnProperty.call(profiles,'london'))profiles.london=legacy;
 state.themeProfilesByTheme=profiles;
 function themeKey(){
  const name=String(nativeSelect()?.value||'').trim();if(!name)return '';
  // Known families retain their profiles when the theme JSON is upgraded.
  if(/London\s+V\d|纯透伦敦/i.test(name))return 'london';
  if(/仿\s*Mufy.*朋友圈|Mufy.*Moments/i.test(name))return 'mufy-moments';
  return 'theme:'+name.slice(0,490);
 }
 function themeProfiles(){
  const key=themeKey();if(!key)return null;
  const own=studio.material(key);if(own)return own;
  if(!profiles[key]){profiles[key]=cleanProfiles(null);save();}
  return profiles[key];
 }
 function themeDefaults(mode){
  const base=themeKey()==='mufy-moments'?momentsDefaults[mode]:defaults[mode];
  // V1.1 exposes its native palette; older compatible files retain their own values.
  try{
   const cs=getComputedStyle(document.documentElement);
   const color=cs.getPropertyValue('--dw2-lj-default-'+mode+'-color').trim();
   const rawOpacity=cs.getPropertyValue('--dw2-lj-default-'+mode+'-opacity').trim();
   const rawBlur=cs.getPropertyValue('--dw2-lj-default-'+mode+'-blur').trim();
   return {color:/^#[0-9a-f]{6}$/i.test(color)?color.toLowerCase():base.color,opacity:rawOpacity&&Number.isFinite(Number(rawOpacity))?clamp(Number(rawOpacity),25,100):base.opacity,blur:rawBlur&&Number.isFinite(Number(rawBlur))?clamp(Number(rawBlur),0,36):base.blur};
  }catch{return base;}
 }
 const bridgeProps=['--dw2-lj-custom-rgb','--dw2-lj-custom-color','--dw2-lj-custom-opacity','--dw2-lj-custom-small-opacity','--dw2-lj-custom-blur'];
 const bridgeMode='data-dw2-lj-mode';
 function supportsBridge(){try{return getComputedStyle(document.documentElement).getPropertyValue('--dw2-lj-bridge').trim()==='1';}catch{return false;}}
 function effectiveMode(){return state.themeMode==='auto'?(media?.matches?'night':'day'):state.themeMode;}
 function clearBridge(){
  const root=document.documentElement;if(!root)return;
  if(root.hasAttribute(bridgeMode))root.removeAttribute(bridgeMode);
  for(const key of bridgeProps)if(root.style.getPropertyValue(key))root.style.removeProperty(key);
 }
 function writeBridge(key,value){const style=document.documentElement.style;if(value===null){if(style.getPropertyValue(key))style.removeProperty(key);}else if(style.getPropertyValue(key)!==value)style.setProperty(key,value);}
 function applyBridge(){
  if(!active||!state.themeEnabled||state.themeStrategy!=='single'||!supportsBridge()){clearBridge();return false;}
  if(state.themeMode==='auto'&&!media){clearBridge();setStatus('系统外观不可用，请手动选择日间或夜间。');return false;}
  const set=themeProfiles();if(!set){clearBridge();return false;}
  const root=document.documentElement,mode=effectiveMode(),p=set[mode];
  if(state.themeMode==='auto'){if(root.hasAttribute(bridgeMode))root.removeAttribute(bridgeMode);}
  else if(root.getAttribute(bridgeMode)!==mode)root.setAttribute(bridgeMode,mode);
  const rgb=p.color?[1,3,5].map(i=>parseInt(p.color.slice(i,i+2),16)).join(', '):null;
  writeBridge(bridgeProps[0],rgb);writeBridge(bridgeProps[1],p.color);
  writeBridge(bridgeProps[2],p.opacity===null?null:String(p.opacity/100));
  writeBridge(bridgeProps[3],p.opacity===null?null:String(Math.min(100,p.opacity+12)/100));
  writeBridge(bridgeProps[4],p.blur===null?null:p.blur+'px');
  setStatus('单主题联动 · '+(state.themeMode==='auto'?'跟随系统 · ':'')+(mode==='day'?'日间':'夜间'));
  return true;
 }
 function setStrategy(value){if(!['single','pair'].includes(value))return;state.themeStrategy=value;lastApplied='';save();clearBridge();if(state.themeEnabled){if(value==='pair'&&!hostMod)void loadHost();else apply(true);}else setStatus('模式已保存；开启主题管理后生效。');refresh();}
 function editProfile(key,value){
  if(!active||!state.themeEnabled||state.themeStrategy!=='single'||!supportsBridge())return;
  const set=themeProfiles();if(!set)return;
  const mode=effectiveMode();set[mode]=cleanProfile({...set[mode],[key]:value});
  applyBridge();refreshProfile();
 }
 function selectPalette(id){
  if(!active||!state.themeEnabled||state.themeStrategy!=='single'||!supportsBridge()||(state.themeMode==='auto'&&!media))return false;
  const mode=effectiveMode(),choice=paletteList(mode).find(p=>p.id===id);
  if(!choice)return false;
  const set=themeProfiles();if(!set)return false;set[mode]=cleanProfile(choice);
  save();applyBridge();refreshProfile();return true;
 }
 function resetProfile(){if(!active||!state.themeEnabled||state.themeStrategy!=='single'||!supportsBridge())return;const set=themeProfiles();if(!set)return;set[effectiveMode()]=cleanProfile(null);save();apply();refreshProfile();}
 function refreshProfile(){
  if(!panel)return;
  const single=state.themeStrategy==='single',supported=supportsBridge(),mode=effectiveMode(),set=supported?themeProfiles():null,p=set?.[mode]||cleanProfile(null),d=themeDefaults(mode),can=!!set&&state.themeEnabled&&supported&&single&&(state.themeMode!=='auto'||!!media);
  const box=panel.querySelector('.dw2-lt-theme-material');box.hidden=!single;
  panel.querySelector('.dw2-lt-theme-bindings').hidden=single;
  panel.querySelectorAll('[data-theme-strategy]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.themeStrategy===state.themeStrategy)));
  const label=box.querySelector('.dw2-lt-theme-material-label');label.textContent=!supported?'请选择支持 DW2 联动的主题。':(mode==='day'?'日间':'夜间')+(studio.material(themeKey())?' · 当前角色档案':' · 当前主题独立记忆');
  const color=p.color??d.color,opacity=p.opacity??d.opacity,blur=p.blur??d.blur;
  const paletteBox=box.querySelector('.dw2-lt-theme-palettes');
  const modeKey=themeKey()+':'+mode;
  if(paletteMode!==modeKey){
   paletteMode=modeKey;
   if(morandi[mode].some(c=>c.color===color))paletteGroup='morandi';
   else if(palettes[mode].some(c=>c.color===color))paletteGroup='classic';
  }
  box.querySelectorAll('[data-palette-group]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.paletteGroup===paletteGroup)));
  const groupKey=modeKey+':'+paletteGroup;
  if(paletteBox.dataset.mode!==groupKey){
   paletteBox.dataset.mode=groupKey;
   paletteBox.replaceChildren(...(paletteGroup==='morandi'?morandi:palettes)[mode].map(choice=>{
    const b=el('button','dw2-lt-theme-palette');b.type='button';b.dataset.palette=choice.id;
    const dot=el('span','dw2-lt-theme-swatch');dot.style.setProperty('--dw2-swatch',choice.color);
    dot.setAttribute('aria-hidden','true');b.append(dot,el('span','',choice.name));
    b.title=choice.name+' · '+choice.color.toUpperCase()+' · '+choice.opacity+'% · '+choice.blur+'px';
    b.onclick=()=>selectPalette(choice.id);return b;
   }));
  }
  for(const b of paletteBox.children){const choice=paletteList(mode).find(x=>x.id===b.dataset.palette);b.disabled=!can;b.setAttribute('aria-pressed',String(!!choice&&choice.color===color&&choice.opacity===opacity&&choice.blur===blur));}
  for(const [key,value,display] of [['color',color,color.toUpperCase()],['opacity',opacity,opacity+'%'],['blur',blur,blur+' px']]){
   const field=box.querySelector('[data-material-key="'+key+'"]');
   if(field.value!==String(value))field.value=String(value);field.disabled=!can;
   if(key!=='color'){const min=Number(field.min),max=Number(field.max);const percent=(Number(value)-min)/(max-min)*100;field.style.setProperty('--dw2-lt-theme-percent',percent+'%');}
   const out=box.querySelector('[data-material-value="'+key+'"]');if(out.textContent!==display)out.textContent=display;
  }
  const preview=box.querySelector('.dw2-lt-theme-preview');
  preview.dataset.mode=mode;
  const previewName=preview.querySelector('span'),previewLabel=themeKey()==='mufy-moments'?'MOMENTS / GLASS':themeKey()==='london'?'LONDON / GLASS':'DW2 / GLASS';if(previewName&&previewName.textContent!==previewLabel)previewName.textContent=previewLabel;
  preview.style.setProperty('--dw2-preview-color',color);preview.style.setProperty('--dw2-preview-opacity',String(opacity/100));preview.style.setProperty('--dw2-preview-blur',blur+'px');
  box.querySelector('.dw2-lt-theme-reset').disabled=!can;
 }
 let active=false,epoch=0,media=null,hostMod=null,loading=false,panel=null,lastApplied='',status='',applying=false,initialPending=false;
 const byId=id=>document.getElementById(id);
 const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
 const nativeSelect=()=>byId('themes');
 const available=()=>Array.from(nativeSelect()?.options||[]).filter(o=>o.value&&!o.disabled).map(o=>({value:o.value,label:o.textContent||o.value}));
 function target(mode,day,night,dark){return mode==='auto'?(dark?night:day):mode==='day'?day:night;}
 function currentTarget(){return target(state.themeMode,state.themeDay,state.themeNight,!!media?.matches);}
 function setStatus(text){status=text;const field=panel?.querySelector('.dw2-lt-theme-status');if(field&&field.textContent!==text)field.textContent=text;}
 function refresh(){
  const check=byId('dw2-lt-theme-enabled');if(check)check.checked=state.themeEnabled;
  if(!panel)return;
  const check2=panel.querySelector('.dw2-lt-theme-enable');check2.checked=state.themeEnabled;
  const native=nativeSelect();
  const info=panel.querySelector('.dw2-lt-theme-current');
  info.textContent='当前 TT 主题：'+(native?.value||'尚未读取');
  const values=available();
  for(const [key,sel] of [['themeDay','.dw2-lt-theme-day'],['themeNight','.dw2-lt-theme-night']]){
   const field=panel.querySelector(sel),items=[['','请选择已安装的主题'],...values.map(o=>[o.value,o.label])];
   if(state[key]&&!values.some(o=>o.value===state[key]))items.push([state[key],state[key]+'（已不可用）']);
   const signature=JSON.stringify(items);
   if(field.dataset.signature!==signature){field.replaceChildren(...items.map(([v,l])=>{const o=el('option','',l);o.value=v;return o;}));field.dataset.signature=signature;}
   field.value=state[key];
  }
  panel.querySelectorAll('[data-theme-mode]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.themeMode===state.themeMode)));
  panel.querySelector('.dw2-lt-theme-status').textContent=status||'选择联动方式，再开启主题管理。';
  refreshProfile();
 }
 function apply(force=false){
  if(!active||!state.themeEnabled||applying)return false;
  if(state.themeStrategy==='single'){
   initialPending=false;
   if(!supportsBridge()){clearBridge();setStatus('当前主题不支持单主题联动，请选择支持 DW2 联动的主题；不会修改其他主题。');refresh();return false;}
   const ok=applyBridge();refresh();return ok;
  }
  clearBridge();
  if(!hostMod){initialPending=true;return false;}
  const options=available();if(!options.length){initialPending=true;setStatus('等待 TT 加载主题列表…');return false;}
  initialPending=false;
  if(typeof hostMod.applyGlobalTheme!=='function'){setStatus('此 TT 版本未提供原生全局主题接口，未更改主题。');return false;}
  if(state.themeMode==='auto'&&!media){setStatus('此设备无法读取系统外观，请选择日间或夜间。');return false;}
  const name=currentTarget();if(!name){setStatus('请先绑定当前模式的主题。');return false;}
  if(!options.some(o=>o.value===name)){setStatus('绑定主题已不存在，请重新选择：'+name);return false;}
  const pu=hostMod.power_user;
  if(!force&&lastApplied===name&&pu?.theme_fallback===name){refresh();return true;}
  try{
   applying=true;
   // This API updates fallback and lets TT resolve chat/entity bindings.
   if(pu?.theme_fallback!==name)hostMod.applyGlobalTheme(name);
   lastApplied=name;
   const actual=pu?.theme||nativeSelect()?.value||'';
   setStatus((state.themeMode==='auto'?'跟随系统 · '+(media?.matches?'夜间':'日间'):state.themeMode==='day'?'日间':'夜间')+(actual&&actual!==name?' · 专属主题优先（全局：'+name+'）':''));
   refresh();return true;
  }catch(e){setStatus('切换失败：'+String(e?.message||e));return false;}
  finally{applying=false;}
 }
 function onSystem(){if(active&&state.themeMode==='auto')apply();}
 function onVisible(){if(active&&!document.hidden&&state.themeMode==='auto')apply();}
 function onNativeChange(e){
  // A genuine manual choice in TT takes precedence over automation.
  if(!active||applying||!e.isTrusted||e.target!==nativeSelect())return;
  if(state.themeStrategy==='single'){
   // Native theme application may occur after this capture listener.
   clearBridge();paletteMode='';queueMicrotask(()=>{if(active&&state.themeEnabled&&state.themeStrategy==='single')apply();});return;
  }
  setEnabled(false);setStatus('已暂停自动管理：你在 TT 中手动选择了主题。');refresh();
 }
 function stop(){
  epoch++;active=false;loading=false;initialPending=false;lastApplied='';clearBridge();
  if(media){if(media.removeEventListener)media.removeEventListener('change',onSystem);else media.removeListener?.(onSystem);}
  media=null;document.removeEventListener('visibilitychange',onVisible);
  document.removeEventListener('change',onNativeChange,true);
 }
 async function loadHost(){
  if(loading||!active||hostMod)return;
  loading=true;const token=epoch;
  try{
   await (window.__TAURITAVERN__?.ready??window.__TAURITAVERN_MAIN_READY__);
   if(!active||token!==epoch)return;
   const mod=await import('/scripts/power-user.js');
   if(!active||token!==epoch)return;
   hostMod=mod;apply(true);
  }catch(e){if(active&&token===epoch){initialPending=false;setStatus('无法连接 TT 主题接口：'+String(e?.message||e));}}
  finally{if(token===epoch)loading=false;}
 }
 function start(){
  if(active)return;active=true;epoch++;lastApplied='';initialPending=true;
  try{media=window.matchMedia?.('(prefers-color-scheme: dark)')||null;}catch{media=null;}
  if(media){if(media.addEventListener)media.addEventListener('change',onSystem);else media.addListener?.(onSystem);}
  document.addEventListener('visibilitychange',onVisible);
  document.addEventListener('change',onNativeChange,true);
  if(state.themeStrategy==='single')apply(true);else if(hostMod)apply(true);else void loadHost();
 }
 function setEnabled(yes){
  state.themeEnabled=!!yes;save();
  if(yes){if(active){if(state.themeStrategy==='single'||hostMod)apply(true);else void loadHost();}else start();}
  else{stop();setStatus('主题管理已关闭，保留当前主题与绑定设置。');}
  refresh();
 }
 function setMode(mode){if(!MODES.includes(mode))return;state.themeMode=mode;save();if(state.themeEnabled)apply(true);else setStatus('模式已保存；开启主题管理后生效。');refresh();}
 function setBinding(key,value){if(!['themeDay','themeNight'].includes(key))return;if(value&&!available().some(o=>o.value===value))return;state[key]=value;save();if(state.themeEnabled)apply(true);refresh();}
 function close(){if(panel){save();atmosphere.close();journalHeader.close();studio.close();}panel?.remove();panel=null;}
 function openPanel(initialTab='theme'){
  if(panel?.isConnected){showTab(initialTab);refresh();return;}
  close();
  const overlay=el('div');overlay.id='dw2-lt-theme-backdrop';overlay.dataset.dw2NoDock='true';
  const dialog=el('section');dialog.id='dw2-lt-theme-panel';dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');dialog.setAttribute('aria-label','外观管理');
  const head=el('div','dw2-lt-theme-head'),title=el('div','dw2-lt-theme-title');
  title.append(el('small','','APPEARANCE / DW2'),el('strong','','外观管理'));
  const x=el('button','dw2-lt-theme-close','×');x.type='button';x.setAttribute('aria-label','关闭外观管理');x.onclick=close;head.append(title,x);
  const tabs=el('div','dw2-lt-appearance-tabs');
  for(const [id,label] of [['theme','主题'],['atmos','氛围'],['header','顶栏'],['studio','工作室']]){const b=el('button','',label);b.type='button';b.dataset.appearanceTab=id;b.onclick=()=>showTab(id);tabs.append(b);}
  const themePane=el('section','dw2-lt-appearance-theme');
  const enabled=el('label','dw2-lt-theme-enabled-row'),check=el('input','dw2-lt-theme-enable');check.type='checkbox';check.checked=state.themeEnabled;check.onchange=()=>setEnabled(check.checked);enabled.append(el('span','','启用主题管理'),check);
  const strategy=el('div','dw2-lt-theme-strategy');
  for(const [value,label] of [['single','单主题调色'],['pair','双主题配对']]){const b=el('button','',label);b.type='button';b.dataset.themeStrategy=value;b.onclick=()=>setStrategy(value);strategy.append(b);}
  const advanced=el('details','dw2-lt-theme-advanced'),summary=el('summary','','高级 · 主题配对');
  advanced.append(summary,strategy);
  const modes=el('div','dw2-lt-theme-modes');
  for(const [mode,label] of [['day','☼ 日间'],['night','☾ 夜间'],['auto','跟随系统']]){const btn=el('button','',label);btn.type='button';btn.dataset.themeMode=mode;btn.onclick=()=>setMode(mode);modes.append(btn);}
  const bindings=el('div','dw2-lt-theme-bindings');
  for(const [key,cls,label] of [['themeDay','dw2-lt-theme-day','日间绑定主题'],['themeNight','dw2-lt-theme-night','夜间绑定主题']]){const row=el('label'),field=el('select',cls);field.setAttribute('aria-label',label);field.onchange=()=>setBinding(key,field.value);row.append(el('span','',label),field);bindings.append(row);}
  const material=el('section','dw2-lt-theme-material'),materialHead=el('div','dw2-lt-theme-material-head');
  const materialTitle=el('div');materialTitle.append(el('strong','','玻璃材质'),el('small','dw2-lt-theme-material-label',''));
  const reset=el('button','dw2-lt-theme-reset','原版配色');reset.type='button';reset.onclick=resetProfile;materialHead.append(materialTitle,reset);material.append(materialHead);
  const preview=el('div','dw2-lt-theme-preview');preview.append(el('span','','LONDON / GLASS'),el('strong','','材质预览'));material.append(preview);
  const paletteHeader=el('div','dw2-lt-theme-palette-header'),paletteTitle=el('span','dw2-lt-theme-palette-title','精选配色'),groups=el('div','dw2-lt-theme-palette-groups');
  for(const [id,label] of [['classic','经典'],['morandi','莫兰迪']]){const b=el('button','',label);b.type='button';b.dataset.paletteGroup=id;b.onclick=()=>{paletteGroup=id;refreshProfile();};groups.append(b);}
  paletteHeader.append(paletteTitle,groups);
  const paletteBox=el('div','dw2-lt-theme-palettes');material.append(paletteHeader,paletteBox);
  for(const [key,label,type,min,max] of [['color','玻璃底色','color',0,0],['opacity','底色浓度','range',25,100],['blur','背景模糊','range',0,36]]){
   const row=el('label','dw2-lt-theme-material-row'),caption=el('span','',label),output=el('span','dw2-lt-theme-value',''),field=el('input','dw2-lt-theme-material-input');
   output.dataset.materialValue=key;field.dataset.materialKey=key;field.type=type;field.setAttribute('aria-label',label);
   if(type==='range'){field.min=String(min);field.max=String(max);field.step='1';}
   field.oninput=()=>editProfile(key,type==='color'?field.value:Number(field.value));
   field.onchange=()=>{editProfile(key,type==='color'?field.value:Number(field.value));save();};
   row.append(caption,output,field);material.append(row);
  }
  const current=el('p','dw2-lt-theme-current'),message=el('p','dw2-lt-theme-status');message.setAttribute('role','status');
  themePane.append(enabled,modes,bindings,material,current,message,advanced);
  const atmosPane=atmosphere.buildPane();
  const headerPane=journalHeader.buildPane();
  const content=el('div','dw2-lt-appearance-scroll');content.append(themePane,atmosPane,headerPane,studio.buildPane());
  dialog.append(head,tabs,content);overlay.append(dialog);
  overlay.onclick=e=>{if(e.target===overlay)close();};overlay.onkeydown=e=>{if(e.key==='Escape')close();};
  document.body.append(overlay);panel=overlay;showTab(initialTab);refresh();
 }
 function showTab(next){
  const previous=tab;
  tab=['theme','atmos','header','studio'].includes(next)?next:'theme';
  if(!panel)return;
  panel.querySelector('.dw2-lt-appearance-theme').hidden=tab!=='theme';
  panel.querySelector('#dw2-lt-atmos-panel').hidden=tab!=='atmos';
  panel.querySelector('.dw2-lt-header-pane').hidden=tab!=='header';
  panel.querySelector('.dw2-lt-studio-pane').hidden=tab!=='studio';
  panel.querySelectorAll('[data-appearance-tab]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.appearanceTab===tab)));
  const scroll=panel.querySelector('.dw2-lt-appearance-scroll');
  if(scroll&&previous!==tab)scroll.scrollTop=0;
 }
 function shortcut(){const mode=state.themeEnabled?state.themeMode:'auto',b=el('button','dw2-lt-tool dw2-lt-theme-tool',mode==='day'?'☼':mode==='night'?'☾':'◐');b.type='button';b.title='外观管理 · 日夜主题';b.setAttribute('aria-label','打开外观管理');b.onclick=()=>{open=false;tray.hidden=true;position();openPanel();};return b;}
 function mountMagic(menu){let item=byId('dw2-lt-theme-magic-entry');if(item?.parentElement===menu)return;item?.remove();item=el('div','extension_container interactable');item.id='dw2-lt-theme-magic-entry';item.setAttribute('role','button');item.tabIndex=0;item.setAttribute('aria-label','外观管理');const icon=el('i','fa-solid fa-circle-half-stroke');icon.setAttribute('aria-hidden','true');item.append(icon,el('span','dw2-lt-magic-label','外观管理'));const fn=e=>{e.preventDefault();e.stopPropagation();openPanel();};item.onclick=fn;item.onkeydown=e=>{if(e.key==='Enter'||e.key===' ')fn(e);};menu.append(item);}
 function settingsBox(){const box=el('div','dw2-lt-module-box'),label=el('label','dw2-lt-switch'),check=el('input');check.type='checkbox';check.id='dw2-lt-theme-enabled';check.checked=state.themeEnabled;check.onchange=()=>setEnabled(check.checked);label.append(check,document.createTextNode(' 启用主题管理'));const btn=el('button','dw2-lt-bg-open','外观管理');btn.type='button';btn.onclick=openPanel;box.append(label,btn);return box;}
 function tick(){if(active&&state.themeStrategy==='single'){if(supportsBridge())applyBridge();else{clearBridge();setStatus('当前主题不支持单主题联动，请选择支持 DW2 联动的主题。');}}else if(active&&initialPending&&hostMod&&available().length)apply();if(panel?.isConnected)refresh();}
 function init(){
  // Migrate only redundant same-theme pairs; preserve intentional two-theme configurations.
  if(!state.appearanceTabsMigrated&&supportsBridge()){
   const current=nativeSelect()?.value||'';
   if(state.themeStrategy==='pair'&&(!state.themeDay&&!state.themeNight||current&&state.themeDay===current&&state.themeNight===current)){state.themeStrategy='single';save();}
   state.appearanceTabsMigrated=true;save();
  }
  if(state.themeEnabled)start();
 }
 return {init,stop,close,open:openPanel,mountMagic,settingsBox,shortcut,tick,setEnabled,capture:()=>themeProfiles()?cleanProfiles(themeProfiles()):null,themeKey};
})();


// ============================================================
// Atmosphere: one non-interactive canvas, independent of all themes.
// No external weather, images, or sound. Pause when hidden.
// ============================================================
const atmosphere=(()=>{
 const effects=[['snow','❄','冬日落雪'],['rain','☂','伦敦夜雨'],['petal','✿','春日落樱'],['firefly','✧','浮光流萤'],['stars','⋆','星河微尘'],['leaf','♧','秋日落叶']];
 const defaults={snow:[35,30,55],rain:[35,45,38],petal:[25,25,53],firefly:[24,25,55],stars:[30,20,45],leaf:[24,30,50]};
 const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
 const clean=(v,d)=>typeof v==='number'&&Number.isFinite(v)?Math.round(clamp(v,0,100)):d;
 const old=state.atmosphere&&typeof state.atmosphere==='object'?state.atmosphere:{};
 const base=state.atmosphere={enabled:old.enabled===true,effect:effects.some(e=>e[0]===old.effect)?old.effect:'snow',layer:old.layer==='background'?'background':'full',profiles:{}};
 for(const [id] of effects){const p=old.profiles?.[id]||{},d=defaults[id];base.profiles[id]={density:clean(p.density,d[0]),speed:clean(p.speed,d[1]),opacity:clean(p.opacity,d[2])};}
 let cfg=base;
 function syncProfile(){const next=studio.atmosphere()||base;if(next===cfg)return;cfg=next;stop();update();}
 let canvas=null,ctx=null,panel=null,frame=0,running=false,observing=false,last=0,width=0,height=0,particles=[],resizePending=false;
 const byId=id=>document.getElementById(id);
 const el=(tag,cls,txt)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(txt!==undefined)n.textContent=txt;return n;};
 const rand=(min,max)=>min+Math.random()*(max-min);
 const profile=()=>cfg.profiles[cfg.effect];
 function count(){const d=profile().density;return d===0?0:Math.round((cfg.effect==='rain'?125:cfg.effect==='snow'?95:62)*d/100*Math.min(1.6,Math.max(.7,width*height/390000)));}
 function newParticle(initial=true){
  const kind=cfg.effect;
  return {x:rand(-20,width+20),y:initial?rand(-25,height+25):-25,r:kind==='rain'?rand(10,24):kind==='petal'?rand(2.5,5):kind==='leaf'?rand(3,6):rand(.7,2.4),
   v:rand(.55,1.45),phase:rand(0,Math.PI*2),rot:rand(0,Math.PI*2),spin:rand(-.65,.65),alpha:rand(.35,1),hue:Math.random()};
 }
 function population(reset=false){
  if(reset)particles=[];
  const n=count();if(particles.length>n)particles.length=n;
  while(particles.length<n)particles.push(newParticle());
 }
 function fit(){
  if(!canvas||!ctx)return;
  const r=canvas.getBoundingClientRect(),w=Math.max(1,Math.round(r.width)),h=Math.max(1,Math.round(r.height));
  const ratio=Math.min(window.devicePixelRatio||1,1.5,Math.sqrt(1600000/(w*h)));
  const bw=Math.max(1,Math.round(w*ratio)),bh=Math.max(1,Math.round(h*ratio));
  if(width===w&&height===h&&canvas.width===bw&&canvas.height===bh)return;
  const ow=width,oh=height;width=w;height=h;canvas.width=bw;canvas.height=bh;ctx.setTransform(bw/w,0,0,bh/h,0,0);
  if(ow&&oh)for(const p of particles){p.x*=w/ow;p.y*=h/oh;}
  population();
 }
 function paint(dt){
  if(!ctx)return;
  ctx.clearRect(0,0,width,height);
  const kind=cfg.effect,pref=profile(),speed=pref.speed/100,opacity=pref.opacity/100;
  for(const p of particles){
   p.phase+=dt*(.4+speed*.7)*p.v;p.rot+=dt*p.spin*(.4+speed);
   if(kind==='snow'){p.y+=dt*(13+speed*67)*p.v;p.x+=Math.sin(p.phase)*dt*(8+speed*20);}
   else if(kind==='rain'){p.y+=dt*(90+speed*380)*p.v;p.x-=dt*(18+speed*70)*p.v;}
   else if(kind==='petal'||kind==='leaf'){p.y+=dt*(15+speed*55)*p.v;p.x+=dt*(Math.sin(p.phase)*24+(kind==='leaf'?12:3))*p.v;}
   else{p.x+=Math.sin(p.phase)*dt*(4+speed*16);p.y+=Math.cos(p.phase*.71)*dt*(3+speed*13);}
   const margin=40;
   if(p.y>height+margin){Object.assign(p,newParticle(false));}
   else if(p.y< -margin)p.y=height+25;
   if(p.x>width+margin)p.x=-25;else if(p.x< -margin)p.x=width+25;
   let alpha=opacity*p.alpha;
   if(kind==='firefly'||kind==='stars')alpha*=.35+.65*(.5+.5*Math.sin(p.phase));
   ctx.globalAlpha=alpha;
   if(kind==='rain'){
    ctx.strokeStyle='#b9d3ea';ctx.lineWidth=.65;ctx.beginPath();ctx.moveTo(p.x,p.y);ctx.lineTo(p.x-p.r*.22,p.y+p.r);ctx.stroke();
   }else if(kind==='petal'||kind==='leaf'){
    ctx.save();ctx.translate(p.x,p.y);ctx.rotate(p.rot);ctx.scale(.55+.45*Math.abs(Math.sin(p.phase)),1);
    ctx.fillStyle=kind==='petal'?(p.hue>.5?'#f2c6d3':'#e0a9bc'):(p.hue>.5?'#b99465':'#ceae78');
    ctx.beginPath();ctx.moveTo(0,-p.r*1.5);ctx.bezierCurveTo(p.r*1.25,-p.r,p.r*1.1,p.r,0,p.r*1.4);ctx.bezierCurveTo(-p.r*1.1,p.r,-p.r*1.25,-p.r,0,-p.r*1.5);ctx.fill();ctx.restore();
   }else{
    if(kind==='firefly'){ctx.fillStyle='#e8c985';ctx.globalAlpha=alpha*.18;ctx.beginPath();ctx.arc(p.x,p.y,p.r*2.7,0,Math.PI*2);ctx.fill();ctx.globalAlpha=alpha;}
    ctx.fillStyle=kind==='firefly'?'#ffe7a1':kind==='stars'?'#dfe8ff':'#f5f7ff';
    ctx.beginPath();ctx.arc(p.x,p.y,kind==='stars'?p.r*.65:p.r,0,Math.PI*2);ctx.fill();
    if(kind==='stars'&&p.hue>.87){ctx.strokeStyle='#e5edff';ctx.lineWidth=.6;ctx.beginPath();ctx.moveTo(p.x-p.r*2,p.y);ctx.lineTo(p.x+p.r*2,p.y);ctx.moveTo(p.x,p.y-p.r*2);ctx.lineTo(p.x,p.y+p.r*2);ctx.stroke();}
   }
  }
  ctx.globalAlpha=1;
 }
 function canAnimate(){return cfg.enabled&&!document.hidden&&!!ctx&&profile().density>0&&profile().opacity>0;}
 function loop(now){
  frame=0;if(!running||!canAnimate()){running=false;last=0;return;}
  if(!last||now-last>=1000/30-1){const dt=last?Math.min(.07,(now-last)/1000):1/30;last=now;paint(dt);}
  frame=requestAnimationFrame(loop);
 }
 function pause(){running=false;if(frame)cancelAnimationFrame(frame);frame=0;last=0;}
 function resume(){if(running||!canAnimate())return;running=true;last=0;frame=requestAnimationFrame(loop);}
 function onResize(){if(resizePending)return;resizePending=true;try{fit();}finally{resizePending=false;}}
 function onVisibility(){if(document.hidden)pause();else{fit();resume();}}
 function bind(){if(observing)return;observing=true;window.addEventListener('resize',onResize);document.addEventListener('visibilitychange',onVisibility);}
 function unbind(){if(!observing)return;observing=false;window.removeEventListener('resize',onResize);document.removeEventListener('visibilitychange',onVisibility);}
 function stop(){pause();unbind();canvas?.remove();canvas=null;ctx=null;particles=[];width=0;height=0;}
 function start(){
  if(!cfg.enabled)return false;
  if(!canvas){canvas=el('canvas');canvas.id='dw2-lt-atmosphere-canvas';canvas.dataset.dw2NoDock='true';canvas.setAttribute('aria-hidden','true');canvas.dataset.layer=cfg.layer;document.body.append(canvas);
   try{ctx=canvas.getContext('2d',{alpha:true});}catch{}
   if(!ctx){stop();return false;}
  }
  canvas.dataset.layer=cfg.layer;fit();bind();population();
  if(canAnimate())resume();else{pause();ctx.clearRect(0,0,width,height);}
  return true;
 }
 function update(){
  if(!cfg.enabled)stop();
  else if(!start()){cfg.enabled=false;save();notify('当前设备无法启动氛围画布。','warning');}
  refresh();
 }
 function setEnabled(flag){cfg.enabled=!!flag;save();update();}
 function selectEffect(id){if(!effects.some(x=>x[0]===id))return;const changed=id!==cfg.effect;cfg.effect=id;if(changed&&ctx){population(true);ctx.clearRect(0,0,width,height);}save();update();}
 function setLayer(id){if(id!=='full'&&id!=='background')return;cfg.layer=id;save();update();}
 function setParam(key,value,persist=true){
  if(!['density','speed','opacity'].includes(key))return;
  profile()[key]=clean(value,profile()[key]);if(persist)save();
  if(ctx){population();if(canAnimate())resume();else{pause();ctx.clearRect(0,0,width,height);}}
  refresh();
 }
 function reset(){const [density,speed,opacity]=defaults[cfg.effect];cfg.profiles[cfg.effect]={density,speed,opacity};save();update();}
 function refresh(){
  const check=byId('dw2-lt-atmos-enabled');if(check)check.checked=cfg.enabled;
  if(!panel)return;
  panel.querySelector('.dw2-lt-atmos-check').checked=cfg.enabled;
  panel.querySelectorAll('[data-atmos-effect]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.atmosEffect===cfg.effect)));
  panel.querySelectorAll('[data-atmos-layer]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.atmosLayer===cfg.layer)));
  for(const key of ['density','speed','opacity']){
   const input=panel.querySelector('[data-atmos-param="'+key+'"]'),value=profile()[key];
   if(input.value!==String(value))input.value=String(value);
   input.style.setProperty('--dw2-lt-atmos-percent',value+'%');panel.querySelector('[data-atmos-value="'+key+'"]').textContent=value+'%';
  }
 }
 function close(){if(panel)save();panel?.remove();panel=null;}
 function buildPane(){
  close();
  const dialog=el('section');dialog.id='dw2-lt-atmos-panel';
  const enabled=el('label','dw2-lt-atmos-enable'),check=el('input','dw2-lt-atmos-check');check.type='checkbox';check.onchange=()=>setEnabled(check.checked);enabled.append(el('span','','启用动态氛围'),check);
  const grid=el('div','dw2-lt-atmos-grid');
  for(const [id,glyph,name] of effects){const b=el('button');b.type='button';b.dataset.atmosEffect=id;b.append(el('span','dw2-lt-atmos-glyph',glyph),el('span','',name));b.onclick=()=>selectEffect(id);grid.append(b);}
  const layers=el('div','dw2-lt-atmos-layers');for(const [id,name] of [['full','全屏飘落'],['background','仅背景']]){const b=el('button','',name);b.type='button';b.dataset.atmosLayer=id;b.onclick=()=>setLayer(id);layers.append(b);}
  const controls=el('div','dw2-lt-atmos-controls'),line=el('div','dw2-lt-atmos-control-head');line.append(el('strong','','氛围参数'));const restore=el('button','dw2-lt-atmos-reset','恢复默认');restore.type='button';restore.onclick=reset;line.append(restore);controls.append(line);
  for(const [key,label] of [['density','粒子密度'],['speed','飘落速度'],['opacity','特效透明度']]){
   const row=el('label','dw2-lt-atmos-row'),value=el('span','dw2-lt-atmos-value'),input=el('input','dw2-lt-atmos-range');value.dataset.atmosValue=key;input.type='range';input.min='0';input.max='100';input.step='1';input.dataset.atmosParam=key;input.setAttribute('aria-label',label);
   input.oninput=()=>setParam(key,Number(input.value),false);input.onchange=()=>setParam(key,Number(input.value));row.append(el('span','',label),value,input);controls.append(row);
  }
  dialog.append(enabled,grid,layers,controls);panel=dialog;refresh();return dialog;
 }
 function settingsBox(){const box=el('div','dw2-lt-module-box'),label=el('label','dw2-lt-switch'),check=el('input');check.type='checkbox';check.id='dw2-lt-atmos-enabled';check.checked=cfg.enabled;check.onchange=()=>setEnabled(check.checked);label.append(check,document.createTextNode(' 启用动态氛围'));box.append(label);return box;}
 function init(){if(cfg.enabled)update();}
 return {init,stop,close,buildPane,settingsBox,setEnabled,syncProfile,capture:()=>JSON.parse(JSON.stringify(cfg))};
})();


/* Header bridge v0.8.2. No mutation of native drawer layout. */
const journalHeader=(()=>{
 const londonDesigns=[
 ['london','London.','PRIVATE JOURNAL','现代杂志','PRIVATE EDITION','#d6cec8',0,600,16,'normal','.005em',true],
 ['spring','春 山','一卷风月 · 半纸浮生','古风诗笺','岁时有序','#b9d9d6',1,500,16,'normal','.06em',false],
 ['cinema','SCENE.','THE STORY CONTINUES','都市电影','THE NEXT SCENE','#d5d6df',0,600,16,'normal','.07em',true],
 ['letter','Lettre.','WORDS LEFT UNSENT','浪漫手札','未完的来信','#d4b8bf',1,500,17,'italic','.01em',true],
 ['changan','长安旧事','山河万里 · 故人如初','中式典藏','故人如初','#d9c5a9',1,500,16,'normal','.045em',false],
 ['archive','ARCHIVE','PERSONAL COLLECTION','极简冷调','PRIVATE COLLECTION','#c5cbd1',0,500,14,'normal','.11em',true]];
 const momentsDesigns=[
 ['moments-feed','MOMENTS.','life, softly collected','私人动态','仅彼此可见','#b7c9b9',0,500,16,'normal','.10em',true],
 ['moments-us','Between Us.','tiny moments we kept','恋人日常','♡  our little world','#dec3ce',2,400,17,'italic','.005em',true],
 ['moments-living','Soft Living','coffee, weather, and little things','生活方式','slow days','#d8cbb5',2,400,17,'normal','.015em',true],
 ['moments-scene','SCENE','a few seconds worth keeping','电影碎片','FRAME · 01','#c0ced9',0,500,16,'normal','.16em',true],
 ['moments-notes','Tender Notes','written quietly, kept gently','温柔手札','只言片语','#d4c2d2',2,400,16,'italic','.005em',true],
 ['moments-archive','ARCHIVE','personal feed / updated quietly','极简社交','PRIVATE FEED','#c9cdd1',0,500,14,'normal','.14em',true]];
 const designs=[...londonDesigns,...momentsDesigns];
 function family(){try{const marker=getComputedStyle(document.documentElement).getPropertyValue('--dw2-lj-header-family').trim();if(marker==='moments')return 'moments';const name=document.getElementById('themes')?.value||'';return /仿\s*Mufy.*朋友圈|Mufy.*Moments/i.test(name)?'moments':'london';}catch{return 'london';}}
 const group=()=>family()==='moments'?momentsDesigns:londonDesigns;
 const groupValid=id=>group().some(d=>d[0]===id);
 const valid=id=>designs.some(d=>d[0]===id), fonts=['-apple-system, BlinkMacSystemFont, Arial, sans-serif','"Noto Serif SC","Songti SC",serif','Georgia,"Times New Roman","Noto Serif SC",serif'];
 const cleanMap=x=>{const o=Object.create(null);if(x&&typeof x==='object')for(const [k,v] of Object.entries(x))if(k.length<1000&&valid(v))o[k]=v;return o;};
 function cleanLocation(x){if(!x||typeof x.lat!=='number'||typeof x.lon!=='number'||!Number.isFinite(x.lat)||!Number.isFinite(x.lon)||Math.abs(x.lat)>90||Math.abs(x.lon)>180)return null;return {lat:Math.round(x.lat*100)/100,lon:Math.round(x.lon*100)/100,label:String(x.label||'当前位置').trim().slice(0,40)||'当前位置'};}
 const limits={title:18,subtitle:40,right:24};
 const tidy=(v,key)=>Array.from(String(v??'').replace(/[\u0000-\u001f\u007f]/g,' ').replace(/[\uD800-\uDFFF]/gu,'').trim()).slice(0,limits[key]).join('');
 function cleanCopy(x){const o=Object.create(null);if(x&&typeof x==='object')for(const [k,v] of Object.entries(x)){if(k.length>2100||!v||typeof v!=='object')continue;try{const [level,entity,id]=JSON.parse(k);if(!['global','character','chat'].includes(level)||typeof entity!=='string'||!valid(id))continue;const item={};for(const key of Object.keys(limits))if(typeof v[key]==='string')item[key]=tidy(v[key],key);o[k]=item;}catch{}}return o;}
 const old=state.journalHeader||{};
 function familyPrefs(x,list){const allowed=id=>list.some(d=>d[0]===id),filter=x=>{const map=cleanMap(x);for(const k of Object.keys(map))if(!allowed(map[k]))delete map[k];return map;};return {enabled:x?.enabled!==false,global:allowed(x?.global)?x.global:list[0][0],characters:filter(x?.characters),chats:filter(x?.chats),weather:x?.weather===true};}
 const cfg=state.journalHeader={...familyPrefs(old,londonDesigns),moments:familyPrefs(old.moments,momentsDesigns),location:cleanLocation(old.location),copy:cleanCopy(old.copy)};
 const prefs=()=>family()==='moments'?cfg.moments:cfg;
 const keys=['title','subtitle','font','weight','size','style','color','spacing','right','icon','right-pad','right-font'].map(x=>'--dw2-lj-header-'+x);
 let active=false,panel=null,scope='global',last=null,due=0,req=null,searchReq=null,locEpoch=0,status='',searchStatus='',choices=[],bus=null,event=null,ctxSig='',editorKey='';
 const el=(tag,cls,txt)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(txt!==undefined)n.textContent=txt;return n;};
 const bridge=()=>{try{return getComputedStyle(document.documentElement).getPropertyValue('--dw2-lj-header-bridge').trim()==='1';}catch{return false;}};
 function context(){try{
  if(document.body?.classList.contains('jd-bookshelf-home-active')||document.querySelector('#chat .welcomePanel'))return {entity:'',chat:''};
  const c=globalThis.SillyTavern?.getContext?.(),id=c?.getCurrentChatId?.()??c?.chatId;if(id===undefined||id===null||id==='')return {entity:'',chat:''};
  const avatar=c?.characters?.[c?.characterId]?.avatar;
  const entity=c?.groupId!==undefined&&c?.groupId!==null&&c.groupId!==''?'group:'+c.groupId:avatar?'character:'+avatar:'';
  return {entity,chat:entity?JSON.stringify([entity,String(id)]):''};
 }catch{return {entity:'',chat:''};}}
 const resolved=(c=context())=>{const p=prefs();return p.chats[c.chat]||p.characters[c.entity]||(groupValid(studio.header()?.id)?studio.header().id:p.global);};
 const design=()=>group().find(d=>d[0]===resolved())||group()[0];
 const copyKey=(level,entity,id)=>JSON.stringify([level,entity,id]);
 function wording(d,c=context(),level='chat'){
  const out={title:d[1],subtitle:d[2],right:d[4]};
  const apply=(l,e)=>Object.assign(out,cfg.copy[copyKey(l,e,d[0])]||{});
  apply('global','');
  if(level!=='global'&&c.entity&&studio.header()?.id===d[0])Object.assign(out,studio.header().copy||{});
  if(level!=='global'&&c.entity&&prefs().characters[c.entity]===d[0])apply('character',c.entity);
  if(level==='chat'&&c.chat&&prefs().chats[c.chat]===d[0])apply('chat',c.chat);
  if(!out.title)out.title=d[1];return out;
 }
 function editorTarget(){
  const c=context(),id=scope==='global'?prefs().global:scope==='character'?prefs().characters[c.entity]:prefs().chats[c.chat],entity=scope==='global'?'':scope==='character'?c.entity:c.chat;
  if(!groupValid(id)||(scope!=='global'&&!entity))return null;
  return {key:copyKey(scope,entity,id),d:designs.find(x=>x[0]===id),c,level:scope};
 }
 function saveCopy(t,values){if(!t||!prefs().enabled||!bridge())return false;
  const current=editorTarget();if(!current||current.key!==t.key)return false;
  const out={};for(const k of Object.keys(limits))out[k]=tidy(values[k],k);
  if(!out.title)out.title=t.d[1];cfg.copy[t.key]=out;save();tick();return true;
 }
 function resetCopy(t){if(!t||!prefs().enabled||!bridge())return false;const current=editorTarget();if(!current||current.key!==t.key)return false;delete cfg.copy[t.key];save();tick();return true;}
 const svg=s=>'url("data:image/svg+xml,'+encodeURIComponent(s)+'")';
 const quote=s=>JSON.stringify(String(s));
 const xml=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
 function weatherKind(code,day){if(code===0)return day?'sun':'moon';if([1,2,3].includes(code))return 'cloud';if([45,48].includes(code))return 'fog';if([71,73,75,77,85,86].includes(code))return 'snow';if([95,96,99].includes(code))return 'storm';if([51,53,55,56,57,61,63,65,66,67,80,81,82].includes(code))return 'rain';return 'unknown';}
 const weatherNames={sun:'晴',moon:'晴夜',cloud:'多云',fog:'雾',snow:'雪',rain:'雨',storm:'雷雨',unknown:'未知'};
 const icons={sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',moon:'<path d="M20 15A8.5 8.5 0 0 1 9 4a8.5 8.5 0 1 0 11 11Z"/>',cloud:'<path d="M6 18h12a4 4 0 0 0 0-8 6 6 0 0 0-11-1 4.5 4.5 0 0 0-1 9Z"/>',fog:'<path d="M6 14h12a3.5 3.5 0 0 0 0-7 6 6 0 0 0-11-1M3 18h18M6 22h12"/>',snow:'<path d="M12 2v20M3 7l18 10M3 17 21 7M9 4l3 3 3-3M9 20l3-3 3 3"/>',rain:'<path d="M6 14h12a3.5 3.5 0 0 0 0-7 6 6 0 0 0-11-1 4 4 0 0 0-1 8ZM8 17l-2 4m7-4-2 4m7-4-2 4"/>',storm:'<path d="M6 13h12a3.5 3.5 0 0 0 0-7 6 6 0 0 0-11-1M13 12l-4 6h4l-2 5"/>'};
 function clear(){const r=document.documentElement;r.removeAttribute('data-dw2-lj-header');for(const k of keys)if(r.style.getPropertyValue(k))r.style.removeProperty(k);}
 function display(){if(!active||!prefs().enabled||!bridge()){clear();return;}
  const d=design(),r=document.documentElement;if(r.getAttribute('data-dw2-lj-header')!==d[0])r.setAttribute('data-dw2-lj-header',d[0]);
  const copy=wording(d);let right=copy.right,icon='none',pad='23px';
  if(prefs().weather&&d[11]){const label=cfg.location?.label||'';
   if(last&&Date.now()-last.at<3600000){right=(label.slice(0,12)||'LOCAL')+' · '+Math.round(last.temp*10)/10+'°C'+(Date.now()-last.at>1200000?'*':'');
    if(icons[last.kind]){icon=svg('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="'+d[5]+'" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round">'+icons[last.kind]+'</svg>');pad='38px';}
   }else right=label?label.slice(0,12)+' · --°C':'天气未设置';
  }
  const measure=(s,size,spacing)=>Array.from(s).reduce((sum,ch)=>sum+(/[^\x00-\x7f]/.test(ch)?size:size*.68)+spacing,0);
  const subColor=d[0]==='spring'?'#cfdfe0':d[5],fit=measure(copy.subtitle,7,.8)>140?' textLength="140" lengthAdjust="spacingAndGlyphs"':'';
  const subtitle=copy.subtitle?svg('<svg xmlns="http://www.w3.org/2000/svg" width="144" height="9" viewBox="0 0 144 9"><text x="0" y="7" font-family="Arial,sans-serif" font-size="7" letter-spacing=".8" fill="'+subColor+'"'+fit+'>'+xml(copy.subtitle)+'</text></svg>'):'none';
  const titleSize=Math.max(10,Math.min(d[8],Math.floor(d[8]*145/Math.max(145,measure(copy.title,d[8],1)))));
  const values=[quote(copy.title),subtitle,fonts[d[6]],String(d[7]),titleSize+'px',d[9],d[5],d[10],quote(right),icon,pad,fonts[d[6]]];keys.forEach((k,i)=>{if(r.style.getPropertyValue(k)!==values[i])r.style.setProperty(k,values[i]);});
 }
 const canWeather=()=>active&&prefs().enabled&&bridge()&&prefs().weather&&!!cfg.location&&design()[11]&&!document.hidden;
 function cancel(){req?.abort();req=null;}
 function setStatus(t){status=t;refresh();}
 async function json(url,ctl){const timer=setTimeout(()=>ctl.abort(),12000);try{const r=await fetch(url,{signal:ctl.signal,credentials:'omit',referrerPolicy:'no-referrer'});if(!r.ok)throw Error('HTTP '+r.status);return await r.json();}finally{clearTimeout(timer);}}
 async function forecast(force=false){
  if(!canWeather()||req||(!force&&Date.now()<due))return;
  const loc=cfg.location,ctl=new AbortController();req=ctl;due=Date.now()+900000;setStatus('正在更新天气…');
  try{const q=new URLSearchParams({latitude:String(loc.lat),longitude:String(loc.lon),current:'temperature_2m,weather_code,is_day',temperature_unit:'celsius',timezone:'auto',forecast_days:'1'});
   const d=await json('https://api.open-meteo.com/v1/forecast?'+q,ctl),c=d.current;
   if(req!==ctl||!canWeather()||cfg.location!==loc)return;
   if(typeof c?.temperature_2m!=='number'||!Number.isFinite(c.temperature_2m)||typeof c.weather_code!=='number')throw Error('invalid data');
   last={temp:c.temperature_2m,kind:weatherKind(c.weather_code,c.is_day===1),at:Date.now()};setStatus(loc.label+' · '+weatherNames[last.kind]+' · '+last.temp+'°C');
  }catch{if(req===ctl){due=Date.now()+120000;setStatus('天气暂不可用，可重试。'+(last?' 保留上次数据。':''));}}
  finally{if(req===ctl)req=null;display();}
 }
 function tick(){if(!active)return;const c=context(),sig=JSON.stringify([family(),c.entity,c.chat,resolved(c),bridge()]);if(sig!==ctxSig){ctxSig=sig;refresh();}if(!canWeather()&&req){cancel();due=0;}display();void forecast();}
 function selectStyle(id){if(!groupValid(id)||!bridge()||!prefs().enabled)return false;const c=context();if(scope==='global')prefs().global=id;else if(scope==='character'&&c.entity)prefs().characters[c.entity]=id;else if(scope==='chat'&&c.chat)prefs().chats[c.chat]=id;else return false;save();tick();refresh();return true;}
 function unbind(){const c=context();if(scope==='character'&&c.entity)delete prefs().characters[c.entity];if(scope==='chat'&&c.chat)delete prefs().chats[c.chat];save();tick();refresh();}
 function stopSearch(){searchReq?.abort();searchReq=null;}
 function setEnabled(v){prefs().enabled=!!v;if(!v){cancel();locEpoch++;stopSearch();due=0;}save();tick();refresh();}
 function setWeather(v){prefs().weather=!!v;if(!v){cancel();locEpoch++;stopSearch();due=0;status='';}save();tick();refresh();}
 function setLocation(x){const loc=cleanLocation(x);if(!loc)return false;locEpoch++;cancel();last=null;due=0;cfg.location=loc;status='';save();tick();refresh();return true;}
 function clearLocation(){locEpoch++;cancel();stopSearch();cfg.location=null;last=null;due=0;status='';choices=[];searchStatus='';save();tick();refresh();}
 async function searchCity(name){if(!active||!prefs().enabled||!prefs().weather||!bridge())return;name=String(name||'').trim().slice(0,80);if(name.length<2){searchStatus='请输入至少两个字符。';refresh();return;}stopSearch();const ctl=new AbortController();searchReq=ctl;choices=[];searchStatus='搜索中…';refresh();
  try{const q=new URLSearchParams({name,count:'8',language:'zh',format:'json'});const d=await json('https://geocoding-api.open-meteo.com/v1/search?'+q,ctl);if(searchReq!==ctl)return;choices=(Array.isArray(d.results)?d.results:[]).slice(0,8).map(x=>({loc:cleanLocation({lat:x.latitude,lon:x.longitude,label:x.name}),name:[x.name,x.admin1,x.country].filter(Boolean).filter((v,i,a)=>a.indexOf(v)===i).join(' · ')})).filter(x=>x.loc);searchStatus=choices.length?'请选择城市':'未找到城市，试试英文名称。';}catch{if(searchReq===ctl)searchStatus='城市搜索失败，请检查网络。';}finally{if(searchReq===ctl)searchReq=null;refresh();}
 }
 function locate(){if(!active||!prefs().enabled||!prefs().weather||!bridge())return;if(!navigator.geolocation){setStatus('当前 WebView 不支持定位，请手动选城市。');return;}const token=++locEpoch;setStatus('等待系统定位授权…');try{navigator.geolocation.getCurrentPosition(p=>{if(token===locEpoch&&active&&prefs().weather&&prefs().enabled)setLocation({lat:p.coords.latitude,lon:p.coords.longitude,label:'当前位置'});},()=>{if(token===locEpoch)setStatus('无法定位，请授权或手动选城市。');},{enableHighAccuracy:false,timeout:12000,maximumAge:300000});}catch{setStatus('定位接口不可用，请手动选城市。');}}
 function refresh(){if(!panel)return;const c=context(),ok=bridge(),selected=scope==='global'?prefs().global:scope==='character'?prefs().characters[c.entity]:prefs().chats[c.chat];
  const q=s=>panel.querySelector(s);
  q('.dw2-lt-header-enabled').checked=prefs().enabled;q('.dw2-lt-header-support').textContent=ok?(family()==='moments'?'朋友圈':'London')+' · '+design()[3]:'请选择支持刊头联动的主题。';
  const grid=q('.dw2-lt-header-designs'),currentFamily=family();if(grid.dataset.family!==currentFamily){grid.dataset.family=currentFamily;grid.replaceChildren(...group().map(d=>{const b=el('button');b.type='button';b.dataset.headerDesign=d[0];const t=el('strong','',d[1]);t.style.fontFamily=fonts[d[6]];t.style.fontStyle=d[9];b.append(t,el('small','',d[3]));b.onclick=()=>selectStyle(d[0]);return b;}));}
  panel.querySelectorAll('[data-header-scope]').forEach(b=>{const id=b.dataset.headerScope;b.disabled=id==='character'?!c.entity:id==='chat'?!c.chat:false;b.setAttribute('aria-pressed',String(scope===id));});
  panel.querySelectorAll('[data-header-design]').forEach(b=>{b.disabled=!ok||!prefs().enabled||(scope==='character'&&!c.entity)||(scope==='chat'&&!c.chat);b.setAttribute('aria-pressed',String(b.dataset.headerDesign===selected));});
  q('.dw2-lt-header-unbind').hidden=scope==='global';q('.dw2-lt-header-unbind').disabled=!selected;
  const target=editorTarget(),key=target?.key||'',canEdit=!!target&&ok&&prefs().enabled;
  const edit=q('.dw2-lt-header-copy'),copyFields=edit.querySelectorAll('[data-header-copy]');
  if(editorKey!==key){editorKey=key;const v=target?wording(target.d,target.c,target.level):{};
   for(const f of copyFields)f.value=v[f.dataset.headerCopy]??'';
  }
  for(const f of copyFields)f.disabled=!canEdit;
  q('.dw2-lt-header-copy-save').disabled=!canEdit;q('.dw2-lt-header-copy-reset').disabled=!canEdit||!cfg.copy[key];
  q('.dw2-lt-header-copy-note').textContent=!target?'先在此范围选择一套刊头。':(scope==='global'?'全局':scope==='character'?'当前角色':'当前聊天')+' · '+target.d[3]+(prefs().weather&&target.d[11]?' · 天气开启时右侧显示天气':'');
  panel.querySelectorAll('[data-header-design]').forEach(b=>{const d=designs.find(x=>x[0]===b.dataset.headerDesign);if(d){const c2=scope==='global'?{entity:'',chat:''}:c;const title=wording(d,c2,scope).title;const t=b.querySelector('strong');if(t.textContent!==title)t.textContent=title;}});
  q('.dw2-lt-header-weather').checked=prefs().weather;q('.dw2-lt-header-weather-controls').hidden=!prefs().weather;q('.dw2-lt-header-location').textContent=cfg.location?'已选：'+cfg.location.label:'尚未选择城市或定位';
  q('.dw2-lt-header-weather-status').textContent=!ok?'当前主题不支持联动。':!design()[11]?'古风刊头不显示现实天气。':status||'天气每 15 分钟更新。';q('.dw2-lt-header-search-status').textContent=searchStatus;
  const list=q('.dw2-lt-header-results'),sig=JSON.stringify(choices);if(list.dataset.sig!==sig){list.dataset.sig=sig;list.replaceChildren(...choices.map(x=>{const b=el('button','',x.name);b.type='button';b.onclick=()=>{setLocation(x.loc);choices=[];searchStatus='';refresh();};return b;}));}
  panel.querySelectorAll('[data-header-weather-action]').forEach(b=>b.disabled=!ok||!prefs().enabled||!prefs().weather||(b.dataset.headerWeatherAction==='refresh'&&!cfg.location));
 }
 function close(){panel?.remove();panel=null;editorKey='';stopSearch();}
 function buildPane(){close();const p=el('section','dw2-lt-header-pane');panel=p;scope='global';
  const enable=el('label','dw2-lt-header-row'),check=el('input','dw2-lt-header-enabled');check.type='checkbox';check.onchange=()=>setEnabled(check.checked);enable.append(el('span','','启用刊头联动'),check);
  const support=el('small','dw2-lt-header-support'),scopes=el('div','dw2-lt-header-scopes');
  for(const [id,label] of [['global','全局'],['character','当前角色'],['chat','当前聊天']]){const b=el('button','',label);b.type='button';b.dataset.headerScope=id;b.onclick=()=>{scope=id;refresh();};scopes.append(b);}
  const grid=el('div','dw2-lt-header-designs');
  const un=el('button','dw2-lt-header-unbind','取消当前绑定 · 恢复上级');un.type='button';un.onclick=unbind;
  const edit=el('details','dw2-lt-header-copy'),summary=el('summary','','自定义刊头文案'),note=el('small','dw2-lt-header-copy-note');
  edit.append(summary,note);
  const fields={};
  for(const [key,label] of [['title','主标题'],['subtitle','副标题'],['right','右侧文案']]){
   const row=el('label','dw2-lt-header-copy-field'),f=el('input');f.type='text';f.dataset.headerCopy=key;f.maxLength=limits[key]*2;f.placeholder=label;f.setAttribute('aria-label',label);fields[key]=f;row.append(el('span','',label),f);edit.append(row);
  }
  const buttons=el('div','dw2-lt-header-copy-actions'),reset=el('button','dw2-lt-header-copy-reset','恢复默认'),apply=el('button','dw2-lt-header-copy-save','保存文案');
  reset.type=apply.type='button';reset.onclick=()=>{if(resetCopy(editorTarget())){editorKey='';refresh();}};
  apply.onclick=()=>{const t=editorTarget();if(t?.key!==editorKey)return;if(saveCopy(t,Object.fromEntries(Object.entries(fields).map(([k,f])=>[k,f.value])))){editorKey='';refresh();}};
  buttons.append(reset,apply);edit.append(buttons);
  const weather=el('label','dw2-lt-header-row'),w=el('input','dw2-lt-header-weather');w.type='checkbox';w.onchange=()=>setWeather(w.checked);weather.append(el('span','','显示真实天气'),w);
  const controls=el('section','dw2-lt-header-weather-controls'),location=el('small','dw2-lt-header-location'),searchRow=el('div','dw2-lt-header-search'),input=el('input');input.type='search';input.placeholder='搜索城市 / City';input.setAttribute('aria-label','搜索城市');
  function btn(name,key,fn){const b=el('button','',name);b.type='button';b.dataset.headerWeatherAction=key;b.onclick=fn;return b;}
  searchRow.append(input,btn('搜索','search',()=>searchCity(input.value)));input.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();void searchCity(input.value);}};
  const results=el('div','dw2-lt-header-results'),searchInfo=el('small','dw2-lt-header-search-status'),actions=el('div','dw2-lt-header-actions');
  actions.append(btn('授权定位','locate',locate),btn('刷新天气','refresh',()=>forecast(true)),btn('清除位置','clear',clearLocation));
  controls.append(location,searchRow,searchInfo,results,actions,el('small','dw2-lt-header-privacy','定位仅按需读取，约公里级坐标发送至 Open-Meteo；城市搜索也由该服务处理。'),el('small','dw2-lt-header-weather-status'));
  p.append(enable,support,scopes,grid,un,edit,weather,controls);refresh();return p;
 }
 function init(){if(active)return;active=true;document.addEventListener('visibilitychange',tick);try{const c=globalThis.SillyTavern?.getContext?.();bus=c?.eventSource;event=(c?.eventTypes||c?.event_types)?.CHAT_CHANGED;if(event)bus?.on?.(event,tick);}catch{}tick();}
 function stop(){active=false;locEpoch++;cancel();stopSearch();document.removeEventListener('visibilitychange',tick);if(event){try{if(bus?.removeListener)bus.removeListener(event,tick);else bus?.off?.(event,tick);}catch{}}bus=null;event=null;clear();close();}
 // Homepage only consumes the existing weather cache; never makes a second request.
 function homeWeather(){
  if(!active||!bridge()||family()!=='london'||!prefs().enabled||!prefs().weather)return null;
  const loc=cfg.location;
  if(!loc)return {text:'天气未设置',kind:''};
  if(!last||Date.now()-last.at>=3600000)return {text:loc.label+' · 天气待更新',kind:''};
  return {text:loc.label+' · '+Math.round(last.temp*10)/10+'°C'+(Date.now()-last.at>1200000?'*':''),kind:last.kind};
 }
 return {init,stop,tick,buildPane,close,capture:()=>({id:design()[0],copy:wording(design())}),context,homeWeather};
})();



// ============================================================
// London Journal — native welcome only, opt-in via theme marker.
// No cloned chat records, no native callbacks replaced, no location requests.
// ============================================================
const londonHome=(()=>{
 const defaults={enabled:true,showCover:true,link:'',height:185,opacity:100,pos:47};
 const limit=(v,min,max,d)=>typeof v==='number'&&Number.isFinite(v)?Math.max(min,Math.min(max,v)):d;
 function cleanLink(v){if(typeof v!=='string'||v.length>4096)return '';try{const u=new URL(v.trim());return u.protocol==='https:'&&!u.username&&!u.password?u.href:'';}catch{return '';}}
 function clean(x){return {enabled:true,showCover:x?.showCover!==false,link:cleanLink(x?.link),height:limit(x?.height,95,320,185),opacity:limit(x?.opacity,0,100,100),pos:limit(x?.pos,0,100,47)};}
 state.londonHome=clean(state.londonHome);state.momentsHome=clean(state.momentsHome);
 let active=false,mounted=null,observer=null,chat=null,frame=0,personaModule=null,personaRequested=false;
 const variant=()=>{try{const s=getComputedStyle(document.documentElement);if(s.getPropertyValue('--dw2-moments-home-bridge').trim()==='1')return 'moments';if(s.getPropertyValue('--dw2-lj-home-bridge').trim()==='1')return 'london';}catch{}return '';};
 const config=f=>state[f==='moments'?'momentsHome':'londonHome'];
 const momentsCover='https://image.58sb.cn/file/img/g59gLYIH.jpg';
 // Both themes own fixed editorial copy and default covers; JS binds live data.
 function themeText(key,fallback,f='moments'){try{const raw=getComputedStyle(document.documentElement).getPropertyValue((f==='moments'?'--dw2-mh-':'--dw2-ljh-')+key).trim();if(!raw)return fallback;const value=JSON.parse(raw);return typeof value==='string'&&value.length<=4096?value:fallback;}catch{return fallback;}}
 const themeRevision=f=>f?getComputedStyle(document.documentElement).getPropertyValue(f==='moments'?'--dw2-mh-home-revision':'--dw2-ljh-home-revision').trim():'';

 function readPersona(){if(!personaRequested){personaRequested=true;void import('/scripts/personas.js').then(m=>{personaModule=m;if(active)schedule();}).catch(()=>{});}
  try{const c=globalThis.SillyTavern?.getContext?.(),id=personaModule?.user_avatar;return {name:String(c?.name1||'黛薇儿'),src:id&&typeof c?.getThumbnailUrl==='function'?c.getThumbnailUrl('persona',id):''};}catch{return {name:'黛薇儿',src:''};}
 }
 const defaultCover='https://image.58sb.cn/file/img/H2fWq6Fl.jpg';
 // User-selected London homepage cover. A saved custom link still takes precedence.
 const supported=(f)=>!!variant()&&(!f||variant()===f);
 const el=(tag,cls,txt)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(txt!==undefined)n.textContent=txt;return n;};
 function btn(label,fn){const b=el('button','dw2-ljh-action',label);b.type='button';b.setAttribute('aria-label',label);b.onclick=fn;return b;}
 function restore(){if(!mounted)return;const m=mounted;mounted=null;m.root.classList.remove('dw2-ljh-active','dw2-ljh-refined','dw2-ljh-more','dw2-ljh-editorial','dw2-moments-home');clearDirectory(m);m.shortcutParent.insertBefore(m.shortcuts,m.next?.parentNode===m.shortcutParent?m.next:null);m.hero.remove();m.directory.remove();}
 function mount(root,f){
  const moments=f==='moments',copyFor=(key,defaultText)=>themeText(key,defaultText,f);
  const shortcuts=root.querySelector('.welcomeShortcuts'),header=root.querySelector('.welcomeHeaderTitle');
  if(!shortcuts||!header)return;
  const hero=el('section','dw2-ljh-hero'),cover=el('div','dw2-ljh-cover'),img=el('img');img.alt='';img.referrerPolicy='no-referrer';img.decoding='async';img.loading='lazy';
  img.onerror=()=>cover.classList.add('dw2-ljh-cover-error');img.onload=()=>cover.classList.remove('dw2-ljh-cover-error');cover.append(img);
  const meta=el('div','dw2-ljh-meta');meta.append(el('span','',moments?copyFor('meta','PRIVATE DIARY'):copyFor('meta','THE PRIVATE EDITION')));
  const title=el('h1','dw2-ljh-title',moments?copyFor('title','Dear Moments.'):copyFor('title','London.')),sub=el('div','dw2-ljh-sub',moments?copyFor('subtitle','LIFE, SOFTLY COLLECTED'):copyFor('subtitle','THE ART OF EVERYDAY LIFE')),credit=el('div','dw2-ljh-credit',moments?copyFor('signature','FOR DW2 · BY SY7'):copyFor('signature','FOR DW2 · BY SY7'));
  const line=el('div','dw2-ljh-line'),copy=el('span','dw2-ljh-copy',moments?copyFor('quote','In ordinary days, we find extraordinary little things.'):copyFor('quote','Somewhere between the pages, we found a little world of our own.'));
  const directory=el('div','dw2-ljh-directory');directory.append(el('span','',moments?copyFor('directory','Little Moments'):copyFor('directory','Recently Written')),el('small','',moments?copyFor('directory-sub','SOMEWHERE IN TIME'):copyFor('directory-sub','CHAPTERS IN PROGRESS · 1896')));
  const shortcutParent=shortcuts.parentNode,next=shortcuts.nextSibling;
  // The archive always appends its real return button to .welcomeShortcuts.
  // Move only that container, not the native handlers or the individual buttons.
  meta.append(shortcuts);line.append(copy);hero.append(cover,meta);
  let profile=null;
  if(moments){const section=el('div','dw2-mh-profile'),portrait=el('div','dw2-mh-portrait'),avatar=el('img'),fallback=el('span','','♡'),words=el('div','dw2-mh-profile-copy'),name=el('strong','dw2-mh-name','黛薇儿');
   avatar.alt='';avatar.hidden=true;avatar.onerror=()=>{avatar.hidden=true;fallback.hidden=false;};avatar.onload=()=>{avatar.hidden=false;fallback.hidden=true;};
   portrait.append(avatar,fallback);words.append(name,el('span','',copyFor('profile-quote','Collecting little pieces of happiness.')),el('small','',copyFor('profile-private','♡ 仅自己可见 · PRIVATE DIARY')));section.append(portrait,words);hero.append(section);profile={avatar,fallback,name,src:null};
  }
  hero.append(title,sub,credit,line);root.prepend(hero);header.prepend(directory);
  root.classList.add('dw2-ljh-active','dw2-ljh-refined');if(moments)root.classList.add('dw2-moments-home');
  mounted={root,hero,cover,img,shortcuts,shortcutParent,next,directory,f,revision:themeRevision(f),profile,rows:new Map(),headerIcons:[],openRow:null};
  decorateDirectory(mounted,header);
 }
 function icon(kind){
  const paths={
   settings:'<circle cx="12" cy="12" r="3"/><path d="M10 3h4l.6 2.6 2 .9 2.3-1.4 2 3.5-2 1.8v2.2l2 1.8-2 3.5-2.3-1.4-2 .9L14 21h-4l-.6-2.6-2-.9-2.3 1.4-2-3.5 2-1.8v-2.2l-2-1.8 2-3.5 2.3 1.4 2-.9Z"/>',
   close:'<path d="m6 6 12 12M18 6 6 18"/>',
   open:'<path d="m6 9 6 6 6-6"/>',
   more:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
   pin:'<path d="m16 3 5 5-3 1-4 5v3l-3 1-2-2-5 5m5-5-3-3 1-3h3l5-4z"/>',
   edit:'<path d="m5 16-1 4 4-1L20 7l-3-3L5 16ZM14 7l3 3M4 4h7"/>',
   trash:'<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v7m4-7v7"/>'
  };
  const s=document.createElementNS('http://www.w3.org/2000/svg','svg');s.setAttribute('viewBox','0 0 24 24');s.setAttribute('class','dw2-ljh-fine-icon');s.setAttribute('fill','none');s.setAttribute('stroke','currentColor');s.setAttribute('stroke-width','1.4');s.setAttribute('stroke-linecap','round');s.setAttribute('stroke-linejoin','round');s.setAttribute('aria-hidden','true');s.innerHTML=paths[kind]||'';return s;
 }
 function closeRow(m,focus=false){
  const rec=m.openRow;if(!rec)return;m.openRow=null;rec.row.classList.remove('dw2-ljh-row-open');rec.more.setAttribute('aria-expanded','false');if(focus&&rec.more.isConnected)rec.more.focus({preventScroll:true});
 }
 function formatDate(node){
  const raw=node.textContent.trim(),long=node.getAttribute('title')||'';
  // The English month order is explicit; leave unrecognized locale formats untouched.
  const iso=raw.match(/^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})$/);
  const us=raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  let d=long?new Date(long):new Date(NaN);
  if(!Number.isFinite(d.getTime())&&(iso||us)){const y=Number(iso?iso[1]:us[3]),month=Number(iso?iso[2]:us[1]),day=Number(iso?iso[3]:us[2]);const trial=new Date(y,month-1,day);if(trial.getFullYear()===y&&trial.getMonth()===month-1&&trial.getDate()===day)d=trial;}
  return Number.isFinite(d.getTime())?new Intl.DateTimeFormat('en-GB',{day:'2-digit',month:'short',year:'numeric'}).format(d).toUpperCase():raw;
 }
 function restoreRow(rec){
  rec.row.classList.remove('dw2-ljh-row-open','dw2-ljh-row-ready');rec.more.remove();rec.timeline?.remove();rec.actions?.removeEventListener('click',rec.actionClick);
  for(const s of rec.icons)s.remove();
  if(rec.date&&rec.date.textContent===rec.formatted)rec.date.textContent=rec.original;
 }
 function decorateRows(m){
  const list=m.root.querySelector('.recentChatList');if(!list)return;
  for(const [row,rec] of m.rows)if(!list.contains(row)){if(m.openRow===rec)closeRow(m);restoreRow(rec);m.rows.delete(row);}
  for(const row of list.querySelectorAll('.recentChat')){
   if(m.rows.has(row))continue;
   const actions=row.querySelector('.chatActions'),info=row.querySelector('.recentChatInfo');if(!actions||!info)continue;
   const more=el('button','dw2-ljh-row-more');more.type='button';more.title='故事管理';more.setAttribute('aria-label','故事管理');more.setAttribute('aria-expanded','false');more.append(icon('more'));
   const date=row.querySelector('.chatDate'),original=date?.textContent||'',formatted=date?formatDate(date):'';
   if(date)date.textContent=formatted;
   let timeline=null,shown=formatted;
   if(m.f==='moments'){const match=formatted.match(/^(\d{2}) ([A-Z]{3}) (\d{4})$/);if(match){timeline=el('span','dw2-mh-date');timeline.append(el('strong','',match[1]),el('small','',match[2]));timeline.setAttribute('aria-label',formatted);row.prepend(timeline);if(date){shown=match[3];date.textContent=shown;}}}
   const icons=[];for(const [sel,kind] of [['.pinChat','pin'],['.renameChat','edit'],['.deleteChat','trash']]){const b=actions.querySelector(sel);if(b){const s=icon(kind);b.append(s);icons.push(s);}}
   const rec={row,more,actions,date,original,formatted:shown,timeline,icons,actionClick:null};
   more.onclick=e=>{e.preventDefault();e.stopPropagation();const was=m.openRow===rec;closeRow(m);if(!was){m.openRow=rec;row.classList.add('dw2-ljh-row-open');more.setAttribute('aria-expanded','true');}};
   // Native handlers execute on the original buttons, including delete confirmation.
   rec.actionClick=e=>{if(e.target.closest('button'))closeRow(m);};
   actions.addEventListener('click',rec.actionClick);
   row.append(more);row.classList.add('dw2-ljh-row-ready');m.rows.set(row,rec);
  }
 }
 function decorateDirectory(m,header){
  m.root.classList.add('dw2-ljh-editorial');
  for(const [sel,kind] of [['.recentChatsSettings','settings'],['.hideRecentChats','close'],['.showRecentChats','open']]){
   const n=header.querySelector(sel);if(n){const s=icon(kind);n.append(s);m.headerIcons.push(s);}
  }
  m.settingsButton=header.querySelector('.recentChatsSettings');
  m.settingsClick=e=>{if(m.nativeFallback)return;e.preventDefault();e.stopImmediatePropagation();void recentSettings(m);};
  m.settingsButton?.addEventListener('click',m.settingsClick,true);
  m.outside=e=>{if(m.openRow&&!m.openRow.row.contains(e.target))closeRow(m);};
  m.escape=e=>{if(e.key==='Escape'&&m.openRow){e.stopPropagation();closeRow(m,true);}};
  m.moreClick=e=>{if(e.target.closest('button.showMoreChats'))syncMore(m);};m.root.addEventListener('click',m.moreClick);
  document.addEventListener('pointerdown',m.outside,true);m.root.addEventListener('keydown',m.escape);
  decorateRows(m);
 }
 function clearDirectory(m){
  closeRow(m);m.settingsButton?.removeEventListener('click',m.settingsClick,true);document.removeEventListener('pointerdown',m.outside,true);m.root.removeEventListener('keydown',m.escape);m.root.removeEventListener('click',m.moreClick);
  for(const rec of m.rows.values())restoreRow(rec);m.rows.clear();for(const s of m.headerIcons)s.remove();
  for(const b of m.root.querySelectorAll('button.showMoreChats')){b.querySelector('.dw2-ljh-more-label')?.remove();b.removeAttribute('aria-expanded');}
 }
 let settingsBusy=false;
 function recentCounts(max,collapsed){const a=Number(max),b=Number(collapsed);return Number.isInteger(a)&&Number.isInteger(b)&&a>=1&&a<=1000&&b>=1&&b<=a?{maxDisplayed:a,collapsedDisplayed:b}:null;}
 async function recentSettings(m){
  if(settingsBusy||mounted!==m)return;settingsBusy=true;
  let modules;
  try{modules=await Promise.all([import('/scripts/popup.js'),import('/scripts/util/AccountStorage.js'),import('/scripts/welcome-screen.js')]);}
  catch(error){settingsBusy=false;if(mounted===m&&m.settingsButton?.isConnected){m.nativeFallback=true;try{m.settingsButton.click();}finally{m.nativeFallback=false;}}return;}
  try{
   if(mounted!==m)return;
   const [{callGenericPopup,POPUP_TYPE,POPUP_RESULT},{accountStorage},{openWelcomeScreen}]=modules;
   const key='recentChatsSettings';let current={maxDisplayed:15,collapsedDisplayed:3};
   try{const p=JSON.parse(accountStorage.getItem(key)||'null');current=recentCounts(p?.maxDisplayed,p?.collapsedDisplayed)||current;}catch{}
   let saved=false;
   await callGenericPopup('<div class="dw2-ljh-recent-settings-title">最近聊天设置</div><small>例如最多 15 条，折叠显示 5 条。只有存在更多记录时才会出现底部展开入口。</small>',POPUP_TYPE.CONFIRM,null,{
    okButton:'保存',cancelButton:'取消',
    customInputs:[{id:'maxRecentChats',type:'number',label:'最多最近聊天数',defaultState:String(current.maxDisplayed),min:1,max:1000,step:1},{id:'collapsedRecentChats',type:'number',label:'折叠时显示的最近聊天数',defaultState:String(current.collapsedDisplayed),min:1,max:1000,step:1}],
    onClosing:popup=>{
     if(popup.result!==POPUP_RESULT.AFFIRMATIVE)return true;
     if(mounted!==m){notify('首页已切换，本次未保存。','warning');return true;}
     const next=recentCounts(popup.inputResults.get('maxRecentChats'),popup.inputResults.get('collapsedRecentChats'));
     if(!next){notify('请输入 1–1000 的整数，折叠数量不能超过最多数量。','warning');return false;}
     try{accountStorage.setItem(key,JSON.stringify(next));const check=JSON.parse(accountStorage.getItem(key)||'null');if(check?.maxDisplayed!==next.maxDisplayed||check?.collapsedDisplayed!==next.collapsedDisplayed)throw Error('未能确认保存');saved=true;return true;}catch(err){notify('最近聊天设置保存失败：'+(err.message||err),'warning');return false;}
    }
   });
   if(saved&&mounted===m&&m.root.isConnected){
    const c=m.root.parentElement,scroll=c?.scrollTop||0;
    await openWelcomeScreen({force:true,expand:false});tick();
    if(c?.isConnected&&c.querySelector(':scope > .welcomePanel'))c.scrollTop=Math.min(scroll,Math.max(0,c.scrollHeight-c.clientHeight));
   }
  }catch(error){notify('最近聊天设置未能完成：'+(error.message||error),'warning');}
  finally{settingsBusy=false;}
 }
 function syncMore(m){
  const b=m.root.querySelector('button.showMoreChats');if(!b)return;
  if(!b.querySelector('.dw2-ljh-more-label'))b.append(el('span','dw2-ljh-more-label',''));
  const expanded=b.classList.contains('rotated'),label=b.querySelector('.dw2-ljh-more-label'),word=m.f==='moments'?(expanded?'收起回忆 · LESS':'MORE LITTLE MEMORIES'):(expanded?'COLLAPSE STORIES':'VIEW MORE STORIES');
  if(label.textContent!==word)label.textContent=word;
  b.setAttribute('aria-expanded',String(expanded));
 }
 function paint(){if(!mounted)return;const m=mounted,cfg=config(m.f);decorateRows(m);syncMore(m);
  if(m.profile){const p=readPersona(),view=m.profile;if(view.name.textContent!==p.name)view.name.textContent=p.name;if(view.src!==p.src){view.src=p.src;view.avatar.hidden=true;view.fallback.hidden=false;if(p.src)view.avatar.src=p.src;else view.avatar.removeAttribute('src');}}
  m.cover.hidden=!cfg.showCover;
  m.cover.style.setProperty('--ljh-cover-height',cfg.height+'px');m.cover.style.setProperty('--ljh-cover-opacity',String(cfg.opacity/100));m.cover.style.setProperty('--ljh-cover-pos',cfg.pos+'%');
  const src=cfg.link||(m.f==='moments'?(cleanLink(themeText('cover-url',momentsCover,'moments'))||momentsCover):(cleanLink(themeText('cover-url',defaultCover,'london'))||defaultCover));if(cfg.showCover&&m.img.getAttribute('src')!==src){m.cover.classList.remove('dw2-ljh-cover-error');m.img.src=src;}
  if(!cfg.showCover)m.img.removeAttribute('src');

 }
 function schedule(){if(active&&!frame)frame=requestAnimationFrame(()=>{frame=0;tick();});}
 function tick(){if(!active)return;const c=document.getElementById('chat');if(c!==chat){chat=c;observer?.disconnect();if(chat)observer?.observe(chat,{childList:true});if(document.body)observer?.observe(document.body,{attributes:true,attributeFilter:['class']});}
  const f=variant(),root=f&&!document.body?.classList.contains('jd-bookshelf-home-active')?chat?.querySelector(':scope > .welcomePanel'):null;
  if(mounted&&(mounted.root!==root||mounted.f!==f||mounted.revision!==themeRevision(f)))restore();if(root&&!mounted)mount(root,f);paint();
 }
 function init(){if(active)return;active=true;observer=new MutationObserver(schedule);chat=null;tick();}
 function stop(){active=false;observer?.disconnect();observer=null;if(frame)cancelAnimationFrame(frame);frame=0;chat=null;restore();}
 function buildSettings(f='london'){
  const box=el('div','dw2-lt-studio-content'),key=f==='moments'?'momentsHome':'londonHome';
  const cfg=config(f),rangeViews=new Map();
  function update(k,v){state[key]=clean({...state[key],[k]:v});save();tick();}
  box.append(el('small','',f==='moments'?'仅影响朋友圈原生首页，独立于聊天封面、伦敦与书架。':'仅影响伦敦原生首页，不影响书架、朋友圈或聊天壁纸。天气仍在原顶栏显示。'));
  if(!supported(f)){box.append(el('small','',f==='moments'?'请导入 Dear Moments V1.3 首页主题。':'请先导入 London V3.8 星光私刊主题。'));return box;}
  function field(label,type,key,min,max,unit=''){const row=el('label','dw2-lt-studio-field'),head=el('span','',label),input=el('input');input.type=type;input.setAttribute('aria-label',label);row.append(head,input);if(type==='checkbox'){input.checked=cfg[key];input.onchange=()=>update(key,input.checked);}else{input.min=String(min);input.max=String(max);input.step='1';input.value=String(cfg[key]);input.classList.add('dw2-lt-theme-material-input');const out=el('small','',input.value+unit);head.append(out);const progress=()=>input.style.setProperty('--dw2-lt-theme-percent',((Number(input.value)-min)/(max-min)*100)+'%');progress();rangeViews.set(key,value=>{input.value=String(value);out.textContent=input.value+unit;progress();});input.oninput=()=>{out.textContent=input.value+unit;progress();state[f==='moments'?'momentsHome':'londonHome']=clean({...config(f),[key]:Number(input.value)});tick();};input.onchange=()=>update(key,Number(input.value));}return row;}
  box.append(field('显示独立封面','checkbox','showCover'),field('封面高度','range','height',95,320,'px'),field('封面透明度','range','opacity',0,100,'%'),field('封面纵向位置','range','pos',0,100,'%'));
  const link=el('input');link.type='url';link.maxLength=4096;link.placeholder='https://…';link.value=cfg.link;link.setAttribute('aria-label',f==='moments'?'朋友圈首页封面直链':'伦敦首页封面直链');
  const actions=el('div','dw2-lt-studio-actions');
  const apply=btn('应用链接',()=>{const u=cleanLink(link.value);if(!u){notify('请输入有效的 HTTPS 图片直链','warning');return;}update('link',u);});
  const reset=btn('恢复默认封面',()=>{link.value='';update('link','');});
  const resetValues=btn('恢复默认数值',()=>{const values={height:defaults.height,opacity:defaults.opacity,pos:defaults.pos};state[key]=clean({...config(f),...values});for(const [k,value] of Object.entries(values))rangeViews.get(k)?.(value);save();tick();});
  actions.classList.add('dw2-lt-home-cover-actions');actions.append(apply,reset,resetValues);box.append(el('small','','独立封面图床链接'),link,actions,el('small','','恢复默认封面只重置图片；恢复默认数值只重置高度、透明度、纵向位置，不影响图片、显示开关或聊天壁纸。'));
  return box;
 }
 return {init,stop,tick,supported,buildSettings};
})();

// ============================================================
// Studio — opt-in, per-theme/role overlays; local image database.
// Native TT theme bindings are never rewritten.
// ============================================================
const studio=(()=>{
 const VERSION=1,clone=x=>JSON.parse(JSON.stringify(x)),obj=x=>x&&typeof x==='object'&&!Array.isArray(x)?x:{};
 const map=()=>Object.create(null),num=(v,lo,hi,d)=>typeof v==='number'&&Number.isFinite(v)?Math.min(hi,Math.max(lo,v)):d;
 const str=(v,n=100)=>typeof v==='string'?Array.from(v.replace(/[\u0000-\u001f\u007f]/g,' ').replace(/[\uD800-\uDFFF]/gu,'')).slice(0,n).join(''):'';
 const hex=(v,d)=>typeof v==='string'&&/^#[a-f0-9]{6}$/i.test(v)?v.toLowerCase():d;
 const effectIds=['snow','rain','petal','firefly','stars','leaf'],headerIds=['london','spring','cinema','letter','changan','archive','moments-feed','moments-us','moments-living','moments-scene','moments-notes','moments-archive'];
 const effects=['plain','gradient','marker','line'];
 // Curated readable two-stop palettes for the dark chat backgrounds.
 const gradientPalettes=[
  ['月白香槟','#fffdf5','#e5c99f'],
  ['白桃薄雾','#fff7fa','#e8b5c8'],
  ['春山玉青','#f1faf8','#a6cfca'],
  ['冰川雾蓝','#f5faff','#a9c6e7'],
  ['暮雪紫藤','#faf7ff','#c5b3e0'],
  ['奶油杏茶','#fff8ed','#e7bc9f'],
  ['月下银灰','#f8fafc','#b6c2ce'],
  ['烟雨灰青','#ffffff','#799696'],
  ['浅绯玫瑰','#ffeef3','#cf91a7'],
  ['雾紫月光','#f2efff','#aaa0cf'],
  ['薄荷晨露','#f4fff6','#abd4b6'],
  ['琥珀旧信','#fff5d9','#d8ad7f']
 ];
 function chooseGradient(t,k,index){const p=gradientPalettes[index];if(!p||!['quote','em'].includes(k))return false;t[k+'Start']=p[1];t[k]=p[2];t[k+'Effect']='gradient';return true;}
 const cleanAsset=v=>typeof v==='string'&&/^[a-z0-9-]{8,80}$/i.test(v)?v:'';
 const defaultText={enabled:false,quote:'#eadfbe',em:'#b7cce8',quoteStart:'#ffffff',emStart:'#ffffff',quoteDirection:'vertical',emDirection:'vertical',quoteBalance:50,emBalance:50,quoteAccent:'none',emAccent:'none',quoteEffect:'marker',emEffect:'plain',italic:true,glow:0,line:1.85,spacing:.05,bodyWeight:null,quoteWeight:null,emWeight:null};
 const nativeText=f=>f==='london'?{...defaultText,quote:'#fafad2',em:'#799696',quoteEffect:'gradient',emEffect:'gradient',italic:false,line:2.2,spacing:.03}:clone(defaultText);
 const cleanLink=v=>{if(typeof v!=='string'||v.length>4096||/[\u0000-\u001f\u007f]/.test(v))return '';try{const u=new URL(v.trim());return u.protocol==='https:'&&!u.username&&!u.password?u.href:'';}catch{return '';}};
 const accent=v=>['none','marker','line','both'].includes(v)?v:'none';
 const direction=v=>['vertical','horizontal','diagonal'].includes(v)?v:'vertical';
 const defaultCover={enabled:true,height:230,fade:54,opacity:100,charPos:30,userPos:60,charImage:'',userImage:'',charLink:'',userLink:''};
 const textVersion=3;
 const cleanWeight=v=>typeof v==='number'&&Number.isFinite(v)?Math.max(100,Math.min(900,Math.round(v/100)*100)):null;
 const nativeWeight=(f,k)=>f==='london'?(k==='bodyWeight'?500:600):400;
 function cleanText(value,f){
  const raw=obj(value),d=nativeText(f),legacy=raw.nativeVersion!==2&&raw.nativeVersion!==textVersion;
  const t={nativeVersion:textVersion,enabled:raw.enabled===true,quote:hex(raw.quote,d.quote),em:hex(raw.em,d.em),quoteStart:hex(raw.quoteStart,d.quoteStart),emStart:hex(raw.emStart,d.emStart),quoteDirection:direction(raw.quoteDirection),emDirection:direction(raw.emDirection),quoteBalance:Math.round(num(raw.quoteBalance,0,100,50)),emBalance:Math.round(num(raw.emBalance,0,100,50)),quoteAccent:accent(raw.quoteAccent),emAccent:accent(raw.emAccent),quoteEffect:effects.includes(raw.quoteEffect)?raw.quoteEffect:d.quoteEffect,emEffect:effects.includes(raw.emEffect)?raw.emEffect:d.emEffect,italic:typeof raw.italic==='boolean'?raw.italic:d.italic,glow:num(raw.glow,0,12,d.glow),line:num(raw.line,1.3,2.5,d.line),spacing:num(raw.spacing,0,.16,d.spacing),bodyWeight:cleanWeight(raw.bodyWeight),quoteWeight:cleanWeight(raw.quoteWeight),emWeight:cleanWeight(raw.emWeight)};
  if(f==='london'&&legacy){
   // Only migrate intact old default groups. Keep changed colors/effects/directions.
   for(const k of ['quote','em']){
    const keys=[k,k+'Start',k+'Effect',k+'Direction',k+'Accent'];
    if(keys.every(x=>raw[x]===undefined||raw[x]===defaultText[x])&&(k!=='em'||raw.italic===undefined||raw.italic===true)){
     for(const x of keys)t[x]=d[x];if(k==='em')t.italic=d.italic;
    }
   }
   // The previous London preset incorrectly used the Moments paragraph defaults.
   if(raw.line===defaultText.line)t.line=d.line;
   if(raw.spacing===defaultText.spacing)t.spacing=d.spacing;
  }
  // v0.9.3 could retain the original Moments blue when only the effect
  // selector had been switched to gradient. Repair that exact legacy signature.
  if(f==='london'&&raw.nativeVersion!==textVersion&&
     t.em===defaultText.em&&t.emStart===defaultText.emStart&&
     ['plain','gradient'].includes(t.emEffect)&&
     t.emDirection==='vertical'&&t.emAccent==='none'){
   t.em=d.em;t.emEffect=d.emEffect;t.italic=d.italic;
  }
  return t;
 }
 function cleanSettings(x,f='mufy-moments'){
  const o=obj(x),t=obj(o.text),c=obj(o.cover),p=obj(o.copy);return {
   text:cleanText(t,f),
   cover:{enabled:c.enabled!==false,height:num(c.height,110,360,230),fade:num(c.fade,0,100,54),opacity:num(c.opacity,0,100,100),charPos:num(c.charPos,0,100,30),userPos:num(c.userPos,0,100,60),charImage:cleanAsset(c.charImage),userImage:cleanAsset(c.userImage),charLink:cleanLink(c.charLink),userLink:cleanLink(c.userLink)},
   copy:{enabled:p.enabled===true,input:str(p.input,100),thought:str(p.thought,100)},background:cleanAsset(o.background),backgroundLink:cleanLink(o.backgroundLink),
   coverEdited:o.coverEdited===true
  };
 }
 function cleanMaterial(x){const one=v=>({color:hex(v?.color,null),opacity:num(v?.opacity,25,100,null),blur:num(v?.blur,0,36,null)});return x&&typeof x==='object'?{day:one(x.day),night:one(x.night)}:null;}
 function cleanAtmos(x){if(!x||typeof x!=='object')return null;const profiles={};for(const id of effectIds){const p=x.profiles?.[id];profiles[id]={density:num(p?.density,0,100,30),speed:num(p?.speed,0,100,30),opacity:num(p?.opacity,0,100,50)};}return {enabled:x.enabled===true,effect:effectIds.includes(x.effect)?x.effect:'snow',layer:x.layer==='background'?'background':'full',profiles};}
 function cleanHeader(x){if(!headerIds.includes(x?.id))return null;const copy={};for(const [k,n] of [['title',18],['subtitle',40],['right',24]])if(typeof x.copy?.[k]==='string')copy[k]=str(x.copy[k],n);return {id:x.id,copy};}
 const cleanBundle=x=>({glass:cleanMaterial(x?.glass),atmos:cleanAtmos(x?.atmos),header:cleanHeader(x?.header)});
 function cleanMap(x,fn){const out=map();for(const [k,v] of Object.entries(obj(x)).slice(0,500))if(k.length>0&&k.length<1500)out[k]=fn(v,k);return out;}
 const old=obj(state.studio),cfg=state.studio={enabled:old.enabled!==false,settings:cleanMap(old.settings,(v,k)=>{let f='';try{f=JSON.parse(k)[0];}catch{}return cleanSettings(v,f);}),roles:cleanMap(old.roles,cleanBundle),presets:[]};
 function cleanPreset(x){if(!x||typeof x!=='object')return null;const family=str(x.family,500);if(!family)return null;return {name:str(x.name,40).trim()||'未命名氛围',family,bundle:cleanBundle(x.bundle),settings:cleanSettings(x.settings,family)};}
 if(Array.isArray(old.presets))cfg.presets=old.presets.slice(0,60).map(cleanPreset).filter(Boolean);
 let panel=null,scope='global',uiSig='',lastSig='',dbPromise=null,assetEpoch=0,urls=new Map(),pending=new Map(),failed=new Set(),running=false,bus=null,chatEvent=null;
 const root=()=>document.documentElement;
 const family=()=>appearance.themeKey();
 const supported=()=>{try{return getComputedStyle(root()).getPropertyValue('--dw2-lj-header-bridge').trim()==='1'&&['london','mufy-moments'].includes(family());}catch{return false;}};
 const context=()=>journalHeader.context();
 const key=(f,e)=>JSON.stringify([f,e]);
 const roleKey=()=>{const f=family(),e=context().entity;return f&&e?key(f,e):'';};
 const role=()=>cfg.enabled&&supported()?cfg.roles[roleKey()]||null:null;
 const material=f=>f===family()?role()?.glass||null:null;
 const atmos=()=>role()?.atmos||null;
 const header=()=>role()?.header||null;
 function settingsFor(f,e){const v=cfg.settings[key(f,e)]||cfg.settings[key(f,'')];if(v)return v;const d=cleanSettings(null,f);d.copy.input='Please Don’t leave me.';d.copy.thought=f==='mufy-moments'?'Stay with me tonight':'Your name lives here…';return d;}
 const settings=()=>settingsFor(family(),context().entity);
 const target=()=>key(family(),scope==='role'?context().entity:'');
 function editSettings(fn){if(!cfg.enabled||!supported()||(scope==='role'&&!context().entity))return;const k=target(),base=settingsFor(family(),scope==='role'?context().entity:'');const v=clone(base);fn(v);cfg.settings[k]=cleanSettings(v,family());save();tick(true);}
 function db(){if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{const r=indexedDB.open('dw2-lt-studio-images',1);r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains('images'))r.result.createObjectStore('images');};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error('图片库被占用'));}).catch(e=>{dbPromise=null;throw e;});return dbPromise;}
 async function assetGet(id){const d=await db();return new Promise((res,rej)=>{const r=d.transaction('images','readonly').objectStore('images').get(id);r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);});}
 async function assetPut(id,blob){const d=await db();return new Promise((res,rej)=>{const t=d.transaction('images','readwrite');t.objectStore('images').put(blob,id);t.oncomplete=()=>res();t.onerror=t.onabort=()=>rej(t.error||Error('图片保存失败'));});}
 const assetIds=s=>[s?.background,s?.cover?.charImage,s?.cover?.userImage].filter(Boolean);
 function referenced(id){return Object.values(cfg.settings).some(s=>assetIds(s).includes(id))||cfg.presets.some(p=>assetIds(p.settings).includes(id));}
 async function cleanup(id){if(!id||referenced(id))return;try{const d=await db();if(referenced(id))return;
  const persisted=JSON.parse(localStorage.getItem(KEY)||'null')?.studio;
  if(!persisted||Object.values(obj(persisted.settings)).some(s=>assetIds(s).includes(id))||(Array.isArray(persisted.presets)&&persisted.presets.some(p=>assetIds(p.settings).includes(id))))return;
  await new Promise((res,rej)=>{const t=d.transaction('images','readwrite');t.objectStore('images').delete(id);t.oncomplete=res;t.onerror=t.onabort=()=>rej(t.error);});
 }catch{/* keep blob if storage is unavailable */}}
 const slotLink=kind=>kind==='background'?'backgroundLink':kind==='charImage'?'charLink':'userLink';
 function slot(s,kind){const o=kind==='background'?s:(s?.cover||{});return {id:o?.[kind]||'',link:o?.[slotLink(kind)]||''};}
 function setSlot(s,kind,id,link){const o=kind==='background'?s:s.cover;o[kind]=id;o[slotLink(kind)]=link;if(kind!=='background')s.coverEdited=true;}
 const revisions=new Map();
 const revision=(k,kind)=>{const key=JSON.stringify([k,kind]),n=(revisions.get(key)||0)+1;revisions.set(key,n);return [key,n];};
 function replaceImage(kind,link=''){if(!supported()||!cfg.enabled||(scope==='role'&&!context().entity))return;const k=target(),oldId=slot(cfg.settings[k],kind).id;revision(k,kind);editSettings(v=>setSlot(v,kind,'',link));void cleanup(oldId);render(true);}
 function resetCoverValues(v){const {charImage,userImage,charLink,userLink}=v.cover;v.cover={...defaultCover,charImage,userImage,charLink,userLink};v.coverEdited=!!(charImage||userImage||charLink||userLink);}
 async function compress(file){if(!file||!/^image\/(jpeg|png|webp|gif|heic|heif|avif)$/i.test(file.type)||file.size>25*1024*1024)throw Error('请选择 25MB 以内的常见图片');const source=URL.createObjectURL(file);try{const im=new Image();im.src=source;await im.decode();const scale=Math.min(1,1600/Math.max(im.naturalWidth,im.naturalHeight)),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(im.naturalWidth*scale));canvas.height=Math.max(1,Math.round(im.naturalHeight*scale));const ctx=canvas.getContext('2d');if(!ctx)throw Error('图片处理不可用');ctx.fillStyle='#121212';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(im,0,0,canvas.width,canvas.height);return await new Promise((res,rej)=>canvas.toBlob(b=>b?res(b):rej(Error('图片压缩失败')),'image/jpeg',.84));}finally{URL.revokeObjectURL(source);}}
 function desired(){if(!running||!cfg.enabled||!supported())return [];const s=settings(),preview=panel?settingsFor(family(),scope==='role'?context().entity:''):null;return [...new Set([...assetIds(s),...assetIds(preview)])];}
 function assetUrl(id){return urls.get(id)||'';}
 function imageUrl(s,kind){const v=slot(s,kind);return v.link||assetUrl(v.id);}
 function reconcileAssets(){const wanted=new Set(desired());for(const [id,url] of urls)if(!wanted.has(id)){URL.revokeObjectURL(url);urls.delete(id);}for(const id of wanted){if(urls.has(id)||pending.has(id)||failed.has(id))continue;const epoch=assetEpoch;const task=assetGet(id).then(b=>{if(!b){failed.add(id);return;}if(epoch===assetEpoch&&desired().includes(id)){urls.set(id,URL.createObjectURL(b));apply();refreshPreviews();}}).catch(()=>{failed.add(id);}).finally(()=>{pending.delete(id);if(epoch!==assetEpoch&&desired().includes(id))reconcileAssets();});pending.set(id,task);}}
 const propNames=['bg','cover-char','cover-user','cover-height','cover-fade','cover-opacity','cover-char-pos','cover-user-pos','cover-mask','quote-color','em-color','quote-bg','em-bg','quote-fill','em-fill','quote-decoration','em-decoration','quote-clip','em-clip','quote-shadow','em-shadow','glow','line','spacing','italic','body-weight','quote-weight','em-weight','input','thought'].map(x=>'--dw2-studio-'+x);
 const attrNames=['data-dw2-studio-cover','data-dw2-studio-text','data-dw2-studio-copy','data-dw2-studio-bg','data-dw2-studio-body-weight','data-dw2-studio-quote-weight','data-dw2-studio-em-weight'];
 const put=(k,v)=>{const name='--dw2-studio-'+k,style=root().style;if(v===null||v===''){if(style.getPropertyValue(name))style.removeProperty(name);}else if(style.getPropertyValue(name)!==String(v))style.setProperty(name,String(v));};
 const attr=(k,v)=>{const name='data-dw2-studio-'+k;if(v===null){if(root().hasAttribute(name))root().removeAttribute(name);}else if(root().getAttribute(name)!==v)root().setAttribute(name,v);};
 const quote=v=>JSON.stringify(v),url=v=>v?'url('+JSON.stringify(v)+')':'';
 function clear(){removeLivePaint();for(const k of attrNames)root().removeAttribute(k);for(const k of propNames)if(root().style.getPropertyValue(k))root().style.removeProperty(k);}
 // Direct, explicit longhands are shared by the preview and the live chat.
 function paintEffect(kind,color,first='#ffffff',dir='vertical',extra='none',balance=50,glow=0){
  const rgb=[1,3,5].map(i=>parseInt(color.slice(i,i+2),16)).join(','),gradient=kind==='gradient',mark=kind==='marker'||gradient&&['marker','both'].includes(extra),line=kind==='line'||gradient&&['line','both'].includes(extra);
  const marker='linear-gradient(90deg,rgba('+rgb+',.13),rgba('+rgb+',.28),rgba('+rgb+',.12))',angle=dir==='horizontal'?'90deg':dir==='diagonal'?'135deg':'180deg';
  const shift=(num(balance,0,100,50)-50)/50;
  const offset=v=>{const n=Math.round(v*1000)/1000;return 'calc(50% '+(n<0?'-':'+')+' '+Math.abs(n)+'em)';};
  // Center the one-glyph transition in each inline fragment; move across
  // the whole glyph when the balance slider is dragged to either end.
  const stops=dir==='vertical'?first+' '+offset(-.48+shift*.95)+','+color+' '+offset(.48+shift*.95):first+' '+Math.round(shift*100)+'%,'+color+' '+Math.round(100+shift*100)+'%';
  const image=gradient?'linear-gradient('+angle+','+stops+')'+(mark?', '+marker:''):mark?marker:'none';
  const position=gradient?(mark?'0 0, 0 90%':'0 0'):mark?'0 90%':'0 0';
  const size=gradient?(mark?'100% 100%, 100% 40%':'100% 100%'):mark?'100% 40%':'auto';
  const repeat=gradient&&mark?'no-repeat, no-repeat':'no-repeat';
  const clip=gradient?(mark?'text, border-box':'text'):'border-box',fill=gradient?'transparent':color,decoration=line?'underline':'none';
  const blur=num(glow,0,12,0),shadow=blur?'0 0 '+blur+'px rgba('+rgb+',.35)':'none';
  const bg=gradient?'linear-gradient('+angle+','+stops+')'+(mark?', '+marker+' 0 90% / 100% 40% no-repeat':''):mark?marker+' 0 90% / 100% 40% no-repeat':'none';
  return {bg,clip,fill,decoration,shadow,css:{color,'background-color':'transparent','background-image':image,'background-position':position,'background-size':size,'background-repeat':repeat,'background-origin':'padding-box','background-attachment':'scroll','-webkit-background-clip':clip,'background-clip':clip,'-webkit-text-fill-color':fill,'text-decoration':decoration,'text-decoration-color':color,'text-shadow':shadow,'-webkit-box-decoration-break':'clone','box-decoration-break':'clone'}};
 }
 const paintPrefix='html[data-dw2-studio-text="1"] body #chat#chat .mes .mes_text>';
 const safeParagraph=':is(p,blockquote):not([class],[id]):not(:has(details,section,div,table,iframe,style,[class],[id]))';
 const safeBlock='blockquote:not([class],[id]):not(:has(details,section,div,table,iframe,style,[class],[id]))';
 const paintSelectors={
  quote:[paintPrefix+safeParagraph+'>q:not([class],[id])',paintPrefix+safeBlock,paintPrefix+'q:not([class],[id])'].join(','),
  em:[paintPrefix+safeParagraph+'>:is(em,i):not([class],[id])',paintPrefix+':is(em,i):not([class],[id])'].join(',')
 };
 let livePaintStyle=null;
 function removeLivePaint(){livePaintStyle?.remove();livePaintStyle=null;}
 function textPaint(t,k){return paintEffect(t[k+'Effect'],t[k],t[k+'Start'],t[k+'Direction'],t[k+'Accent'],t[k+'Balance'],t.glow);}
 function livePaintCss(t){return ['quote','em'].map(k=>paintSelectors[k]+'{'+Object.entries(textPaint(t,k).css).map(([name,value])=>name+':'+value+'!important;').join('')+'}').join('\n');}
 function applyLivePaint(t){
  if(!t.enabled){removeLivePaint();return;}
  const rules=livePaintCss(t);
  if(!livePaintStyle?.isConnected){livePaintStyle=document.createElement('style');livePaintStyle.id='dw2-lt-studio-live-paint';(document.head||root()).append(livePaintStyle);}
  if(livePaintStyle.textContent!==rules)livePaintStyle.textContent=rules;
 }
 function apply(){if(!running||!cfg.enabled||!supported()){clear();return;}
  const s=settings(),t=s.text,c=s.cover,p=s.copy;
  attr('text',t.enabled?'1':null);applyLivePaint(t);for(const [k,p] of [['bodyWeight','body-weight'],['quoteWeight','quote-weight'],['emWeight','em-weight']])attr(p,t.enabled&&t[k]!==null?'1':null);if(t.enabled){for(const [k,color,effect] of [['quote',t.quote,t.quoteEffect],['em',t.em,t.emEffect]]){const e=textPaint(t,k);put(k+'-color',color);put(k+'-shadow',e.shadow);put(k+'-bg',e.bg);put(k+'-fill',e.fill);put(k+'-decoration',e.decoration);put(k+'-clip',e.clip);}put('glow',t.glow+'px');put('line',t.line);put('spacing',t.spacing+'em');put('italic',t.italic?'italic':'normal');for(const [k,p] of [['bodyWeight','body-weight'],['quoteWeight','quote-weight'],['emWeight','em-weight']])put(p,t[k]===null?'':String(t[k]));}else for(const p of ['body-weight','quote-weight','em-weight'])put(p,'');
  attr('copy',p.enabled?'1':null);if(p.enabled){put('input',quote(p.input));put('thought',quote(p.thought));}
  attr('cover',family()==='mufy-moments'&&s.coverEdited?(c.enabled?'on':'off'):null);
  if(family()==='mufy-moments'&&s.coverEdited){put('cover-height',(c.enabled?c.height:68)+'px');put('cover-fade',(c.enabled?c.fade:0)+'px');put('cover-opacity',c.opacity/100);put('cover-char-pos','center '+c.charPos+'%');put('cover-user-pos','center '+c.userPos+'%');put('cover-char',url(imageUrl(s,'charImage')));put('cover-user',url(imageUrl(s,'userImage')));const f=c.fade;put('cover-mask',f===54?'': 'linear-gradient(to bottom, transparent 0%, #000 '+Math.min(49,Math.round(f*.82))+'%, #000 '+Math.max(51,100-Math.round(f*.56))+'%, transparent 100%)');}
  const bg=imageUrl(s,'background');attr('bg',bg?'1':null);put('bg',url(bg));
 }
 function capture(){return cleanBundle({glass:appearance.capture(),atmos:atmosphere.capture(),header:journalHeader.capture()});}
 function sync(){atmosphere.syncProfile();appearance.tick();journalHeader.tick();}
 function saveRole(){const k=roleKey();if(!k||!supported()||!cfg.enabled)return;cfg.roles[k]=capture();cfg.settings[k]=clone(settings());save();sync();tick(true);render(true);notify('已保存当前角色外观档案','success');}
 function clearRole(){const k=roleKey();if(!k)return;delete cfg.roles[k];save();sync();tick(true);render(true);}
 function savePreset(name){if(!supported()||!cfg.enabled||cfg.presets.length>=60)return false;const p=cleanPreset({name,family:family(),bundle:capture(),settings:settings()});if(!p)return false;cfg.presets.push(p);save();tick(true);return true;}
 function applyPreset(i){const p=cfg.presets[i],k=roleKey();if(!p||p.family!==family()||!supported()||!cfg.enabled)return;
  if(!k){notify('请进入角色聊天后应用氛围收藏','warning');return;}
  const old=cfg.settings[k];for(const kind of ['background','charImage','userImage'])revision(k,kind);cfg.roles[k]=cleanBundle(p.bundle);cfg.settings[k]=cleanSettings(p.settings,p.family);save();for(const id of assetIds(old))void cleanup(id);sync();tick(true);notify('已应用到当前角色','success');
 }
 function portable(p){const v=cleanPreset(p);if(!v)return null;v.settings.background='';v.settings.backgroundLink='';v.settings.cover.charImage='';v.settings.cover.userImage='';v.settings.cover.charLink='';v.settings.cover.userLink='';return v;}
 function download(){const data={format:'dw2-studio-atmospheres',version:VERSION,presets:cfg.presets.map(portable).filter(Boolean)},a=document.createElement('a'),u=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));a.href=u;a.download='DW2-Atmospheres.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),1000);}
 async function importFile(file){if(!file||file.size>1024*1024)throw Error('预设文件过大');const d=JSON.parse(await file.text());if(d?.format!=='dw2-studio-atmospheres'||d.version!==VERSION||!Array.isArray(d.presets))throw Error('不是有效的 DW2 氛围收藏');const p=d.presets.slice(0,60-cfg.presets.length).map(portable).filter(Boolean);if(!p.length)throw Error('没有可导入的预设，或收藏已满');cfg.presets.push(...p);save();tick(true);notify('已导入 '+p.length+' 套氛围','success');}
 async function upload(file,kind){if(!file||!supported()||!cfg.enabled)return;const k=target(),f=family(),e=scope==='role'?context().entity:'';if(scope==='role'&&!e)return;
 const [rev,n]=revision(k,kind);
 try{const blob=await compress(file),id=globalThis.crypto?.randomUUID?.()||('img-'+Date.now()+'-'+Math.random().toString(36).slice(2));await assetPut(id,blob);
 if(revisions.get(rev)!==n){void cleanup(id);return;}
 const oldId=slot(cfg.settings[k],kind).id,s=clone(settingsFor(f,e));setSlot(s,kind,id,'');cfg.settings[k]=cleanSettings(s,f);save();void cleanup(oldId);tick(true);render(true);notify('图片已保存在本机','success');}catch(err){notify(String(err?.message||'图片保存失败'),'warning');}
 }
 const el=(tag,cls,txt)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(txt!==undefined)n.textContent=txt;return n;};
 function btn(label,fn){const b=el('button','',label);b.type='button';b.onclick=fn;return b;}
 function field(label,kind,value,change,opts={}){const row=el('label','dw2-lt-studio-field'),head=el('span','',label),input=el(kind==='select'?'select':'input');row.append(head,input);input.setAttribute('aria-label',label);if(kind==='select'){for(const [v,t] of opts.options){const o=el('option','',t);o.value=v;input.append(o);}input.value=value;input.onchange=()=>change(input.value);}else{input.type=kind;if(kind==='checkbox'){input.checked=!!value;input.onchange=()=>change(input.checked);}else{input.value=String(value);if(kind==='range'){input.min=opts.min;input.max=opts.max;input.step=opts.step||1;input.classList.add('dw2-lt-theme-material-input');const progress=()=>input.style.setProperty('--dw2-lt-theme-percent',((Number(input.value)-Number(input.min))/(Number(input.max)-Number(input.min))*100)+'%');progress();const out=el('small','',String(value)+(opts.unit||''));head.append(out);input.oninput=()=>{progress();out.textContent=input.value+(opts.unit||'');change(Number(input.value));};}else if(kind==='color'){input.oninput=()=>change(input.value);}else{input.maxLength=200;input.onchange=()=>change(input.value);}}}return row;}
 function fileControl(label,kind){const row=el('div','dw2-lt-studio-image'),im=el('div','dw2-lt-studio-thumb',label);im.dataset.assetKind=kind;const actions=el('div','dw2-lt-studio-actions'),file=el('input');file.type='file';file.accept='image/*';file.hidden=true;file.onchange=()=>{const f=file.files?.[0];file.value='';void upload(f,kind);};
 const v=slot(settingsFor(family(),scope==='role'?context().entity:''),kind),restore=btn('恢复原图',()=>replaceImage(kind));restore.disabled=!v.id&&!v.link;
 actions.append(btn('上传图片',()=>file.click()),restore);
 const linkBox=el('details','dw2-lt-studio-link'),input=el('input');linkBox.append(el('summary','','图床链接'));input.type='url';input.placeholder='https://…';input.value=v.link;input.maxLength=4096;input.setAttribute('aria-label',label+'图床链接');
 const apply=()=>{const link=cleanLink(input.value);if(!link){notify('请输入有效的 HTTPS 图片直链','warning');return;}replaceImage(kind,link);};input.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();apply();}};linkBox.append(input,btn('应用链接',apply),el('small','','外链由浏览器直接加载，可能受图床访问限制。'));linkBox.open=!!v.link;row.append(im,actions,file,linkBox);return row;}
 function refreshPreviews(){if(!panel)return;const s=settingsFor(family(),scope==='role'?context().entity:'');for(const n of panel.querySelectorAll('[data-asset-kind]')){const kind=n.dataset.assetKind,src=imageUrl(s,kind);let bg=url(src);if(!bg&&kind!=='background'){try{bg=getComputedStyle(root()).getPropertyValue(kind==='charImage'?'--cover-char':'--cover-user').trim();}catch{}}n.style.backgroundImage=bg||'none';}}
 function gradientPicker(k,t){
  const d=el('details','dw2-lt-studio-gradients');d.dataset.studioSection='gradients-'+k;
  d.append(el('summary','','精选渐变 · 12 款'));
  const grid=el('div','dw2-lt-studio-gradient-grid');
  gradientPalettes.forEach((p,i)=>{const b=btn(p[0],()=>{editSettings(x=>chooseGradient(x.text,k,i));render(true);});b.dataset.gradientPart=k;b.dataset.gradientIndex=String(i);b.title=p[1]+' → '+p[2];b.setAttribute('aria-label',p[0]+' '+p[1]+' 至 '+p[2]);const swatch=el('span','dw2-lt-studio-gradient-swatch');swatch.style.background='linear-gradient(90deg,'+p[1]+','+p[2]+')';swatch.setAttribute('aria-hidden','true');b.prepend(swatch);grid.append(b);});
  d.append(grid);return d;
 }
 function refreshGradientSelection(t){if(!panel)return;for(const b of panel.querySelectorAll('[data-gradient-part]')){const k=b.dataset.gradientPart,p=gradientPalettes[Number(b.dataset.gradientIndex)];b.setAttribute('aria-pressed',String(!!p&&t[k+'Effect']==='gradient'&&t[k+'Start']===p[1]&&t[k]===p[2]));}}
 function section(title,fill){const d=el('details','dw2-lt-studio-section');d.dataset.studioSection=title;d.append(el('summary','',title));const body=el('div','dw2-lt-studio-content');fill(body);d.append(body);return d;}
 function render(force=false){if(!panel)return;const f=family(),c=context(),sig=JSON.stringify([f,c.entity,scope,supported(),cfg.enabled,!!cfg.roles[roleKey()],cfg.presets.length,londonHome.supported()]);if(!force&&sig===uiSig)return;uiSig=sig;
  const opened=new Set(Array.from(panel.querySelectorAll('details[open]')).map(n=>n.dataset.studioSection));const scroll=panel.closest('.dw2-lt-appearance-scroll'),top=scroll?.scrollTop||0;panel.replaceChildren();
  const master=field('启用外观工作室','checkbox',cfg.enabled,v=>{cfg.enabled=v;save();sync();tick(true);render(true);});panel.append(master);
  const subtitle=el('small','',!supported()?'请选择 London 或朋友圈联动主题。':(f==='london'?'London':'Moments')+' · '+(scope==='role'?'当前角色':'全局')+' · '+(cfg.roles[roleKey()]?'已绑定外观档案':'未绑定档案'));panel.append(subtitle);
  const scopes=el('div','dw2-lt-studio-actions');for(const [id,label] of [['global','全局'],['role','当前角色']]){const b=btn(label,()=>{scope=id;render(true);});b.disabled=id==='role'&&!c.entity;b.setAttribute('aria-pressed',String(scope===id));scopes.append(b);}if(!c.entity)scope='global';panel.append(scopes);
  if(f==='london')panel.append(section('00 · London 杂志首页',b=>b.append(londonHome.buildSettings('london'))));
  if(f==='mufy-moments')panel.append(section('00 · Dear Moments 私人首页',b=>b.append(londonHome.buildSettings('moments'))));
  if(!supported()||!cfg.enabled)return;const s=settingsFor(f,scope==='role'?c.entity:'');
  const update=(part,k,v)=>editSettings(x=>{x[part][k]=v;if(part==='cover')x.coverEdited=true;});
  panel.append(section('01 · 角色外观档案',b=>{b.append(el('small','','保存当前主题的日夜材质、氛围、刊头和工作室设置。原生主题由 TT 角色绑定决定。'));const a=el('div','dw2-lt-studio-actions'),saveBtn=btn('保存当前角色档案',saveRole),clearBtn=btn('解除档案',clearRole);saveBtn.disabled=!c.entity;clearBtn.disabled=!cfg.roles[roleKey()];a.append(saveBtn,clearBtn);b.append(a,fileControl('专属背景','background'),el('small','','背景图片随上方所选全局 / 角色范围保存。'));}));
  if(f==='mufy-moments')panel.append(section('02 · 朋友圈封面工作室',b=>{const images=el('div','dw2-lt-studio-two');images.append(fileControl('CHAR 封面','charImage'),fileControl('USER 封面','userImage'));b.append(images,field('显示朋友圈封面','checkbox',s.cover.enabled,v=>update('cover','enabled',v)));for(const [k,l,lo,hi,u] of [['height','封面高度',110,360,'px'],['fade','渐隐范围',0,100,'px'],['opacity','透明度',0,100,'%'],['charPos','CHAR 图片位置',0,100,'%'],['userPos','USER 图片位置',0,100,'%']])b.append(field(l,'range',s.cover[k],v=>update('cover',k,v),{min:lo,max:hi,unit:u}));b.append(btn('一键恢复数值（保留图片）',()=>{editSettings(resetCoverValues);render(true);}));}));
  panel.append(section('03 · 正文美学',b=>{const preview=el('div','dw2-lt-studio-preview');const dialogue=el('p'),thought=el('p');dialogue.append(el('q','','过来，坐我身边。'));thought.append(el('em','','他的声音很轻。'));preview.append(el('p','','窗外的雨还没有停。'),dialogue,thought);b.append(el('small','',(f==='london'?'London':'Moments')+' · '+(scope==='role'?'当前角色独立正文':'全局默认正文')),el('small','dw2-lt-studio-scope-note',scope==='global'&&c.entity&&cfg.settings[key(f,c.entity)]?'当前角色已有独立配置，全局调整不会覆盖它。':''),preview,field('启用正文美化','checkbox',s.text.enabled,v=>{update('text','enabled',v);refreshSample();}));const opts={options:[['plain','纯文字'],['gradient','渐变'],['marker','荧光笔'],['line','下划线']]};for(const [k,l,e] of [['quote','对白','quoteEffect'],['em','心理 / 星号文字','emEffect']]){const group=el('div','dw2-lt-studio-typegroup');group.append(el('strong','',l),field('文字效果','select',s.text[e],v=>{update('text',e,v);render(true);},opts));const colors=el('div','dw2-lt-studio-two');if(s.text[e]==='gradient')colors.append(field('起始色','color',s.text[k+'Start'],v=>{update('text',k+'Start',v);refreshSample();}));colors.append(field(s.text[e]==='gradient'?'结束色':'文字色','color',s.text[k],v=>{update('text',k,v);refreshSample();}));group.append(colors,gradientPicker(k,s.text));if(s.text[e]==='gradient')group.append(field('渐变方向','select',s.text[k+'Direction'],v=>{update('text',k+'Direction',v);refreshSample();},{options:[['vertical','自上至下'],['horizontal','从左至右'],['diagonal','斜向渐变']]}),field('渐变平衡','range',s.text[k+'Balance'],v=>{update('text',k+'Balance',v);refreshSample();},{min:0,max:100,step:1,unit:'%'}),el('small','','左侧偏结束色 · 右侧偏起始色 · 50% 为默认'),field('叠加装饰','select',s.text[k+'Accent'],v=>{update('text',k+'Accent',v);refreshSample();},{options:[['none','无'],['marker','荧光笔'],['line','下划线'],['both','荧光笔 + 下划线']]}));b.append(group);}b.append(field('星号文字斜体','checkbox',s.text.italic,v=>{update('text','italic',v);refreshSample();}));
 const weights=el('div','dw2-lt-studio-typegroup');weights.append(el('strong','','文字粗细'));
 for(const [k,label] of [['bodyWeight','普通叙述'],['quoteWeight','对白'],['emWeight','心理 / 星号文字']]){
  const row=field(label,'range',s.text[k]??nativeWeight(f,k),v=>{update('text',k,v);refreshSample();},{min:100,max:900,step:100});
  const output=row.querySelector('small');if(s.text[k]===null&&output)output.textContent='原版 · '+nativeWeight(f,k);
  weights.append(row);
 }
 weights.append(btn('恢复原版字重',()=>{editSettings(x=>{x.text.bodyWeight=null;x.text.quoteWeight=null;x.text.emWeight=null;});render(true);}),el('small','','实际粗细取决于字体支持的字重。'));b.append(weights);
 for(const [k,l,lo,hi,step] of [['glow','微光',0,12,1],['line','行距',1.3,2.5,.05],['spacing','字距',0,.16,.01]])b.append(field(l,'range',s.text[k],v=>{update('text',k,v);refreshSample();},{min:lo,max:hi,step}));b.append(btn('恢复原版正文',()=>{editSettings(x=>x.text=cleanText(null,f));render(true);}));b.append(el('small','','当前角色的修改自动保存，不影响其他角色；未单独设置时沿用本主题全局配置。仅处理直接正文段落与标准对白、星号文字。'));}));
  panel.append(section('04 · 氛围收藏',b=>{const name=el('input');name.type='text';name.placeholder='收藏名称';name.maxLength=40;const a=el('div','dw2-lt-studio-actions');a.append(name,btn('收藏当前搭配',()=>{if(savePreset(name.value)){render(true);notify('已收藏当前搭配','success');}else notify('收藏已满或当前主题不可用','warning');}));b.append(a);const list=el('div','dw2-lt-studio-list');cfg.presets.forEach((p,i)=>{if(p.family!==f)return;const row=el('div','dw2-lt-studio-preset');row.append(el('span','',p.name),btn('应用',()=>{applyPreset(i);render(true);}),btn('删除',()=>{const old=cfg.presets.splice(i,1)[0];save();for(const id of assetIds(old?.settings))void cleanup(id);render(true);}));list.append(row);});b.append(list);const file=el('input');file.type='file';file.accept='.json,application/json';file.hidden=true;file.onchange=()=>{const f=file.files?.[0];file.value='';if(f)void importFile(f).then(()=>render(true)).catch(e=>notify(e.message,'warning'));};const x=el('div','dw2-lt-studio-actions');x.append(btn('导入收藏',()=>file.click()),btn('导出收藏',download));b.append(x,file,el('small','','导出不含私有图片；应用到当前角色，原有全局配置不变。'));}));
  panel.append(section('05 · 私人文案',b=>{b.append(field('启用私人文案','checkbox',s.copy.enabled,v=>update('copy','enabled',v)),field('输入框提示语','text',s.copy.input,v=>update('copy','input',v)),field('思维链标题','text',s.copy.thought,v=>update('copy','thought',v)),btn('恢复原版文案',()=>{editSettings(x=>x.copy={enabled:false,input:'Please Don’t leave me.',thought:f==='mufy-moments'?'Stay with me tonight':'Your name lives here…'});render(true);}));b.append(el('small','','保留主题原本字体与排版。留空可隐藏该句。'));}));
  panel.append(btn('恢复此范围的工作室设置',()=>{if(!window.confirm('清除此范围的封面、正文、背景和文案设置？不会删除外观档案或收藏。'))return;const k=target(),old=cfg.settings[k];for(const kind of ['background','charImage','userImage'])revision(k,kind);delete cfg.settings[k];save();for(const id of assetIds(old))void cleanup(id);tick(true);render(true);}));
  for(const d of panel.querySelectorAll('details'))d.open=opened.has(d.dataset.studioSection);if(scroll)scroll.scrollTop=top;refreshSample();refreshPreviews();
 }
 function refreshSampleFonts(){const p=panel?.querySelector('.dw2-lt-studio-preview');if(!p)return;try{
  const base=document.querySelector('#chat .mes .mes_text>p:not([class],[id]):not(:has(details,section,div,table,iframe,style,[class],[id]))')||document.querySelector('#chat .mes .mes_text');
  const fallback=base||document.getElementById('chat')||document.documentElement;
  const font=getComputedStyle(fallback).fontFamily;if(font&&p.style.fontFamily!==font)p.style.fontFamily=font;
  for(const [tag,sel] of [['q','q:not([class],[id])'],['em',':is(em,i):not([class],[id])']]){
   const n=p.querySelector(tag),sample=document.querySelector('#chat .mes .mes_text>'+safeParagraph+'>'+sel+',#chat .mes .mes_text>'+sel);
   const value=sample?getComputedStyle(sample).fontFamily:font;
   if(n&&value&&n.style.fontFamily!==value)n.style.fontFamily=value;
  }
 }catch{/* Keep inherited theme font if computed style is unavailable. */}}
 function refreshSample(){const p=panel?.querySelector('.dw2-lt-studio-preview');if(!p)return;const t=settingsFor(family(),scope==='role'?context().entity:'').text;const f=family();refreshGradientSelection(t);p.style.lineHeight=String(t.line);p.style.letterSpacing=t.spacing+'em';refreshSampleFonts();p.style.fontWeight=String(t.bodyWeight??nativeWeight(f,'bodyWeight'));for(const [tag,color,effect] of [['q',t.quote,t.quoteEffect],['em',t.em,t.emEffect]]){const n=p.querySelector(tag),k=tag==='q'?'quote':'em',e=textPaint(t,k);for(const [name,value] of Object.entries(e.css))n.style.setProperty(name,value,'important');n.style.fontWeight=String(t[k+'Weight']??nativeWeight(f,k+'Weight'));if(tag==='em')n.style.fontStyle=t.italic?'italic':'normal';}}
 function tick(force=false){if(!running)return;const c=context(),sig=JSON.stringify([family(),c.entity,supported(),cfg.enabled]);if(sig!==lastSig){if(!c.entity)scope='global';else if(lastSig){try{if(JSON.parse(lastSig)[1]!==c.entity)scope='role';}catch{}}lastSig=sig;failed.clear();reconcileAssets();apply();sync();render(true);}else{reconcileAssets();apply();}if(panel?.isConnected)refreshSampleFonts();if(force)refreshPreviews();}
 function buildPane(){close();panel=el('section','dw2-lt-studio-pane');scope=context().entity?'role':'global';uiSig='';render(true);return panel;}
 function close(){panel?.remove();panel=null;uiSig='';}
 function onContext(){if(running){tick(true);}}
 function onNative(e){if(e.target===document.getElementById('themes'))queueMicrotask(onContext);}
 function init(){if(running)return;running=true;save();lastSig='';document.addEventListener('visibilitychange',onContext);document.addEventListener('change',onNative,true);try{const c=globalThis.SillyTavern?.getContext?.();bus=c?.eventSource;chatEvent=(c?.eventTypes||c?.event_types)?.CHAT_CHANGED;if(chatEvent)bus?.on?.(chatEvent,onContext);}catch{}tick(true);}
 function stop(){running=false;lastSig='';document.removeEventListener('visibilitychange',onContext);document.removeEventListener('change',onNative,true);if(chatEvent){try{if(bus?.removeListener)bus.removeListener(chatEvent,onContext);else bus?.off?.(chatEvent,onContext);}catch{}}bus=null;chatEvent=null;assetEpoch++;for(const u of urls.values())URL.revokeObjectURL(u);urls.clear();failed.clear();clear();close();}
 return {init,stop,tick,close,buildPane,material,atmosphere:atmos,header,cleanSettings,cleanBundle,portable};
})();

const cssEscape=s=>window.CSS?.escape?CSS.escape(s):s.replace(/[^a-zA-Z0-9_-]/g,c=>'\\'+c);
const query=s=>{try{return document.querySelector(s)}catch{return null}};
// Dynamic reading marks and their controls are never floating launchers.
const noDockSelector='[data-dw2-no-dock=true],.dw2m-inline-note-pin,.dw2m-inline-note-popup,.dw2m-toolbar';
const noDock=el=>!!el?.closest?.(noDockSelector);
const valid=el=>el&&el.isConnected&&!root?.contains(el)&&el!==document.body&&el!==document.documentElement&&!noDock(el);
const rect=el=>el.getBoundingClientRect();
function candidate(el){if(!valid(el)||el.closest('#dw2-lt-root'))return false;const cs=getComputedStyle(el),r=rect(el);if(r.width<22||r.height<22||r.width>125||r.height>125||cs.display==='none'||cs.visibility==='hidden'||Number(cs.opacity)===0)return false;
if(el.closest('header,nav,#top-bar,#top-settings-holder,.drawer,.modal,.popup'))return false;
if(el.matches('[data-tt-mobile-surface="free-window"]'))return true;
if(!['fixed','absolute'].includes(cs.position))return false;
if(cs.position==='absolute'&&!el.closest('[data-tt-mobile-surface="free-window"]')&&!Array.from((function*(n){while(n&&n!==document.body){yield n;n=n.parentElement}})(el.parentElement)).some(n=>getComputedStyle(n).position==='fixed'))return false;
return !!(el.matches('button,[role="button"],img,iframe')||el.querySelector('button,[role="button"],img,svg,iframe'))}
function selector(el){if(el.id)return '#'+cssEscape(el.id);let p=[],n=el;while(n&&n!==document.body&&p.length<8){if(n.id){p.unshift('#'+cssEscape(n.id));break}const tag=n.tagName.toLowerCase(),sib=[...(n.parentElement?.children||[])].filter(x=>x.tagName===n.tagName);p.unshift(tag+(sib.length>1?':nth-of-type('+(sib.indexOf(n)+1)+')':''));n=n.parentElement}return p.join(' > ')}
function resolve(item){const original=query(item.selector);if(noDock(original))return null;const presetRoot=document.getElementById('dw2-preset-console');const launcher=presetRoot?.querySelector('.dw2pc-launcher');if(launcher&&(original===presetRoot||original&&presetRoot?.contains(original)||item.selector?.includes('dw2-preset-console'))){if(original&&original!==launcher&&hidden.has(original))show(original);if(item.selector!==selector(launcher)){item.selector=selector(launcher);item.clickSelector=item.selector;save()}return launcher}return original}
function clickTarget(item,el){const target=item.clickSelector?query(item.clickSelector):null;if(target&&(target===el||el.contains(target)))return target;return el.querySelector('button,[role="button"],a,[onclick],input[type="button"],input[type="submit"]')||el}
function outerCandidate(el){if(el.closest?.('#dw2-preset-console'))return el.closest('#dw2-preset-console').querySelector('.dw2pc-launcher')||el;let chosen=el;for(let n=el.parentElement;n&&n!==document.body;n=n.parentElement){if(!candidate(n))continue;const a=rect(chosen),b=rect(n);if(b.width<=150&&b.height<=150&&b.width<=a.width*2.5&&b.height<=a.height*2.5)chosen=n}return chosen}
function hide(el){if(!state.floatEnabled||state.visible===false||!valid(el))return;let record=hidden.get(el);if(!record){record={value:el.style.getPropertyValue('display'),priority:el.style.getPropertyPriority('display'),observer:null,busy:false};hidden.set(el,record);const mo=new MutationObserver(()=>{if(record.busy||!hidden.has(el))return;if(el.style.getPropertyValue('display')!=='none'||el.style.getPropertyPriority('display')!=='important'){record.busy=true;el.style.setProperty('display','none','important');record.busy=false}});mo.observe(el,{attributes:true,attributeFilter:['style','class']});record.observer=mo}el.style.setProperty('display','none','important')}
function show(el){const v=hidden.get(el);if(!v)return;v.observer?.disconnect();if(v.value)el.style.setProperty('display',v.value,v.priority);else el.style.removeProperty('display');hidden.delete(el)}
function deepTarget(el){if(!el)return null;const r=rect(el);for(const group of ['button,a,[role="button"],[onclick]','img,svg,i,span']){for(const n of el.querySelectorAll(group)){const cs=getComputedStyle(n),b=rect(n);if(cs.display!=='none'&&cs.pointerEvents!=='none'&&b.width>0&&b.height>0&&b.left<r.right&&b.right>r.left&&b.top<r.bottom&&b.bottom>r.top)return n}}return el}
function activate(item,el){const preset=el.matches?.('#dw2-preset-console .dw2pc-launcher');if(preset){try{el.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,detail:0}))}catch{}return}const saved=hidden.has(el),record=hidden.get(el);record?.observer?.disconnect();const previousVisibility=el.style.getPropertyValue('visibility'),visibilityPriority=el.style.getPropertyPriority('visibility');try{if(saved){show(el);el.style.setProperty('visibility','hidden','important');void el.offsetWidth}const presetLauncher=el.matches?.('#dw2-preset-console .dw2pc-launcher')?el:el.querySelector?.('#dw2-preset-console .dw2pc-launcher')||((el.closest?.('#dw2-preset-console'))?el.closest('#dw2-preset-console').querySelector('.dw2pc-launcher'):null);const action=presetLauncher||clickTarget(item,el),target=presetLauncher||deepTarget(action)||action,r=rect(action);const x=r.left+r.width/2,y=r.top+r.height/2,base={bubbles:true,cancelable:true,clientX:x,clientY:y,screenX:x,screenY:y,button:0,buttons:1};let prevented=false;const fire=e=>{target.dispatchEvent(e);if(e.defaultPrevented)prevented=true};if(presetLauncher){const p={...base,pointerId:987654,pointerType:'touch',isPrimary:true};target.dispatchEvent(new PointerEvent('pointerdown',p));target.dispatchEvent(new PointerEvent('pointerup',{...p,buttons:0}));return}const touchCapable=navigator.maxTouchPoints>0||'ontouchstart'in window;let touch=null;if(touchCapable&&typeof Touch==='function'&&typeof TouchEvent==='function'){try{touch=new Touch({identifier:1,target,clientX:x,clientY:y,pageX:x,pageY:y,screenX:x,screenY:y})}catch{}}if(typeof PointerEvent==='function')fire(new PointerEvent('pointerdown',{...base,pointerId:1,pointerType:touch?'touch':'mouse',isPrimary:true}));if(touch)fire(new TouchEvent('touchstart',{bubbles:true,cancelable:true,touches:[touch],targetTouches:[touch],changedTouches:[touch]}));if(typeof PointerEvent==='function')fire(new PointerEvent('pointerup',{...base,pointerId:1,pointerType:touch?'touch':'mouse',isPrimary:true,buttons:0}));if(touch){fire(new TouchEvent('touchend',{bubbles:true,cancelable:true,touches:[],targetTouches:[],changedTouches:[touch]}));if(!prevented)target.click()}else{fire(new MouseEvent('mousedown',base));fire(new MouseEvent('mouseup',{...base,buttons:0}));target.click()}}catch{try{clickTarget(item,el).click()}catch{}}finally{setTimeout(()=>{if(previousVisibility)el.style.setProperty('visibility',previousVisibility,visibilityPriority);else el.style.removeProperty('visibility');if(saved&&state.floatEnabled&&state.visible!==false&&state.items.includes(item)&&valid(el))hide(el)},150)}}
function restoreAll(){for(const el of [...hidden.keys()])show(el)}
function visual(el){const wrap=document.createElement('span');wrap.className='dw2-lt-visual';if(!el)return wrap;const wasHidden=hidden.has(el);if(wasHidden)show(el);const clone=el.cloneNode(true);clone.querySelectorAll?.('[id]').forEach(n=>n.removeAttribute('id'));clone.removeAttribute('id');clone.querySelectorAll?.('script,iframe,video,audio').forEach(n=>n.remove());const original=[el,...el.querySelectorAll('*')],copies=[clone,...clone.querySelectorAll('*')];original.slice(0,70).forEach((n,i)=>{const c=copies[i];if(!c)return;const s=getComputedStyle(n);for(const prop of ['background','background-color','background-image','background-size','background-position','border','border-radius','box-shadow','color','font-size','font-family','font-weight','opacity','object-fit'])try{c.style.setProperty(prop,s.getPropertyValue(prop))}catch{};c.style.position='relative';c.style.left='auto';c.style.top='auto';c.style.right='auto';c.style.bottom='auto';c.style.transform='none';});clone.style.width='100%';clone.style.height='100%';clone.style.margin='0';clone.style.pointerEvents='none';wrap.append(clone);if(wasHidden)hide(el);return wrap}
function render(){if(!root)return;tray.replaceChildren();
const tool=document.createElement('button');tool.className='dw2-lt-tool';tool.type='button';tool.title='背景调节';tool.setAttribute('aria-label','打开背景调节');
tool.innerHTML='<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M3 12h18M3 18h18"/><circle cx="8" cy="6" r="2" fill="currentColor" stroke="none"/><circle cx="16" cy="12" r="2" fill="currentColor" stroke="none"/><circle cx="10" cy="18" r="2" fill="currentColor" stroke="none"/></svg>';
tool.onclick=()=>{open=false;tray.hidden=true;position();background.open()};tray.append(tool,appearance.shortcut());
for(const item of state.items){const b=document.createElement('button');b.className='dw2-lt-item';b.title=item.name;b.append(visual(resolve(item)));b.onclick=()=>{const el=resolve(item);if(!el){b.title='原悬浮球暂时未找到';return}open=false;tray.hidden=true;position();activate(item,el);setTimeout(sync,300)};const remove=document.createElement('span');remove.className='dw2-lt-remove';remove.textContent='×';remove.title='取出';remove.onclick=e=>{e.stopPropagation();const el=resolve(item);if(el)show(el);state.items=state.items.filter(x=>x!==item);save();render()};b.append(remove);tray.append(b)}if(!state.items.length){const hint=document.createElement('span');hint.className='dw2-lt-hint';hint.textContent='拖入悬浮球';tray.append(hint)}tray.hidden=!open;position()}
function sync(){if(!root)return;const before=state.items.length;state.items=state.items.filter(item=>!noDock(query(item.selector)));if(before!==state.items.length)save();if(state.visible===false){restoreAll();root.style.display='none';return}root.style.display=state.minimized?'none':'';for(const el of [...hidden.keys()])if(!state.items.some(i=>resolve(i)===el))show(el);for(const item of state.items){const el=resolve(item);if(valid(el))hide(el)}render()}
function collect(el,clicked){if(!candidate(el))return false;const target=clicked&&el.contains(clicked)?clicked:el;el=outerCandidate(el);const s=selector(el);if(!s||state.items.some(i=>i.selector===s))return false;const text=(el.getAttribute('aria-label')||el.title||el.textContent||'').trim();state.items.push({selector:s,clickSelector:selector(target),name:text.slice(0,28)||'悬浮球',glyph:(text.replace(/\s/g,'').slice(0,2)||'◦')});hide(el);save();render();ball.classList.add('dw2-lt-pulse');setTimeout(()=>ball?.classList.remove('dw2-lt-pulse'),400);return true}
function candidates(){const all=document.querySelectorAll('[data-tt-mobile-surface="free-window"],[style*="fixed"],[style*="absolute"],button,img,iframe,[role="button"]');const out=[];for(const el of all){if(candidate(el))out.push(el)}return out}
function closestCandidate(el){for(let n=el;n&&n!==document.body;n=n.parentElement)if(candidate(n))return n;return null}
function pointInDock(x,y){const r=rect(ball);return x>=r.left-30&&x<=r.right+30&&y>=r.top-30&&y<=r.bottom+30}
function globalDown(e){if(noDock(e.target)){drag=null;ball?.classList.remove('dw2-lt-ready');return;}if(state.visible===false||state.minimized||!root||root.contains(e.target))return;let el=closestCandidate(e.target);if(!el){let n=e.target;while(n&&n!==document.body){const s=getComputedStyle(n),r=rect(n);if(r.width>=22&&r.width<=125&&r.height>=22&&r.height<=125&&n.closest('[data-tt-mobile-surface="free-window"]')){el=n;break}n=n.parentElement}}if(!el){drag={el:e.target,target:e.target,x:e.clientX,y:e.clientY,moved:false,fallback:true,pointerId:e.pointerId};return}drag={el,target:e.target,x:e.clientX,y:e.clientY,moved:false,pointerId:e.pointerId};}
function globalMove(e){if(state.visible===false||state.minimized||!root)return;if(!drag||(drag.pointerId!=null&&e.pointerId!==drag.pointerId))return;if(Math.hypot(e.clientX-drag.x,e.clientY-drag.y)>18){drag.moved=true;if(open){open=false;tray.hidden=true;position()}}ball.classList.toggle('dw2-lt-ready',drag.moved&&pointInDock(e.clientX,e.clientY))}
function globalCancel(e){if(!drag||(drag.pointerId!=null&&e.pointerId!==drag.pointerId))return;drag=null;ball?.classList.remove('dw2-lt-ready');}
function globalUp(e){if(state.visible===false||state.minimized||!root){drag=null;ball?.classList.remove('dw2-lt-ready');return}if(!drag||(drag.pointerId!=null&&e.pointerId!==drag.pointerId))return;const d=drag;drag=null;ball.classList.remove('dw2-lt-ready');if(d.moved&&pointInDock(e.clientX,e.clientY)){const el=valid(d.el)?d.el:null;if(el){if(d.fallback){let n=el;while(n&&n!==document.body){if(candidate(n)){collect(n,d.target);break}n=n.parentElement}}else collect(el,d.target)}}}
function position(){if(!root)return;const side=state.side==='left'?'left':'right';root.dataset.side=side;root.classList.toggle('dw2-lt-open',open);root.style.left=side==='left'?'0px':'auto';root.style.right=side==='right'?'0px':'auto';const bottom=Math.max(12,Math.min(innerHeight-58,state.y));root.style.bottom=bottom+'px';if(tray){const gap=16,handle=60,margin=12;const above=Math.max(0,innerHeight-bottom-handle-gap-margin),below=Math.max(0,bottom-gap-margin);const desired=Math.min(310,28+(state.items.length+2)*40+(state.items.length+1)*13+(state.items.length?0:36));const direction=below>=desired||below>above?'down':'up';root.dataset.expand=direction;tray.style.maxHeight=Math.max(0,Math.min(310,direction==='down'?below:above))+'px'}root.style.transform=open?'translateX(0)':side==='left'?'translateX(-48%)':'translateX(48%)'}
function snap(x){state.side=x<innerWidth/2?'left':'right';state.x=0;state.y=Math.max(12,Math.min(innerHeight-52,state.y));save();position()}
function setVisible(yes){state.visible=yes;if(!yes){drag=null;ball?.classList.remove('dw2-lt-ready')}save();if(!yes){open=false;position();restoreAll();root.style.display='none'}else{sync()}updateMagicMenu()}
function setMinimized(yes){state.minimized=!!yes;if(state.minimized){drag=null;ball?.classList.remove('dw2-lt-ready')}open=false;save();if(root){tray.hidden=true;position();root.style.display=state.minimized||state.visible===false?'none':''}updateMagicMenu()}
function updateMagicMenu(){const item=document.getElementById('dw2-lt-magic-entry');if(!item)return;const off=state.minimized||state.visible===false;const label=item.querySelector('.dw2-lt-magic-label');if(label)label.textContent=off?'显示收纳框':'隐藏收纳框';item.setAttribute('aria-label',off?'显示收纳框':'隐藏收纳框')}
function mountBgMagicMenu(menu){
 let item=document.getElementById('dw2-lt-bg-magic-entry');
 if(item&&item.parentElement===menu)return;
 item?.remove();
 item=document.createElement('div');
 item.id='dw2-lt-bg-magic-entry';
 item.className='extension_container interactable';
 item.setAttribute('role','button');
 item.setAttribute('tabindex','0');
 item.setAttribute('aria-label','背景调节');
 const icon=document.createElement('i');icon.className='fa-solid fa-sliders';icon.setAttribute('aria-hidden','true');
 const label=document.createElement('span');label.className='dw2-lt-magic-label';label.textContent='背景调节';
 item.append(icon,label);
 const openPanel=e=>{e?.preventDefault();e?.stopPropagation();background.open()};
 item.addEventListener('click',openPanel);
 item.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){openPanel(e)}});
 menu.append(item);
}

// Native magic-wand entry: floor hiding is prompt-context control, NOT visual
// deletion/folding of chat bubbles. Run only TT's own registered slash commands.
let floorPanel=null;
function parseFloorRange(raw,maxIndex){
 const match=/^(\d+)(?:\s*-\s*(\d+))?$/.exec(String(raw??'').trim());
 if(!match)return {error:'请输入单个楼层号或连续范围，例如 12 或 0-10。'};
 const start=Number(match[1]),end=match[2]===undefined?start:Number(match[2]);
 if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start>end)
  return {error:'楼层范围不正确。起点不能大于终点。'};
 if(!Number.isSafeInteger(maxIndex)||maxIndex<0)
  return {error:'当前没有可操作的聊天楼层。'};
 if(end>maxIndex)
  return {error:'楼层超出当前聊天范围（0-'+maxIndex+'）。'};
 return {start,end,range:start===end?String(start):start+'-'+end};
}
function closeFloorPanel(){
 floorPanel?.remove();
 floorPanel=null;
}

// Automated floor retention is opt-in. It changes only TT's own prompt context
// exclusion flag via /hide, not the chat content or on-screen messages.
let autoFloorTimer=0,autoFloorRunning=false,manualFloorRunning=false,autoFloorGeneration=false,autoFloorEvents=[];
const AUTO_FLOOR_MARK='dw2LittleThingsAutoHidden';
function currentFloorKeep(){
 return state.autoFloorMode==='custom'?state.autoFloorCustom:50;
}
function autoFloorChatKey(ctx){
 const id=String(ctx?.getCurrentChatId?.()||ctx?.chatId||'');
 const participant=ctx?.groupId?('group:'+ctx.groupId):('character:'+ctx?.characterId);
 return id&&participant!=='character:undefined'&&participant!=='character:null'?participant+'/'+id:'';
}
function isAutoFloorOwned(message){
 return message?.extra?.[AUTO_FLOOR_MARK]===true;
}
function protectedFloorMessage(message,index){
 if(index===0||!message||message.is_system===true)return true;
 const body=String(message.mes||'');
 return /<abstract(?:\s[^>]*)?>|[✦☆]\s*大总结|大总结\s*第\s*\d+|总结范围[：:]/iu.test(body);
}
function collectFloorRanges(chat,start,end,eligible){
 const ranges=[];let first=-1;
 for(let i=start;i<end;i++){
  const yes=eligible(chat[i],i);
  if(yes&&first<0)first=i;
  if(!yes&&first>=0){ranges.push({start:first,end:i-1});first=-1;}
 }
 if(first>=0)ranges.push({start:first,end:end-1});
 return ranges;
}
function planAutoFloorRanges(chat,keep){
 if(!Array.isArray(chat)||!Number.isSafeInteger(keep)||keep<10)return [];
 const boundary=chat.length-keep;
 if(boundary<=1)return [];
 return collectFloorRanges(chat,1,boundary,(message,i)=>!protectedFloorMessage(message,i));
}
function inspectAutoFloorWindow(chat,keep){
 if(!Array.isArray(chat)||!Number.isSafeInteger(keep)||keep<10)return null;
 const first=Math.max(1,chat.length-keep),last=chat.length-1;
 const owned=[],untracked=[];
 for(let i=first;i<chat.length;i++){
  if(chat[i]?.is_system!==true)continue;
  (isAutoFloorOwned(chat[i])?owned:untracked).push(i);
 }
 return {total:chat.length,first,last,owned,untracked};
}
function planAutoFloorRestoreRanges(chat,keep){
 if(!Array.isArray(chat)||!Number.isSafeInteger(keep)||keep<10)return [];
 const boundary=Math.max(1,chat.length-keep);
 return collectFloorRanges(chat,boundary,chat.length,
  message=>message?.is_system===true&&isAutoFloorOwned(message));
}
// Ownership follows message.extra, not the ordinal position in the chat list.
// TT's native /hide and /unhide call saveChatConditional; make the marker change
// BEFORE the native command so it is saved with that same chat write.
function changeAutoFloorOwnership(messages,owned){
 const changed=[];
 for(const message of messages){
  if(!message||typeof message!=='object')continue;
  const existing=message.extra&&typeof message.extra==='object'?message.extra:null;
  const hadExtra=!!existing;
  const extra=existing||(owned?(message.extra={}):null);
  if(!extra)continue;
  const hadFlag=Object.prototype.hasOwnProperty.call(extra,AUTO_FLOOR_MARK);
  const previous=extra[AUTO_FLOOR_MARK];
  if(owned){
   if(message.is_system===true)continue;
   extra[AUTO_FLOOR_MARK]=true;
  }else{
   if(!hadFlag)continue;
   delete extra[AUTO_FLOOR_MARK];
  }
  changed.push({message,extra,hadExtra,hadFlag,previous});
 }
 return ()=>{
  for(const {message,extra,hadExtra,hadFlag,previous} of changed){
   if(message.extra!==extra)continue;
   if(hadFlag)extra[AUTO_FLOOR_MARK]=previous;
   else delete extra[AUTO_FLOOR_MARK];
   if(!hadExtra&&!Object.keys(extra).length)delete message.extra;
  }
 };
}
function scheduleAutoFloor(ms=800){
 clearTimeout(autoFloorTimer);
 autoFloorTimer=0;
 if(!state.floorEnabled||!state.autoFloorEnabled)return;
 autoFloorTimer=setTimeout(()=>{autoFloorTimer=0;void runAutoFloor();},ms);
}
async function runAutoFloor(){
 if(!state.floorEnabled||!state.autoFloorEnabled||autoFloorGeneration)return;
 if(autoFloorRunning||manualFloorRunning){scheduleAutoFloor(1300);return;}
 const ctx=globalThis.SillyTavern?.getContext?.();
 const key=autoFloorChatKey(ctx);
 if(!key||!Array.isArray(ctx?.chat)||!ctx.chat.length)return;
 const originalChat=ctx.chat;
 const plannedLength=originalChat.length;
 // Reconcile first: deletion, swipe replacement or a larger retention window
 // can bring already auto-hidden messages back into the visible context window.
 const restore=planAutoFloorRestoreRanges(originalChat,currentFloorKeep())
  .map(range=>({ ...range,action:'unhide' }));
 const hide=planAutoFloorRanges(originalChat,currentFloorKeep())
  .map(range=>({ ...range,action:'hide' }));
 const operations=[...restore,...hide];
 if(!operations.length)return;
 if(typeof ctx.executeSlashCommandsWithOptions!=='function')return;
 autoFloorRunning=true;
 try{
  const maxPerPass=12;
  for(const operation of operations.slice(0,maxPerPass)){
   if(!state.floorEnabled||!state.autoFloorEnabled||autoFloorGeneration)break;
   const live=globalThis.SillyTavern?.getContext?.();
   if(live?.chat!==originalChat||autoFloorChatKey(live)!==key)break;
   if(originalChat.length!==plannedLength){scheduleAutoFloor(900);break;}
   const messages=originalChat.slice(operation.start,operation.end+1);
   if(messages.length!==operation.end-operation.start+1||
      messages.some((message,i)=>!message||originalChat[operation.start+i]!==message))break;
   // Another listener might have changed the chat while this task was queued.
   if(operation.action==='unhide'&&messages.some(m=>!isAutoFloorOwned(m)||m.is_system!==true))continue;
   if(operation.action==='hide'&&messages.some(m=>m.is_system===true))continue;
   const undo=changeAutoFloorOwnership(messages,operation.action==='hide');
   const cmd='/'+operation.action+' '+(operation.start===operation.end?operation.start:operation.start+'-'+operation.end);
   try{
    const result=await live.executeSlashCommandsWithOptions(cmd,{
     handleParserErrors:false,handleExecutionErrors:false,source:'dw2-little-things-auto-floor'
    });
    const expected=operation.action==='hide';
    if(!result||result.isAborted||messages.some(m=>m.is_system!==expected))
     throw new Error('TT 未能确认自动楼层操作完成');
   }catch(error){undo();throw error;}
  }
  if(state.floorEnabled&&state.autoFloorEnabled&&(operations.length>maxPerPass||originalChat.length!==plannedLength))scheduleAutoFloor(1400);
 }catch(err){
  console.warn('[DW2 Little Things] Auto floor adjustment stopped:',err);
  state.autoFloorEnabled=false;save();
  notify('自动隐藏/回补已暂停：'+String(err?.message||err),'warning');
 }finally{autoFloorRunning=false;}
}
function bindAutoFloorEvents(){
 if(!state.floorEnabled||autoFloorEvents.length)return;
 const ctx=globalThis.SillyTavern?.getContext?.();
 const bus=ctx?.eventSource,types=ctx?.eventTypes||ctx?.event_types;
 if(!bus?.on||!types)return;
 for(const [name,listener] of [
  ['CHAT_CHANGED',()=>{autoFloorGeneration=false;scheduleAutoFloor(1100);}],
  ['GENERATION_STARTED',()=>{autoFloorGeneration=true;}],
  ['GENERATION_ENDED',()=>{autoFloorGeneration=false;scheduleAutoFloor(1100);}],
  ['GENERATION_STOPPED',()=>{autoFloorGeneration=false;scheduleAutoFloor(1100);} ],
  ['MESSAGE_RECEIVED',()=>scheduleAutoFloor(1300)],
  ['MESSAGE_DELETED',()=>scheduleAutoFloor(1100)]
 ]){
  const type=types[name];if(!type)continue;
  bus.on(type,listener);autoFloorEvents.push({bus,type,listener});
 }
 scheduleAutoFloor(1600);
}
function unbindAutoFloorEvents(){
 clearTimeout(autoFloorTimer);autoFloorTimer=0;
 for(const {bus,type,listener} of autoFloorEvents.splice(0)){
  if(typeof bus.off==='function')bus.off(type,listener);
  else if(typeof bus.removeListener==='function')bus.removeListener(type,listener);
 }
 autoFloorGeneration=false;
}

function openFloorPanel(){
 if(!state.floorEnabled)return;
 closeFloorPanel();
 const ctx=globalThis.SillyTavern?.getContext?.(),openedKey=autoFloorChatKey(ctx);
 // Settings can be configured even before entering a chat.
 // Manual execution still validates actual chat range on submit.
 const overlay=document.createElement('div');
 overlay.id='dw2-lt-floor-backdrop';
 overlay.setAttribute('role','presentation');
 const dialog=document.createElement('section');
 dialog.id='dw2-lt-floor-panel';
 dialog.setAttribute('role','dialog');
 dialog.setAttribute('aria-modal','true');
 dialog.setAttribute('aria-label','楼层操作台');
 const head=document.createElement('div');head.className='dw2-lt-floor-head';
 const title=document.createElement('div');title.className='dw2-lt-floor-title';
 title.textContent='🪐 楼层操作台';
 const close=document.createElement('button');close.type='button';close.className='dw2-lt-floor-close';
 close.textContent='×';close.setAttribute('aria-label','关闭楼层操作台');
 close.onclick=closeFloorPanel;head.append(title,close);
 const intro=document.createElement('p');intro.className='dw2-lt-floor-intro';
 intro.textContent='仅调整发送给 AI 的上下文，不删除消息，也不隐藏聊天页面上的楼层。';
 const options=document.createElement('div');options.className='dw2-lt-floor-options';
 const hide=document.createElement('button'),restore=document.createElement('button');
 for(const [button,label] of [[hide,'🌙 隐藏楼层'],[restore,'💫 恢复楼层']]){
  button.type='button';button.className='dw2-lt-floor-mode';button.textContent=label;options.append(button);
 }
 const caption=document.createElement('label');caption.className='dw2-lt-floor-label';
 caption.htmlFor='dw2-lt-floor-input';caption.textContent='楼层号或范围';
 const input=document.createElement('input');input.id='dw2-lt-floor-input';
 input.type='text';input.inputMode='text';input.autocomplete='off';input.spellcheck=false;
 input.placeholder='例如 0-10 或 12';input.setAttribute('aria-label','请输入楼层范围');
 const rangeHint=document.createElement('p');rangeHint.className='dw2-lt-floor-hint';
 rangeHint.textContent=ctx?.chat?.length?'当前可用楼层：0-'+(ctx.chat.length-1):'尚未进入有效聊天；可先设置自动模式。';
 const error=document.createElement('p');error.className='dw2-lt-floor-error';
 error.setAttribute('role','status');error.setAttribute('aria-live','polite');
 const actions=document.createElement('div');actions.className='dw2-lt-floor-actions';
 const cancel=document.createElement('button');cancel.type='button';cancel.textContent='取消';
 cancel.onclick=closeFloorPanel;
 const submit=document.createElement('button');submit.type='button';
 submit.className='dw2-lt-floor-submit';
 let mode='hide',busy=false;
 function choose(next){
  mode=next;hide.setAttribute('aria-pressed',String(mode==='hide'));
  restore.setAttribute('aria-pressed',String(mode==='unhide'));
  submit.textContent=mode==='hide'?'确认隐藏':'确认恢复';
  error.textContent='';
 }
 hide.onclick=()=>choose('hide');restore.onclick=()=>choose('unhide');
 choose('hide');
 async function apply(){
  if(busy)return;
  const live=globalThis.SillyTavern?.getContext?.();
  if(!state.floorEnabled){error.textContent='楼层操作已关闭。';return;}
  const liveKey=autoFloorChatKey(live);
  if(!openedKey||openedKey!==liveKey){error.textContent='聊天已切换或尚未进入聊天，请重新打开楼层操作台。';return;}
  const parsed=parseFloorRange(input.value,(live?.chat?.length??0)-1);
  if(parsed.error){error.textContent=parsed.error;return;}
  const execute=live?.executeSlashCommandsWithOptions;
  if(typeof execute!=='function'){
   error.textContent='当前 TT 未提供楼层操作接口，请检查版本。';return;
  }
  if(autoFloorRunning||manualFloorRunning){error.textContent='已有楼层任务正在运行，请稍后再操作。';return;}
  if(autoFloorGeneration){error.textContent='正在生成消息，请在生成结束后操作楼层。';return;}
  manualFloorRunning=true;
  busy=true;submit.disabled=true;cancel.disabled=true;close.disabled=true;submit.textContent='处理中…';error.textContent='';
  const manualTargets=live.chat.slice(parsed.start,parsed.end+1);
  // Explicit manual actions relinquish auto ownership. Leave native TT as the
  // only authority for whether a message is ultimately hidden.
  const undoManual=changeAutoFloorOwnership(manualTargets,false);
  try{
   const result=await execute.call(live,'/'+mode+' '+parsed.range,{
    handleParserErrors:false,handleExecutionErrors:false,source:'dw2-little-things-floor'
   });
   if(!result||result.isAborted||manualTargets.some(m=>!!m.is_system!==(mode==='hide')))throw new Error('TT 未能确认楼层操作完成');
   closeFloorPanel();
   notify((mode==='hide'?'已执行隐藏':'已执行恢复')+'楼层 '+parsed.range+'；可在 TT 聊天中确认效果。','success');
  }catch(ex){
   undoManual();
   error.textContent='操作失败：'+String(ex?.message||ex);
  }finally{
   manualFloorRunning=false;
   busy=false;submit.disabled=false;cancel.disabled=false;close.disabled=false;
   if(floorPanel===overlay)submit.textContent=mode==='hide'?'确认隐藏':'确认恢复';
  }
 }
 submit.onclick=()=>void apply();
 input.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();void apply();}});
 actions.append(cancel,submit);
 // Auto controls are independent of the manual hide/restore form.
 const autoBox=document.createElement('section');autoBox.className='dw2-lt-floor-auto';
 const autoHead=document.createElement('label');autoHead.className='dw2-lt-floor-auto-head';
 const autoCheck=document.createElement('input');autoCheck.type='checkbox';
 autoCheck.id='dw2-lt-floor-auto-enabled';autoCheck.checked=state.autoFloorEnabled;
 const autoTitle=document.createElement('span');autoTitle.textContent='自动隐藏旧楼层';
 autoHead.append(autoCheck,autoTitle);
 const autoHint=document.createElement('p');autoHint.className='dw2-lt-floor-auto-hint';
 autoHint.textContent='保留开场白与带标记的大总结。删除或重新生成后，只回补由本功能隐藏的旧消息；手动恢复前请先关闭自动开关。';
 const keepOptions=document.createElement('div');keepOptions.className='dw2-lt-floor-keep-options';
 const keep50=document.createElement('button');keep50.type='button';keep50.textContent='保留最近 50 层';
 const keepCustom=document.createElement('button');keepCustom.type='button';keepCustom.textContent='自定义层数';
 keepOptions.append(keep50,keepCustom);
 const customWrap=document.createElement('label');customWrap.className='dw2-lt-floor-custom-wrap';
 customWrap.textContent='自定义保留：';
 const customInput=document.createElement('input');customInput.type='number';customInput.min='10';
 customInput.max='5000';customInput.step='1';customInput.inputMode='numeric';
 customInput.value=String(state.autoFloorCustom);
 customInput.setAttribute('aria-label','自定义保留最近多少层');
 const unit=document.createElement('span');unit.textContent='层（10～5000）';
 customWrap.append(customInput,unit);
 const autoStatus=document.createElement('p');autoStatus.className='dw2-lt-floor-auto-status';
 autoStatus.setAttribute('role','status');autoStatus.setAttribute('aria-live','polite');
 function showAuto(){
  autoCheck.checked=state.autoFloorEnabled;
  keep50.setAttribute('aria-pressed',String(state.autoFloorMode==='50'));
  keepCustom.setAttribute('aria-pressed',String(state.autoFloorMode==='custom'));
  customWrap.hidden=state.autoFloorMode!=='custom';
  autoStatus.textContent=(state.autoFloorEnabled?'已启用':'已关闭')+' · 保留最近 '+currentFloorKeep()+' 层。关闭不自动恢复历史消息。';
 }
 function setKeep(choice){
  if(choice==='custom'){
   const val=Number(customInput.value);
   if(!Number.isSafeInteger(val)||val<10||val>5000){
    autoStatus.textContent='请填写 10～5000 之间的整数。';
    return;
   }
   state.autoFloorCustom=val;
  }
  state.autoFloorMode=choice;save();showAuto();scheduleAutoFloor(450);
 }
 keep50.onclick=()=>setKeep('50');
 keepCustom.onclick=()=>setKeep('custom');
 customInput.onchange=()=>{
  if(state.autoFloorMode!=='custom')return;
  setKeep('custom');
 };
 autoCheck.onchange=()=>{
  if(autoCheck.checked&&state.autoFloorMode==='custom'){
   const val=Number(customInput.value);
   if(!Number.isSafeInteger(val)||val<10||val>5000){
    autoCheck.checked=false;autoStatus.textContent='先设置 10～5000 之间的保留层数。';return;
   }
   state.autoFloorCustom=val;
  }
  state.autoFloorEnabled=autoCheck.checked;
  save();showAuto();
  if(state.autoFloorEnabled)scheduleAutoFloor(400);
  else{clearTimeout(autoFloorTimer);autoFloorTimer=0;}
 };
 showAuto();
 const inspector=document.createElement('div');inspector.className='dw2-lt-floor-inspector';
 const inspectorBtn=document.createElement('button');inspectorBtn.type='button';
 inspectorBtn.className='dw2-lt-floor-inspect-btn';
 inspectorBtn.textContent='检查当前聊天的保留范围';
 const inspectorResult=document.createElement('p');
 inspectorResult.className='dw2-lt-floor-inspector-result';
 inspectorResult.setAttribute('aria-live','polite');
 function checkCurrentWindow(){
  const snapshot=globalThis.SillyTavern?.getContext?.();
  const report=inspectAutoFloorWindow(snapshot?.chat,currentFloorKeep());
  if(!report||!report.total){
   inspectorResult.textContent='请先打开一份有记录的聊天。';
   return;
  }
  const {total,first,last,owned,untracked}=report;
  const protectedRange=first<=last?first+'～'+last:'无';
  const list=xs=>xs.length>16?xs.slice(0,16).join('、')+' 等 '+xs.length+' 层':xs.join('、');
  let message='当前 '+total+' 条消息（0～'+last+'）；最新 '+currentFloorKeep()+' 层应保留：'+protectedRange+'。\n';
  message+='范围内新版自动隐藏未回补：'+owned.length+' 条'+(owned.length?'（'+list(owned)+'）':'')+'。\n';
  message+='范围内无归属标记的隐藏：'+untracked.length+' 条'+(untracked.length?'（'+list(untracked)+'）':'')+'。';
  if(untracked.length)message+='\n这些可能是旧版残留，也可能是手动隐藏。请核对后用下方「💫 恢复楼层」处理；插件不会私自恢复。';
  else if(owned.length)message+='\n如已开启自动隐藏，请等一秒再检查；持续未恢复可尝试切换聊天后重新检查。';
  else message+='\n当前保留范围内没有异常隐藏。';
  inspectorResult.textContent=message;
 }
 inspectorBtn.onclick=checkCurrentWindow;
 inspector.append(inspectorBtn,inspectorResult);
 autoBox.append(autoHead,autoHint,keepOptions,customWrap,autoStatus,inspector);
 dialog.append(head,intro,autoBox,options,caption,input,rangeHint,error,actions);
 overlay.append(dialog);
 overlay.addEventListener('click',e=>{if(e.target===overlay&&!busy)closeFloorPanel();});
 overlay.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!busy){e.stopPropagation();closeFloorPanel();}
 });
 document.body.append(overlay);floorPanel=overlay;
}
function mountFloorMagicMenu(menu){
 let item=document.getElementById('dw2-lt-floor-magic-entry');
 if(item&&item.parentElement===menu)return;
 item?.remove();
 item=document.createElement('div');
 item.id='dw2-lt-floor-magic-entry';item.className='extension_container interactable';
 item.setAttribute('role','button');item.setAttribute('tabindex','0');
 item.setAttribute('aria-label','楼层操作');
 const icon=document.createElement('i');icon.className='fa-solid fa-layer-group';
 icon.setAttribute('aria-hidden','true');
 const label=document.createElement('span');label.className='dw2-lt-magic-label';
 label.textContent='楼层操作';
 item.append(icon,label);
 const open=e=>{e?.preventDefault();e?.stopPropagation();openFloorPanel();};
 item.addEventListener('click',open);
 item.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){open(e);}});
 menu.append(item);
}

function mountMagicMenu(){
 const menu=document.querySelector('#extensionsMenu');if(!menu)return;
 let item=document.getElementById('dw2-lt-magic-entry');
 if(!state.floatEnabled)item?.remove();
 else {
  if(item?.parentElement!==menu){
   item?.remove();item=document.createElement('div');
   item.id='dw2-lt-magic-entry';
   item.className='extension_container interactable';
   item.setAttribute('role','button');item.setAttribute('tabindex','0');
   const icon=document.createElement('i');icon.className='fa-solid fa-bookmark';
   icon.setAttribute('aria-hidden','true');
   const label=document.createElement('span');label.className='dw2-lt-magic-label';
   item.append(icon,label);
   const toggle=e=>{
    e?.preventDefault();e?.stopPropagation();
    if(state.visible===false){setVisible(true);setMinimized(false);}
    else setMinimized(!state.minimized);
   };
   item.addEventListener('click',toggle);
   item.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){toggle(e)}});
   menu.append(item);
  }
  updateMagicMenu();
 }
 // The background-tuner menu is independent of the floating collection.
 mountBgMagicMenu(menu);
 appearance.mountMagic(menu);document.getElementById('dw2-lt-atmos-magic-entry')?.remove();
 if(state.floorEnabled)mountFloorMagicMenu(menu);
 else document.getElementById('dw2-lt-floor-magic-entry')?.remove();
}
function sortSettings(){const section=document.getElementById('dw2-lt-settings');const anchor=document.getElementById('dw2-preset-console-settings');if(!section||!anchor||!anchor.parentElement||anchor===section)return;const host=anchor.parentElement;if(section.parentElement!==host||anchor.nextElementSibling!==section)anchor.after(section)}
function notify(message,kind='info'){const t=window.toastr;if(typeof t?.[kind]==='function')t[kind](message,'DW2 · Little Things');else window.alert(message)}
async function updateLittleThings(btn){if(btn.disabled)return;btn.disabled=true;btn.textContent='检查中…';try{const [scriptMod,extMod]=await Promise.all([import('/script.js'),import('/scripts/extensions.js')]);const headers=typeof scriptMod.getRequestHeaders==='function'?scriptMod.getRequestHeaders():{'Content-Type':'application/json'};const types=extMod.extensionTypes||{};const id=Object.keys(types).find(key=>key==='third-party/dw2-little-things'||key==='dw2-little-things'||key.endsWith('/dw2-little-things'));if(!id)throw new Error('无法识别插件安装目录，请使用管理扩展更新');const res=await fetch('/api/extensions/update',{method:'POST',headers,body:JSON.stringify({extensionName:id.replace(/^third-party\//,''),global:types[id]==='global'})});if(!res.ok)throw new Error((await res.text()).slice(0,220)||'HTTP '+res.status);const result=await res.json();notify(result.isUpToDate?'已是最新版本':'更新完成，请刷新酒馆','success')}catch(error){notify('检查更新失败：'+(error.message||error)+'。也可在管理扩展中更新。','warning')}finally{btn.disabled=false;btn.textContent='检查并更新'}}
function mountSettings(){
 let section=document.getElementById('dw2-lt-settings');
 if(section){sortSettings();return}
 const host=document.querySelector('#extensions_settings2,#extensions_settings,.extensions_settings');
 if(!host)return;
 section=document.createElement('div');section.id='dw2-lt-settings';section.className='inline-drawer';
 const header=document.createElement('div');header.className='inline-drawer-toggle inline-drawer-header';
 header.setAttribute('aria-expanded','false');
 const title=document.createElement('div');title.className='dw2-lt-heading';
 const headingTitle=document.createElement('b');headingTitle.className='dw2-lt-title';headingTitle.textContent='✧ DW2 · Little Things';
 const credit=document.createElement('span');credit.className='dw2-lt-credit';credit.textContent='S.A. · DW2';
 title.append(headingTitle,credit);
 const arrow=document.createElement('i');arrow.className='inline-drawer-icon fa-solid fa-circle-chevron-down down';
 header.append(title,arrow);
 const body=document.createElement('div');body.className='inline-drawer-content';body.style.display='none';
 const versionNote=document.createElement('p');versionNote.className='dw2-lt-version-note';
 versionNote.textContent='独立模块开关 · 悬浮收纳 · 背景调节 · 楼层操作 · 外观 · 氛围 · 刊头 · 工作室 · 私人首页 · v1.0.8';
 const floatBox=document.createElement('div');floatBox.className='dw2-lt-module-box';
 const floatRow=document.createElement('label');floatRow.className='dw2-lt-switch';
 const floatCheck=document.createElement('input');floatCheck.type='checkbox';
 floatCheck.id='dw2-lt-float-enabled';floatCheck.checked=state.floatEnabled;
 floatCheck.onchange=()=>setFloatEnabled(floatCheck.checked);
 floatRow.append(floatCheck,document.createTextNode(' 启用悬浮收纳（关闭即停止监听）'));
 const floatHint=document.createElement('p');floatHint.className='dw2-lt-version-note';
 floatHint.textContent='关闭后释放悬浮球与收纳监听，已保存的收纳列表仍保留。';
 const reset=document.createElement('button');reset.type='button';
 reset.className='dw2-lt-recover-btn';reset.textContent='恢复全部悬浮球';
 reset.onclick=()=>{state.items=[];restoreAll();save();render()};
 floatBox.append(floatRow,floatHint,reset);
 const bgBox=document.createElement('div');bgBox.className='dw2-lt-module-box';
 const bgRow=document.createElement('label');bgRow.className='dw2-lt-switch';
 const bgCheck=document.createElement('input');bgCheck.type='checkbox';
 bgCheck.id='dw2-lt-bg-enabled';bgCheck.checked=!!state.bgTunerEnabled;
 bgCheck.onchange=()=>{if(bgCheck.checked)background.enable();else background.disable()};
 bgRow.append(bgCheck,document.createTextNode(' 启用背景调节'));
 const bgOpen=document.createElement('button');bgOpen.type='button';
 bgOpen.className='dw2-lt-bg-open';bgOpen.textContent='打开背景调节';
 bgOpen.onclick=()=>background.open();
 bgBox.append(bgRow,bgOpen);
 const floorBox=document.createElement('div');floorBox.className='dw2-lt-module-box';
 const floorRow=document.createElement('label');floorRow.className='dw2-lt-switch';
 const floorCheck=document.createElement('input');floorCheck.type='checkbox';
 floorCheck.id='dw2-lt-floor-enabled';floorCheck.checked=state.floorEnabled;
 floorCheck.onchange=()=>setFloorEnabled(floorCheck.checked);
 floorRow.append(floorCheck,document.createTextNode(' 启用楼层操作（独立监听）'));
 const floorHint=document.createElement('p');floorHint.className='dw2-lt-version-note';
 floorHint.textContent='关闭后停止自动楼层事件监听，不更改已隐藏的聊天记录。';
 floorBox.append(floorRow,floorHint);
 const actions=document.createElement('div');actions.className='dw2-lt-actions';
 const update=document.createElement('button');update.textContent='检查并更新';update.onclick=()=>void updateLittleThings(update);
 const refresh=document.createElement('button');refresh.textContent='刷新酒馆';
 refresh.onclick=()=>{if(window.confirm('重新加载 TT 酒馆？请先保存尚未保存的修改。'))window.location.reload()};
 actions.append(update,refresh);
 body.append(versionNote,floatBox,bgBox,floorBox,appearance.settingsBox(),atmosphere.settingsBox(),actions);
 header.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();const expanded=body.style.display==='none';body.style.display=expanded?'block':'none';header.setAttribute('aria-expanded',String(expanded));arrow.classList.toggle('down',!expanded)});
 section.append(header,body);host.append(section);sortSettings();
}
let uiSyncTimer=0;
function startFloat(){
 if(root)return;
 root=document.createElement('div');root.id=ID;root.dataset.ttMobileSurface='free-window';
 ball=document.createElement('button');ball.id='dw2-lt-btn';ball.textContent='little';
 ball.setAttribute('aria-label','悬浮收纳');
 tray=document.createElement('div');tray.id='dw2-lt-tray';tray.hidden=true;
 root.append(tray,ball);document.body.append(root);
 if(!state.side)state.side=state.x>innerWidth/2?'left':'right';
 position();
 let start=null,moved=false;
 ball.addEventListener('pointerdown',e=>{start={x:e.clientX,y:e.clientY,ry:state.y};moved=false;try{ball.setPointerCapture(e.pointerId)}catch{}});
 ball.addEventListener('pointermove',e=>{if(!start)return;const dx=e.clientX-start.x,dy=e.clientY-start.y;if(Math.hypot(dx,dy)>7)moved=true;if(moved){state.y=Math.max(12,Math.min(innerHeight-52,start.ry-dy));root.style.transform='translateX(0)';root.style.left=Math.max(0,Math.min(innerWidth-28,e.clientX-14))+'px';root.style.right='auto';root.dataset.dragging='true';root.style.bottom=state.y+'px'}});
 ball.addEventListener('pointerup',e=>{start=null;root.removeAttribute('data-dragging');if(moved)snap(e.clientX);else position()});
 ball.addEventListener('pointercancel',()=>{start=null;root.removeAttribute('data-dragging');position()});
 ball.onclick=()=>{if(moved){moved=false;return}open=!open;render()};
 floatResizeHandler=()=>position();
 window.addEventListener('resize',floatResizeHandler);
 document.addEventListener('pointerdown',globalDown,true);
 document.addEventListener('pointermove',globalMove,true);
 document.addEventListener('pointerup',globalUp,true);
 document.addEventListener('pointercancel',globalCancel,true);
 // Only the floating-collection module owns this broad observer.
 observer=new MutationObserver(()=>{
  clearTimeout(scanTimer);
  scanTimer=setTimeout(()=>{
   scanTimer=0;
   if(!state.floatEnabled||state.visible===false||!root)return;
   for(const i of state.items){const el=resolve(i);if(valid(el))hide(el)}
  },150);
 });
 observer.observe(document.body,{childList:true,subtree:true});
 sync();
}
let floatResizeHandler=null;
function stopFloat(){
 observer?.disconnect();observer=null;
 clearTimeout(scanTimer);scanTimer=0;
 if(floatResizeHandler)window.removeEventListener('resize',floatResizeHandler);
 floatResizeHandler=null;
 document.removeEventListener('pointerdown',globalDown,true);
 document.removeEventListener('pointermove',globalMove,true);
 document.removeEventListener('pointerup',globalUp,true);
 document.removeEventListener('pointercancel',globalCancel,true);
 restoreAll();
 root?.remove();root=null;ball=null;tray=null;
 drag=null;open=false;
}
function setFloatEnabled(yes){
 const enabled=!!yes;
 if(enabled===state.floatEnabled)return;
 state.floatEnabled=enabled;
 if(enabled){state.visible=true;state.minimized=false;startFloat();}
 else stopFloat();
 save();
 const checkbox=document.getElementById('dw2-lt-float-enabled');
 if(checkbox)checkbox.checked=enabled;
 mountMagicMenu();
}
function setFloorEnabled(yes){
 const enabled=!!yes;
 if(enabled===state.floorEnabled)return;
 state.floorEnabled=enabled;save();
 if(enabled)bindAutoFloorEvents();
 else{unbindAutoFloorEvents();closeFloorPanel();}
 const checkbox=document.getElementById('dw2-lt-floor-enabled');
 if(checkbox)checkbox.checked=enabled;
 mountMagicMenu();
}
function mount(){
 mountSettings();mountMagicMenu();
 background.init();appearance.init();atmosphere.init();journalHeader.init();studio.init();londonHome.init();
 if(state.floorEnabled)bindAutoFloorEvents();
 if(state.floatEnabled)startFloat();
 // Small menu/settings check: unlike the floating collector it does not scan chat DOM.
 if(!uiSyncTimer)uiSyncTimer=setInterval(()=>{mountSettings();mountMagicMenu();studio.tick();appearance.tick();journalHeader.tick();londonHome.tick()},3000);
}
function unmount(){
 if(uiSyncTimer)clearInterval(uiSyncTimer);uiSyncTimer=0;
 stopFloat();unbindAutoFloorEvents();closeFloorPanel();background.stop();appearance.stop();appearance.close();atmosphere.stop();journalHeader.stop();studio.stop();londonHome.stop();
 document.getElementById('dw2-lt-atmos-magic-entry')?.remove();
 document.getElementById('dw2-lt-theme-magic-entry')?.remove();
 document.getElementById('dw2-lt-magic-entry')?.remove();
 document.getElementById('dw2-lt-bg-magic-entry')?.remove();
 document.getElementById('dw2-lt-floor-magic-entry')?.remove();
 document.getElementById('dw2-lt-settings')?.remove();
}
window.DW2LittleThings={
 enable:mount,disable:unmount,
 detect:()=>candidates().map(el=>({selector:selector(el),rect:rect(el).toJSON?.()})),
 restore:()=>{state.items=[];restoreAll();save();render()},
 setFloatingEnabled:setFloatEnabled,
 setFloorEnabled:setFloorEnabled,
 setThemeEnabled:appearance.setEnabled,
 setAtmosphereEnabled:atmosphere.setEnabled
};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});else mount();
})();