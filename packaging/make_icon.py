"""icon.svg -> partpit.ico (16-256). Küçük boylarda daha sade çizim kullanılır."""
import subprocess, sys, os, base64
from playwright.sync_api import sync_playwright
here=os.path.dirname(os.path.abspath(__file__)); out=os.path.join(here,'build')
big=open(os.path.join(here,'../ui/src/icon.svg')).read(); small=open(os.path.join(here,'icon-small.svg')).read()
sizes=[16,20,24,32,40,48,64,128,256]; files=[]
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome'); 
    for s in sizes:
        pg=b.new_page(viewport={'width':s,'height':s}); svg=small if s<=24 else big
        pg.set_content(f'<style>*{{margin:0}}svg{{display:block;width:{s}px;height:{s}px}}body{{background:transparent}}</style>{svg}')
        f=os.path.join(out,f'i{s}.png'); pg.screenshot(path=f,omit_background=True); files.append(f); pg.close()
    b.close()
args=['icotool','-c','-o',os.path.join(out,'partpit.ico')]
for s,f in zip(sizes,files): args+= (['-r',f] if s==256 else [f])
subprocess.check_call(args); print(open(os.path.join(out,'partpit.ico'),'rb').read()[:4], os.path.getsize(os.path.join(out,'partpit.ico')))
