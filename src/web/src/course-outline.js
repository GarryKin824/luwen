/* Present a student's brief and an untrusted Markdown draft without changing
   either. Links, line numbers and actions are created by the UI only. */
const courseOutline=(()=>{
 const normalize=t=>String(t||'').replace(/!\[([^\]]*)\]\([^)]*\)/g,'$1')
   .replace(/\[([^\]]+)\]\([^)]*\)/g,'$1').replace(/https?:\/\/\S+/gi,'')
   .replace(/[*#\x60]/g,'').replace(/\s+/g,' ').trim().replace(/^[-+•>]\s*/,'');
 const sequence=/^(?:[（(]?[一二三四五六七八九十\d]{1,3}[)）、.:：]\s*|第[一二三四五六七八九十\d]+[步段节][　:：、.，\s]*)/;
 const strip=x=>normalize(x).replace(sequence,'').trim();
 function excerpt(value,max=64){
   const text=String(value||'').trim();
   if(text.length<=max)return text;
   const piece=text.slice(0,max).replace(/[，、；。：,. ;!?]+$/,'');
   const point=Math.max(...['。','；','！','？'].map(v=>piece.lastIndexOf(v)));
   if(point>max*.38)return piece.slice(0,point+1);
   const comma=Math.max(piece.lastIndexOf('，'),piece.lastIndexOf('、'));
   return comma>=max*.65?piece.slice(0,comma)+'…':piece+'…';
 }
 const cells=s=>s.trim().replace(/^\||\|$/g,'').split(/(?<!\\)\|/).map(x=>x.trim().replace(/\\\|/g,'|'));
 function table(lines,index){
   if(!lines[index]?.includes('|')||!lines[index+1]?.includes('|'))return;
   const dividers=cells(lines[index+1]);
   if(dividers.length<2||dividers.length>100||dividers.some(t=>!/^:?-{2,}:?$/.test(t)))return;
   const heads=cells(lines[index]);
   if(heads.length!==dividers.length)return;
   let end=index+1;
   const rows=[];
   while(end+1<lines.length&&lines[end+1].includes('|')){
     const row=cells(lines[end+1]);
     if(row.length!==heads.length&&!/^\s*\|/.test(lines[end+1]))break;
     end++;rows.push(row);
   }
   const prior=lines.slice(Math.max(0,index-3),index).reverse().find(t=>t.trim())||'';
   const title=strip(prior).replace(/[（(](?:每|按|用|可|一|仅|填|适合|建议)[^）)]{0,36}[)）]\s*$/,'')
     .replace(/^(?:表格?|表单|模板|记录表|Table)\s*[\d一二三四五六七八九十A-Z]+[.、:：\s-]*/i,'').replace(/[：:]$/,'').trim();
   const label=title.length>1&&title.length<=30&&!/[。？！|]/.test(title)&&
     (/^\s*(?:#|\*\*)/.test(prior)||/记录|表格|清单|模板|采集/.test(title))?title:'';
   return {index,end,heads,rows,label};
 }
 const key='(?:[A-Za-z]\\d{0,2}|[一二三四五六七八九十]|\\d{1,2})';
 const topicHead=new RegExp('^(?:备选|建议|推荐|候选)?(?:选题|方向|方案|课题|题目|主题|备选题|题目方向|思路|候选|选项|topic|option|idea)\\s*('+key+')?\\s*(?:[：:、.．\\-—|｜)）]|\\s)\\s*(.{3,})','i');
 const topicMark=new RegExp('^('+key+')[.、:：)）｜|]\\s*(.{3,})');
 const firstAction=/^(?:先|尝试|核对|确认|确定|联系|选[定择取]|圈定|翻[开看]|找|搜索|查[找看询阅]|打开|进入|收集|记录|访问|下载|导入|导出|筛选|检索|浏览|锁定|拍摄|截[图屏]|列出|绘制|编制|收齐|选用|设定|制作|整理|从|准备|拿|取|采集|获取|试[填算做记测跑]|抽[取查样]|清理|清洗|汇总|分析|统计|计算|比较|对比|执行|定义|建立|生成|画出|画图|画一|标记|统一|测量|设计|搭建|排练|撰写|提交|检查|制定|复核|复算|研究|编码|归类|标注|访谈|做|用|把|将|按|让|请|各|在|导出|填写|观察|测试|验证|说明|每人|全组|先后|对照|更换|取得|阅读|发放|找出|给出|收回|读入|提取)/;
 const workHeading=/(?:操作|具体|实施|执行|研究|采集|抽样|选取|取数|分析|验证|实践|实验|调查|观察|现场|流程|工作|启动|日程|计划|进度|完成|排期|安排|怎么做|怎样做|怎么开始|步骤|开始行动|方法|建议|试做|第一天)/;
 const noise=/(?:注意事项|风险|限制|备选|解释|提醒|分工|思考|选题方向|常见|禁用|不建议|如果无法|不要|原因|表头|记录表|编码表|列名|字段示例|格式要求|附录|验收标准|回答|方案结构|预期结果|避免|标准|评分|截止|供参考)/;
 const tech=/\b(?:api|http|json|curl|query|ajax|SQL|token|endpoint|OAuth)\b|\w+\.\w+\[|\w+\[\]\.|访问接口|调用接口|返回值|脚本|程序包/i;
 const manual=/(?:仅|只|只能|全程|用|靠|通过)(?:能|用|靠|以|使用|允许|需要|通过|采用|在|一部|自己|个人|一个|从|做|进行|的){0,4}(?:手机|手工|人工|手动|现场)|不(?:需|想|要|可|用|能|会).{0,7}(?:程序|代码|接口|编程|爬取|爬虫)/;
 function actions(lines,request){
   const rows=[],seen=new Set(),byHand=manual.test(request);
   let group='',active=false;
   const put=(text,i,rank)=>{
     let content=normalize(text).replace(/^(?:任务|行动|建议|要做什么|产出|操作|具体做法|做法)[：:]\s*/,'').trim();
     if(content.length<5||seen.has(content)||/^[|｜]|[：:]$|^(?:如果|若|假设|勿|不要|不要把|不足|不做|题目|研究问题|为什么|目的|材料来源|备选|示例|风险|样例|说明[:：])|^.{1,25}怎么.{0,10}[?？]$/.test(content))return;
     if(byHand&&tech.test(content))return;
     if(/(?:[\w_.]{7,}\[|\w{3,}\.\w{2,}\.|[{}]|^.{0,10}：\s*\w+\.\w+|^\s*\w+\s*=)/.test(content))return;
     seen.add(content);rows.push({line:i,text:excerpt(content,66),rank});
   };
   for(let i=0;i<lines.length;i++){
     const row=lines[i],text=normalize(row),item=strip(row);
     if(!item)continue;
     const grid=table(lines,i);
     if(grid){
       const step=grid.heads.findIndex(s=>/操作|要做|活动|任务|事项|做什么|工作内容|安排|具体做法|行动|方法/.test(s));
       const date=grid.heads.findIndex(s=>/时间|阶段|日期|节次|日程|周次|时段|顺序|步骤|流程|第几天|天数|^天$|^日$|^Day$/i.test(strip(s)));
       if(step>=0&&date>=0&&date!==step&&!noise.test(group)){
         for(const row of grid.rows.slice(0,6)){
           const when=normalize(row[date]),task=normalize(row[step]);
           if(!task||task.length<3||!when||when.length>18)continue;
           put(when+'　'+task,i,8);
         }
       }
       i=grid.end;continue;
     }
     if(/^\s*\|/.test(row))continue;
     const heading=/^\s*(?:#{1,6}\s+|\*\*[^*]+\*\*\s*$)/.test(row)||/^[一二三四五六七八九十]、/.test(text);
     const instruction=text.match(/^(?:(?:今天|当天|今晚|明早|会前|出发前|开始前|马上|现在|第一轮|第一天|第1天|最先|首先|当下|一开始)(?:能|要|先|可|可以)?(?:执行|采取|完成|做|动手做|开展|尝试)?(?:的)?(?:任务|步骤|第一步|动作|准备|工作|操作)?|第一步要做的事|可执行的第一步)[：:]\s*(.{5,})/);
     if(instruction){put(instruction[1],i,10);continue}
     const explicit=/^(?:(?:第[一二三四五六七八九十\d]+(?:[-—～~至到–][一二三四五六七八九十\d]+)?(?:步|阶段|天|周)|步骤\s*[\d一二三四五六七八九十]+|阶段[一二三四五六七八九十\d]+|(?:day|step|d)\s*\d{1,3})|先做这一步|从这里开始|第一件事|先做什么|最小试做|先试做|今天先做|马上做|开工第一步)/i;
     const isStep=explicit.test(text);
     if(heading&&!isStep){group=item;active=workHeading.test(item)&&!noise.test(item)}
     if(isStep){
       let next=text.replace(explicit,'').replace(/^[（(][^）)]{1,22}[）)]/,'').replace(/^[\s　，、：:.\-—]+/,'');
       if(next.length<5&&firstAction.test(strip(lines[i+1]))&&!/第[一二三四五六七八九十\d]/.test(strip(lines[i+1])))next=strip(lines[i+1]);
       const later=/(?:会后|汇报后|交稿后|展示后|验收后|后续如|若有时间|可选)/.test(group);
       if(next.length>=5)put(next,i,later?2:7);
       if(!later){group='步骤';active=true}
       continue;
     }
     if(heading&&active&&firstAction.test(item)&&item.length>=7&&!/^[\u4e00-\u9fff]{1,3}(?:问题|方法|目标|意义|设计|背景|方案|计划|对象|范围|单位|思路|任务|框架)/.test(item))put(item,i,4);
     if(noise.test(group)&&!active)continue;
     if(firstAction.test(item)&&!heading&&!/^(?:研究[问目背内范对]|说明[：:]|在此基础|给出一份)/.test(item)){
       const list=sequence.test(text)||/^\s*[-*+]\s/.test(row);
       if(active||list||/^先/.test(item))put(item,i,active&&list?5:active?3:list?2:1);
     }
   }
   if(!rows.length)return [];
   const leader=rows.find(r=>/^(?:先|打开|选[定取择]|确定|收集|下载|访问|找|抽取|试|查|圈定)/.test(r.text));
   if(leader&&leader.rank<7)leader.rank=Math.max(leader.rank+3,7);
   const best=Math.max(...rows.map(r=>r.rank));
   const ranked=rows.filter(r=>r.rank>=Math.min(4,best)).sort((a,b)=>b.rank-a.rank||a.line-b.line);
   const chosen=[];
   for(const x of ranked){
     if(chosen.some(y=>y.text===x.text||y.text.slice(0,12)===x.text.slice(0,12)||Math.abs(x.line-y.line)<=1&&y.rank>x.rank))continue;
     chosen.push(x);if(chosen.length===4)break;
   }
   return chosen.sort((a,b)=>a.line-b.line);
 }
 function options(lines){
   const items=[],add=(id,title,line,source='',question='')=>{
     const text=normalize(title).replace(/^[《「“](.+)[》」”]$/g,'$1').replace(/(?:[【（(]?(?:最|优先|首选|个人)?推荐[】）)]?)$/,'').trim();
     if(text.length<4||text.length>124||items.some(v=>v.title===text||id&&id===v.id))return;
     if(/^(?:几个|选择理由|优缺点|备选方案|怎么做|共同要求|为什么|最后|附表|研究步骤|选题方向|主要步骤|我的建议|最值得做|如果|推荐理由|分工|汇报|共通|评价标准)/.test(text))return;
     const about=lines.slice(line,line+1).join('');
     items.push({id:id||'',title:text,line,source:normalize(source),question:normalize(question),
       recommended:/首选|最推荐|【推荐】|[（(]推荐[）)]|★/.test(about)});
   };
   let explicit=false,section=false;
   for(let i=0;i<lines.length;i++){
     const t=normalize(lines[i]),row=table(lines,i);
     if(row){
       const heads=row.heads.map(normalize);
       const col=heads.findIndex(v=>/题目|主题|选题|研究问题|具体方向|课题|研究对象/.test(v));
       const src=heads.findIndex(v=>/资料|来源|材料|数据|从哪/.test(v));
       const num=heads.findIndex(v=>/序号|编号|选项|^方向$/.test(v));
       if(col>=0&&row.rows.length>=2)for(const r of row.rows.slice(0,10))
         add((r[num]||'').match(new RegExp(key))?.[0],r[col],i,r[src]);
       i=row.end;continue;
     }
     if(!t)continue;
     if(/^(?:[一二三四五六七八九十0-9]+[、.]\s*)?(?:.*?(?:选题|研究|个).{0,6}方向|候选题目|备选题目|几个选题|不同的选题)$/.test(t))section=true;
     const match=t.match(topicHead)||strip(t).match(topicHead);
     if(match&&match[1]){explicit=true;add(match[1],match[2],i);continue}
     if(!explicit){
       const a=t.match(topicMark);
       if(a&&(section||/^[A-Z]\d?$/.test(a[1])||/[?？]|题目|研究方向|选题/.test(a[2])||/^\s*#{1,6}/.test(lines[i])))add(a[1],a[2],i);
     }
   }
   if(items.length<2)return [];
   const all=lines.map(normalize).join('\n');
   for(const [i,x] of items.entries()){
     const block=lines.slice(x.line+1,Math.min(items[i+1]?.line??lines.length,x.line+7)).map(strip);
     x.source||=block.find(v=>/^(?:可用|主要|需要的|所需|公开)?(?:数据|资料|材料|证据|样本|素材|来源|数据源|怎么找)(?:获取|来源|出处|在哪里|从哪里来|入口|渠道)?[：:]/.test(v))?.replace(/^[^：:]+[：:]\s*/,'')||'';
     x.question||=block.find(v=>/^(?:研究问题|问题|具体问题|核心问题)[：:]/.test(v))?.replace(/^[^：:]+[：:]\s*/,'')||'';
     if(x.id&&new RegExp('(?:首选|我(?:最)?推荐|优先推荐|最值得做的?|建议(?:选择|选))[:：是为→　 ]*(?:选题|方向|方案|题目|课题)?\\s*'+x.id+'(?![A-Za-z0-9])','i').test(all))x.recommended=true;
   }
   return items.slice(0,10);
 }
 function title(input,text){
   const chosen=strip(input.chosenTopic);
   if(chosen)return excerpt(chosen.split('。')[0],65);
   const brief=String(input.sourceBrief||input.direction||input.brief||'');
   const plain=s=>normalize(s).replace(/^[《“「]+|[”》」]+$/g,'').replace(/^(?:(?:我的|我们的|本次|这次|这份|本门)?[^：:；。？]{0,18}(?:课程|课程作业|课作业|课程项目|作业|项目要求|展示任务|研究项目|课程论文|小组作业|课展示|任务书|选题|研究问题|研究题目|课题|题目|题名|主题|研究主题|标题))\s*[：:]\s*/,'')
     .replace(/^(?:老师|教师|导师|教授|助教)(?:让我们|布置了|要求(?:我们)?|希望(?:我们)?)?(?:做)?(?:一次|一份|一个)?[^\s。？?：:，,]{0,26}(?:汇报|展示|作业|报告|课题|调研|论文|小组项目|项目|比赛)[，,:：\s]+/,'')
     .replace(/^(?:我们(?:小组|组)?|我)(?:打算|想要?|希望|计划|需要|准备|要)(?:做一项|做一个|做|研究一下|研究|了解|分析|知道|看看|探究|讨论|比较一下)?[：:，, ]*/,'')
     .replace(/^(?:主题|问题|题目|研究对象|要回答的(?:问题)?|重点)(?:为|是|在于|如下)[：:，, ]*/,'')
     .replace(/^(?:以|关于)?[“《「](.{5,90}?)[”》」](?:为(?:主题|题目|题|例).*|$)/,'$1').trim();
   const generic=t=>/^(?:课程方案|课程作业|小组作业|研究方案|方案|展示|分析方案|研究设计|问题|选题|研究问题|标题|研究方法|报告|待定|未命名|我们的选题|执行计划)$/.test(t)
     ||/^(?:老师|教授|教师|助教|同学们|各位同学|请你|请设计|请制定|帮我|这次作业|课程要求|作业要求|提交时间|截止|分工|提交|要求|具体要求|仅用|必须|请用|请给|不要|不能|只用|不许|不得|至少|附件|材料要求|说明|条件|补充|建议|希望你|根据你|一、|我们有|[0-9一二三四五六七八九十]+人(?:[,，]|[一小]组))/i.test(t);
   const choices=[];
   const add=(raw,score)=>{
     let x=plain(raw);
     if(/^(?:需要?|我(?:们)?(?:没有|不提供|不打算)|每组|每人|这(?:个|些|两)|(?:这|哪)?两(?:个|者|组|区|种|地|类|次|份|段))/.test(x))score-=6;
     if(/(?:成绩|评分|分值|评占|考核|提交|截止|交付|计分|作业占|上交)|占\s*\d+[%％]|[0-9]+[至到–—-]?[0-9]*页/i.test(x))score-=7;
     if(x.length>62)score-=3;
     if(x.length<5||generic(x)||/^[|{[]|[|{}]|(?:https?:|data:|[a-z]+\.[a-z]+\[)|.{170,}/i.test(x))return;
     if(!/[a-z\u3400-\u9fff]/i.test(x))return;
     if(/(?:分享|汇报|报告|分钟|小组|成员|作业|老师|课程|作业|天内|评分|组队|提交|课上|同学|项目|老师要求|交稿)/.test(x)&&!/[?？]/.test(x))score-=4;
     if(/[？?]/.test(x)&&!/(?:怎么(?:做|分工|写)|做什么|如何分工|什么题|可行吗|怎样安排|怎么开始|可不可以|怎么查|先做什么|怎么办|找什么|选什么|有没有方案)/.test(x))score+=4;
     if(/比较|分析|研究|变化|对比|差异|影响|为什么|关系|关联|多少|评估|计算|估计|统计|趋势|特征|差距|增加|如何|有何|区别|更高|更好|比例|占比|指标|总量|测量|识别|预测|效果|是否|观察|数量|探讨|表现|模式|探究|谁/.test(x))score+=3;
     if(/[.。]$/.test(x))x=x.slice(0,-1);
     choices.push({text:x,score});
   };
   const intent=/(?:想|希望|打算|计划|准备|想要|本组要|本次要|重点|主题是|决定|拟)(?:研究|探究|考察|了解|分析|关注|讨论|观察|调查|探讨|评估|聚焦)(?:一下|的是|的是关于)?\s*[：:「《“]?([^。；;，,\n？！?」》”]{5,68})/g;
   for(const m of brief.matchAll(intent)){
     if(!/^(?:一下|这个|这份|哪个|这次|怎么|如何|什么|是否值得|题目|主题|资料|一下|哪|一个|同学们|想法|可行性|能不能)/.test(m[1]))add(m[1],10);
   }
   const first=brief.split(/[\n。；;]/).slice(0,24);
   const primary=text.trim().split('\n',1)[0];
   if(/^#\s+\S/.test(primary)&&primary.length<=60&&!/免责声明|作业要求|^#\s*[一二三四五六七八九十\d]+[、.]/.test(primary))
     add(primary,14);
   // Keep the requested comparison together even when a line break or a
   // parenthetical list separates the two subjects from the measure.
   const aim=normalize(brief.replace(/([（(])[^()（）]{0,48}[、，,][^()（）]{0,48}[)）]/g,'').replace(/\n/g,''))
     .match(/(?:请|需要|打算|准备|想要?|希望|目标是|本次|任务是|让我们|[。；，,]|^)[^，,。！？；]{0,32}?(比较|对比|测算|分析|探讨|评估|探究|调查)([^，,。！？；]{5,67})/);
   if(aim&&!/^(?:以下|这|不同的|具体|哪些|一下|各种|资料|结果|报告|过程|应该|并|数据的)/.test(aim[2])){
     const detail=aim[2].replace(/(?:各(?:有)?多少|分别(?:是|有)?多少|各为多少).{0,6}$/,'').trim();
     if(!/怎么[制做]|下载|汇报要求|上交|分工|纸质|字数|提交|时长/.test(detail)){
       const verb=['比较','对比'].includes(aim[1])?'':aim[1];
       add(verb+detail,12);
     }
   }
   for(const [idx,v] of first.entries()){
     const stmt=v.match(/^.{1,145}?[？?]/)?.[0]||v;
     add(stmt,idx===0?4:3);
     if(stmt.includes('，')){
       for(const clause of stmt.split(/[，,]/)){
         if(/^(?:按|同一|选取|以|复现|探究|比较|研究|调查|估计|检验)/.test(clause)&&clause.length>=10&&clause.length<43)add(clause,5);
       }
     }
     if(/[,，]/.test(stmt)&&/^(?:我们|老师|课|小组|希望|帮我|\d人|本学期|课程)/.test(stmt)){
       const segments=stmt.split(/[,，]/);
       for(let i=1;i<Math.min(segments.length,5);i++)add(segments.slice(i).join('，'),3);
     }
   }
   if(input.plan?.title)add(input.plan.title,9);
   let inQuestion=false;
   for(const row of text.split(/\r?\n/).slice(0,55)){
     const t=strip(row);
     if(inQuestion&&t&&!/^[#|]/.test(row)){add(t.split(/[。；]/)[0],7);inQuestion=false}
     const label=t.match(/^(?:研究问题|核心问题|研究题目|题目建议|项目标题|标题|课题名称|建议题目|选题|题目|主题)[：:]\s*(.{5,})/);
     if(label)add(label[1].split(/[。；]/)[0],8);
     if(/^\s*#{1,5}\s+/.test(row)){
       if(/^(?:标题|研究问题|研究题目|研究主题|核心问题|选题|题目)$/.test(t))inQuestion=true;
       else if(!/怎么做|下载|分工|标题|图表|制图|画图|排期|流程|方法|口径|核对|下一步/.test(t)&&
          (choices.length<4||/^(?:#\s|##\s.*[？?])/.test(row)))add(t,4);
     }
   }
   return excerpt(choices.sort((a,b)=>b.score-a.score)[0]?.text||plain(first.find(v=>v.length>=7)||'')||'研究方案',84);
 }
 function materials(lines){
   const cards=[],sheets=[];
   const seen=new Set();
   const add=(value,info,line)=>{
     const text=normalize(value).replace(/^[：:\s]+/,'');
     if(text.length<2||text.length>190||seen.has(text)||/^[\d\s.]*$|^[|]|^[A-Za-z0-9_]+[.{]|\[链接\]/.test(text))return;
     cards.push({text:excerpt(text,49),detail:excerpt(normalize(info),76),line});seen.add(text);
   };
   for(let i=0;i<lines.length;i++){
     const t=strip(lines[i]),g=table(lines,i);
     if(g){
       const heads=g.heads.map(normalize);
       const name=heads.findIndex(h=>/^(?:所需|研究|核心|原始|主要)?(?:变量|指标|字段|维度|数据|材料|资料)(?:名|名称|内容|名词)?$/.test(h));
       const source=heads.findIndex(h=>/来源|从哪|数据源|数据库|获取|口径|测量/.test(h));
       if(name>=0&&source>=0)for(const row of g.rows.slice(0,5))add(row[name],row[source],i);
       if(heads.every(Boolean)&&(!g.rows.length||g.rows.every(r=>r.every(x=>!x||/^(?:[_—-]+|待填写?|…+|示例)$/.test(x)))))sheets.push({heads:g.heads,index:i,label:g.label});
       i=g.end;continue;
     }
     const pair=t.match(/^(?:[（(]?[XxYy][）)]?\s*)?(?:主要|核心|公开|原始|参考|所需|必要|自采)?(材料来源|材料|来源|数据来源|资料来源|公开资料|数据源|变量[XYxy]?|解释变量|结果变量|控制变量|因变量|自变量|指标|观测对象|观察对象|研究对象|样本范围|样本来源|记录内容|采集项目|原始字段|字段)[：:]\s*(.+)$/);
     if(pair){
       const parts=pair[2].split(/[。；]/).filter(Boolean);
       if(parts.length)add(parts[0],parts.slice(1).join('。'),i);
     }
   }
   return {cards:cards.slice(0,4),sheets};
 }
 function sections(lines){
   const entries=[],seen=new Set();
   const heading=/^\s*(?:#{1,5}\s*|\*\*[^*]{2,68}\*\*\s*$|[一二三四五六七八九十]+、)/;
   for(const [line,row] of lines.entries()){
     if(!heading.test(row))continue;
     const name=strip(row).replace(/[：:]$/,'');
     if(seen.has(name)||name.length<2||name.length>65||/^(?:目录|说明|注意|声明|摘要|课程要求|作业要求|附录|基本信息|研究方案|你的问题|以下|不可|不要|不能|未提供|明确不做|没有)/.test(name))continue;
     const parts=[];
     for(let i=line+1;i<Math.min(lines.length,line+9);i++){
       if(heading.test(lines[i]))break;
       const v=strip(lines[i]);
       if(v&&v.length>=5&&!v.startsWith('|')&&!/^[0-9.|\-:]+$/.test(v)&&!tech.test(v))parts.push(v);
       if(parts.length>=3)break;
     }
     if(!parts.length)continue;
     const detail=parts[0].endsWith('：')&&parts[1]?parts[1]:parts[0];
     seen.add(name);entries.push({text:excerpt(name,44),detail:excerpt(detail,92),line});
     if(entries.length>=4)break;
   }
   return entries;
 }
 const cache=new WeakMap();
 function build(s){
   const text=s.trace?.answer||s.outline||s.draft||'';
   const prev=cache.get(s);
   if(prev?.text===text&&prev.plan===s.plan&&prev.topic===s.chosenTopic)return prev;
   const lines=text.split(/\r?\n/);
   const choices=s.topics?options(String(s.draft||'').split(/\r?\n/)):[];
   const steps=actions(lines,[s.sourceBrief,s.direction].filter(Boolean).join(' '));
   const result={text,plan:s.plan,topic:s.chosenTopic,title:choices.length?'选择研究题目':title(s,text),steps,sections:sections(lines),choices,...materials(lines)};
   cache.set(s,result);return result;
 }
 return {normalize,excerpt,table,build,options,actions,title};
})();
