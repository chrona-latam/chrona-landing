# CHRONA V9

Aplicación web experimental para ejecución local. **Usa únicamente datos ficticios.** Este código está destinado a investigación. La interpretación clínica y el uso con pacientes quedan fuera del alcance de esta beta.

El sitio estático del repositorio permanece en la raíz. La aplicación, su propia copia de la portada y sus modelos se encuentran juntos en `chrona-v9/`. Los comandos siguientes se ejecutan desde esa carpeta.

## Instalación

Probado en Linux con Bash y Python 3.13. Se requiere Python 3.12 o posterior con `venv` y acceso a Internet para instalar dependencias. Emplea una copia de confianza del repositorio. Los archivos de modelos de Joblib se cargan al iniciar el servidor.

```bash
git clone --single-branch --branch v9 https://github.com/chrona-latam/chrona-landing.git
cd chrona-landing/chrona-v9
sha256sum --check --quiet MANIFEST.sha256
bash setup.sh
```

Para instalar también el entorno opcional de OCR en CPU, ejecuta `bash setup.sh --ocr`. Este paso descarga los pesos de Indra OCR. Es posible seleccionar el intérprete con `CHRONA_PYTHON=python3.13 bash setup.sh --ocr`.

## Ejecución local

Abre dos terminales en `chrona-v9/` y ejecuta un comando en cada una.

| Proceso | Comando | Dirección en el mismo equipo |
|---|---|---|
| Plataforma | `bash start_platform.sh` | [http://127.0.0.1:8942/](http://127.0.0.1:8942/) |
| Demo sintética | `bash start_demo.sh` | [http://127.0.0.1:8944/app/](http://127.0.0.1:8944/app/) |

En una copia ZIP, si se perdieron los permisos de ejecución, usa `chmod +x start_platform.sh start_demo.sh` antes de iniciar los procesos. Mantén los puertos predeterminados para los enlaces entre las dos aplicaciones. Para detenerlas usa Ctrl + C en cada terminal.

La instalación predeterminada escucha en `127.0.0.1`. No publica una instancia en Internet. La opción `CHRONA_PRIVATE_PREVIEW=1` corresponde a un entorno separado con HTTPS ya configurado. En ese modo, `CHRONA_PREVIEW_HOST` permite añadir un nombre de host exacto y sin puerto a los nombres locales. Los scripts no configuran certificados ni proxies.

## Comprobación y mantenimiento

```bash
bash tools/check.sh
```

Node.js permite ejecutar las pruebas de JavaScript. La prueba de lectura de imágenes requiere la instalación opcional de OCR. El conjunto de regresión de PDF incluye 16 resultados esperados pendientes (`xfail`). Revisa los datos contra el documento original antes de confirmarlos.

Después de editar los módulos de la interfaz o las plantillas HTML de `tools/`, ejecuta `.venv/bin/python -B tools/rebuild.py`. El manifiesto SHA-256 identifica la copia distribuida antes de cualquier edición.

Las bases de datos, sesiones y claves locales se crean bajo `var/` y deben permanecer fuera del repositorio. Los documentos de prueba distribuidos son sintéticos. La configuración del formulario público se administra por separado.

Consulta la [licencia](LICENSE) y los avisos de terceros que acompañan a los recursos, entre ellos el [aviso de LOINC](platform/backend/LOINC_NOTICE.txt).
