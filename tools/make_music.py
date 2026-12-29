# 기본 배경음악을 직접 합성한다 (저작권 걱정 없는 자체 제작곡). 서버 실행에는 필요 없음.
import numpy as np, subprocess, os, json
SR=48000
OUT=os.path.join(os.path.dirname(__file__),'..','music')
f=lambda m:440*2**((m-69)/12)
rng=np.random.default_rng(7)
def piano(m,d,v):
    t=np.arange(int(SR*(d+2.2)))/SR; fr=f(m); s=np.zeros_like(t)
    for k in range(1,9):
        fk=fr*k*np.sqrt(1+0.0004*k*k)
        if fk>9000: break
        s+=np.sin(2*np.pi*fk*t+k)*(1/k**1.7)*np.exp(-t*(0.75+0.33*k)*(fr/260)**.45)
    s*=np.minimum(1,t/.006)*np.minimum(1,np.maximum(0,(d+2.2-t)/.8))
    return s*v
def box(m,d,v):
    t=np.arange(int(SR*3))/SR; fr=f(m)
    s=np.sin(2*np.pi*fr*t)*np.exp(-t*2)+.35*np.sin(2*np.pi*fr*2.01*t)*np.exp(-t*3.2)+.16*np.sin(2*np.pi*fr*5.4*t)*np.exp(-t*9)
    return s*np.minimum(1,t/.003)*np.minimum(1,(3-t)/.3)*v
def guitar(m,d,v):
    from scipy.signal import lfilter
    n=int(SR*3.2); p=SR/f(m)-.5; N=int(p); fr=p-N
    x=np.zeros(n); b=rng.uniform(-1,1,N); b=np.convolve(np.r_[b,b,b],np.ones(9)/9,'same')[N:2*N]; x[:N]=b-b.mean()
    a=np.zeros(N+3); a[0]=1; g=.4985
    a[N]-=g*(1-fr); a[N+1]-=g*(1-fr)+g*fr; a[N+2]-=g*fr
    y=lfilter([1],a,x); t=np.arange(n)/SR
    return y*2.2*np.minimum(1,(3.2-t)/.5)*v
def pad(m,d,v):
    t=np.arange(int(SR*(d+1.5)))/SR; s=sum(np.sin(2*np.pi*f(m)*(1+c)*t+i) for i,c in enumerate((-.0015,0,.0017)))+.3*np.sin(2*np.pi*f(m)*2*t)
    return s*np.minimum(1,t/1.2)*np.minimum(1,(d+1.5-t)/1.5)*v*.3
class Mix:
    def __init__(s,sec): s.n=int(SR*sec); s.b=np.zeros((s.n,2))
    def add(s,sig,at,pan=0):
        i=(int(at*SR)+np.arange(len(sig)))%s.n   # 끝이 처음으로 이어지게
        s.b[i,0]+=sig*np.cos((pan+1)*np.pi/4); s.b[i,1]+=sig*np.sin((pan+1)*np.pi/4)
def save(mix,name,wet):
    n=mix.n; L=int(SR*2.6); t=np.arange(L)/SR
    out=np.zeros_like(mix.b)
    for c in range(2):
        ir=np.convolve(rng.normal(size=L),np.ones(6)/6,'same')*np.exp(-t*2.6); ir/=np.sqrt((ir**2).sum())
        out[:,c]=mix.b[:,c]+wet*np.fft.irfft(np.fft.rfft(mix.b[:,c])*np.fft.rfft(ir,n),n)
    out*=.7/np.abs(out).max()
    out=np.tanh(out*1.25)/1.25
    subprocess.run(['ffmpeg','-loglevel','error','-y','-f','f32le','-ar',str(SR),'-ac','2','-i','-','-af','loudnorm=I=-19:TP=-2:LRA=9','-ar','48000','-b:a','160k',f'{OUT}/{name}.mp3'],input=out.astype('<f4').tobytes(),check=True)
