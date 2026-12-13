from pathlib import Path
from subprocess import run
from PIL import Image, ImageDraw, ImageFont
import sys
folder=Path(sys.argv[1])
for i,name in enumerate(['moonwake','brinebird','sunspoke','sawgrass']):
    f=folder/f'sign{i}.png'
    run(['inkscape',f'signs/{name}.svg','-w','512','-o',str(f)],check=True,capture_output=True)
    im=Image.open(f).convert('RGB').resize((256,256))
    (folder/f'sign{i}.rgb').write_bytes(im.tobytes())
for i,title in enumerate(['MOTEL','VELVET']):
    im=Image.new('RGB',(128,512),'#130f22')
    pen=ImageDraw.Draw(im)
    pen.rounded_rectangle((6,6,120,506),23,outline='#f53162',width=5)
    face=ImageFont.truetype('DejaVuSans-Bold.ttf',68)
    for j,char in enumerate(title):
        pen.text((64,20+(j+.5)*463/len(title)),char,font=face,fill=['#75ffff','#fd7398'][i],anchor='mm')
    (folder/f'sign{i+4}.rgb').write_bytes(im.resize((256,256)).tobytes())
plate=Image.new('RGB',(512,160),'#e4dcbb')
pen=ImageDraw.Draw(plate)
pen.rectangle((0,0,512,40),fill='#13595a')
pen.text((256,20),'V E L A   K E Y S',font=ImageFont.truetype('DejaVuSans-Bold.ttf',32),anchor='mm',fill='#f6d373')
pen.text((256,102),'VK  •  807',font=ImageFont.truetype('DejaVuSans-Bold.ttf',93),anchor='mm',fill='#10252c')
for x in [22,490]:
    pen.ellipse((x-6,14,x+6,26),fill='#282628')
(folder/'sign6.rgb').write_bytes(plate.resize((256,256)).tobytes())
