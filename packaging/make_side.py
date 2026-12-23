"""Kurulum penceresinin yan görseli: lacivert zemin, nokta ızgara, dikey bir devre hattı."""
import os
from io import BytesIO
from PIL import Image
from playwright.sync_api import sync_playwright
here=os.path.dirname(os.path.abspath(__file__)); T=os.path.join(here,'../ui/node_modules/@tabler/icons/icons/outline')
def inner(n):
    s=open(f'{T}/{n}.svg').read(); return s[s.index('>',s.index('<svg'))+1:s.rindex('</svg>')]
logo=open(os.path.join(here,'../ui/src/icon.svg')).read()
parts=''.join(f'<g transform="translate(82 {y}) rotate(90) scale(1.9) translate(-12 {-ax})">{inner(n)}</g>' for n,y,ax in [('circuit-resistor',146,12),('circuit-capacitor',204,12),('circuit-motor',262,12)]).replace('<path d="M10 14v-4l2 2l2 -2v4" />','<path d="M10 14v-4l2 2l2 -2v4" transform="rotate(-90 12 12)"/>')
html=f'''<style>*{{margin:0}}body{{width:164px;height:314px;overflow:hidden;background:radial-gradient(circle at 5px 5px,#2c4a80 1px,transparent 1.2px) 0 0/10px 10px #17305c}}
.logo svg{{position:absolute;left:46px;top:26px;width:72px;height:72px;border-radius:16px}}</style>
<svg style="position:absolute;inset:0" width="164" height="314" fill="none" stroke="#dfe8f8" stroke-width="1.15" stroke-linecap="round" stroke-linejoin="round">
<g stroke-width="2.2" stroke="#8fa9d6"><path d="M82 98V127"/><path d="M82 165V185"/><path d="M82 223V243"/><path d="M82 281V314"/></g>{parts}</svg><div class="logo">{logo}</div>'''
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome'); pg=b.new_page(viewport={'width':164,'height':314},device_scale_factor=2); pg.set_content(html); png=pg.screenshot(); b.close()
Image.open(BytesIO(png)).convert('RGB').save(os.path.join(here,'build','yan.bmp')); print('ok')
