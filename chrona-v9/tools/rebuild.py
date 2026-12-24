"""Run from anywhere to rebuild the UI from the unbundled JS, CSS, and HTML in this package."""
from pathlib import Path
import hashlib,re,shutil
from bundle import assemble

root=Path(__file__).resolve().parents[1]
platform=root/'platform'
app=platform/'app'
for f in ('index','lectura-ejemplo'):
    shutil.copyfile(root/'tools'/(f+'.html'),app/(f+'.html'))
assemble(app)
for page in [app/'index.html',app/'lectura-ejemplo.html',platform/'access/index.html']:
    def rev(m):
        path=m[2]
        f=platform/path.lstrip('/') if path.startswith('/') else page.parent/path
        if not f.is_file():
            return m[0]
        return m[1]+path+"?v="+hashlib.sha256(f.read_bytes()).hexdigest()[:12]+'"'
    page.write_text(re.sub(r'((?:src|href)=")([^"?]+\.(?:css|js))(?:\?v=[^"]*)?"',rev,page.read_text()))
print("Interfaz V9 actualizada.")
