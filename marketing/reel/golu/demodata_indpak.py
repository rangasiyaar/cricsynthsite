# INTERNAL DEMO ONLY (not for paid use): India v Pakistan with real players' names on the demo simulation data
import json, re
SRC='/home/user/cricsynthsite/app/public/data/matches/estorm-v-dol-t20-benoni-2026-11-06.json'
PACK='/home/user/cricsynthsite/app/tests/fixtures/sample.pack.json'
ID='ind-v-pak-t20-dubai-2026-12-05'
A=['Abhishek Sharma','Shubman Gill','Suryakumar Yadav','Tilak Varma','Sanju Samson','Hardik Pandya','Rinku Singh','Shivam Dube','Axar Patel','Kuldeep Yadav','Varun Chakaravarthy','Jasprit Bumrah']
B=['Saim Ayub','Sahibzada Farhan','Fakhar Zaman','Salman Agha','Hasan Nawaz','Mohammad Haris','Khushdil Shah','Mohammad Nawaz','Faheem Ashraf','Shaheen Shah Afridi','Haris Rauf','Abrar Ahmed']
TEAMS={'Eastern Storm':'India','Dolphins':'Pakistan','Premier 0':'India','Premier 1':'Pakistan'}
d=json.load(open(SRC)); s=json.dumps(d)
# map each side's batting order onto the real XI in batting order (openers open, bowlers bowl)
m={}
for k,team in enumerate(d['summary']['teams']):
    xi=[n for i,n in enumerate((A,B)[k]) if i!=6]
    for j,pl in enumerate(team['players']): m[pl['name']]=xi[j]
real=list(m)
for k,v in list(TEAMS.items())+[('ESTORM','IND'),('"DOL"','"PAK"'),('estorm-v-dol-t20-benoni-2026-11-06',ID),('Willowmoore Park, Benoni','Dubai International Stadium'),('willowmoore-park','dubai-international'),('CSA T20 Challenge 2026 \\u00b7 Super Eights','T20I'),('2026-11-06','2026-12-05'),('"21:30"','"19:30"')]:
    s=s.replace(k,v)
for k,v in m.items(): s=s.replace('"'+k+'"','"'+v+'"').replace('new:'+k+'"','new:'+v+'"').replace('kn:'+k+'"','kn:'+v+'"')
for k,v in sorted(m.items(), key=lambda kv: -len(kv[0])): s=s.replace(k,v)   # names inside longer text
ROLE={'Abhishek Sharma':'AR','Shubman Gill':'BAT','Suryakumar Yadav':'BAT','Tilak Varma':'BAT','Sanju Samson':'WK','Hardik Pandya':'AR','Shivam Dube':'AR','Axar Patel':'AR','Kuldeep Yadav':'BOWL','Varun Chakaravarthy':'BOWL','Jasprit Bumrah':'BOWL',
 'Saim Ayub':'AR','Sahibzada Farhan':'BAT','Fakhar Zaman':'BAT','Salman Agha':'AR','Hasan Nawaz':'BAT','Mohammad Haris':'WK','Mohammad Nawaz':'AR','Faheem Ashraf':'AR','Shaheen Shah Afridi':'BOWL','Haris Rauf':'BOWL','Abrar Ahmed':'BOWL'}
dd=json.loads(s)
for v in (dd.get('fantasy') or {}).get('players',{}).values():
    if v.get('name') in ROLE: v['role']=ROLE[v['name']]
s=json.dumps(dd)
open(f'data/{ID}.json','w').write(s)
p=open(PACK).read()
for k,v in TEAMS.items(): p=p.replace(f'"{k}"',f'"{v}"')
for t,names in (('P0',A),('P1',B)):
    for k in range(12): p=re.sub(rf'"{t}-{k}"', f'"{names[k]}"', p)
pk=json.loads(p)
ORDER_ROLE=['BAT','WK','BAT','BAT','AR','AR',None,'AR','BOWL','BOWL','BOWL','BOWL']
for t,names in (('P0',A),('P1',B)):
    for k in range(12):
        nm=names[k]
        if nm in pk['players']: pk['players'][nm]['role']=(ROLE.get(nm) if 'ROLE' in globals() and ROLE.get(nm) else ORDER_ROLE[k])
p=json.dumps(pk)
open(f'data/{ID}.pack.json','w').write(p)
left=[n for n in real if n in s]; print('real names left:', left)
print('teams in pack:', [t['name'] for t in json.loads(p)['teams']])
