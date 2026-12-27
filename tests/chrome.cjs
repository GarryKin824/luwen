const {chromium}=require('playwright-core'),{pathToFileURL}=require('node:url'),path=require('node:path'),fs=require('node:fs');
const executablePath=process.env.SHEET_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe';
async function open(width=1280,height=840,file='dist/course/index.html',offline=true){
 const browser=await chromium.launch({executablePath,headless:true,args:['--no-first-run','--disable-background-networking']});
 const context=await browser.newContext({viewport:{width,height},acceptDownloads:true,offline,locale:'zh-CN'});
 const page=await context.newPage();const logs=[],http=[];
 page.setDefaultTimeout(7000);
 page.on('pageerror',e=>logs.push('ERR '+e.message));
 page.on('console',s=>{if(['error','warning'].includes(s.type()))logs.push(s.text().slice(0,140))});
 page.on('request',r=>{if(/^https?:/.test(r.url()))http.push(new URL(r.url()).hostname)});
 await page.goto(file.includes('://')?file:pathToFileURL(path.resolve(file)).href,{waitUntil:'load'});
 return {browser,page,context,logs,http};
}
module.exports={open};
