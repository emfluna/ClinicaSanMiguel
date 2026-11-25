# Capturar foto de Anatomía 3D en AI Studio

1. Reemplaza la carpeta publicada del visor por el contenido de dist incluido en este ZIP.
2. En AI Studio adjunta AnatomiaDentalScope.tsx. Pega esta instrucción en Gemini:

   Usa el componente adjunto en la pestaña Anatomía 3D. Pasa como viewerUrl la URL
   HTTPS de mi instalación actualizada de Dental Scope. Esa URL debe abrir nuestro
   visor, no la página pública de Dental Scope. Conecta onCapture al mismo flujo
   que usa «Subir imagen» para recibir un File PNG. Muéstralo como adjunto pendiente
   y conserva el botón de guardado actual, junto con el pegado y la carga manual.
   No agregues permisos de cámara ni uses getDisplayMedia. El iframe debe permitir
   el referrer de origen para que el visor pueda verificar quién solicitó la captura.

3. En Preview, con una ficha ficticia, abre Anatomía 3D, gira el modelo y pulsa
   «Capturar foto». Verifica que el PNG aparece y que el guardado sigue usando
   la ficha seleccionada. Prueba también la descarga desde el componente.

La captura recoge la escena WebGL, incluida la vista o el corte actual. Los paneles,
botones y etiquetas HTML quedan fuera de la imagen. El componente presenta una vista
previa y deja la persistencia a cargo de la app clínica.