def song(name,bpm,root,prog,mel,lead,arp,wet,beats,pat,leadv,arpv,oct=0):
    q=60/bpm; bars=len(mel); mx=Mix(bars*beats*q)
    for b in range(bars):
        ch=prog[b%len(prog)]; t0=b*beats*q; dyn=.8+.2*np.sin(np.pi*b/bars)
        for c in ch[1:]: mx.add(pad(root+c,beats*q,.10*dyn),t0,(c%5-2)*.2)
        for st,ix in pat:
            tone=ch[ix%len(ch)]+12*(ix//len(ch))
            mx.add(arp(root+tone-12,1.2*q,arpv*dyn*rng.uniform(.88,1.05)),t0+st*q+rng.uniform(0,.012),-.25)
        for st,d,n in mel[b]:
            mx.add(lead(root+n+12+oct,d*q,leadv*dyn*rng.uniform(.92,1.05)),t0+st*q+rng.uniform(0,.015),.18)
    save(mx,name,wet); print(name,round(mx.n/SR),'초')
I,V,vi,IV,ii,iii=[0,4,7],[-5,-1,2],[-3,0,4],[-7,-3,0],[-10,-7,-3],[-8,-5,-1]
# 1. 잔잔한 피아노 (4/4)
A=[[(0,1.5,4),(1.5,.5,2),(2,2,0)],[(0,1,2),(1,1,-1),(2,2,2)],[(0,1.5,4),(1.5,.5,7),(2,2,4)],[(0,1,5),(1,1,4),(2,2,0)],
   [(0,1.5,4),(1.5,.5,2),(2,2,0)],[(0,1,-1),(1,1,2),(2,2,7)],[(0,1,5),(1,1,4),(2,1,2),(3,1,0)],[(0,3,2)]]
B=[[(0,2,9),(2,1,7),(3,1,4)],[(0,3,7)],[(0,2,9),(2,1,12),(3,1,9)],[(0,3,7)],[(0,1.5,5),(1.5,.5,4),(2,2,2)],[(0,1.5,4),(1.5,.5,2),(2,2,0)],[(0,1,2),(1,1,4),(2,1,5),(3,1,2)],[(0,3.5,0)]]
A2=A[:6]+[[(0,1,5),(1,1,2),(2,2,-1)],[(0,3.5,0)]]
pr=[I,V,vi,IV,I,V,IV,V]+[IV,I,IV,I,ii,vi,V,I]+[I,V,vi,IV,I,V,V,I]
song('piano',72,60,pr,A+B+A2,piano,piano,.35,4,[(0,0),(.5,1),(1,2),(1.5,3),(2,4),(2.5,3),(3,2),(3.5,1)],.34,.17)
# 2. 산들바람 기타 (4/4)
G=[[(0,1,7),(1,.5,9),(1.5,1.5,7)],[(0,1,4),(1,.5,2),(1.5,2,4)],[(0,1,5),(1,.5,7),(1.5,1.5,9)],[(0,3,7)],[(0,1,12),(1,.5,11),(1.5,1.5,9)],[(0,1,7),(1,.5,4),(1.5,2,7)],[(0,1,5),(1,1,4),(2,2,2)],[(0,3,0)]]
H=[[(0,1.5,9),(1.5,.5,11),(2,2,12)],[(0,1,11),(1,1,7),(2,2,4)],[(0,1.5,9),(1.5,.5,7),(2,2,5)],[(0,3,4)],[(0,1.5,2),(1.5,.5,4),(2,2,5)],[(0,1,4),(1,1,7),(2,2,9)],[(0,1,7),(1,1,5),(2,1,4),(3,1,2)],[(0,3,2)]]
pr=[I,vi,IV,I,vi,iii,V,I]+[IV,iii,ii,I,ii,vi,V,V]+[I,vi,IV,I,vi,iii,V,I]
song('guitar',92,62,pr,G+H+G,guitar,guitar,.22,4,[(0,0),(.5,2),(1,3),(1.5,4),(2,1),(2.5,3),(3,4),(3.5,2)],.42,.26,oct=0)
# 3. 추억의 오르골 (3/4)
W=[[(0,1,7),(1,1,4),(2,1,7)],[(0,2,9),(2,1,7)],[(0,1,5),(1,1,2),(2,1,5)],[(0,3,4)],[(0,1,4),(1,1,7),(2,1,12)],[(0,2,11),(2,1,9)],[(0,1,7),(1,1,5),(2,1,2)],[(0,3,0)]]
X=[[(0,2,12),(2,1,9)],[(0,2,7),(2,1,4)],[(0,1,5),(1,1,7),(2,1,9)],[(0,3,7)],[(0,2,12),(2,1,14)],[(0,2,11),(2,1,7)],[(0,1,9),(1,1,7),(2,1,5)],[(0,3,2)]]
pr=[I,IV,V,I,I,iii,V,I]+[IV,I,ii,V,vi,iii,IV,V]+[I,IV,V,I,I,iii,V,I]
song('musicbox',88,65,pr,W+X+W,box,box,.4,3,[(0,0),(1,1),(1.5,3),(2,2),(2.5,4)],.34,.15,oct=0)
json.dump([{'id':'piano','name':'잔잔한 피아노','file':'piano.mp3'},{'id':'guitar','name':'산들바람 기타','file':'guitar.mp3'},{'id':'musicbox','name':'추억의 오르골','file':'musicbox.mp3'}],open(f'{OUT}/list.json','w'),ensure_ascii=False,indent=1)
