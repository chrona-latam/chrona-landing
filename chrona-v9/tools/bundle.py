"""Group small CSS and classic JS files without changing their relative paths."""
from pathlib import Path
import re

def assemble(app: Path):
    page=app/'index.html'
    html=page.read_text()
    links=list(re.finditer(r'  <link rel="stylesheet" href="(?P<path>[^"?]+\.css)(?:\?[^"]+)?">',html))
    assert len(links)>8
    def read_style(path):
        src=path.read_text()
        return re.sub(r"@import url\('([^'?]+)(?:\?[^']*)?'\);",lambda m:read_style(path.parent/m[1]),src)
    # styles.css only consists of imports from ui/. Relative URLs in that folder keep resolving.
    css='\n'.join(read_style(app/link['path'].removeprefix('/app/')) for link in links)
    (app/'ui'/'bundle-v9.css').write_text(css)
    # The guided exercise shares tokens, type, controls, and brand with the main app.
    exercise=app/'lectura-ejemplo.html'
    sample=exercise.read_text()
    sample=re.sub(r'  <link rel="stylesheet" href="styles.css">\s*<link rel="stylesheet" href="ui/real-reading.css[^"]*">',
                  '  <link rel="stylesheet" href="ui/bundle-v9.css">', sample)
    exercise.write_text(sample)
    html=html[:links[0].start()]+'  <link rel="stylesheet" href="ui/bundle-v9.css">'+html[links[-1].end():]
    first=html.index('  <script src="ui/icons.js')
    last=html.index('  <script src="app.js',first)
    scripts=re.findall(r'<script src="([^"?]+\.js)(?:\?[^"]+)?"></script>',html[first:last])
    assert 'platform-data.js' in scripts and 'ui/session-v4.js' in scripts and 'ui/reading-next.js' in scripts
    js='\n;\n'.join((app/script).read_text() for script in scripts if script!='platform-data.js')
    (app/'ui'/'bundle-v9.js').write_text(js)
    html=html[:first]+'  <script src="platform-data.js"></script>\n  <script src="ui/bundle-v9.js"></script>\n'+html[last:]
    page.write_text(html)

