"""Build the single page, and optionally the offline browser extension."""
import argparse
import base64
import gzip
import json
from html import escape
from pathlib import Path
import sys

WEB=Path(__file__).resolve().parent
ROOT=WEB.parent
SRC=WEB/"src"
sys.path.insert(0,str(ROOT/"skill/scripts"))
from atlas_data import dataset,read,ASSETS


def build(extension=None,site=None):
    db=dataset()
    db['course']=json.loads((ASSETS/'course.json').read_text(encoding="utf-8"))
    db['courseColumns']=json.loads((ASSETS/'course_columns.json').read_text(encoding='utf-8'))
    db['proofSpec']=json.loads((ASSETS/'course_proof.json').read_text(encoding='utf-8'))
    db['publicFields']=json.loads((ASSETS/'course_public_fields.json').read_text(encoding='utf-8'))
    db['verifySpec']=json.loads((ASSETS/'course_verify.json').read_text(encoding='utf-8'))
    db['courseReview']=json.loads((ASSETS/'course_review.json').read_text(encoding="utf-8"))
    vendor=WEB/"vendor/pdfjs"
    def binary(name):
        return base64.b64encode(gzip.compress((vendor/name).read_bytes(),compresslevel=9,mtime=0)).decode("ascii")
    blob=gzip.compress((ASSETS/"series.json").read_bytes(),compresslevel=7,mtime=0)
    observations=base64.b64encode(blob).decode()
    data=json.dumps(db,ensure_ascii=False,separators=(",",":")).replace("<",r"\u003c")
    # Stream a working textarea before the full styles and data, even on hosts
    # without compression. Keep the static and offline pages self-contained.
    base,rest=read(SRC/"style.css").split("/* After opening form */",1)
    opening=read(SRC/"opening.js")+"\n"+read(SRC/"frame.js")
    html=read(SRC/"index.html").replace("@@OPENING_STYLE@@",base+"\n"+read(SRC/"opening.css"))
    html=html.replace("@@OPENING_SCRIPT@@",opening)
    styles=[rest,read(SRC/"course.css"),read(SRC/"range.css")]
    html=html.replace("@@PDFJS@@",binary("pdf.min.mjs")).replace("@@PDFWORKER@@",binary("pdf.worker.min.mjs"))
    html=html.replace("@@PDFLICENSE@@",escape(read(vendor/"LICENSE")))
    script="\n".join(read(SRC/(p+".js")) for p in ("icons","paths","engine","sourcing","probe","retrieval","registry","local","guide","analytics","files","charts","tools","remember","effort","evidence","sample","phone","model","thread","design-check","given","research","plan","course-core","course-io","course-image","course-intake","citations","course-sheet","course-review","course-columns","source-check","source-data","source-view","proof-plan","proof-json","proof-distributions","proof-html","proof-pdf","proof-files","proof-audit","proof-discover","proof-run","proof-dialogue","proof-check","course-output","course-progress","course-bridge","course-outline","course-result","course-view","proof-view","course","app"))
    shared=SRC
    if (shared/"trial.js").is_file():
        script=read(shared/"trial.js")+"\n"+read(SRC/"feedback.js")+"\n"+script
        styles.extend((read(shared/"trial.css"),read(SRC/"feedback.css")))
    html=html.replace("@@STYLE@@","\n".join(styles))
    # Both pages and offline builds share the observation/coverage evaluator.
    coverage=SRC/"coverage.js"
    script=script.replace("const modelSession=(()=>{",read(coverage)+chr(10)+"const modelSession=(()=>{",1)
    if "</script" in script.lower() or "</script" in opening.lower():
        raise ValueError("Inline closing tag in JS")
    html=html.replace("@@DATA@@",data).replace("@@SCRIPTS@@",script)
    html=html.replace("@@LICENSE@@",escape(read(ROOT.parent/"LICENSE"))).replace("@@CAMPUS@@",read(SRC/"campus.svg"))
    if site is not None:
        site.mkdir(parents=True,exist_ok=True)
        published=html.replace("@@SERIES@@","")
        # Both routes load the same app. Switching tabs requires no document navigation.
        homepage=published.replace("<title>鹭问 · 课程作业</title>",'<meta name="luwen-downloads" content="1"><title>鹭问 · 研究助手</title>',1)
        (site/"index.html").write_text(homepage,encoding="utf-8",newline="\n")
        (site/"course").mkdir(parents=True,exist_ok=True)
        (site/"course"/"index.html").write_text(published.replace("<title>",'<meta name="course-preview" content="1"><title>',1),encoding="utf-8",newline="\n")
        (site/"series.bin").write_bytes(blob)
        form=read(SRC/'feedback.html').replace('@@CSS@@',read(SRC/'style.css')+'\n'+read(SRC/'feedback.css'))
        form=form.replace('@@CLIENT@@',read(SRC/'trial.js')+'\n'+read(SRC/'feedback.js'))
        (site/'feedback.html').write_text(form,encoding='utf8',newline='\n')
        (site/'manage.html').write_text(read(SRC/'manage.html'),encoding='utf8',newline='\n')
        print("Static index",(site/"index.html").stat().st_size,"Data",len(blob))
    html=html.replace("@@SERIES@@",observations)
    out=ROOT.parent/"dist"/"index.html"
    out.parent.mkdir(exist_ok=True)
    preview=html.replace("<title>",'<meta name="course-preview" content="1"><title>',1)
    (out.parent/"course").mkdir(exist_ok=True)
    (out.parent/"course"/"index.html").write_text(preview,encoding="utf-8",newline="\n")
    html=html.replace("<title>鹭问 · 课程作业</title>","<title>鹭问 · 研究助手</title>",1)
    out.write_text(html,encoding="utf-8",newline="\n")
    print("Sources",len(db["sources"]),"Bytes",out.stat().st_size)
    if extension is not None:
        extension.mkdir(parents=True,exist_ok=True)
        for path in (vendor/"pdf.min.mjs",vendor/"pdf.worker.min.mjs"):
            (extension/path.name).write_bytes(path.read_bytes())
        external=html.replace(binary("pdf.min.mjs"),"").replace(binary("pdf.worker.min.mjs"),"")
        external=external.replace('<script id="opening-script">'+opening+'</script>','<script src="opening.js"></script>',1)
        (extension/"opening.js").write_text(opening,encoding="utf-8")
        content,inline=external.rsplit("<script>",1)
        js,after=inline.split("</script>",1)
        (extension/"index.html").write_text(content+'<script src="app.js"></script>'+after,encoding="utf-8")
        (extension/"app.js").write_text(js+"\n"+read(WEB/"extension"/"receive.js"),encoding="utf-8")
        for icon in (WEB/"extension").glob("icon*.png"):
            (extension/icon.name).write_bytes(icon.read_bytes())
        for name in ("manifest.json","background.js","安装说明.txt"):
            (extension/name).write_text(read(WEB/"extension"/name),encoding="utf-8")


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--extension",type=Path)
    parser.add_argument("--site",type=Path)
    args=parser.parse_args()
    build(args.extension,args.site)
