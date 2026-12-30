(function(){
"use strict";
const DB="dynamo-training-photos-v1", STORE="photos";
let database, audioContext, source, sequence=0;
const buffers=new Map(), blobUrls=new Set();
function notify(message){if(typeof window.toast==="function")window.toast(message);else alert(message);}
function openDB(){
 if(!database)database=new Promise((resolve,reject)=>{const r=indexedDB.open(DB,1);r.onupgradeneeded=()=>r.result.createObjectStore(STORE,{keyPath:"id"});r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
 return database;
}
async function tx(mode, operation){const db=await openDB();return new Promise((resolve,reject)=>{const t=db.transaction(STORE,mode);const request=operation(t.objectStore(STORE));let result;request.onsuccess=()=>result=request.result;t.oncomplete=()=>resolve(result);t.onerror=()=>reject(t.error);t.onabort=()=>reject(t.error);});}
function unlock(){try{audioContext=audioContext||new(window.AudioContext||window.webkitAudioContext)();if(audioContext.state==="suspended")audioContext.resume().catch(()=>{});}catch(e){}}
window.addEventListener("pointerdown",unlock,{passive:true});window.addEventListener("touchend",unlock,{passive:true});
function stopClip(){sequence++;if(source){try{source.stop();}catch(e){}source=null;}}
async function playClip(id){
 if(!/^[a-z0-9_]{1,40}$/i.test(id))return;
 stopClip();const ticket=sequence;
 try{if(!audioContext)return; if(!buffers.has(id)){const response=await fetch("./voice_"+id+".wav");if(!response.ok)throw Error("audio");buffers.set(id,await audioContext.decodeAudioData(await response.arrayBuffer()));}
 if(ticket!==sequence||document.hidden)return;
 const s=audioContext.createBufferSource();s.buffer=buffers.get(id);s.connect(audioContext.destination);source=s;s.start();
 }catch(e){console.warn("Audio unavailable",id);}
}
function dateLabel(key){return key==="d2Circuit"||key==="d2"?"2 января":key==="d3"?"3 января":key.replace("daily:","");}
function btn(text,style,fn){const b=document.createElement("button");b.className=style;b.textContent=text;b.onclick=fn;return b;}
function closeGallery(){document.querySelector(".photoOverlay")?.remove();for(const u of blobUrls)URL.revokeObjectURL(u);blobUrls.clear();}
function overlay(title){
 closeGallery();const layer=document.createElement("div");layer.className="photoOverlay";const panel=document.createElement("section");panel.className="photoPanel";panel.setAttribute("role","dialog");panel.setAttribute("aria-label",title);panel.setAttribute("aria-modal","true");const row=document.createElement("div");row.className="row";const h=document.createElement("h3");h.textContent=title;row.append(h,btn("Закрыть","secondary",closeGallery));panel.append(row);layer.append(panel);document.body.append(layer);return panel;
}
function safeURL(blob){const u=URL.createObjectURL(blob);blobUrls.add(u);return u;}
function reportFile(record){
 const type=record.blob.type||"image/jpeg";
 const ext=type==="image/heic"?".heic":type==="image/heif"?".heif":type==="image/png"?".png":type==="image/webp"?".webp":".jpg";
 return new File([record.blob],"Dinamo-"+record.day.replace(":","-")+"-"+record.at.replace(/[:.]/g,"-")+ext,{type});
}
function crc32(bytes){let c=0xffffffff;for(const b of bytes){c^=b;for(let k=0;k<8;k++)c=(c>>>1)^((c&1)?0xedb88320:0);}return(c^0xffffffff)>>>0;}
async function zipFiles(files){
 const local=[],central=[];let offset=0,directorySize=0;const enc=new TextEncoder();
 for(const file of files){
  const bytes=new Uint8Array(await file.arrayBuffer()),name=enc.encode(file.name),crc=crc32(bytes);
  const h=new Uint8Array(30+name.length),v=new DataView(h.buffer);v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint16(6,0x800,true);v.setUint32(14,crc,true);v.setUint32(18,bytes.length,true);v.setUint32(22,bytes.length,true);v.setUint16(26,name.length,true);h.set(name,30);
  const cd=new Uint8Array(46+name.length),d=new DataView(cd.buffer);d.setUint32(0,0x02014b50,true);d.setUint16(4,20,true);d.setUint16(6,20,true);d.setUint16(8,0x800,true);d.setUint32(16,crc,true);d.setUint32(20,bytes.length,true);d.setUint32(24,bytes.length,true);d.setUint16(28,name.length,true);d.setUint32(42,offset,true);cd.set(name,46);
  local.push(h,bytes);central.push(cd);offset+=h.length+bytes.length;directorySize+=cd.length;
 }
 const end=new Uint8Array(22),e=new DataView(end.buffer);e.setUint32(0,0x06054b50,true);e.setUint16(8,files.length,true);e.setUint16(10,files.length,true);e.setUint32(12,directorySize,true);e.setUint32(16,offset,true);
 return new Blob([...local,...central,end],{type:"application/zip"});
}
async function shareDay(records,day){
 if(!records.length)return;
 const files=records.map(reportFile);
 try{if(navigator.canShare&&navigator.canShare({files})){await navigator.share({files,title:"Фотоотчёт Динамо · "+dateLabel(day)});return;}}catch(e){if(e.name==="AbortError")return;}
 const panel=overlay("Фотоотчёт · "+dateLabel(day));const p=document.createElement("p");p.textContent="Готовлю архив из "+files.length+" фото…";panel.append(p);
 try{const zip=await zipFiles(files);p.textContent="Архив готов. Сохраните его или отправьте из приложения «Файлы» в WhatsApp.";const a=document.createElement("a");a.href=safeURL(zip);a.download="Dinamo-report-"+day.replace(":","-")+".zip";a.className="primary";a.textContent="Скачать архив ("+files.length+" фото)";a.style.cssText="display:block;text-align:center;padding:12px;border-radius:12px";panel.append(a,btn("Назад","secondary full",()=>gallery(day)));}
 catch(e){p.textContent="Архив не удалось подготовить. Можно отправить снимки по одному.";}
}
async function shareFile(record){
 const name="Dinamo-"+record.day.replace(":","-")+"-"+record.at.replace(/[:.]/g,"-")+(record.blob.type==="image/heic"?".heic":record.blob.type==="image/png"?".png":".jpg");
 const file=new File([record.blob],name,{type:record.blob.type||"image/jpeg"});
 try{if(navigator.canShare&&navigator.canShare({files:[file]})){await navigator.share({files:[file],title:"Фотоотчёт Динамо"});return;}}catch(e){if(e.name==="AbortError")return;}
 const url=URL.createObjectURL(file);const a=document.createElement("a");a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);
}
function preview(record,day){
 const panel=overlay(dateLabel(record.day)+" · "+new Date(record.at).toLocaleString("ru-RU"));
 const img=document.createElement("img");img.src=safeURL(record.blob);img.alt="Фото тренировки";panel.append(img);
 const p=document.createElement("p");p.className="muted";p.textContent="Фото только на этом устройстве. Для сохранения или отправки воспользуйтесь кнопкой.";panel.append(p);
 const controls=document.createElement("div");controls.className="actions";controls.append(btn("Поделиться / сохранить","primary",()=>shareFile(record)),btn("Назад","secondary",()=>gallery(day)),btn("Удалить","danger",async()=>{if(!confirm("Удалить этот снимок из журнала?"))return;try{await tx("readwrite",s=>s.delete(record.id));await gallery(day);}catch(e){notify("Удаление не удалось.");}}));panel.append(controls);
}
async function gallery(day){
 const panel=overlay("Фотоотчёты");
 try{const records=(await tx("readonly",s=>s.getAll())).filter(x=>day==="all"||x.day===day).sort((a,b)=>b.at.localeCompare(a.at));
 if(!records.length){const p=document.createElement("p");p.textContent="Снимков пока нет. Сделайте фото на экране тренировки.";panel.append(p);return;}
 const groups=new Map();for(const r of records){if(!groups.has(r.day))groups.set(r.day,[]);groups.get(r.day).push(r);}
 for(const [k,photos] of groups){const heading=document.createElement("h3");heading.textContent=dateLabel(k)+" · "+photos.length+" фото";panel.append(heading,btn("Отправить все фото за день","primary full",()=>shareDay(photos,k)));
 for(const record of photos){const row=document.createElement("div");row.className="row";const img=document.createElement("img");img.src=safeURL(record.blob);img.className="photoThumb";img.alt="Фото";const b=btn(new Date(record.at).toLocaleString("ru-RU"),"secondary",()=>preview(record,day));row.append(img,b);panel.append(row);}}
 }catch(e){notify("Хранилище фото недоступно.");}
}
function camera(day,active){
 if(!/^(d2Circuit|d2|d3|daily:[0-9]{4}-[0-9]{2}-[0-9]{2})$/.test(day))return;
 try{localStorage.setItem("dynamo-pending-photo",JSON.stringify({day,active}));}catch(e){}
 const input=document.createElement("input");input.type="file";input.accept="image/*";input.setAttribute("capture","environment");input.style.display="none";document.body.append(input);
 const cleanup=()=>{input.remove();try{localStorage.removeItem("dynamo-pending-photo");}catch(e){}};
 input.addEventListener("cancel",cleanup,{once:true});
 input.addEventListener("change",async()=>{try{const file=input.files?.[0];if(!file)return;if(!file.type.startsWith("image/")&& !/\.(jpe?g|png|heic|heif|webp)$/i.test(file.name)){notify("Выберите снимок.");return;}if(file.size>30*1024*1024){notify("Снимок слишком большой (максимум 30 МБ).");return;}await tx("readwrite",s=>s.put({id:Date.now()+"-"+Math.random().toString(36).slice(2),day,at:new Date().toISOString(),blob:file}));notify("Фото сохранено в журнале.");}catch(e){notify("Не удалось сохранить фото. Проверьте свободное место.");}finally{cleanup();}},{once:true});
 try{input.click();}catch(e){cleanup();notify("Камера недоступна.");}
}
function calendar(days,hour,minute){
 if(![7,14,30].includes(days)||hour<0||hour>23||minute<0||minute>59)return;
 const start=new Date();start.setHours(hour,minute,0,0);if(start<=new Date())start.setDate(start.getDate()+1);
 const end=new Date(start.getTime()+30*60000), stamp=d=>d.toISOString().replace(/[-:]/g,"").replace(/\.\d{3}Z/,"Z");
 const ics=["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//Dynamo Dry Training//RU","BEGIN:VEVENT","UID:"+Date.now()+"@dynamo-training","DTSTAMP:"+stamp(new Date()),"DTSTART:"+stamp(start),"DTEND:"+stamp(end),"RRULE:FREQ=DAILY;COUNT="+days,"SUMMARY:Сухие тренировки Динамо","END:VEVENT","END:VCALENDAR",""].join("\r\n");
 const blob=new Blob([ics],{type:"text/calendar;charset=utf-8"});const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download="dynamo-training.ics";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000);notify("Откройте файл календаря, чтобы добавить события.");
}
window.Dynamo={playClip,stopClip,camera,gallery,calendar};
window.addEventListener("DOMContentLoaded",()=>{
 try{const pending=JSON.parse(localStorage.getItem("dynamo-pending-photo")||"null");if(pending){localStorage.removeItem("dynamo-pending-photo");window.restoreAfterCamera?.(pending.day,pending.active);}}
 catch(e){}
 const install=document.getElementById("webInstall");if(window.matchMedia("(display-mode: standalone)").matches||navigator.standalone)install.textContent="Динамо • тренировки на телефоне";
 if("serviceWorker" in navigator)navigator.serviceWorker.register("./sw.js").then(()=>navigator.serviceWorker.ready).then(()=>{if(install)install.textContent=(window.matchMedia("(display-mode: standalone)").matches||navigator.standalone)?"✓ Ресурсы загружены на телефон":"✓ Ресурсы загружены. iPhone: Safari → Поделиться → На экран «Домой».";}).catch(()=>{if(install)install.textContent="Для первого запуска и загрузки ресурсов нужен интернет.";});
});
})();