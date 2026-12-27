// A desktop host may put the app in a 1280 px iframe even in a small
// split-screen window. Measure only this document's visible intersection.
(()=>{
 if(self===top||typeof IntersectionObserver!=='function')return;
 const doc=document.documentElement,probe=document.createElement('div');
 probe.setAttribute('aria-hidden','true');
 probe.style.cssText='position:fixed;top:0;left:0;width:100%;height:100%;pointer-events:none;visibility:hidden';
 document.body.append(probe);
 const observer=new IntersectionObserver(entries=>{
  const r=entries.at(-1).intersectionRect;
  const width=Math.floor(r.width),left=Math.max(0,Math.floor(r.left));
  if(width<260||r.height<90)return;
  const narrow=width<doc.clientWidth-12;
  doc.classList.toggle('fit-frame',narrow);
  if(narrow){
    doc.style.setProperty('--frame-w',width+'px');
    doc.style.setProperty('--frame-x',left+'px');
  }else{
    doc.style.removeProperty('--frame-w');doc.style.removeProperty('--frame-x');
  }
 },{threshold:Array.from({length:201},(_,i)=>i/200)});
 observer.observe(probe);
})();
