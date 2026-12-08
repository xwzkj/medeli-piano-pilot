from pathlib import Path
import math, random
from PIL import Image, ImageDraw, ImageFilter, ImageFont

# Instrument illustration in orthographic projection, painted at 2x resolution.
random.seed(21)
S=2
im=Image.new('RGBA',(400*S,340*S)); d=ImageDraw.Draw(im)
def poly(points, color): d.polygon([(int(x*S),int(y*S)) for x,y in points],fill=color)
def line(points,color,w=1): d.line([(int(x*S),int(y*S)) for x,y in points],fill=color,width=max(1,int(w*S)))
def circ(x,y,r,color): d.ellipse(((x-r)*S,(y-r)*S,(x+r)*S,(y+r)*S),fill=color)
def gradient(pts, colors, axis='x',noise=2):
    shape=Image.new('L',im.size); ImageDraw.Draw(shape).polygon([(x*S,y*S) for x,y in pts], fill=255)
    bounds=shape.getbbox(); x0,y0,x1,y1=bounds; buf=Image.new('RGBA',(x1-x0,y1-y0)); pix=buf.load(); size=(x1-x0) if axis=='x' else (y1-y0)
    for y in range(y1-y0):
        for x in range(x1-x0):
            v=(x if axis=='x' else y)/size*(len(colors)-1); idx=int(v); r=v-idx; n=random.gauss(0,noise); pix[x,y]=tuple(max(0,min(255,int(a*(1-r)+b*r+n))) for a,b in zip(colors[idx],colors[min(idx+1,len(colors)-1)]))+(255,)
    im.paste(buf,(x0,y0),shape.crop(bounds))
# Soft contact shadow.
shadow=Image.new('RGBA',im.size); sd=ImageDraw.Draw(shadow); sd.ellipse((95*S,273*S,338*S,310*S),fill=(0,13,10,140)); im.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(10*S)))
# Front / side cabinet, front panel slopes away from the viewer at the top.
for x,y in [(113,277),(238,294),(287,266)]:
    poly([(x-7,y-4),(x+9,y-2),(x+8,y+10),(x-5,y+9)],'#15221e'); line([(x-5,y+8),(x+7,y+9)],'#697264',1)
front=[(156,34),(214,42),(251,287),(97,264)]; side=[(214,42),(249,27),(301,262),(251,287)]
gradient(side,[(79,95,78),(37,56,47),(51,70,56),(26,42,35)],noise=2);gradient(front,[(65,82,65),(96,110,89),(74,92,73),(45,64,51)],noise=1.9)
poly([(156,34),(186,20),(249,27),(214,42)],'#82917b');line([(157,34),(214,42),(249,27)],'#aab59b',1.1);line([(214,42),(251,286)],'#a0ae92',1.2)
# Inset dial face.
gradient([(161,45),(207,51),(227,208),(123,192)],[(46,55,43),(124,130,102),(67,77,59)]);gradient([(164,48),(204,54),(222,202),(129,189)],[(84,88,63),(186,184,144),(213,210,168),(143,146,110),(81,86,64)],noise=1.8)
line([(132,187),(164,49),(204,55)],'#d5d6b1',1);poly([(182,55),(184,55),(182,193),(173,192)],'#4b5544')
font=ImageFont.truetype('C:/Windows/Fonts/consola.ttf',6*S)
for i in range(30):
    t=i/31; y=65+121*t; w=6+8*t; x=182-4*t
    line([(x-w,y-1),(x-1,y+.6)],'#657057',.7);line([(x+2,y+1),(x+w,y+2.2)],'#657057',.7)
    if i%4==0: d.text(((x+w+2)*S,(y-3)*S),str(208-i*5),font=font,fill='#515a44')
# Lower door, brass cap and base mouldings.
gradient([(122,198),(229,213),(235,260),(111,243)],[(83,99,79),(104,117,94),(68,84,67)]);line([(111,244),(235,261),(229,213)],'#485b49',1)
for dy in [0,3]:line([(99,254+dy),(249,276+dy),(299,252+dy)],'#87957c' if dy==0 else '#334b3c',1)
gradient([(97,259),(250,281),(251,289),(96,267)],[(54,72,59),(90,105,87),(51,67,55)]);poly([(250,281),(299,256),(301,264),(251,289)],'#354b3d');line([(97,259),(250,281),(299,256)],'#9aa58a',1.2)
# Lacquered nameplate.
poly([(157,218),(197,224),(198,235),(155,229)],'#40523f');line([(157,218),(197,224)],'#b3ad83',.65)
for j,l in enumerate([14,22,14]):line([(176-l/2,222+j*2),(176+l/2,222+j*2+l*.14)],'#c5c19e',.7)
# Brass pendulum at an expressive angle, with a bevelled sliding weight.
a=(176,199); b=(266,51); vx=b[0]-a[0]; vy=b[1]-a[1]; ln=math.hypot(vx,vy); nx=-vy/ln; ny=vx/ln
def pt(t,n):return (a[0]+vx*t+nx*n,a[1]+vy*t+ny*n)
line([pt(0,2.5),pt(1,2.5)],'#343e30',4);line([a,b],'#a29b70',3.8);line([pt(0,-1),pt(1,-1)],'#e8e1b3',1.35)
poly([pt(.57,-10),pt(.57,10),pt(.68,6),pt(.68,-6)],'#ada472');poly([pt(.57,-10),pt(.57,3),pt(.68,1),pt(.68,-6)],'#e5dbab');line([pt(.57,-10),pt(.57,10)],'#726f51',1.5);line([pt(.64,-6),pt(.64,6)],'#b4ac86',1)
circ(176,199,6.8,'#394b3a');circ(175,198,5,'#bbb890');circ(174,197,3,'#dedbb2');line([(172,198),(176,196)],'#6b7054',1)
# Winding key on the side panel.
line([(274,216),(294,213)],'#b6b394',4);line([(295,206),(296,220)],'#a8a88b',3);circ(295,205,3.5,'#cecaac');circ(296,221,3.5,'#aaa98b')
out=Path('public/art/metronome.webp');out.parent.mkdir(parents=True,exist_ok=True);im.save(out,quality=94,method=6)
