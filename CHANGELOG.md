# Novedades de Marketa

Cada versión publicada toma sus notas de este archivo. La web las muestra en «Versión y novedades».

## 1.5.0 — 2026-12-30

### Nuevo
- Eventos con hora de inicio y de fin, tipo (feria, congreso, webinar, taller y otros) y costo. Se ven en las tarjetas, y la hora también en el calendario
- Estado "No confirmado", además de confirmado, por confirmar, pospuesto y cancelado. Los que ya pasaron se marcan solos como finalizados
- Filtros por estado y por tipo
- La búsqueda en internet y la carga de Excel o CSV también traen hora, tipo y costo cuando figuran

## 1.4.1 — 2026-12-30

### Correcciones
- "Algo falló en el servidor" al subir un video o una imagen de más de 1 MB cuando Marketa está detrás de nginx u otro proxy: ahora los archivos viajan en partes pequeñas
- El mismo mensaje al publicar un video, que tarda más de lo que el proxy espera: la conexión se mantiene activa hasta que la red responde
- Si aun así se corta la respuesta, la página vuelve a leer cómo quedó la publicación, para no enviarla dos veces, y el mensaje dice qué pasó

## 1.4.0 — 2026-12-29

### Nuevo
- Crear: página propia en el menú para hacer una publicación desde cero, sin IA. Suba su imagen o video, elija las redes y escriba el texto; la vista previa de cada red cambia mientras escribe
- Un texto distinto para cada red, si lo desea
- Botón "Crear publicación" siempre visible en Hoy y en Historial

## 1.3.0 — 2026-12-28

### Nuevo
- Aprobar y programar: usted revisa la publicación una vez, elige día y hora, y Marketa la publica sola en las redes que marque. Sale exactamente lo aprobado; hasta entonces puede quitar la programación
- Costos: lo que costó cada publicación, separado en investigación, textos, verificación, imagen y video
- Generar video desde cualquier publicación, con el costo estimado antes de pedirlo. También se estima antes de preparar una publicación completa
- Grupos de Facebook: si el grupo está conectado en Buffer, puede pedir un recordatorio en el celular para publicarlo a mano. Meta no permite que otras aplicaciones publiquen solas en grupos

### Cambios
- Si el servidor estuvo apagado más de una hora después de la hora elegida, la publicación no sale tarde: queda señalada para que usted decida
- Los respaldos llevan las publicaciones sin programar, para que una copia restaurada no las publique otra vez
- El texto que la IA escribe aparte para una red solo se confirma para esa red

## 1.2.0 — 2026-12-23

### Nuevo
- Plan se puede ver como calendario, igual que Eventos, con las propuestas de las últimas semanas planificadas
- Usuarios con roles (Administrador, Editor, Redactor y Solo lectura) y permisos que se ajustan por persona
- Auditoría: cada ingreso, publicación y cambio, con quién lo hizo, cuándo y desde qué IP
- Resultados muestra lo que Buffer mide en cada red: vistas, alcance e interacciones de los últimos 28 días, también de lo publicado fuera de Marketa. La IA lo usa al preparar el plan
- Mi cuenta, al pie del menú: cambiar la contraseña y cerrar la sesión

### Cambios
- La clave de acceso sigue sirviendo hasta que cree el primer usuario en Usuarios. Desde ese momento se entra con usuario y contraseña
- «Ver versión y actualizar» vuelve a consultar GitHub al pulsarlo. Antes podía tardar 30 minutos en mostrar una versión recién publicada
- `sudo marketa clave [usuario]` da una contraseña temporal a quien olvidó la suya

## 1.1.1 — 2026-12-23

### Arreglos
- `sudo marketa restore` encuentra el archivo en la carpeta donde usted está, sin escribir la ruta completa

## 1.1.0 — 2026-12-23

### Nuevo
- Los datos se pueden guardar en su propio PostgreSQL, desde Ajustes > Base de datos. Marketa copia lo que ya tenía y se puede volver a la base incluida
- Los respaldos y la restauración funcionan igual con las dos bases

## 1.0.0 — 2026-12-23

### Nuevo
- Plan semanal, consultas, calendario de eventos y resultados por canal
- Textos, imágenes y videos para LinkedIn, Facebook, Instagram, X, Threads, TikTok y YouTube, y artículos para Directus
- Cada red puede llevar su propia imagen o video, en su medida
- Publicación solo con la confirmación de una persona, de forma directa o con una o dos cuentas de Buffer
- Consumo de la IA en tokens y dinero, con botón para cancelar un trabajo
- Instalación en un servidor Linux con un solo comando, con HTTPS automático si tiene dominio
- Actualización desde la web con un botón, con respaldo previo
- Lista de clientes reservados editable en Marca
