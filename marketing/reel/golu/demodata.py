# Demo match for the ad recording: made-up teams, players and ground (no real people on screen)
import json, re
SRC='/home/user/cricsynthsite/app/public/data/matches/estorm-v-dol-t20-benoni-2026-11-06.json'
PACK='/home/user/cricsynthsite/app/tests/fixtures/sample.pack.json'
ID='jag-v-nag-t20-jaipur-2026-12-05'
A=['Aarav Mehra','Kunal Desai','Sameer Kulkarni','Ishaan Sethi','Nikhil Bakshi','Dev Malhotra','Varun Grover','Pranav Khanna','Rohan Sood','Tanmay Anand','Aditya Bhalla','Harsh Tiwari']
B=['Kabir Saxena','Yash Arora','Manav Chawla','Siddharth Luthra','Omkar Pillai','Rehan Qureshi','Jatin Bhasin','Neil Mathur','Arnav Dhillon','Kartik Venkat','Mihir Sahni','Parth Goel']
TEAMS={'Eastern Storm':'Jaipur Jaguars','Dolphins':'Nagpur Nawabs','Premier 0':'Jaipur Jaguars','Premier 1':'Nagpur Nawabs'}
d=json.load(open(SRC)); s=json.dumps(d)
real=[n for n in sorted(set(re.findall(r'"name": "([^"]+)"',s))) if n not in TEAMS and not n.startswith('kn:')]
# also names inside player id strings like "new:Kabelo Sekhukhune"
real+= [n for n in set(re.findall(r'new:([^"]+)"',s)) if n not in real]
fict=A+B; m={}
for i,n in enumerate(sorted(set(real), key=len, reverse=True)): m[n]=fict[i % len(fict)] if i<len(fict) else f'Demo Player {i}'
for k,v in list(TEAMS.items())+[('ESTORM','JAG'),('"DOL"','"NAG"'),('estorm-v-dol-t20-benoni-2026-11-06',ID),('Willowmoore Park, Benoni','Pink City Oval, Jaipur'),('willowmoore-park','pink-city-oval'),('CSA T20 Challenge 2026 \\u00b7 Super Eights','Monsoon T20 Cup'),('2026-11-06','2026-12-05'),('"21:30"','"19:30"')]:
    s=s.replace(k,v)
for k,v in m.items(): s=s.replace(k,v)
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
