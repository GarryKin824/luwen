// This runs as soon as the first form arrives. Keep drafts in the control,
// including on a stalled transfer. The retry link never carries user text.
(()=>{
 'use strict';
 const field=document.getElementById('opening-question'),form=field.closest('.app-boot');
 const info=form.querySelector('[role=status]'),button=form.querySelector('button'),retry=form.querySelector('a');
 const course=location.hash==='#course'||(document.querySelector('meta[name=course-preview]')&&(!location.hash||location.hash==='#installed'));
 if(self!==top)document.documentElement.classList.add('embedded');
 if(course){
  form.classList.add('opening-course');
  form.querySelector('h1').textContent='这次要完成什么？';
  field.maxLength=30000;
  field.setAttribute('aria-label','作业要求或项目任务书');
  field.placeholder='粘贴作业要求、项目任务书或比赛题目，也可以直接说说你的想法…';
  button.textContent='制定方案';
 }
 const fallback=(stalled=false)=>{
  if(!form.isConnected||continueOpening)return;
  clearTimeout(slow);
  info.textContent=stalled?'仍在加载。重试前请先复制文字。':'加载中断。请先复制输入的文字。';
  button.hidden=true;
  const url=new URL(location.href);
  url.search='';url.hash=course?'#course':'#ask';
  retry.href=url.href;
  retry.hidden=false;
 };
 const slow=setTimeout(()=>fallback(true),20000);
 document.addEventListener('DOMContentLoaded',()=>fallback(),{once:true});
 // An IME may still have pending characters when the rest of the page arrives.
 // Let the browser commit the choice before installing the Enter shortcut.
 let composing=false,continueOpening;
 const begin=()=>{composing=true};
 const finish=()=>{
  composing=false;
  if(continueOpening){
   const show=continueOpening;
   continueOpening=null;
   requestAnimationFrame(show);
  }
 };
 field.addEventListener('compositionstart',begin);
 field.addEventListener('compositionend',finish);
 field.addEventListener('blur',finish);
 field.waitForInput=show=>{
  clearTimeout(slow);
  if(!composing)return false;
  retry.hidden=true;
  info.textContent='确认输入法选字后即可继续';
  continueOpening=show;
  return true;
 };
 // Reuse the actual textarea. Recreating it from HTML drops the initial
 // newline and disrupts mobile keyboards, undo, and selection direction.
 field.mountOpening=html=>{
  field.removeEventListener('compositionstart',begin);
  field.removeEventListener('compositionend',finish);
  field.removeEventListener('blur',finish);
  delete field.waitForInput;
  delete field.mountOpening;
  form.parentNode.insertAdjacentHTML('beforeend',html);
  const target=document.getElementById('q')||document.getElementById('c-brief');
  const focused=document.activeElement===field;
  const {selectionStart,selectionEnd,selectionDirection}=field;
  if(target.parentNode.moveBefore)target.parentNode.moveBefore(field,target);
  else target.before(field);
  field.id=target.id;
  field.placeholder=target.placeholder;
  field.setAttribute('aria-label',target.getAttribute('aria-label'));
  field.maxLength=target.maxLength;
  target.remove();
  form.remove();
  if(focused&&document.activeElement!==field){
   field.focus({preventScroll:true});
   field.setSelectionRange(selectionStart,selectionEnd,selectionDirection);
  }
  // Native fragment navigation to form#ask can blur its focused child
  // between DOMContentLoaded and load. Never take focus from another control.
  if(focused&&location.hash==='#ask'&&document.readyState!=='complete'){
   window.addEventListener('load',()=>{
    if(field.isConnected&&document.activeElement===document.body)field.focus({preventScroll:true});
   },{once:true});
  }
 };
 form.hidden=false;
})();
