# Dental Scope para Clínica Dental San Miguel

Este componente abre el visor original. La vista integrada depende de que el servidor
del visor y la vista previa de AI Studio permitan iframes. El enlace abre el visor en
una pestaña aparte y sigue disponible aunque la vista integrada esté bloqueada.

## Pega esta instrucción en AI Studio junto con AnatomiaDentalScope.tsx

Agrega AnatomiaDentalScope.tsx a components y crea una pestaña «Anatomía 3D» junto al
odontograma clínico existente. Renderiza AnatomiaDentalScope en la pestaña nueva.
Conserva el odontograma clínico montado mientras se cambia de pestaña si contiene
ediciones pendientes. No modifiques su modelo, su guardado ni las tablas de Supabase.
El visor de anatomía debe recibir solo su URL fija, sin identificadores de pacientes.

## Español y numeración Universal

En la web original, selecciona Español y UNI en sus propios controles. El selector de
la app clínica no puede configurar los valores internos de una página externa.
Si necesitas que ambos sean los valores iniciales para todos, compila y aloja una
copia autorizada del repositorio original y configura el idioma inicial y la
numeración inicial en su código. Pasa la URL de esa copia como viewerUrl.

Repositorio: https://github.com/Yoosseph/dental-scope
Documentación: https://dental-scope.com/about/es/

Mantén los créditos, las licencias y los recursos del visor original si alojas una copia.
El visor sirve como referencia anatómica. Las marcas clínicas siguen en tu odontograma.

## Verificación en AI Studio

1. Abre Anatomía 3D y comprueba que se vea el control «Diseccionar la anatomía».
2. Selecciona una pieza y abre su interior para comprobar la separación por capas.
3. Si la vista integrada no carga, prueba «Abrir Dental Scope en otra pestaña».
4. Vuelve al odontograma clínico y comprueba que todavía se puedan editar las marcas.
