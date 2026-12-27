"""Build the course experiment into dist using Python 3.12 only. No network or install steps."""
from pathlib import Path
import os,sys,tempfile,zipfile,shutil,hashlib
base=Path(__file__).resolve().parent
sys.path[:0]=[str(base/'src/scripts'),str(base/'src/web')]
import build,build_plugin
def archive(target,files):
 with zipfile.ZipFile(target,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=9)as z:
  for key,src in sorted(files.items()):
   info=zipfile.ZipInfo(key,date_time=(2026,12,26,0,0,0))
   z.writestr(info,src.read_bytes(),compress_type=zipfile.ZIP_DEFLATED,compresslevel=9)
 with zipfile.ZipFile(target)as z:assert z.testzip()is None
def compile_lab():
 out=base/'dist';out.mkdir(exist_ok=True)
 with tempfile.TemporaryDirectory(dir=base,prefix='make-')as d:
  temp=Path(d);ext=temp/'extension';plugin=temp/'plugin'
  build.build(extension=ext)
  shutil.copyfile(base/'src/docs/course.html',out/'鹭问-课程项目.html')
  extfiles={p.name:p for p in ext.glob('*')if p.is_file()}
  extfiles.update({'LICENSE':base/'src/LICENSE','PDFJS-LICENSE':base/'src/web/vendor/pdfjs/LICENSE'})
  archive(out/'luwen-course-extension.zip',extfiles)
  for plat in ['windows','posix']:build_plugin.build(plugin/plat,plat)
  files={p.relative_to(plugin).as_posix():p for p in plugin.rglob('*')if p.is_file()}
  files['README.md']=base/'src/scripts/PLUGIN.md'
  archive(out/'luwen-course-plugin.zip',files)
 for name in ['鹭问-课程项目.html','luwen-course-extension.zip','luwen-course-plugin.zip']:
  p=out/name;print(name,p.stat().st_size,hashlib.sha256(p.read_bytes()).hexdigest())
if __name__=='__main__':compile_lab()
