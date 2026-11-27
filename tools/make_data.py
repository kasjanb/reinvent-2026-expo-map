import json,re,pdfplumber
R=json.load(open('raw2.json'))
K=0.65; CY=120
FIX={'1240':'AI/R Compass UOL','1321':'DeepCleer Technology Corporation','1533':'Miracle Software Systems, Inc.','1775':'Softchoice, a World Wide Technology co',
'1818':'Aikido Security','1819':'Infino AI','1856':'Apono, now part of 1Password','1875':'TD SYNNEX','1982':'JIG-SAW Inc.','2002':'GeekWire','2032':'SHI International Corp.',
'2133':'Siemens Digital Industries Software','612':'Miggo Security','842':'Credera, an Omnicom Consultancy','356':'O’Reilly','1085':'Concierto by Trianz','A17':'Resolve AI'}
AWS={'111','180','752','980','1402','1686','A32','A33'}
out=[];seen=set()
for o in R:
    num=o['num']; name=o['name']
    if num is None: num='111'; name='Industry Zone'
    name=FIX.get(num,name)
    assert num not in seen, num; seen.add(num)
    p=[(round(x*K,1),round((y-CY)*K,1)) for x,y in o['poly']]
    xs=[a for a,b in p]; ys=[b for a,b in p]
    b={'number':num,'name':name,'x':min(xs),'y':min(ys),'width':round(max(xs)-min(xs),1),'height':round(max(ys)-min(ys),1),'points':[v for pt in p for v in pt]}
    b['type']='hold' if name=='HOLD' else 'aws' if num in AWS else 'room' if num[0]=='A' else 'exhibitor'
    area=abs(sum(p[i][0]*p[(i+1)%4][1]-p[(i+1)%4][0]*p[i][1] for i in range(4)))/2
    if area<0.8*b['width']*b['height']:
        b['irregular']=True
    out.append(b)
json.dump(out,open('booths.json','w'),ensure_ascii=False,separators=(',',':'))
print(len(out), min(b['w'] for b in out), min(b['h'] for b in out))
# landmarks
F='/mnt/user-data/uploads/AWSREINVENT2026_HallA_1795724123240.pdf'
pg=pdfplumber.open(F).pages[0]
S=5954/503.55751974156505; OX,OY=144.2212401292175,104.75
polys=[c['pts'] for c in pg.curves]
def inside(pt,poly):
    x,y=pt; c=False
    for i in range(len(poly)-1):
        (x1,y1),(x2,y2)=poly[i],poly[i+1]
        if (y1>y)!=(y2>y) and x < (x2-x1)*(y-y1)/(y2-y1)+x1: c=not c
    return c
left=[ch for ch in pg.chars if not any(inside(((ch['x0']+ch['x1'])/2,(ch['top']+ch['bottom'])/2),p) for p in polys)]
labels=['Level 2 Expo','Exhibitor Services Desk','Premium Meeting Rooms','Premium Meeting Rooms','Premium Meeting Rooms','Walkway to Caesars Forum','Walkway to Caesars Forum','Walkway to Caesars Forum','Access to Caesars Forum Walkway','Access to Caesars Forum Walkway','Expo Entrance/Exit','Sponsor Access Path','Sponsor Access Path','Escalators to Hall G','Meeting Room Center','Hall C Entrance','SWAG','Egress from Keynote','Premium Meeting Rooms']
i=0; L=[]
for lab in labels:
    s='';cs=[]
    while s.replace(' ','')!=lab.replace(' ','') and i<len(left):
        s+=left[i]['text']; cs.append(left[i]); i+=1
    assert s.replace(' ','')==lab.replace(' ',''),(lab,s)
    if lab=='Level 2 Expo': continue
    cs=[c for c in cs if c['text'].strip()]
    x0=min(c['x0'] for c in cs);x1=max(c['x1'] for c in cs);y0=min(c['top'] for c in cs);y1=max(c['bottom'] for c in cs)
    m=cs[0]['matrix']; import math
    ang=round(math.degrees(math.atan2(m[1],m[0])))
    fs=cs[0]['size']*S*K
    L.append({'text':lab,'x':round(((x0+x1)/2-OX)*S*K,1),'y':round((((y0+y1)/2-OY)*S-CY)*K,1),'rotate':-ang,'size':round(fs,1)})
    print(L[-1])
json.dump(L,open('marks.json','w'))
