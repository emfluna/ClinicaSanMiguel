# Dental Scope en español para Clínica Dental San Miguel

Copia basada en el repositorio original Yoosseph/dental-scope, revisión
0eb603bb44022018a5fe95aa6bf06c15bee8c761.

- La interfaz del visor se mantiene en español, aunque haya un idioma guardado o un enlace con lang.
- La numeración Universal es el valor inicial. Si hay otra numeración guardada, se respeta.
- La barra superior conserva el título y retira el idioma, Comentarios, Créditos, GitHub y el botón de información.
- La página Licencias está al pie del visor y en Herramientas en pantallas pequeñas.
- El modelo 3D y los controles de disección vienen del proyecto original.

## Ejecutar o poner en línea

En la carpeta donde está package.json, ejecuta npm ci y npm run dev para probar.
El ZIP ya contiene dist compilado. Puedes publicar esa carpeta como sitio estático en su propio
dominio o subdominio. Comprueba que el sitio sirva public/models en la compilación
y que las rutas de piezas funcionen al abrirse directamente.

Para la app clínica, pasa la URL de este visor a viewerUrl en AnatomiaDentalScope.tsx
del paquete de integración anterior. En AI Studio comprueba que el visor abra
en «Anatomía 3D» y que «Diseccionar la anatomía» funcione. El visor anatómico
es una referencia educativa y no guarda marcas clínicas.
