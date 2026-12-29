/* An optional same-origin pack contains Tesseract.js-core, chi_sim and licenses.
   Only the reviewed text is intended for the brief. Never send image data. */
const courseImage=(()=>{
 const accept='image/png,image/jpeg,image/webp';
 const isImage=f=>/^image\//i.test(f?.type)||/\.(?:png|jpe?g|webp|heic|heif|gif|bmp|avif|tiff?|svg)$/i.test(f?.name);
 const digest='72fa3f7f41baa8df24514e79d56c46c7fa47287bfa55ac3e3922fbb233f31e7b';
 const manual='也可以在相册或聊天窗口提取文字，粘贴到题目框。';
 const unsupported='请用新版浏览器打开在线版识别截图。'+manual;
 const invalid='请选一张清晰的 PNG、JPG 或 WebP 截图。'+manual;
 const empty='没能读到清晰的文字，请裁出题目部分再试。'+manual;
 const failure='本机识别失败，请裁出题目部分再试。'+manual;
 const large='图片过大，请裁出题目部分，或另存为 12 MB 以内的截图。';
 const asset=name=>new URL((document.querySelector('meta[name="course-preview"]')?'../':'')+name,location.href);
 const abortError=()=>new DOMException('已取消图片识别。','AbortError');
 const guard=signal=>{if(signal.aborted)throw abortError()};
 // Read bounds before decoding. The filename and the clipboard MIME type alone are insufficient.
 function bounds(bytes){
   const view=new DataView(bytes.buffer),u16=i=>view.getUint16(i),u32=i=>view.getUint32(i);
   const bad=()=>{throw Error(invalid)};
   const n=bytes.length;if(n<30)return bad();
   if(u32(0)===0x89504e47&&u32(4)===0x0d0a1a0a&&u32(12)===0x49484452)return [u32(16),u32(20)];
   if(u32(0)===0x52494646&&u32(8)===0x57454250){
     const tag=u32(12);
     if(tag===0x56503858)return [1+(view.getUint32(24,true)&0xffffff),1+(view.getUint32(26,true)>>>8)];
     if(tag===0x5650384c&&bytes[20]===47){
       const size=view.getUint32(21,true);return [1+(size&16383),1+((size>>>14)&16383)];
     }
     if(tag===0x56503820)return [view.getUint16(26,true)&16383,view.getUint16(28,true)&16383];
   }
   if(u16(0)===0xffd8){
     for(let i=2;i+9<n&&bytes[i]===255;){
       while(i<n&&bytes[i]===255)i++;
       if(i+8>n)break;
       const tag=bytes[i++],length=u16(i);
       if(length<2||tag===0xda||tag===0xd9)break;
       if(tag>=0xc0&&tag<=0xcf&&![0xc4,0xc8,0xcc].includes(tag))return [u16(i+5),u16(i+3)];
       i+=length;
     }
   }
   return bad();
 }
 // The type size in two equally wide crops can differ significantly.
 // Estimate line height from a cheap projection before scaling the original.
 function magnification(bitmap,canvas){
   const ratio=Math.min(1,1800/bitmap.height);
   const w=canvas.width=Math.min(540,bitmap.width),h=canvas.height=Math.round(bitmap.height*ratio);
   const ctx=canvas.getContext('2d',{alpha:false,willReadFrequently:true});
   ctx.fillStyle='#fff';ctx.fillRect(0,0,w,h);ctx.drawImage(bitmap,0,0,w,h);
   const rgba=ctx.getImageData(0,0,w,h).data,ink=new Uint16Array(h),lines=[];
   let total=0,run=0;
   for(let row=0,i=1;row<h;row++){
     for(let col=0;col<w;col++,i+=4)if(rgba[i]<145)ink[row]++;
     total+=ink[row];
   }
   const dark=total>w*h/2;
   for(let row=0;row<=h;row++){
     const hits=dark?w-ink[row]:ink[row];
     if(hits>Math.max(1,w*.006)&&hits<w*.7){run++;continue}
     if(run/ratio>=7&&run/ratio<=80)lines.push(run/ratio);
     run=0;
   }
   if(!lines.length)return bitmap.width<640?2:1;
   const height=lines.sort((a,b)=>a-b)[Math.floor(lines.length/2)];
   return Math.min(3,Math.max(1,32/(height+1)));
 }
 async function pixels(file,signal){
   if(!file?.size)throw Error(invalid);
   if(file.size>12*1024**2)throw Error(large);
   const [w,h]=bounds(new Uint8Array(await file.slice(0,1024**2).arrayBuffer()));
   if(Math.max(w,h)>16384||w*h>16000000)throw Error(large);
   if(Math.min(w,h)<12)throw Error(empty);
   guard(signal);
   let bitmap;
   const canvas=document.createElement('canvas');
   try{
     bitmap=await createImageBitmap(file).catch(()=>{throw Error(invalid)});
     guard(signal);
     const {width,height}=bitmap;
     if(width*height!==w*h)throw Error(invalid);
     // Upsample small text while limiting working memory on mobile.
     const scale=Math.min(magnification(bitmap,canvas),3500/Math.max(width,height),Math.sqrt(4200000/(w*h)));
     const cols=canvas.width=Math.round(width*scale),rows=canvas.height=Math.round(height*scale);
     const ctx=canvas.getContext('2d',{alpha:false,willReadFrequently:true});
     ctx.fillStyle='#fff';ctx.fillRect(0,0,cols,rows);ctx.imageSmoothingQuality='high';
     ctx.drawImage(bitmap,0,0,cols,rows);
     const data=ctx.getImageData(0,0,cols,rows).data,gray=new Uint8Array(cols*rows);
     let dark=0,min=255,max=0;
     for(let i=0,j=0;i<gray.length;i++,j+=4){
       const v=gray[i]=(77*data[j]+150*data[j+1]+29*data[j+2])>>8;
       if(v<128)dark++;min=Math.min(min,v);max=Math.max(max,v);
     }
     if(max-min<24)throw Error(empty);
     if(dark>gray.length/2)for(let i=0;i<gray.length;i++)gray[i]=255-gray[i];
     return {gray,cols,rows};
   }finally{bitmap?.close();canvas.width=canvas.height=0}
 }
 async function load(signal){
   const name='course-ocr-'+digest.slice(0,8)+'.bin';
   const error=()=>Error('本机识别资源不可用，请检查网络后重试。'+manual);
   try{
     const response=await fetch(asset(name),{mode:'same-origin',credentials:'omit',redirect:'error',
       referrerPolicy:'no-referrer',cache:'force-cache',signal});
     if(!response.ok||!response.body||Number(response.headers.get('Content-Length'))>3400000)throw error();
     // Bound both input and decompressed sizes before creating a worker.
     let bytes=0,at=0;
     const input=response.body.pipeThrough(new TransformStream({transform(chunk,out){
       bytes+=chunk.length;if(bytes>3400000)throw error();out.enqueue(chunk);
     }}));
     const out=new Uint8Array(5562323),reader=input.pipeThrough(new DecompressionStream('gzip')).getReader();
     for(;;){
       const {value,done}=await reader.read();if(done)break;
       if(at+value.length>out.length){await reader.cancel();throw error()}
       out.set(value,at);at+=value.length;
     }
     if(at!==out.length)throw error();
     const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',out));
     if(Array.from(hash,n=>n.toString(16).padStart(2,'0')).join('')!==digest)throw error();
     return out;
   }catch{guard(signal);throw error()}
 }
 // The only input to the worker is an authenticated runtime, pixels and dimensions.
 // Tesseract receives an in-memory grayscale raster, never a filename or encoded image.
 function recognizeWorker(){
   const blocked=()=>{throw Error('Network disabled')};
   self.fetch=self.importScripts=self.XMLHttpRequest=self.WebSocket=self.EventSource=blocked;
   self.onmessage=async({data:{pack,gray,cols,rows}})=>{
     try{
       const wasm=pack.subarray(124752,2996129),lang=pack.subarray(2996129,5465285);
       const core=await TesseractCore({wasmBinary:wasm,printErr:()=>{},
         TesseractProgress:p=>self.postMessage({percent:Math.max(0,Math.min(99,Math.floor((p-30)*100/70)))})});
       core.FS.writeFile('chi_sim.traineddata',lang);
       const api=new core.TessBaseAPI();
       if(api.Init(null,'chi_sim',1))throw Error();
       api.SetVariable('tessedit_pageseg_mode','6');
       api.SetVariable('user_defined_dpi','250');
       const ptr=core._malloc(gray.length);
       core.HEAPU8.set(gray,ptr);api.SetImage(ptr,cols,rows,1,cols);
       if(api.Recognize(null)!==0)throw Error();
       const text=api.GetUTF8Text(),confidence=api.MeanTextConf();
       api.End();core._free(ptr);self.postMessage({text,confidence});
     }catch{self.postMessage({error:true})}
   };
 }
 function run(pack,img,signal,progress){
   return new Promise((resolve,reject)=>{
     guard(signal);
     const code=new Blob([pack.subarray(0,124752),'\n;(',recognizeWorker.toString(),')();'],{type:'text/javascript'});
     const url=URL.createObjectURL(code);let worker,last=0;
     const close=()=>{
       worker?.terminate();URL.revokeObjectURL(url);signal.removeEventListener('abort',cancel);
     };
     const cancel=()=>{close();reject(abortError())};
     const failed=()=>{close();reject(Error(failure))};
     try{
       worker=new Worker(url);signal.addEventListener('abort',cancel,{once:true});
       worker.onerror=worker.onmessageerror=failed;
       worker.onmessage=({data})=>{
         if(data.error)return failed();
         if(typeof data.percent==='number'){
           if(data.percent>last){last=data.percent;progress('正在本机识别文字… '+last+'%')}
           return;
         }
         close();resolve(data);
       };
       worker.postMessage({pack,...img},[pack.buffer,img.gray.buffer]);
     }catch{failed()}
   });
 }
 async function recognize(file,{signal,progress=()=>{}}={}){
   if(signal?.aborted)throw abortError();
   if(!/^https?:$/.test(location.protocol)||!globalThis.isSecureContext||!globalThis.crypto?.subtle||
     !globalThis.createImageBitmap||!globalThis.DecompressionStream||!globalThis.TransformStream||
     !globalThis.WebAssembly||!globalThis.Worker)throw Error(unsupported);
   const controller=new AbortController(),cancel=()=>controller.abort();
   signal?.addEventListener('abort',cancel,{once:true});
   const timer=setTimeout(cancel,60000);
   try{
     progress('正在本机读取截图…');
     const img=await pixels(file,controller.signal);
     guard(controller.signal);progress('正在加载本机识别资源（首次约 2.8 MB）…');
     const pack=await load(controller.signal);
     guard(controller.signal);progress('正在本机识别文字…');
     const result=await run(pack,img,controller.signal,progress);
     guard(controller.signal);
     const text=result.text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,'')
        .replace(/\r\n?/g,'\n').replace(/\n{3,}/g,'\n\n').trim();
     if(!/[\p{L}\p{N}]/u.test(text))throw Error(empty);
     if(text.length>30000)throw Error('识别结果过长，请只截取作业要求。');
     const note=(result.confidence<70?'部分文字不清晰。':'')+'请对照截图修改文字，尤其是人数、日期、时长和评分要求。';
     return {text,confidence:result.confidence,note,review:true,skip:0,total:1};
   }catch(err){
     if(signal?.aborted)throw abortError();
     if(controller.signal.aborted)throw Error('本机识别超时，请裁出题目部分再试。'+manual);
     throw err;
   }finally{
     clearTimeout(timer);signal?.removeEventListener('abort',cancel);
   }
 }
 return {recognize,isImage,accept};
})();
