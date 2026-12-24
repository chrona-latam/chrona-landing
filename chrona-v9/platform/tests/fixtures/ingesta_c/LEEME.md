# Fixtures sintéticos del carril C

- `demografia.json`: casos propios de encabezado. `edad_impresa` se contrasta;
  `age` solo procede de nacimiento y toma según la decisión del 2026-10-07.
- `generar_pdf.py`: genera PDFs propios en memoria para probar la extracción.
- `09_formato_unidad_primero.pdf`: copia exacta del clon sintético autorizado en
  `orquesta/olas/ingesta/fixture_09/`, incorporada en la ronda 4. No contiene datos
  de una persona real. El test lee sus nueve páginas con pdfplumber, sin conservar
  texto extraído. Verifica edad 39, sexo male, nacimiento 1985-06-14 y toma
  2025-03-03; impresión, recepción, validación, atención, resultados anteriores,
  notas y números de analitos/unidades no son fuentes demográficas.

No se modifican los fixtures congelados de `fixtures/pdf/` ni `pdf_golden2/`.
