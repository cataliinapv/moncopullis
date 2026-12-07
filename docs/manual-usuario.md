# Manual de usuario del panel Moncopulli

Dirección: https://moncopulli.timbles.cl (también funciona https://moncopulli-panel.itskay666.workers.dev)
Funciona en computador, tablet y celular. En Android se puede instalar como app: ábralo en Chrome → menú de tres puntos → **Instalar app**. Cada persona entra con su correo y contraseña (la misma cuenta sirve para la app Android).

## Qué puede hacer cada rol

| Acción | ADMIN | OPERARIO | AUDITOR |
|--------|:-----:|:--------:|:-------:|
| Ver resumen, inventario, animales y tratamientos | Sí | Sí | Sí |
| Registrar entradas y ajustes de stock | Sí | Sí | No |
| Registrar animales, propietarios y tratamientos | Sí | Sí | No |
| Aplicar u omitir dosis | Sí | Sí | No |
| Ver y resolver alertas | Sí | Sí | No |
| Crear o editar medicamentos y proveedores | Sí | No | No |
| Anular tratamientos | Sí | No | No |
| Crear usuarios y cambiar su rol o estado | Sí | No | No |
| Importar datos | Sí | No | No |
| Vincular su propio Telegram | Sí | Sí | No |
| Ver el historial (auditoría) y exportar datos | Sí | No | Sí |

Si un botón no aparece, es porque su rol no tiene esa acción.

## Inicio

Al entrar aparece el saludo con la fecha y tarjetas con las cifras principales. Las que dicen **Revisar** en rojo necesitan atención; las que dicen **Al día** están en orden. Toque una tarjeta para ver el detalle.

**Botón Registrar:** en el celular es el círculo verde del centro de la barra de abajo; en el computador y la tablet está arriba del menú. Abre directo el formulario de un tratamiento nuevo. Debajo aparecen los medicamentos bajo el mínimo, los lotes por vencer y los últimos tratamientos.

## Inventario

**Registrar la llegada de medicamentos**
1. Inventario → pulse el medicamento → **Registrar entrada**.
2. Elija un lote existente o escriba uno nuevo con su fecha de vencimiento.
3. Escriba la cantidad en la unidad indicada (ml, g o unidades) y guarde.

**Corregir el stock después de un conteo**
1. En la tabla de lotes, pulse **Ajustar** en el lote.
2. Elija *Salida (descontar)* o *Entrada (sumar)*, el motivo y la cantidad. Con el motivo *Otro* hay que explicar qué pasó.

El stock no se escribe a mano: cambia solo con entradas, ajustes y dosis aplicadas. Así queda el historial completo en la parte de abajo del detalle.

**Nuevo medicamento (ADMIN):** botón **Nuevo medicamento**. Incluya los días de resguardo de leche, porque con ellos el sistema calcula hasta cuándo no se puede entregar leche.

## Animales

- **Nuevo animal:** DIIO de 9 dígitos (opcional si aún no tiene), categoría, propietario si es arrendado y madre si se conoce.
- **Dar de baja:** pulse el animal → **Dar de baja** → motivo y fecha. No se puede si tiene dosis pendientes.
- **Nuevo tratamiento:** desde el detalle del animal, para no tener que buscarlo de nuevo.

## Tratamientos

**Registrar un tratamiento**
1. **Nuevo tratamiento** → elija el animal y escriba quién lo indicó.
2. Agregue las dosis: medicamento, cantidad y fecha. Para varias dosis iguales use *Repetir cada N horas, X veces*.
3. Guarde. Las dosis quedan programadas.

**Aplicar una dosis**
1. Pulse el tratamiento → en la dosis, **Aplicar**.
2. Elija el lote. Solo aparecen lotes vigentes con stock suficiente.
3. Revise la fecha. Si no es de hoy, el sistema avisa que el resguardo de leche se contará desde esa fecha y pide marcar **«Sí, la dosis se aplicó el …»**. No se aceptan fechas de más de 7 días atrás; solo el ADMIN puede registrarlas, escribiendo el motivo.
4. Confirme. El stock se descuenta y, si el medicamento tiene resguardo, aparece el aviso **"No entregar leche hasta…"**.

Si una dosis no se aplicó, use **Omitir** y escriba el motivo.

**Anular un tratamiento (solo ADMIN).** Si ya tenía dosis aplicadas, el sistema pregunta si el medicamento se le puso al animal:
- **No, fue un registro equivocado:** las dosis vuelven al stock y se quita el resguardo de leche.
- **Sí, se aplicó, pero el registro tiene un error:** el stock no vuelve y el resguardo de leche sigue vigente. Use esta opción si va a registrar el tratamiento de nuevo con los datos correctos.

## Alertas

Se crean solas cuando un medicamento baja del mínimo, un lote vence en 60 días o menos, o una dosis se atrasa. El sistema las revisa después de cada registro y además cada hora, aunque nadie esté usando el panel. Se cierran solas cuando el problema se resuelve. También se pueden cerrar a mano con **Resolver** y un comentario. Si el problema sigue (por ejemplo, el stock sigue bajo), la alerta se vuelve a abrir en el siguiente cálculo, para que no se olvide.

