# Novedades de Marketa

Cada versión publicada toma sus notas de este archivo. La web las muestra en «Versión y novedades».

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
