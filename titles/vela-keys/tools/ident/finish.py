"""Carry the light from the passing Manta across the original Cloak artwork."""
from pathlib import Path
from PIL import Image,ImageFilter
import numpy as np
import subprocess,sys

out=Path(sys.argv[1])
def smooth(v):
    v=np.clip(v,0,1)
    return v*v*(3-2*v)
def master(start,count):
    data=subprocess.check_output(['ffmpeg','-v','error','-ss',str(start),'-i','slate/intro.mp4',
        '-vf','crop=1000:240:460:420','-frames:v',str(count),'-pix_fmt','rgb24','-f','rawvideo','-'])
    return np.frombuffer(data,np.uint8).reshape(count,240,1000,3)
art=master(2.8,1)[0].astype('f')
blinks=master(3,18)
mask=smooth((art[:,:,0]-33)/184)
# Keep the face opaque, including the original animated eye pixels.
j,i=np.mgrid[:240,:1000]
mask[(i-489)**2+(j-95)**2<58**2]=1
matte=Image.fromarray(np.uint8(255*mask))
halo=np.asarray(matte.filter(ImageFilter.GaussianBlur(23)),dtype='f')/255
rng=np.random.default_rng(43)
h,w=405,960
y,x=np.mgrid[:h,:w].astype('f')
x=x/w-.5
y=y/h-.47
# Wet road highlights from the chase, progressively pulled out of focus.
def plate(f):
    return Image.open(out/f'{f:04}.ppm')
road=np.array(plate(120).resize((w,h)).filter(ImageFilter.GaussianBlur(5)),dtype='f')
road*=smooth((y[:,:,None]-.12)*4)*.24
grain=rng.normal(0,1,(h,w)).astype('f')
for f in range(153,283):
    t=(f-153)/30
    fade=1-smooth((t-3.68)/.62)
    pos=.83-1.76*t
    # A moving practical crosses the lens. A second, cooler spill recedes.
    bg=road*(1-smooth(t/2.35))
    bg+=np.array([5,8,13],dtype='f')*(1-.89*(x*x+y*y))[:,:,None]
    for a,c,d,power in [(pos,[255,36,7],.009,1.1),(.91-.88*t,[42,99,220],-.044,.46)]:
        dx=x-a
        dy=y-d+.033*x
        light=.37*np.exp(-6*dx*dx-8*dy*dy)+.57*np.exp(-11*dx*dx-1450*dy*dy)
        light+=1.25*np.exp(-52*dx*dx-180*dy*dy)+.85*np.exp(-3*dx*dx-30000*dy*dy)
        bg+=light[:,:,None]*np.array(c,dtype='f')*power
    bg+=np.roll(grain,37*f,0)[:,:,None]*1.3
    pic=Image.fromarray(np.uint8(np.clip(bg,0,255))).resize((1920,810),Image.Resampling.BILINEAR)
    if f<165:
        pic=Image.blend(plate(f),pic,float(smooth(t/.38)))
    # Follow the departing tail light from right to left. Hold registration
    # on the artwork throughout the original double blink.
    reveal=smooth((i/1000+1.8*t-.91)/.61).astype('f')
    fg=art.copy()
    k=f-228
    if 0<=k<len(blinks):
        fg[68:119,452:527]=blinks[k,68:119,452:527]
    panel=np.asarray(pic.crop((460,286,1460,526)),dtype='f')
    panel+=halo[:,:,None]*reveal[:,:,None]*np.array([14,9,7])
    alpha=(mask*reveal)[:,:,None]
    final=panel*(1-alpha)+fg*alpha
    pic.paste(Image.fromarray(np.uint8(np.clip(final,0,255))),(460,286))
    if fade<1:
        pic=Image.blend(Image.new('RGB',pic.size),pic,float(fade))
    pic.save(out/f'finish{f:04}.ppm')
