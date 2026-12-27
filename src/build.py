"""Build distributable packages from one source tree. Does not publish."""
import argparse
from hashlib import sha256
from importlib.util import spec_from_file_location,module_from_spec
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

HERE=Path(__file__).resolve().parent
ROOT=HERE.parent
DIST=ROOT/'dist'
sys.path[:0]=[str(HERE/'packaging'),str(HERE/'web')]
import plugin
import campus

def web():
    spec=spec_from_file_location('luwen_web',HERE/'web/build.py')
    module=module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

def archive(path, items):
    with ZipFile(path,'w',compression=ZIP_DEFLATED,compresslevel=9)as z:
        for name,src in sorted(items):
            entry=ZipInfo(name,(2026,1,1,0,0,0))
            z.writestr(entry,src.read_bytes(),compress_type=ZIP_DEFLATED,compresslevel=9)
    with ZipFile(path) as z:
        if z.testzip() or len(set(z.namelist()))!=len(z.namelist()):
            raise ValueError('Invalid package')

def files(base, prefix=''):
    return [(prefix+p.relative_to(base).as_posix(),p)for p in base.rglob('*')
            if p.is_file() and '__pycache__' not in p.parts]

def package(windows=False):
    DIST.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=DIST)as wd:
        temp=Path(wd)
        ext=temp/'extension'
        web().build(extension=ext,site=DIST/'site')
        subprocess.run(['node',str(HERE/'service/make-prompts.cjs')],check=True,cwd=ROOT)
        copy=shutil.copyfile
        copy(ROOT/'LICENSE',ext/'LICENSE')
        copy(HERE/'web/vendor/pdfjs/LICENSE',ext/'PDFJS-LICENSE')
        archive(DIST/'luwen-extension.zip',files(ext))
        archive(DIST/'luwen-web.zip',[('index.html',DIST/'index.html'),('LICENSE',ROOT/'LICENSE')])
        agent=temp/'luwen-agent'
        for platform in ('windows','posix'):
            plugin.build(agent/platform,platform)
        copy(ROOT/'docs/plugin.md',agent/'README.md')
        archive(DIST/'luwen-agent.zip',files(agent,'luwen-agent/'))
        skill=agent/'posix/plugins/luwen/skills/research'
        copy(HERE/'skill/SKILL.md',skill/'SKILL.md')
        copy(HERE/'skill/agents/openai.yaml',skill/'agents/openai.yaml')
        copy(ROOT/'LICENSE',skill/'LICENSE')
        archive(DIST/'luwen-skill.zip',files(skill,'research-database-catalog/'))
        kinds=['agent','extension','skill','web']
        if windows:
            archive(DIST/'luwen-windows.zip',campus.build(temp/'portable'))
            kinds.append('windows')
        digests={}
        for kind in kinds:
            item=DIST/f'luwen-{kind}.zip'
            digests[item.name]=sha256(item.read_bytes()).hexdigest()
        (DIST/'SHA256SUMS').write_text(''.join(f'{h}  {n}\n'for n,h in digests.items()),'ascii',newline='\n')
        print((DIST/'SHA256SUMS').read_text('ascii'))

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--windows',action='store_true',help='Also cross-compile Windows x64 using Go')
    package(parser.parse_args().windows)
