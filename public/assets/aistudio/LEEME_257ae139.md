# Odontograma 3D para Clínica Dental San Miguel

## Integración en AI Studio

1. Copia Odontograma3D.jsx a components/ en una copia del proyecto.
2. Instala three como dependencia de la app (React ya debe estar instalado).
3. Descarga el GLB y el manifiesto del mismo repositorio, sin cambiar sus nombres. Ponlos en public/models/.
   - GLB: https://github.com/organui/teeth-3d/blob/main/public/models/teeth.glb
   - Manifiesto: https://github.com/organui/teeth-3d/blob/main/public/models/manifest.json
   - Créditos del modelo: https://github.com/organui/teeth-3d/blob/main/public/models/ATTRIBUTION.md
4. Adapta esta instrucción para el chat de Gemini:

   Integra components/Odontograma3D.jsx como pestaña experimental del odontograma.
   Usa import Odontograma3D from './components/Odontograma3D.jsx' y renderiza <Odontograma3D />.
   Instala three y verifica que los dos archivos de public/models se sirvan correctamente.
   Conserva el odontograma actual y prueba con datos ficticios. Ajusta el import si el archivo que lo usa
   está en otra carpeta. Si el proyecto TS exige tipos para JSX, habilita allowJs o convierte el componente
   a TSX de acuerdo con la configuración del proyecto. No publiques ni conectes la prueba a Supabase.

## Prueba de aceptación

- Deben aparecer 28 piezas y ambos maxilares. El recurso omite los terceros molares.
- Gira el modelo y prueba el filtro de arcadas. Selecciona el primer molar superior derecho (16).
- Marca Oclusal en rojo y Mesial en azul. Cambia de pieza, vuelve a la 16 y borra solo Oclusal.
- Las marcas se muestran en un panel por cara. La geometría 3D resalta la pieza seleccionada.
- La versión de prueba guarda las marcas en memoria mientras el componente está montado.
- Para integrar persistencia, pasa marks y onMarksChange, con estado separado por paciente
  y por ficha. Las claves tienen este formato: 16:Oclusal. Los valores son rojo o azul.
- Valida el número y la posición de cada pieza con un odontólogo antes de habilitar uso clínico.

Modelo de BodyParts3D / Anatomography, adaptado por OrganUI. El modelo tiene licencia
CC BY-SA 2.1 Japón. Conserva el enlace a los créditos cuando distribuyas el modelo.
