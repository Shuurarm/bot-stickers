from PIL import Image, ImageDraw, ImageFont
import os
W,H=1080,1920
BG=(13,17,23); GREEN=(37,211,102); WHITE=(240,246,252); GRAY=(139,148,158); BOX=(22,27,34)
def font(sz,bold=True):
    p='/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf' if bold else '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'
    return ImageFont.truetype(p,sz)
def wrap(d,text,f,maxw):
    words=text.split(); lines=[]; cur=''
    for w in words:
        t=(cur+' '+w).strip()
        if d.textlength(t,font=f)<=maxw: cur=t
        else: lines.append(cur); cur=w
    if cur: lines.append(cur)
    return lines
scenes=[
 ("Bot de stickers\ncon sonido 🔊","En Termux, gratis,\nen tu propio teléfono",None),
 ("Paso 1","Instala Termux\ndesde Play Store",None),
 ("Paso 2","Pega este comando\nen Termux:","pkg update -y &&\npkg install -y git"),
 ("Paso 3","Clona el bot\n(repo público):","git clone https://github.com/\nShuurarm/bot-stickers.git"),
 ("Paso 4","Entra y arranca.\nLa 1ª vez instala\ntodo solo:","cd bot-stickers\nbash start.sh"),
 ("Paso 5","Elige 1) código\ny escribe el número\ndel bot con país\n(número aparte)",None),
 ("Paso 6","En WhatsApp:\nAjustes → Dispositivos\nvinculados → Vincular\ncon número → código",None),
 ("Paso 7","Escribe tu número\npersonal como dueño",None),
 ("¡A probarlo!",".menu  comandos\n.s  foto → sticker\n.ss  video → sticker\n      con sonido 🔊",None),
 ("Listo ✅","Se actualiza solo\ndesde GitHub.\nUsa número aparte\ny sin spam.",None),
]
os.makedirs(os.path.expanduser('~/workspace/bot-stickers/tutorial/slides'),exist_ok=True)
for i,(title,body,cmd) in enumerate(scenes):
    img=Image.new('RGB',(W,H),BG); d=ImageDraw.Draw(img)
    d.rounded_rectangle([60,120,W-60,300],40,fill=BOX)
    d.text((100,165),f"{i+1} / {len(scenes)}",font=font(54),fill=GREEN)
    y=420
    for line in title.split('\n'):
        d.text((80,y),line,font=font(96),fill=WHITE); y+=118
    y+=50
    for line in body.split('\n'):
        d.text((80,y),line,font=font(64,False),fill=GRAY); y+=84
    if cmd:
        y+=60; lines=cmd.split('\n')
        d.rounded_rectangle([60,y,W-60,y+90*len(lines)+70],32,fill=(0,0,0),outline=GREEN,width=4)
        d.text((100,y+35),"$",font=font(52),fill=GREEN)
        yy=y+35
        for line in lines:
            d.text((160,yy),line,font=font(46),fill=WHITE); yy+=90
    d.text((80,H-170),"TT:Shuritx · github.com/Shuurarm/bot-stickers",font=font(40,False),fill=GRAY)
    img.save(os.path.expanduser(f'~/workspace/bot-stickers/tutorial/slides/{i:02d}.png'))
print('slides ok')
