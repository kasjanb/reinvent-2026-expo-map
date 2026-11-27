import pdfplumber,json,re
F='/mnt/user-data/uploads/AWSREINVENT2026_HallA_1795724123240.pdf'
p=pdfplumber.open(F).pages[0]
S=5954/503.55751974156505; OX,OY=144.2212401292175,104.75
chars=p.chars
out=[]
def inside(pt,poly):
    x,y=pt; c=False
    for i in range(len(poly)-1):
        (x1,y1),(x2,y2)=poly[i],poly[i+1]
        if (y1>y)!=(y2>y) and x < (x2-x1)*(y-y1)/(y2-y1)+x1: c=not c
    return c
used=set()
for c in p.curves:
    poly=c['pts']
    xs=[a for a,b in poly]; ys=[b for a,b in poly]
    cs=[(i,ch) for i,ch in enumerate(chars) if min(xs)<=(ch['x0']+ch['x1'])/2<=max(xs) and min(ys)<=(ch['top']+ch['bottom'])/2<=max(ys) and inside(((ch['x0']+ch['x1'])/2,(ch['top']+ch['bottom'])/2),poly)]
    for i,_ in cs: used.add(i)
    up=[ch for _,ch in cs]
    rot=sum(1 for ch in up if not ch['upright'])>len(up)/2
    lines={}
    for ch in up:
        if rot: key=round(((ch['x0']+ch['x1'])/2)/ (max(ch['width'],0.3)*0.6))
        else: key=round(ch['bottom']/(max(ch['size'],0.3)*0.5))
        lines.setdefault(key,[]).append(ch)
    # merge adjacent keys
    keys=sorted(lines); merged=[]
    for k in keys:
        if merged and k-merged[-1][0]<=1: merged[-1][1].extend(lines[k]); merged[-1][0]=k
        else: merged.append([k,list(lines[k])])
    txt=[]
    for k,l in merged:
        if rot: l.sort(key=lambda ch:-ch['top'])
        else: l.sort(key=lambda ch:ch['x0'])
        s=''; prev=None
        for ch in l:
            if prev is not None:
                gap=(prev['top']-ch['bottom']) if rot else (ch['x0']-prev['x1'])
                if gap>0.25*ch['size'] and not s.endswith(' '): s+=' '
            s+=ch['text']; prev=ch
        txt.append(re.sub(r'\s+',' ',s).strip())
    out.append({'poly':[[round((a-OX)*S,1),round((b-OY)*S,1)] for a,b in poly[:4]],'lines':[t for t in txt if t],'rot':rot,'fill':c.get('non_stroking_color'),'stroke':c.get('stroking_color')})
json.dump(out,open('raw.json','w'),ensure_ascii=False)
print(len(out), sum(1 for o in out if not o['lines']))
for o in out[:40]: print(o['lines'],o['rot'])
import collections
print(collections.Counter(str(o['fill']) for o in out))
xs=[a for o in out for a,b in o['poly']]; ys=[b for o in out for a,b in o['poly']]
print(min(xs),max(xs),min(ys),max(ys))
# leftover text
left=[ch for i,ch in enumerate(chars) if i not in used]
print(len(left), ''.join(ch['text'] for ch in left)[:600])
