from pathlib import Path
import subprocess, sys, os
from zipfile import ZipFile
root=Path(__file__).resolve().parent
os.chdir(root)
commands=[['node','build.cjs'],['node','qa.cjs'],*[[ 'node',str(f)] for f in sorted(Path('.').glob('0*/test.cjs'))],['node','review-business.cjs'],['node','review-inputs.cjs','--browser'],*[[ 'node',str(f)] for f in sorted(Path('.').glob('review-*.cjs')) if f.name not in ('review-business.cjs','review-inputs.cjs')],[sys.executable,'-X','utf8','smoke.py']]
commands.append(['node','04-Trace/test-history.cjs'])
commands.insert(1,[sys.executable,'example.py'])
for command in commands:
 if command[1] in ('review-metric5.cjs','review-portable8.cjs'):command.append('--browser')
commands.append([sys.executable,'-X','utf8','smoke5.py'])
commands.append([sys.executable,'-X','utf8','smoke6.py'])
commands.append([sys.executable,'-X','utf8','smoke7.py'])
commands.append([sys.executable,'-X','utf8','smoke8.py'])
if '--chrome' in sys.argv:
 commands.append([sys.executable,'-X','utf8','smoke8.py','chrome'])
with open('checks.txt','w',encoding='utf8') as f:
 for command in commands:
  print(' '.join([Path(command[0]).name]+command[1:]),file=f)
  r=subprocess.run(command,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,encoding='utf8')
  print(r.stdout,end='',flush=True)
  print(r.stdout,file=f)
  r.check_returncode()
subprocess.run([sys.executable,'package.py'],check=True)
for d in [Path('.'),*sorted(Path('.').glob('0*-*'))]:
 name=d.name or 'YC-Lab'
 with ZipFile(Path('..')/(name+'.zip')) as z:
  for page in d.rglob('index.html'):
   assert z.read(page.as_posix())==page.read_bytes()
   if page.parent!=Path('.'):assert 'v0.8' in page.read_text(encoding='utf8')
print('6 packages verified against tested pages.')
