from openpyxl import Workbook
from openpyxl.styles import PatternFill,Font
from pathlib import Path
import csv
p=Path('02-Metric')
w=Workbook()
w.remove(w.active)
for i,label in enumerate(['前期','本期','歷史'],1):
 s=w.create_sheet(label)
 with (p/f'sample-{i}.csv').open(encoding='utf-8-sig') as f:
  for k,row in enumerate(csv.reader(f)):
   if k:row[-1]=float(row[-1])
   s.append(row)
 s.freeze_panes='A2'
 s.auto_filter.ref=s.dimensions
 for c in s[1]:
  s.column_dimensions[c.column_letter].width=21
  c.fill=PatternFill('solid',fgColor='224677')
  c.font=Font(color='FFFFFF',bold=True)
w.save(p/'metric-example.xlsx')
