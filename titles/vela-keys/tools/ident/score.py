"""Original stereo field score. Synthesize the 5.4 s leading into the Cloak master."""

import sys
import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, sosfilt

SR=48000
R=np.random.default_rng(1174)
bus=np.zeros((int(5.4*SR),2))
sin=np.sin

def clock(sec):
    return np.arange(round(SR*sec))/SR

def osc(hz):
    return sin(2*np.pi*np.cumsum(hz)/SR)

def noise(t,low,high):
    f=butter(3,[low,high],"bandpass",fs=SR,output="sos")
    x=sosfilt(f,R.standard_normal(len(t)))
    return x/np.std(x)

def fade(t,start,end):
    f=np.clip((t-start)/(end-start),0,1)
    return f*f*(3-2*f)

def envelope(t,a,b,tail):
    return fade(t,0,a)*fade(t,b+tail,b)

def add(start,x,pan=0):
    i=round(start*SR)
    n=min(len(x),len(bus)-i)
    for ch,side in enumerate([-1,1]):
        bus[i:i+n,ch]+=(x*np.sqrt(.5+side*.49*np.clip(pan,-1,1)))[:n]

def boom(start,gain):
    t=clock(2.8)
    bend=osc(40+92*np.exp(-24*t)-10*t)
    skin=noise(t,62,220)*.3+noise(t,440,2300)*.09
    x=(np.tanh(bend*1.65)*np.exp(-t*3.6)+skin*np.exp(-t*11))
    add(start,x*fade(t,0,.006)*gain)

def gust(start,d,level,side):
    t=clock(d)
    x=t/d
    rise=fade(x,0,.7)*fade(x,1,.7)
    air=noise(t,110,545)*.64+noise(t,580,1600)*.42+noise(t,1700,7200)*rise*.26
    body=osc(63+57*rise)*.84+noise(t,35,111)*.61
    add(start,(body+.88*air*rise)*rise*level,side*sin((x-.6)*4))

def click(start,v,pos):
    t=clock(.14)
    add(start,v*fade(t,0,.0008)*(noise(t,820,9500)*np.exp(-180*t)+
        .6*noise(t,500,1400)*np.exp(-65*t)+.38*sin(t*16300)*np.exp(-41*t)),pos)

# Engine under load, gear change, then Doppler shift at the kerb.
t=clock(5.4)
rev=48+31*fade(t,0,1.08)-25*fade(t,1.04,1.23)+28*fade(t,1.21,3.8)
rev+=9*fade(t,3.9,5)-29*fade(t,5.05,5.28)+.47*noise(t,4,17)
phase=np.cumsum(rev)*np.pi*2/SR
load=1-.7*envelope(t-.97,.08,.18,.14)-.67*envelope(t-3.77,.13,.36,.95)
motor=sum(sin(phase*k+k**2)*a for k,a in [(1,.67),(2,.5),(4,.61),(6,.21),(8,.24),(12,.17),(16,.12)])
add(0,.245*load*np.tanh(motor+.27*noise(t,66,510)),.24*sin(3*t)-.6*fade(t,5,5.23))
for side in (-1,1):
    road=noise(t,45,260)+.48*noise(t,550,2600)+.21*noise(t,3100,9900)
    add(0,road*(.036+.043*load)*(.85+.15*sin(15*t+side)),side)
    pitch=920+269*sin(4.3*t+side*1.25)+28*sin(9*t)
    wail=osc(pitch)+.32*osc(2*pitch)+.15*osc(3*pitch)
    add(0,.042*wail*fade(t,.23,1.49)*fade(t,4.16,3.53),side*.67)
boom(.016,.34)
click(1.07,.21,-.5)
gust(.86,.51,.13,1)
boom(1.18,.28)
gust(2.02,.52,.108,-1)
for at in [2.90,3.30]:
    x=clock(1.14)
    snap=noise(x,520,10700)*np.exp(-62*x)+.8*noise(x,140,990)*np.exp(-19*x)
    report=(snap+.85*osc(49+153*np.exp(-39*x))*np.exp(-13*x))*fade(x,0,.0007)
    add(at,report*.77,.33)
    for dt,pan in [(.069,-.79),(.115,.88),(.201,-.35)]:
        add(at+dt,.128*report,pan)
    for side in (-1,1):
        add(at+.035,.115*noise(x,110,2400)*np.exp(-5*x),side)
gust(4.63,.76,.27,-1)
boom(5.08,.34)
bus*= (fade(t,0,.053)*fade(t,5.39,5.11))[:,None]
# The exhaust drops in pitch as the car disappears. Its lowest partial
# carries the studio hold, with a short reflection off each side of the street.
bus=np.pad(bus,((0,10*SR-len(bus)),(0,0)))
t=clock(4.88)
pitch=41.2+19*np.exp(-3.8*t)+1.6*np.exp(-t)
ring=osc(pitch)+.52*osc(pitch*2)+.26*osc(pitch*3.01)
add(5.12,.17*ring*fade(t,0,.29)*np.exp(-.69*t))
for side in (-1,1):
    distance=fade(t,0,.16)*np.exp(-1.62*t)
    trail=noise(t,60,355)*.55+noise(t,670,3300)*.24
    add(5.12,(trail+.28*osc(pitch*4.01+side*.7))*.145*distance,side*.89)
    add(5.12,.018*noise(t,140,1380)*fade(t,0,.67)*fade(t,4.4,1.5),side)
# A single low impact at the centre crossing, followed by two muted
# relay sounds on the original closed-eye frames.
boom(5.57,.49)
for at,amp in [(5.57,.24),(233/30,.064),(241/30,.049)]:
    t=clock(.32)
    wood=noise(t,215,840)*np.exp(-62*t)+.48*noise(t,1800,4600)*np.exp(-140*t)
    add(at,amp*wood*fade(t,0,.001))
    add(at+.032,-amp*.34*wood,.39)
bus*=fade(clock(10),9.88,9.02)[:,None]
wavfile.write(sys.argv[1],SR,(np.tanh(bus*1.31)*26214).astype(np.int16))