## Personas y proveedores (antes «Maestros»)

Propietarios (ADMIN y OPERARIO), proveedores y usuarios (solo ADMIN). El RUT se valida con su dígito verificador.

**Crear un usuario (ADMIN)**
1. Personas y proveedores → **Usuarios** → **Nuevo usuario**.
2. Escriba RUT, nombres, apellidos, correo, teléfono (opcional) y elija el rol.
3. Pulse **Crear usuario**. El panel muestra una contraseña temporal. Cópiela con **Copiar** y entréguela a la persona por un medio privado. No se vuelve a mostrar: si se pierde, hay que pedir al responsable técnico que la restablezca.

Para cambiar el rol o desactivar a alguien, pulse **Editar** en su fila. No puede quitarse su propio rol de administrador ni desactivar su propia cuenta.

## Primer ingreso

La persona entra con su correo y la contraseña temporal. Antes de ver el panel tiene que elegir una contraseña nueva de al menos 10 caracteres y escribirla dos veces. Desde ahí entra siempre con la nueva.

## Historial (auditoría)

Muestra cada cambio en una frase, agrupado por día: quién lo hizo, qué cambió, a qué hora y desde dónde (Panel, App, Telegram o Automático). No se puede modificar ni borrar.

## Exportar (ADMIN y AUDITOR)

Elija qué descargar (Tratamientos y dosis, Inventario, Movimientos de stock, Animales o Historial; el ADMIN además Alertas y Usuarios). Según lo elegido puede filtrar por persona y por fechas (Desde / Hasta). El archivo es un Excel (.xlsx) con columnas en palabras, fechas en hora de Chile y sin códigos internos; en pantalla se ve una vista previa de las primeras filas. Si se llega al máximo de filas, el panel lo avisa: descargue por partes usando las fechas o la persona.

El sistema guarda quién exportó, qué módulo, cuántas filas, los filtros usados y un código de verificación del archivo (huella SHA-256), que permite comprobar después que no fue modificado.

## Importar (solo ADMIN)

Sirve para traer datos de otro sistema. Pulse **Importar**, elija el archivo JSON y revise la vista previa: cuántos registros trae de cada tipo. Si el archivo tiene problemas, el panel los lista por número de registro y no importa nada. Si todo está bien, pulse **Importar**. Importar dos veces el mismo archivo no duplica datos. Hay un archivo de ejemplo en `pruebas/datos/ejemplo_importacion.json`.

## Mensajes comunes

| Mensaje | Qué hacer |
|---------|-----------|
| Stock insuficiente | Elija otro lote o registre la entrada pendiente |
| No tienes permiso para esta acción | Pida al administrador que revise su rol |
| Ya existe un usuario con ese RUT / correo | Esa persona ya tiene cuenta; búsquela en Usuarios y edítela |
| La pantalla muestra un recuadro gris un momento al cambiar de sección | Es normal: se está cargando esa pantalla. Si no termina, revise la señal |
| No se pudo guardar. Revisa tu conexión | Revise la señal y vuelva a intentarlo; no se guardó nada a medias |

## Registrar desde Telegram

**Vincular su cuenta (una vez):**
1. En el panel toque sus iniciales arriba a la derecha y pulse **Vincular Telegram**.
2. Abra @moncopulli_registro_bot en Telegram y envíe el mensaje que muestra el panel: `/vincular su-correo código`.

**Registrar una dosis:** escriba lo que aplicó, por ejemplo «apliqué 5 ml de oxitetraciclina a la 123456789». El bot muestra el animal, el medicamento, la cantidad, el lote y el resguardo de leche. Nada se guarda hasta que pulse **Confirmar**. Si hay más de un lote vigente, en vez de **Confirmar** aparece un botón por lote: toque el del frasco que usó y queda guardado. Si algo está mal, pulse **Cancelar** y escríbalo de nuevo.

**Cambiar de cuenta de Telegram:** toque sus iniciales → **Desvincular Telegram** y confirme. Los registros que no alcanzó a confirmar se cancelan. Después puede vincular otra cuenta con un código nuevo. Si perdió el teléfono, el ADMIN puede desvincularlo desde Personas y proveedores → Usuarios.

El bot solo responde en chat privado: si lo agregan a un grupo, no muestra datos.

**Consultas:** `/stock` (medicamentos bajo el mínimo), `/animal DIIO` (últimas dosis), `/resguardo DIIO` (si puede entregar leche) y `/ayuda`.

## Sus datos están respaldados

Todas las noches se guarda una copia cifrada de la información y se comprueba que se puede recuperar. Si algo se borra por error, avise al administrador con la fecha y lo que se perdió. Además, el registro de auditoría no se puede cambiar: si alguien lo intentara, el sistema lo detecta al día siguiente.
