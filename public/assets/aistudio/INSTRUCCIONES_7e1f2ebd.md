# Reemplazar la vista del mapa 2D en AI Studio

Adjunta MapaOdontograma2D.tsx al chat del proyecto y pega este texto:

> Instala react-advanced-odontogram y agrega MapaOdontograma2D.tsx como componente.
> En una copia de prueba, inserta una sola instancia del componente en la rama Mapa 2D,
> en el espacio de la cuadrícula de dientes. Es un componente React local, sin iframe.
> Conserva Anatomía 3D, el Registro clínico y el odontograma actual como alternativa.
> Usa datos ficticios. Si conservas el botón Capturar mapa superior, conecta su evento a
> descargarMapaOdontograma2D() solo en el modo 2D y pasa showCaptureButton={false}.
> El PNG se descarga. Si el botón superior guarda un adjunto clínico, conserva ese flujo
> y prueba la descarga del componente por separado.
> No conectes este editor a pacientes reales hasta definir la migración de marcas,
> cargar y limpiar el estado del editor al cambiar de ficha y probar que dos fichas
> no compartan marcas. El motor de la biblioteca comparte un estado por página.
> No habilites persistencia en el navegador para datos de pacientes.

## Prueba visual

Selecciona una pieza. Usa los controles de caries o restauración para marcar una
superficie y vuelve a desactivarla desde el mismo panel. Verifica que las demás
superficies conserven sus marcas. Pulsa Capturar mapa para descargar el PNG.

Para distribuir el componente, conserva LICENSE y THIRD-PARTY-NOTICES.md
del repositorio de React Advanced Odontogram.
