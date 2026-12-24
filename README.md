# CHRONA · Landing (GitHub Pages)

Sitio estático de la landing de **CHRONA**, plataforma educativa investigacional
que muestra la posición de tus exámenes de laboratorio dentro de una
distribución poblacional (no constituye un acto médico).

Esta carpeta se **genera automáticamente** desde `landing-nueva/V2` con el
script `landing-nueva/preparar-github-pages.sh`. No la edites a mano: los
cambios se pierden en la próxima regeneración.

## Estructura

```
index.html          Landing principal
privacidad.html     Política de privacidad (borrador)
404.html            Página "Esta página no existe"
css/styles.css      Estilos
js/*.js             Scripts (script.js y, si existe, chroni-base.js)
assets/brand/       Logos (favicon, isotipo, logo completo)
assets/equipo/      Fotos del equipo
assets/personas/    Fotos de personas de ejemplo
assets/video/       Video de fondo del hero y su imagen poster
.nojekyll           Evita que GitHub Pages procese el sitio con Jekyll
robots.txt          Permite la indexación
```

Todas las rutas son **relativas** (`assets/...`, `css/...`), para que el sitio
funcione tanto en `usuario.github.io/repositorio/` como en un dominio propio.

## Publicar en GitHub Pages (paso a paso)

1. Crea (o usa) el repositorio de CHRONA en GitHub.
2. Copia el **contenido** de esta carpeta en la raíz del repositorio
   (incluido el archivo oculto `.nojekyll`).
3. Haz commit y push a la rama `main`:
   ```bash
   git add .
   git commit -m "Publicar landing CHRONA"
   git push origin main
   ```
4. En GitHub: **Settings → Pages**.
5. En *Build and deployment → Source* elige **Deploy from a branch**.
6. En *Branch* elige **main** y la carpeta **/ (root)**. Guarda.
7. Espera 1–2 minutos. La URL aparece arriba en la misma página
   (`https://usuario.github.io/repositorio/`).

## Probar en local

```bash
cd chrona-github-pages
python3 -m http.server 8000
```

Abre <http://localhost:8000/>. (No abras el `index.html` con doble clic: el
video y algunos recursos necesitan servirse por HTTP.)

## Cómo actualizar

1. Edita los archivos en `landing-nueva/V2`.
2. Ejecuta `bash landing-nueva/preparar-github-pages.sh`.
3. Copia el resultado al repositorio, commit y push.

### Cache-busting (`?v=`)

Los HTML cargan CSS, JS e imágenes con un sufijo como `styles.css?v=20261217l`.
GitHub Pages cachea los archivos (≈10 minutos y también en el navegador). Cuando
cambies CSS o JS, **sube el valor de `?v=`** en V2 (por ejemplo a la fecha del
día) para que los visitantes reciban la versión nueva.

## Seguridad

GitHub Pages no permite configurar cabeceras HTTP. Por eso la política de
seguridad va en una etiqueta `<meta http-equiv="Content-Security-Policy">`
dentro de cada HTML. Si se agrega un recurso externo (fuentes, analítica,
etc.) hay que declararlo ahí o el navegador lo bloqueará.

El archivo `_headers` de V2 es solo para Netlify/Cloudflare Pages: **no aplica
en GitHub Pages** y por eso no se incluye.

## Limitación de 404.html

GitHub Pages sirve `404.html` para cualquier ruta inexistente, incluso
subrutas como `/repositorio/a/b/c`. Como las rutas son relativas, en una subruta
profunda la página 404 puede verse sin estilos ni logo (el texto y el botón
siguen apareciendo). En rutas inexistentes del primer nivel se ve bien. Con un
dominio propio en la raíz se podrían usar rutas absolutas (`/css/...`) solo en
`404.html` si se quiere corregir.

## Pendientes

- **Formulario de lista de espera:** conectar el Google Form real. En
  `index.html` reemplazar `PEGAR_ID_DEL_FORMULARIO`, `PEGAR_ENTRY_CORREO`,
  `PEGAR_ENTRY_PERFIL` y `PEGAR_ENTRY_CONSENTIMIENTO` por los IDs del
  formulario (mientras tanto el sitio avisa que no está conectado).
- **Logos de alianzas:** agregarlos en `V2/assets/alianzas/` y referenciarlos
  en `index.html`; el script los copiará automáticamente.
- **Imagen para redes (og:image):** se incluye `assets/brand/chrona-logo-completo.png`.
  `og:image` requiere URL absoluta; cuando exista la URL final agregar en V2:
  `<meta property="og:image" content="https://DOMINIO/assets/brand/chrona-logo-completo.png">`.
- **Dominio propio (opcional):** crear un archivo `CNAME` en la raíz del
  repositorio con el dominio (por ejemplo `www.chrona.cl`), configurar el DNS
  y activarlo en Settings → Pages → Custom domain (marcar *Enforce HTTPS*).
- **Privacidad:** `privacidad.html` es un borrador pendiente de revisión legal.
