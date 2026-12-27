"""Build a local marketplace for Codex and Claude Code without invoking either client."""
import argparse
import json
import os
from pathlib import Path
import shutil

ROOT = Path(__file__).resolve().parents[1]
SKILL = ROOT / ".agents/skills/research-database-catalog"
VERSION = "3.0.0-course.17"


def emit(path, document):
    path.parent.mkdir(exist_ok=True,parents=True)
    path.write_text(json.dumps(document, ensure_ascii=False, indent=2)+"\n", encoding="utf-8",newline="\n")


def build(target, platform):
    if target.exists() and any(target.iterdir()):
        raise ValueError("Choose a new, empty marketplace directory.")
    plugin = target / "plugins/luwen-course"
    skill = plugin / "skills/research"
    for folder in ("scripts","assets","references","agents"):
        for p in sorted((SKILL/folder).glob("*")):
            if not p.is_file() or p.suffix not in {".py",".json",".jsonl",".tsv",".md",".yaml"}:
                continue
            if p.name.startswith(("research_projects.","research_matches.")):
                raise ValueError("Do not bundle project data.")
            dst=skill / folder / p.name
            dst.parent.mkdir(parents=True,exist_ok=True)
            if p.suffix==".yaml":
                dst.write_text(p.read_text(encoding="utf-8-sig").replace("$research-database-catalog","$research"),encoding="utf-8")
            else:
                shutil.copyfile(p,dst)
    # One set of data, parsing and audit rules, bundled without a JS package manager.
    shared=("course-sheet","proof-plan","proof-json","proof-distributions","proof-html","proof-pdf","proof-files","proof-audit","proof-discover","proof-run","proof-dialogue","proof-check")
    paths=[ROOT/"web"/"src"/(name+".js")for name in shared]+[SKILL/"scripts/node-proof.cjs"]
    (skill/"scripts/course-evidence.cjs").write_text("\n".join(f.read_text(encoding="utf8")for f in paths),encoding="utf8",newline="\n")
    # PDF.js runs locally, in a separate thread with no host credentials.
    shutil.copyfile(ROOT/'web/src/proof-pdf.js',skill/'scripts/proof-pdf-worker.cjs')
    (skill/'scripts/pdfjs').mkdir(parents=True,exist_ok=True)
    for name in ('pdf.min.mjs','pdf.worker.min.mjs','LICENSE'):
        shutil.copyfile(ROOT/'web/vendor/pdfjs'/name,skill/'scripts/pdfjs'/name)
    text=(SKILL/"SKILL.md").read_text(encoding="utf-8-sig")
    (skill/"SKILL.md").write_text(text.replace("name: research-database-catalog","name: research",1),encoding="utf8",newline="\n")
    shutil.copyfile(ROOT/"LICENSE",plugin/"LICENSE")
    shutil.copyfile(ROOT/"scripts/PLUGIN.md",plugin/"README.md")
    short="从课程要求或研究问题出发，核对材料与样本，分配任务并复算结果。"
    common=dict(name="luwen-course",version=VERSION,description=short,license="MIT",author={"name":"LuWen contributors"})
    binary="py" if platform=="windows" else "python3"
    flags=(["-3.12"] if platform=="windows" else [])+["-B","-X","utf8"]
    relative="skills/research/scripts/mcp_server.py"
    emit(plugin/".codex-plugin/plugin.json",dict(**common,skills="./skills/",
        mcpServers="./codex-mcp.json",requires_local_executor=True,
        interface=dict(displayName="鹭问 · 课程项目",shortDescription=short,longDescription=short,
                       category="Productivity",defaultPrompt=["先根据我的作业要求独立设计方案，再逐项核对要求、数据字段与小组分工。"])))
    emit(plugin/"codex-mcp.json",{"mcpServers":{"luwen-course":dict(command=binary,args=[*flags,relative,"--allow-public-data"],cwd=".")}})
    spec=json.loads((SKILL/"assets/course_verify.json").read_text(encoding="utf8"))
    evidence=json.loads((SKILL/"assets/course_proof.json").read_text(encoding="utf8"))
    hosts=sorted(set(evidence["hosts"]+spec["hosts"]+spec["soda"]+["api.worldbank.org","api.us.socrata.com","ourworldindata.org","fred.stlouisfed.org"]))
    emit(plugin/".claude-plugin/plugin.json",dict(**common,network={"hosts":hosts},mcpServers={"luwen-course":dict(
        command=binary,args=[*flags,"${CLAUDE_PLUGIN_ROOT}/"+relative,"--allow-public-data"])}))
    shutil.copyfile(ROOT/"scripts/luwen.png",plugin/".claude-plugin/icon.png")
    emit(target/".claude-plugin/marketplace.json",dict(name="luwen-course-lab",description=short,owner={"name":"LuWen contributors"},
        plugins=[dict(name="luwen-course",source="./plugins/luwen-course",description=short,version=VERSION)]))
    emit(target/".agents/plugins/marketplace.json",dict(name="luwen-course-lab",interface={"displayName":"鹭问 · 课程项目"},
        plugins=[dict(name="luwen-course",source=dict(source="local",path="./plugins/luwen-course"),
            policy=dict(installation="AVAILABLE",authentication="ON_INSTALL"),category="Productivity")]))
    print("Built",platform,VERSION)


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("target",type=Path)
    parser.add_argument("--platform",choices=["windows","posix"],default="windows" if os.name=="nt" else "posix")
    args=parser.parse_args()
    build(args.target,args.platform)
