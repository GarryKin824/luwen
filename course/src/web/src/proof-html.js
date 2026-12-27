/* Decoded public HTML in, plain text out. No DOM, resource loading or script execution.
   The scanner accepts a conservative subset of HTML. An incomplete table cannot win. */
const proofHTML=(()=>{
  const {arr,unique,str,label,field,key,norm,invisible,secrets,publicURL}=proofPlan;
  const limits={chars:3200000,tags:135000,tables:150,cols:128,rows:6000,cells:48000,slots:100000,links:1200};
  const entities={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' ',ensp:' ',emsp:' ',thinsp:' ',hairsp:' ',
    ndash:'–',mdash:'—',minus:'−',hellip:'…',middot:'·',bull:'•',deg:'°',permil:'‰',micro:'µ',times:'×',
    divide:'÷',plusmn:'±',le:'≤',ge:'≥',ne:'≠',sup1:'¹',sup2:'²',sup3:'³',euro:'€',yen:'¥',pound:'£',
    lsquo:'‘',rsquo:'’',ldquo:'“',rdquo:'”',colon:':',sol:'/',bsol:'\\',tab:'\t',newline:'\n'};
  function decode(s){
    return s.replace(/&(#(?:x[\da-f]{1,8}|\d{1,9})|[a-z][a-z\d]{1,14});/gi,(raw,e)=>{
      const k=e.toLowerCase();
      if(k[0]!=='#')return Object.hasOwn(entities,k)?entities[k]:raw;
      const n=k[1]==='x'?parseInt(k.slice(2),16):Number(k.slice(1));
      return !n||n>0x10ffff||(n>=0xd800&&n<=0xdfff)?'�':String.fromCodePoint(n);
    });
  }
  function clean(s,n=400){
    return str(s,n).replace(/([\u3400-\u9fff]) +(?=[\u3400-\u9fff（])/g,'$1').replace(/<(?=[!/?a-z])/gi,'＜');
  }
  const safe=(s,n=200)=>label(clean(s,400),n);
  const unit=/^(?:单位|單位|units?)\s*[:：]/i;
  const note=/^(?:备?注(?:释)?(?:$|\s*[\d（(：:])|说明(?:$|[：:])|(?:资料|数据)?来源(?:$|[：:])|footnotes?\b|(?:notes?|sources?)(?:$|\s*[:.]))/i;
  const tabName=/^(?:附?表\s*[\d一二三四五六七八九十A-Z]|table\s+[\w.]+)/i;
  const gated=/(?:访问受限|拒绝访问|访问被拒|禁止访问|安全验证|验证身份|人机验证|登录后(?:才可|查看|访问)|请(?:先)?(?:登录|登陆|注册)|(?:网页|页面)(?:不存在|未找到|出错)|错误页面|系统错误|(?:用户|账户|帐号|账号|会员|系统|统一身份)(?:登录|注册|认证)|(?:^|[ |\-])(?:登录|登入|注册|出错|错误)(?:$|[ |\-])|\b(?:access (?:denied|restricted)|not found|forbidden|unauthorized|bad gateway|internal server error|service unavailable|too many requests|sign[ -]?(?:in|up)|log[ -]?in|register|registration required|(?:user|account) registration|create an account|just a moment|captcha|verify you are human|security check|request (?:blocked|rejected)|error (?:page|\d+)|40[01349]|50[0234])\b)/i;
  // A server may return its access interstitial with HTTP 200. Test the
  // heading and opening notice, not every mention of access in a report.
  function restricted(text){
    const s=String(text||'').replace(/\s+/g,' ').trim().slice(0,215);
    return /(?:仅(?:限|供|允许|对|能)[^。！？\n]{0,14}(?:校内|校园网|内网|机构内|认证用户|授权用户|订阅用户)[^。！？\n]{0,14}(?:使用|浏览|访问|可见|查看|开放|下载)|(?:当前|您的|您所在的?)(?:\s*IP(?:地址)?|网络|地址)[^。！？\n]{0,10}(?:无权|无权限|没有权限|不在授权|不允许|无法访问)|(?:无权|无权限|没有权限)(?:查看|访问|下载)|需(?:要)?(?:先)?(?:连接|接入|切换到)(?:校园网|内网)(?:方可|后|才能)|\b(?:only (?:available|accessible) (?:to |on |from )(?:members|subscribers|authorized|registered|(?:the )?(?:campus|university|institutional) network)|(?:campus|on-campus|institutional) access (?:only|required)|(?:available |accessible |viewable )?(?:only (?:on|from) (?:the )?(?:campus|intranet)|(?:on[- ]campus|from (?:the )?(?:campus|intranet)) only)|(?:access|sign[ -]?in|log[ -]?in) (?:denied|restricted|required|to (?:view|read|continue|access))|(?:no|insufficient) permission to (?:view|access)|do not have (?:the )?(?:permission|access) to (?:view|access)|authentication required|subscription required)\b)/i.test(s);
  }
  const gateHeading=s=>gated.test(s)||restricted(s)||/^(?:registration|create account|account required|验证码|认证失败|网络错误)(?:$|[|\-–—])/i.test(s);
  const rawTags=new Set(['script','style','iframe','xmp','noembed','noframes','noscript','textarea','title']);
  const skipTags=new Set(['template','svg','math','canvas','object','select','button','audio','video']);
  const voidTags=new Set(['area','base','br','col','embed','hr','img','input','link','meta','param','source','track','wbr']);
  const blocks=new Set(['p','div','br','hr','li','h1','h2','h3','h4','h5','h6','center','section','article','header','footer','nav']);
  const keepAttrs=new Set(['href','title','aria-label','aria-hidden','hidden','style','type','rowspan','colspan','scope','role','class','alt','name','property','itemprop','content']);
  // Read quoted attributes without treating ">" inside a value as a new tag.
  function tagAt(s,start){
    let i=start+1;
    const end=Math.min(s.length,start+32768),close=s[i]==='/';
    if(close)i++;
    if(!/[a-z]/i.test(s[i]||''))return null;
    const first=i;
    while(i<end&&/[\w:-]/.test(s[i]))i++;
    if(!/[\s/>]/.test(s[i]||''))return null;
    const name=s.slice(first,i).toLowerCase(),a=Object.create(null);
    while(i<end){
      const c=s[i];
      if(c==='>')return {name,close,a,end:i+1,selfClosing:s[i-1]==='/'};
      if(/[\s/]/.test(c)){i++;continue}
      const from=i;
      while(i<end&&!/[\s=/>]/.test(s[i]))i++;
      if(i===from){i++;continue}
      const k=s.slice(from,i).toLowerCase();
      while(i<end&&/\s/.test(s[i]))i++;
      let v='';
      if(s[i]==='='){
        i++;
        while(i<end&&/\s/.test(s[i]))i++;
        const q=s[i]==='"'||s[i]==="'"?s[i++]:null;
        const p=i;
        while(i<end&&(q?s[i]!==q:!/[>\s]/.test(s[i])))i++;
        v=s.slice(p,i);
        if(q)i++;
      }
      if(keepAttrs.has(k)&&!(k in a))a[k]=decode(v);
    }
    return {truncated:true};
  }
  function scan(raw){
    const s=raw.slice(0,limits.chars),tables=[],links=[],stack=[];
    const dates={published:new Set(),updated:new Set()};
    let head=true;
    let t=null,line='',heading='',recent='',units='',title='',h1='',visible='',lead='',anchor=null,base=null;
    let hidden='',depth=0,collapsed=0,password=false,cut=s.length<raw.length,cells=0,count=0,tagCount=0;
    function flush(){
      const v=clean(line,240);
      if(v){
        if(heading&&!h1)h1=safe(v,240);
        if(unit.test(v))units=safe(v);
        else {recent=heading||tabName.test(v)?safe(v,240):'';units=''}
      }
      line='';
    }
    function add(text){
      if(!text||hidden)return;
      const v=decode(text);
      if(anchor&&anchor.text.length<400)anchor.text+=v.slice(0,400);
      if(collapsed)return;
      if(visible.length<250000)visible+=v.slice(0,250000-visible.length);
      if(!t){
        if(!anchor&&lead.length<1000)lead+=v.slice(0,1000);
        if(line.length<400)line+=v.slice(0,400);
      }else if(t.inCaption){
        if(t.caption.length<400)t.caption+=v.slice(0,400);
      }else if(t.cell){
        const c=t.cell;
        if(c.text.length+v.length>768)c.long=true;
        if(c.text.length<768)c.text+=v.slice(0,768-c.text.length);
      }
    }
    function endLink(){
      if(anchor&&links.length<limits.links){
        const value=safe(anchor.text,160)||safe(anchor.alt,160);
        if(value)links.push({title:value,href:anchor.href,collapsed:anchor.collapsed});
      }
      anchor=null;
    }
    function endCell(){
      if(!t?.cell)return;
      const c=t.cell;
      c.text=clean(c.text,401);
      if(c.long||c.text.length>400||c.text.includes('�')||secrets.test(c.text))t.bad=true;
      t.cell=null;
    }
    for(let i=0;i<s.length;){
      if(++tagCount>limits.tags){cut=true;break}
      const p=s.indexOf('<',i);
      if(p<0){add(s.slice(i));break}
      add(s.slice(i,p));
      if(s.startsWith('<!--',p)){
        const q=s.indexOf('-->',p+4);
        if(q<0){cut=true;break}
        i=q+3;continue;
      }
      if(s[p+1]==='!'||s[p+1]==='?'){
        const q=s.indexOf('>',p+2);
        if(q<0){cut=true;break}
        i=q+1;continue;
      }
      const tag=tagAt(s,p);
      if(!tag){add('<');i=p+1;continue}
      if(tag.truncated){cut=true;break}
      const {name:n,close,a}=tag;
      i=tag.end;
      if(!close&&rawTags.has(n)){
        const stop=new RegExp('</'+n+'(?=[\\s/>])','ig');
        stop.lastIndex=i;
        const m=stop.exec(s);
        const q=m?s.indexOf('>',stop.lastIndex):-1;
        if(q<0){cut=true;break}
        if(n==='title'&&!hidden&&!collapsed&&!t&&!title)title=safe(decode(s.slice(i,Math.min(i+600,m.index))),240);
        i=q+1;continue;
      }
      if(n==='plaintext'){cut=true;break}
      if(hidden){
        if(n===hidden){depth+=close?-1:1;if(!depth)hidden=''}
        continue;
      }
      if(tag.selfClosing&&(n==='svg'||n==='math'))continue;
      const concealed='hidden' in a||a['aria-hidden']?.toLowerCase()==='true'||/visibility\s*:\s*hidden/i.test(a.style||'');
      const folded=/display\s*:\s*none/i.test(a.style||'');
      // Lists collapsed by CSS can contain a catalogue. Keep only validated anchors.
      if((n==='ol'||n==='ul')&&(collapsed||!close&&folded&&!concealed)){
        endLink();collapsed+=close?-1:1;continue;
      }
      if(!close&&(skipTags.has(n)||concealed||folded)){
        if(t&&!collapsed&&/^(?:td|th)$/.test(n))t.bad=true;
        if(t&&!collapsed&&n==='tr'){
          if(t.rows.length>=limits.rows){cut=true;break}
          endCell();t.row=null;t.rows.push({group:t.group,part:t.part,src:[]});
        }
        if(!voidTags.has(n)){hidden=n;depth=1}
        continue;
      }
      if((n==='head'&&close)||(!close&&['body','main','article','section','header','p','table','div'].includes(n)))head=false;
      if(head&&!close&&n==='meta'&&!collapsed){
        const name=(a.name||a.property||a.itemprop||'').trim().toLowerCase(),value=proofPlan.calendarDay(a.content);
        if(value&&/^(?:pubdate|publishdate|publish_date|datepublished|article:published_time|dc[.]date[.]issued|dcterms[.]issued|citation_publication_date)$/.test(name))dates.published.add(value);
        if(value&&/^(?:article:modified_time|last-modified|datemodified|dcterms[.]modified|lastmodified)$/.test(name))dates.updated.add(value);
      }
      if(!close&&!collapsed&&n==='input'&&a.type?.toLowerCase()==='password')password=true;
      if(!close&&!collapsed&&n==='base'&&base===null&&a.href)base=a.href;
      if(n==='a'){
        endLink();
        if(!close&&a.href){
          anchor={href:a.href,text:'',alt:a['aria-label']||a.title||'',collapsed:!!collapsed};
          if(t?.cell&&!collapsed)t.cell.link=true;
        }
      }
      if(n==='img'&&anchor&&!anchor.alt)anchor.alt=a.alt;
      if(collapsed)continue;
      if(blocks.has(n)){
        if(!t){flush();if(visible.length<250000)visible+='\0'}
        if(/^h[1-6]$/.test(n))heading=close?'':n;
        add(' ');
      }
      if(n==='table'){
        endLink();
        if(close){
          if(t){
            endCell();
            if(!t.bad&&!t.nested&&t.rows.length>1)tables.push(t);
            t=stack.pop()||null;
          }
        }else{
          if(++count>limits.tables||stack.length>=16){cut=true;break}
          if(t){t.nested=true;stack.push(t)}else flush();
          t={rows:[],group:0,part:'',caption:'',near:t?safe(t.caption)||t.near:recent,units,
            layout:/^(?:presentation|none)$/i.test(a.role||'')||/\b(?:layout|nav|menu)\b/i.test(a.class||'')};
          recent=units='';
        }
        add(' ');continue;
      }
      if(!t)continue;
      if(n==='caption')t.inCaption=!close;
      if(n==='thead'||n==='tbody'||n==='tfoot'){
        endCell();t.row=null;t.part=close?'':n;t.group++;
      }
      if(n==='tr'){
        endCell();t.row=null;
        if(!close){
          if(t.rows.length>=limits.rows){cut=true;break}
          t.row={part:t.part,group:t.group,src:[]};
          t.rows.push(t.row);
        }
      }
      if(n==='th'||n==='td'){
        endCell();
        if(!close&&t.row){
          if(++cells>limits.cells){cut=true;break}
          const w=a.colspan??'1',h=a.rowspan??'1';
          if(!/^\d{1,4}$/.test(w)||!/^\d{1,4}$/.test(h)||+w<1||+w>limits.cols||+h>limits.rows)t.bad=true;
          t.cell={text:'',w:+w,h:+h,th:n==='th'&&!/^row/i.test(a.scope||''),row:t.rows.length-1};
          t.row.src.push(t.cell);
        }
        if(visible.length<250000)visible+='\0';
      }
      if(n==='sup'&&t.cell&&!close)add('^');
      if(n==='sub'&&t.cell&&!close)add('_');
    }
    endLink();flush();
    const intro=clean(lead,180).replace(/^(?:首页|Home)\s*/i,'');
    return {tables,links,base,visible,dates,title:title||h1,cut:cut||!!t,
      locked:password||gateHeading(title)||gateHeading(h1)||gateHeading(intro.slice(0,120))};
  }
  // Expand references, not cell contents. Zero rowspan ends at the end of its row group.
  function expand(t,budget){
    let width=0,groupEnd=0;
    const grid=[];
    for(let i=0;i<t.rows.length;i++){
      const row=t.rows[i];
      if(i===groupEnd)while(groupEnd<t.rows.length&&t.rows[groupEnd].group===row.group)groupEnd++;
      row.slots=grid[i]??=[];
      let x=0;
      for(const c of row.src){
        while(row.slots[x])x++;
        const h=c.h||groupEnd-i;
        if(x+c.w>limits.cols||h>groupEnd-i)return null;
        if((budget.left-=c.w*h)<0)return null;
        c.x=x;
        for(let r=i;r<i+h;r++){
          const cells=grid[r]??=[];
          for(let j=x;j<x+c.w;j++){
            if(cells[j])return null;
            cells[j]=c;
          }
        }
        x+=c.w;
      }
      width=Math.max(width,row.slots.length);
      row.texts=row.src.filter(c=>c.text);
    }
    return width<2?null:t.rows.filter(r=>r.texts.length);
  }
  const year=/^(?:1[89]\d{2}|20\d{2}|21\d{2})年?$/;
  const isUnit=/^(?:[（(][^（）()]{1,30}[）)]|%|‰|kg|°[CF]|℃|毫米|小时|万人|万元|亿元|吨)$/i;
  const nonMeasure=/(?:^(?:序号|月份|时间戳?|日期|年|年度|发布(?:日期|时间)|更新(?:日期|时间)|排名|版本|页码|浏览(?:量|次数)|下载(?:量|次数)|文件大小|邮编|ref|no\.?|rank|month|day|time|timestamp|datetime|published|updated|size|views|downloads|version|pages?)$|年份$|编号$|代码$|编码$|\b(?:id|code|year|date)$)/i;
  const directory=/(?:联系人|姓名|学号|邮箱|电子邮件|身份证|手机号|电话|网址|链接|下载地址|数据集名|文件名|通讯地址|机构名录|网站名称|资源名称|详细地址|\b(?:contact|phone|email|e-mail|address|website|url|filename|file size|download|dataset name|last modified|profile|directory|(?:first|last|full|student|employee) name|student id|username|surname)\b)/i;
  const metric=/^(?:[<>≤≥≈~]?[+\-−]?\s*[$£¥€]?(?:\d+(?:[ ,]\d{3})*(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?\s*[%‰]?)(?:\*{1,3}|\[\d{1,3}\])?$/i;
  const number=s=>s.length<=80&&metric.test(s.normalize('NFKC'));
  const value=s=>{
    if(!s||!number(s))return s;
    const signed=s.replace(/^([+\-−]) +(?=\d)/,'$1');
    return /^[+\-−]?\d{1,3}(?: \d{3})+(?:\.\d+)?[%‰]?$/.test(signed)?signed.replace(/ /g,''):signed;
  };
  const headerRow=r=>r.part==='thead'||r.src.every(c=>c.th);
  function joinHeader(parts){
    let s='';
    for(const p of parts){
      if(!s)s=p;
      else if(isUnit.test(p))s+=(p.startsWith('（')?'':' ')+p;
      else s+=' / '+p;
    }
    return s;
  }
  function readTable(t,budget,query){
    const r=expand(t,budget);
    if(!r||r.length<2)return null;
    let at=0,section=safe(t.caption,240),units=t.units,notes=false,groups=false;
    while(at<r.length){
      const row=r[at],first=row.texts[0];
      if(row.texts.length!==1)break;
      if(unit.test(first.text))units=safe(first.text);
      else if(first.w===row.slots.length||tabName.test(first.text)||row.src.length===1)section=safe(first.text,240);
      else break;
      at++;
    }
    if(at+1>=r.length)return null;
    section=unique([section||t.near,units].filter(Boolean)).join(' · ');
    const top=r[at++],heads=[top],width=top.slots.length;
    if(width<2)return null;
    const typed=headerRow(top);
    if(!typed){
      const others=top.texts.filter(c=>c.x>0);
      if(!others.length||others.some(c=>number(c.text)&&!year.test(c.text)))return null;
      if(others.every(c=>year.test(c.text))&&others.length<2&&
         !/^(?:地区|国家|省份|指标|项目|region|country|indicator|category)$/i.test(top.slots[0]?.text||''))return null;
    }
    while(at<r.length&&heads.length<8){
      const row=r[at],prev=heads.at(-1);
      const carried=row.slots.some(c=>c&&c.row<row.src[0].row);
      const grouped=carried||prev.src.some(c=>c.w>1);
      const labels=row.texts.every(c=>!number(c.text)||year.test(c.text));
      if(row.part==='tfoot'||row.slots.length!==width)break;
      if(row.part!=='thead'&&!(labels&&(headerRow(row)||grouped))&&!row.texts.every(c=>isUnit.test(c.text)))break;
      if(row.texts.length===1&&row.texts[0].w===width)break;
      heads.push(row);at++;
    }
    if(at>=r.length)return null;
    const body=[];
    for(let i=at;i<r.length;i++){
      const row=r[i],first=row.texts[0],s=first.text;
      if(note.test(s)||row.part==='tfoot'&&!/^(?:total|sum|合计|总计)/i.test(s)){notes=true;continue}
      if(row.texts.length===1&&(first.w===width||row.src.length===1&&row.slots.length===1||first.x===0&&row.src.some(c=>c.w>1))){
        if(!number(s)){groups=true;continue}
      }
      if(row.slots.length!==width||row.slots.includes(undefined)||row.slots.some(c=>c.row<=heads.at(-1).src[0].row))return null;
      if(heads.some(h=>h.slots.every((c,j)=>c?.text===row.slots[j]?.text)))continue;
      body.push(row);
    }
    if(!body.length)return null;
    const columns=[],positions=[],flags=[];
    for(let j=0;j<width;j++){
      const parts=unique(heads.map(h=>h.slots[j]?.text).filter(Boolean));
      let name=joinHeader(parts);
      if(!name){
        // Office HTML sometimes emits a blank spacer and merges every data cell over it.
        if(body.every(row=>!row.slots[j].text||j>0&&row.slots[j]===row.slots[j-1]))continue;
        if(j!==0)return null;
        name='行名（补标）';
        flags.push('首列表头为空，“行名（补标）”是补标，原表未命名');
      }
      if(!field(name)||directory.test(name))return null;
      columns.push(name);
      positions.push(j);
    }
    if(columns.length<2||unique(columns.map(key)).length!==columns.length)return null;
    if(columns.some(c=>/^name$/i.test(c))&&columns.some(c=>/^(?:age|birthday|birth date|date of birth|gender)$/i.test(c)))return null;
    let numericRows=0,numbers=0,linked=0,expanded=false;
    const eligible=columns.map((name,k)=>(k>0||query.explicit.includes(name))&&!nonMeasure.test(name));
    const rows=[],numericCols=new Set();
    for(const row of body){
      const out=[];
      let n=0;
      for(let k=0;k<positions.length;k++){
        const c=row.slots[positions[k]];
        if(k&&c.text&&c===row.slots[positions[k-1]])return null;
        if(c.row<row.src[0].row&&c.text){
          if(eligible[k]&&number(c.text))return null;
          expanded=true;
        }
        const v=value(c.text);
        if(eligible[k]&&number(v)){numericCols.add(k);n++}
        out.push(v);
      }
      if(!out.some(Boolean))continue;
      if(n)numericRows++;
      if(row.src.some(c=>c.link))linked++;
      numbers+=n;rows.push(out);
    }
    if(!numericRows||numericRows<rows.length*.35||numericRows===1&&(!typed||rows.length>2))return null;
    if(t.layout&&(numericCols.size<3||numericRows<3||numbers<rows.length*2))return null;
    if(linked>=rows.length*.6&&(numericCols.size<2||directory.test(section)))return null;
    if(expanded)flags.push('按原表纵向合并范围展开行名');
    if(notes)flags.push('表尾说明或脚注未计入数据行');
    if(groups)flags.push('分组标题未计入数据行');
    return {columns,rows,section,flags};
  }
  // Literal matching only. Query terms never become regular expressions or field names.
  const words=s=>norm(s).replace(/([\u3400-\u9fff]) +(?=[\u3400-\u9fff])/g,'$1');
  function has(s,q){
    if(!q)return false;
    const left=/^[a-z\d]/.test(q),right=/[a-z\d]$/.test(q);
    if(!left&&!right)return s.includes(q);
    for(let at=s.indexOf(q);at!==-1;at=s.indexOf(q,at+1)){
      if(left&&at&&/[a-z\d]/.test(s[at-1])){
        while(at+1<s.length&&/[a-z\d]/.test(s[at+1]))at++;
        continue;
      }
      if(right&&/[a-z\d]/.test(s[at+q.length]||''))continue;
      return true;
    }
    return false;
  }
  function queries(check){
    const terms=unique(arr(check?.terms).slice(0,16).filter(q=>typeof q==='string'&&q.length<=80&&q.length>=2&&safe(q,80)===q));
    const names=unique([...arr(check?.values).slice(0,32),...arr(check?.keys).slice(0,8),check?.time]
      .map(field).filter(Boolean).map(key).filter(Boolean));
    return {check,terms:terms.map(q=>({q,k:words(q)})),names,explicit:unique([...arr(check?.values),...arr(check?.numbers)].map(field).filter(Boolean))};
  }
  function rank(t,query){
    const columns=t.columns.filter(c=>c!=='行名（补标）');
    const labels=columns.map(key),heads=words([t.section,...columns].join('\0')),rowNames=new Set();
    let body='';
    for(const row of t.rows){
      if(query.names.length)rowNames.add(key(row[0]));
      if(query.terms.length&&body.length<200000)body+=row.join('\0')+'\0';
    }
    body=words(body);
    const matches=[];
    let score=0;
    for(const k of query.names){
      if(labels.includes(k))score+=10;
      else if(k.length>1&&labels.some(name=>name.includes(k)))score+=4;
      else if(rowNames.has(k))score+=3;
    }
    for(const {q,k} of query.terms){
      const hit=has(heads,k)?9:has(body,k)?5:0;
      if(hit){matches.push(q);score+=hit}
    }
    return {score:score+proofPlan.schemaFit(columns,query.check||{})*500,matches};
  }
  function same(a,b){
    return a.section===b.section&&a.rows.length===b.rows.length&&a.columns.length===b.columns.length&&
      a.columns.every((s,j)=>s===b.columns[j])&&a.rows.every((row,i)=>row.every((v,j)=>v===b.rows[i][j]));
  }
  function related(data,url,query,spec){
    if(!spec||!data.links.length)return [];
    const byURL=new Map(),cache=new Map();
    let base=url,left=160000;
    function resolve(s){
      if(!s||s.length>1100||s.startsWith('#')||invisible.test(s)||/[\\<>]|%(?:2e|5c)|&#|&[a-z]{2,20};/i.test(s))return '';
      if(/^[a-z][\w+.-]*:/i.test(s)&&!/^https:\/\//i.test(s))return '';
      try{
        const href=new URL(s,base||undefined).href;
        if(cache.has(href))return cache.get(href);
        if(href.length>1400||(left-=href.length)<0)return '';
        // Suggestions found inside remote HTML are not user proposals.
        // Keep the preview-only exception out of link discovery and <base>.
        const approved=publicURL(href,spec).url||'';
        cache.set(href,approved);
        return approved;
      }catch{return ''}
    }
    if(data.base!==null)base=resolve(data.base.trim());
    for(const {title,href,collapsed} of data.links){
      if(left<0)break;
      const link=resolve(href.trim());
      if(!link||link===url||gated.test(title))continue;
      const text=words(title);
      const topic=query.terms.filter(({k})=>has(text,k)).length;
      const file=/\.(?:csv|xlsx?|ods|tsv|json|geojson|zip|pdf|(?:txt|csv|tsv|json|geojson)\.gz)(?:[?#]|$)/i.test(link);
      const listed=year.test(title)||tabName.test(title)||/(?:下载|年鉴|统计公报|数据表|数据集|\b(?:download|datasets?|tables?|csv|xlsx?)\b)/i.test(title);
      const score=topic*10+(file?4:0)+(listed?2:0);
      if(!byURL.has(link)||byURL.get(link).score<score)byURL.set(link,{title,url:link,score,listed:listed||file,collapsed});
    }
    return [...byURL.values()].sort((a,b)=>b.score-a.score).slice(0,12);
  }
  function parse(raw,url,check,spec){
    const data=scan(typeof raw==='string'?raw:''),query=queries(check);
    const out={kind:'page',format:'HTML',title:data.title,columns:[],rows:[],flags:[],matches:[],links:[]};
    if(data.locked){
      out.accessRestricted=true;
      out.flags.push('页面提示登录、验证或访问错误，未提取数据');
      return out;
    }
    for(const k of ['published','updated']){
      const stamps=Array.from(data.dates[k]);
      if(stamps.length===1)out[k]=stamps[0];
      if(stamps.length>1)out.flags.push(k==='published'?'页面标注了多个发布日期，请核对原文版本。':'页面更新日期不一致。');
    }
    Object.assign(out,proofPlan.quoted(data.title+'\0'+data.visible,check));
    const links=related(data,url,query,spec);
    out.links=links.map(({title,url})=>({title,url}));
    const budget={left:limits.slots};
    let best=null,bestScore=-1,ambiguous=false,readable=0;
    for(const t of data.tables){
      const parsed=readTable(t,budget,query);
      if(budget.left<0)break;
      if(!parsed)continue;
      readable++;
      const {score,matches}=rank(parsed,query);
      if(score>bestScore){best={...parsed,matches};bestScore=score;ambiguous=false}
      else if(score===bestScore&&!same(best,parsed))ambiguous=true;
    }
    if(data.cut||budget.left<0)out.flags.push('网页截断或含未闭合的表格，仅检查范围内的完整表格');
    if(best&&!ambiguous){
      if(readable>1)out.flags.push('网页有多张表，仅列出与核验条件最相关的一张，未拼接其他表格');
      return {...out,...best,kind:'rows',title:out.title||best.section,flags:[...out.flags,...best.flags]};
    }
    if(ambiguous)out.flags.push('多张表与核验条件同样匹配，需确认具体表名');
    else if(links.filter(l=>l.listed).length>=2||links.length>1&&/(?:目录|名录|索引|年鉴|列表|公报|catalog|index|datasets?\b|data tables)/i.test(data.title))out.kind='index';
    else if(data.tables.length)out.flags.push('表格结构或数值列不足以核验数据行');
    if(links.some(l=>l.collapsed))out.flags.push('目录含折叠项，仅读取原文链接');
    const text=words([data.title,data.visible,...links.map(l=>l.title)].join('\0'));
    out.matches=query.terms.filter(({k})=>has(text,k)).map(({q})=>q);
    return out;
  }
  return {parse,restricted};
})();
