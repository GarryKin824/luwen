/* Concatenated with the same modules as the web app during packaging.
   No shell, user-selected executables, model credentials, file paths or outbound headers. */
const terminalProof=(()=>{
  const {spawn}=require('node:child_process'),path=require('node:path');
  const spec=require('../assets/course_proof.json');
  const tool=path.join(__dirname,'public_packet.py');
  function launch(op,payload,cap,timeout=23000){
    return new Promise((ok,bad)=>{
      const child=spawn(process.argv[2],['-I','-B','-X','utf8',tool,op],{windowsHide:true,shell:false,cwd:__dirname,stdio:['pipe','pipe','ignore']});
      const chunks=[];let n=0,ended=false;
      const finish=message=>{
        if(ended)return;
        ended=true;
        clearTimeout(timer);
        if(message){child.kill();bad(Error(message))}else ok(Buffer.concat(chunks));
      };
      const timer=setTimeout(()=>finish('公开读取超时。'),timeout);
      child.once('error',()=>finish('读取器未启动。'));
      child.stdin.on('error',()=>finish('读取器输入失败。'));
      child.stdout.on('data',buf=>{n+=buf.length;if(n>cap)finish('解析结果较大，请缩小范围。');else chunks.push(buf)});
      child.on('close',code=>finish(code===0?'':'未能核对本次内容，请检查来源或选择较小的样本。'));
      child.stdin.end(payload);
    });
  }
  async function packet(url){
    if(proofRun.exactAddress(url,spec)!==url)throw Error('不在公开读取范围。');
    const cap=proofFiles.cap(url);
    const raw=await launch('public',url,cap+4096,cap>proofFiles.limit?56000:23000),i=raw.indexOf(10);
    if(i<1||i>4096)throw Error('响应格式有误。');
    const header=JSON.parse(raw.toString('utf8',0,i));
    return {...header,bytes:raw.subarray(i+1)};
  }
  const extra={xlsxGrid:async (bytes,sheet='')=>{
    const data=Buffer.concat([Buffer.from(JSON.stringify(sheet)+'\n','utf8'),bytes]);
    return JSON.parse((await launch('xlsx-sheet',data,28*1048576)).toString('utf8'));
  }};
  async function act(input){
    if(process.argv[3]==='--local-file'){
      if(input.mode!=='local-file'||typeof input.content!=='string'||input.content.length>32*1048576)
        throw Error('请核对本机文件。');
      const bytes=Buffer.from(input.content,'base64');
      const file=await proofRun.openLocal(bytes,spec,input.sheet,extra);
      return proofRun.localSummary(file,input.choice,spec);
    }
    if(input.mode==='conditions'){
      const hints=courseIntake.analyze(input.brief);
      return {members:hints.members,minutes:hints.minutes,days:hints.days};
    }
    const {scope='project'}=input;
    if(input.mode==='check'&&scope==='project')
      return input.edits?proofCheck.apply(input.answer,input.edits,spec):proofCheck.request(input.original,input.answer,spec);
    function withEvidence(message){
      const payload=JSON.parse(message.input),rows=materialIndex.facts(payload.task);
      if(rows.length||input.catalogFields?.length){
        payload.reference_tables=rows;
        payload.catalog_fields=input.catalogFields||[];
        payload.reference_rule='原表和目录分开。以取得的原始记录核对时间、地区、对象和字段。不可把粗粒度合计还原为更细观测。';
        message.input=JSON.stringify(payload);
      }
      return message;
    }
    if(input.mode==='plan')return withEvidence(proofDialogue.message('plan',input.brief,input.draft,spec,null,input.feedback,scope));
    const work=proofRun.preview(input.proposal,spec,input.catalog||[]);
    if(input.mode==='preview')return work;
    if(input.mode!=='read')throw Error('请明确选择预览或核对。');
    const state=await proofRun.run(work,input.confirmed,spec,{read:packet,extra});
    const report=state.report;
    if(!input.next||input.next==='none')return {report};
    const prior_json=input.next==='repair'&&scope==='project'?proofDialogue.trail(report,spec):'';
    return {report,...(prior_json?{prior_json}:{}),message:withEvidence(proofDialogue.message(input.next,input.brief,input.draft,spec,report,input.feedback,scope,input.prior))};
  }
  return {act,packet,extra,spec};
})();
if(require.main===module){
  process.stdin.setEncoding('utf8');
  let json='';
  process.stdin.on('data',s=>{if(json.length+s.length>(process.argv[3]==='--local-file'?34*1048576:8000000))process.exit(2);json+=s});
  process.stdin.on('end',async()=>{
    try{process.stdout.write(JSON.stringify(await terminalProof.act(JSON.parse(json))))}
    catch(e){process.stdout.write(JSON.stringify({error:proofPlan.label(e.message,180)||'请重新核对输入。'}))}
  });
}
