from pathlib import Path
from zipfile import ZipFile,ZIP_DEFLATED
root=Path('.')
def archive(name,files):
 dest=Path('..')/(name+'.zip')
 with ZipFile(dest,'w',ZIP_DEFLATED) as z:
  for f in files:z.write(f,f.as_posix())
 with ZipFile(dest) as z:
  assert z.testzip() is None and all('copilot/' not in f.lower() for f in z.namelist())
  print(name,len(z.namelist()),dest.stat().st_size)
for d in sorted(root.glob('0*-*')):
 files=[d/'index.html',d/'README.md',*d.glob('sample-*'),*d.glob('perf-*.csv')]
 if d.name!='03-Scrub':files.append(root/'PapaParse-LICENSE.txt')
 if d.name=='02-Metric':files.extend([d/'metric-example.xlsx',d/'ExcelJS-LICENSE.txt'])
 if d.name=='03-Scrub':files.extend([d/'privacy-guard.vsix',d/'vscode/README.md'])
 if d.name=='04-Trace':files.extend([d/'cli.cjs',d/'app.js',d/'CI.md',d/'trace-ci.yml.example',d/'history.js',d/'test-history.cjs',*d.glob('otlp-*.json'),root/'runtime.js',root/'papaparse.min.js'])
 archive(d.name,files)
archive('YC-Lab',[p for p in root.rglob('*') if p.is_file() and not any(x.startswith('.') or x=='__pycache__' for x in p.parts)])
