# Marketa: agente de marketing de DRAGO

Lee los resultados de cada canal, investiga el mercado, propone qué publicar en la semana y prepara textos, imágenes y videos para LinkedIn, Facebook, Instagram, X, Threads, TikTok y YouTube. Usted revisa, corrige, pide otra versión, rechaza o confirma. **Nada sale a las redes sin su confirmación.**

[Instalación](#instalación-en-un-servidor) · [PostgreSQL](#usar-su-propio-postgresql) · [Actualizar](#actualizar) · [Administración](#administración) · [En su PC](#en-su-pc-sin-docker) · [Uso](#qué-hace-cada-pantalla)

## Instalación en un servidor

Requisitos: Linux (Ubuntu 22.04+, Debian 12+, Rocky o Alma 9+) con 2 GB de RAM y 5 GB de disco, y acceso `sudo`. Si falta Docker, el instalador ofrece instalarlo.

```bash
curl -fsSL https://github.com/Jamesllm/marketa/releases/latest/download/install.sh | sudo bash
```

El instalador pregunta el dominio, descarga Marketa, crea la clave de acceso y muestra la dirección. Todo queda en `/opt/marketa`.

| | Con dominio | Sin dominio |
|---|---|---|
| Dirección | `https://marketa.miempresa.com` | `http://IP-DEL-SERVIDOR:4310` |
| Certificado | Automático (Let's Encrypt) | No tiene |
| Puertos | 80 y 443 | 4310, o el que elija |
| Para | Entrar desde internet | Red interna o VPN |

Con dominio, cree antes un registro DNS **A** hacia la IP del servidor. Sin dominio el tráfico viaja sin cifrar: úselo solo dentro de la red o por VPN.

**Si el servidor ya usa los puertos 80 y 443** (por ejemplo, con SysPass), instale sin dominio, o con `PROXY=propio` y envíe el dominio desde su proxy a `http://127.0.0.1:4310`.

### Sin preguntas

```bash
curl -fsSL https://github.com/Jamesllm/marketa/releases/latest/download/install.sh \
  | sudo DOMAIN=marketa.miempresa.com ACME_EMAIL=ti@miempresa.com UI_UPDATES=s bash
```

| Variable | Qué define | Por defecto |
|---|---|---|
| `DOMAIN` | Dominio; vacío para entrar por IP | pregunta |
| `ACME_EMAIL` | Correo para avisos del certificado | pregunta |
| `APP_PORT` | Puerto cuando no hay dominio | `4310` |
| `PROXY` | `propio` si el HTTPS lo pone otro programa | vacío |
| `UI_UPDATES` | `s` para actualizar desde la web | pregunta |
| `MARKETA_IMAGE` | Otra imagen | `ghcr.io/jamesllm/marketa:latest` |
| `MARKETA_DIR` | Carpeta de instalación | `/opt/marketa` |

### Desde el código fuente

```bash
git clone https://github.com/Jamesllm/marketa.git && cd marketa
sudo ./deploy/install.sh
```

### Usar su propio PostgreSQL

Marketa trae su propia base (SQLite, el archivo `datos/marketa.db`) y no necesita nada más. Si prefiere guardar los datos en un PostgreSQL que ya tiene (versión 12 o superior):

1. Cree la base y el usuario, como administrador de PostgreSQL:

   ```sql
   CREATE ROLE marketa LOGIN PASSWORD 'su-clave';
   CREATE DATABASE marketa OWNER marketa;
   ```

2. En Marketa, abra **Ajustes > Base de datos > Usar mi PostgreSQL** y escriba los datos de conexión. Marketa prueba la conexión, copia todo y cambia de base sin reiniciar. Si algo falla, sigue con la anterior.

Si PostgreSQL está en el mismo servidor, escriba `localhost`. Debe aceptar conexiones desde Docker:

- `postgresql.conf`: `listen_addresses = 'localhost,172.17.0.1'`
- `pg_hba.conf`: `host marketa marketa 172.16.0.0/12 scram-sha-256`
- Después: `sudo systemctl restart postgresql`. Si usa un firewall, permita el puerto 5432 desde `172.16.0.0/12`.

Si PostgreSQL está en otro contenedor, publique su puerto en el servidor y use `localhost` con ese puerto.

Marketa usa su propio esquema, `marketa`, y no toca otras tablas. Conecte una sola Marketa a cada base. Las imágenes, los videos, la marca y las claves siguen en archivos. Los respaldos incluyen también lo guardado en PostgreSQL.

Si PostgreSQL deja de responder, Marketa muestra el error y se recupera cuando vuelve. Si no va a volver, borre `/opt/marketa/datos/base.json` y ejecute `sudo marketa restart`: usará la base incluida, con los datos que tenía antes del cambio.

### Llevar los datos de su PC al servidor

El respaldo incluye publicaciones, ajustes, marca, clientes reservados y las claves de sus conexiones.

1. En su PC, dentro de la carpeta de Marketa: `npm run respaldo`. El archivo queda en `respaldos`.
2. Cópielo al servidor, por ejemplo con `scp`.
3. En el servidor: `sudo marketa restore marketa-AAAAMMDD-HHMMSS.tar.gz`.

Después apague la de su PC: si las dos quedan encendidas, ambas generan contenido y gastan IA.

## Actualizar

**Desde la web:** al pie del menú aparece la versión instalada y, si hay otra, el aviso. Pulse ahí (o en **Ajustes > Versión**) y luego **Actualizar**. Marketa guarda un respaldo, descarga la versión nueva y se reinicia. Si la nueva no arranca, vuelve a la anterior.

**Desde el servidor:** `sudo marketa upgrade`.

La web no tiene acceso a Docker: solo deja una solicitud que un servicio del servidor recoge. Se activa o se quita con `sudo marketa ui-update enable` o `disable`.

### Publicar una versión nueva

Suba el número en `package.json`, escriba sus novedades en `CHANGELOG.md` y cree la etiqueta. GitHub construye la imagen y publica el instalador; las instalaciones la verán en unos minutos.

```bash
git tag v1.0.1 && git push origin v1.0.1
```

La primera vez, revise en GitHub que el paquete `marketa` sea público (**Packages > marketa > Package settings**). Si queda privado, los servidores no podrán descargarlo.

## Administración

| Comando (con `sudo`) | Qué hace |
|---|---|
| `marketa status` | Estado, dirección y versión |
| `marketa logs` | Registros en vivo |
| `marketa start` · `stop` · `restart` | Enciende, apaga o reinicia |
| `marketa clave [usuario]` | Contraseña temporal para quien la olvidó; sin nombre, la del primer administrador. Si aún no hay usuarios, crea una clave de acceso nueva |
| `marketa backup` | Guarda un respaldo en `/opt/marketa/respaldos` |
| `marketa restore <archivo>` | Restaura un respaldo; antes guarda lo actual |
| `marketa upgrade` | Respaldo y versión nueva |
| `marketa ui-update enable` · `disable` · `status` | Botón de actualizar en la web |
| `marketa uninstall` | Quita los contenedores y conserva los datos |
| `marketa uninstall --purge` | Borra todo; antes guarda un respaldo final |

Los respaldos contienen sus claves: guárdelos en un lugar seguro.

## En su PC, sin Docker

Requiere Node.js 22.13 o superior y Chrome o Edge.

```powershell
npm install
npm start
```

Abra http://127.0.0.1:4310. El servidor debe estar encendido para generar a la hora prevista; si estaba apagado, genera al encenderse ese mismo día. Para actualizar: `git pull`, `npm install` y `npm start`.

## Qué hace cada pantalla

| Pantalla | Para qué sirve |
|---|---|
| Hoy | Revisar, corregir, pedir otra versión, rechazar o publicar lo del día |
| Crear | Hacer una publicación propia desde cero: archivo, texto y redes, con vista previa |
| Plan | Qué publicar en la semana, en qué red y formato, con sus evidencias. Incluye temas para anuncios de Meta |
| Consultas | Preguntar al agente, por ejemplo "¿Qué me recomiendas publicar esta semana?" |
| Eventos | Calendario de ferias y congresos: búsqueda en internet, carga de Excel o CSV y registro manual |
| Resultados | Lo leído de Buffer, Google Analytics, Search Console, Facebook, Instagram, LinkedIn y anuncios de Meta |

Cada recomendación cita datos que el servidor comprueba: si la IA cita un dato que no existe, la cita se elimina. Sin datos propios, la confianza nunca se muestra como alta.

**Trabajo automático** (Ajustes): el plan se prepara los lunes a las 06:00, las publicaciones a las 07:00 y los eventos se buscan cada 7 días. Todo consume uso de la IA y todo queda como borrador: publicar siempre lo decide una persona. Los anuncios son recomendaciones; la web no crea campañas ni gasta.

**Costos.** Esa página muestra el gasto del mes y lo que costó cada publicación, separado en investigación, textos, verificación, imagen y video. Antes de generar una publicación, una imagen o un video se muestra un costo aproximado; el cobro real está en Claude Console.

**Consumo de la IA.** Ajustes > Conexiones > IA muestra los tokens y el dinero de los últimos 30 días. El dinero es un cálculo con las tarifas públicas, que están al inicio de `src/consumo.js`: si Anthropic las cambia, actualícelas ahí. El cobro real está en Claude Console.

**Cancelar y límites de gasto.** El plan, la búsqueda de eventos, las publicaciones en preparación y las consultas tienen un botón **Cancelar** que corta la conexión con la IA. No se guarda nada de ese trabajo ni se vuelve a lanzar solo; lo que la IA ya consumió sí se cobra. Cada llamada a la IA se detiene sola a los 8 minutos, y cada investigación continúa como máximo 3 veces, con unas 6 búsquedas y 8 páginas. Lo automático va de uno en uno. Los topes están al inicio de `src/motor.js`.

**Excel o CSV de eventos**: la primera fila lleva los títulos. Son obligatorios Nombre y Fecha; también se leen Fecha fin, Hora, Hora fin, Tipo, Costo, Lugar, Temática, Enlace, Estado y Notas. El horario puede ir junto, como "09:00 a 18:00". Antes de cargar verá qué es nuevo, qué ya estaba y qué filas no se entienden. Lo que cargue el equipo manda sobre lo encontrado en internet.

**Videos**: verticales de 1080 x 1920, con textos animados y foto real cuando corresponde. No tienen locución ni música.

## Conectar la IA

En **Ajustes > Conexiones > IA** pegue una clave creada en https://platform.claude.com y pulse "Guardar y probar". No hace falta reiniciar.

El uso se cobra por consumo en la cuenta de Claude Console. El modelo inicial es Claude Opus 5.6. Exige retención de datos de 30 días. Si la IA rechaza un pedido por seguridad, la API pasa sola a otro modelo de Claude.

Preparar una publicación tiene topes de búsquedas, páginas y tokens en cada paso (`CUPOS` en `src/agente.js`). Una propuesta del plan parte de las evidencias que ya se investigaron, y una corrección se repasa sin volver a buscar en la web. Cada publicación muestra lo que gastó.

## Imagen, video y contenido propio

Cada red puede llevar su propia imagen o video. En una publicación lista, **Generar otra** la rehace para la red elegida y en su medida, con instrucciones si hacen falta y sin investigar de nuevo: 1080 x 1350 en LinkedIn, Facebook, Instagram y Threads; 1600 x 900 en X y en el artículo de la web; 1080 x 1920 en TikTok. Los videos son siempre verticales. **Subir mi archivo** usa una imagen PNG, JPG o WebP (hasta 25 MB) o un video MP4 H.264 (hasta 100 MB), sin IA. Las dos opciones pueden aplicarse también a las demás redes que aún no salen; donde ya se publicó, no se cambia nada.

Los archivos de cada red quedan en `redes/<red>` dentro de la carpeta de la publicación, y los anteriores, en `anteriores`. La imagen general sale también en horizontal (`web.jpg`) para la web y X.

**Crear** hace una publicación desde cero con el archivo y el texto del equipo, sin IA: muestra cómo queda en cada red mientras se escribe y permite un texto distinto para cada una. En el plan, **Usar mi contenido** hace lo mismo a partir de una propuesta. En todos los casos hay que confirmar el cambio en la verificación antes de publicar.

Si prefiere no usar una clave, instale la CLI de Anthropic (https://github.com/anthropics/anthropic-cli/releases) y ejecute `ant auth login` en esta PC: la web usará esa sesión.

## Conectar las redes

En **Ajustes > Conexiones**. Sin conexión, la web prepara el texto y la imagen para publicar a mano.

### Con Buffer (recomendado)

1. En https://publish.buffer.com/channels conecte cada red. Use el navegador donde ya tiene la sesión abierta: Buffer solo le pide autorizar.
2. En https://publish.buffer.com/settings/api cree una clave con permisos para publicaciones, cuentas y archivos.
3. Péguela en **Ajustes > Conexiones > Buffer** y pulse "Guardar y probar". Si una red tiene varias cuentas, elija en cuál se publica.

El botón **Publicar** muestra la cuenta de destino, pide confirmación y publica en el momento. El plan de Buffer limita cuántas cuentas se conectan.

**Aprobar y programar.** El botón **Programar** muestra cómo queda en cada red y pide día y hora (de Perú). Usted aprueba una vez y Marketa publica sola en las redes marcadas, con exactamente lo aprobado. Mientras espera no se puede cambiar; **Quitar programación** la detiene hasta que salga. El servidor debe estar encendido a esa hora: si pasa más de una hora apagado, no sale tarde y queda señalada en Historial. Después de un envío por Buffer que no se confirma al momento, Marketa pregunta una sola vez más, a los 3 minutos.

**Grupos de Facebook.** Meta no permite que otras aplicaciones publiquen solas en grupos. Si el grupo está conectado en Buffer, **Recordar en un grupo** crea allí un aviso: a esa hora llega al celular, con el texto y el archivo listos, y una persona lo publica. Después de conectar el grupo en Buffer, pulse **Probar** en Ajustes.

Buffer también limita las consultas (en el plan gratuito, 1000 al mes por cuenta conectada). Marketa no consulta en segundo plano: leer los **Resultados** gasta 1 consulta por organización, como máximo una vez al día al abrir la página o preparar un plan, y otra si pulsa **Actualizar ahora**; publicar gasta 2 consultas, **Comprobar** 1 y **Probar** 2 o más, según las organizaciones. Ajustes muestra cuántas quedan según la última respuesta.

La primera vez que se ingresa, Marketa pregunta qué redes se van a usar. Se cambian en **Ajustes > Redes sociales**. En una publicación ya lista, "Agregar red" suma otra de las elegidas: la IA escribe un texto con el tono de esa red. YouTube solo admite video.

**Segunda cuenta de Buffer.** Se conecta en **Ajustes > Conexiones > Buffer 2**, con una clave creada en esa otra cuenta. Cada una tiene su cuota y sus redes. Si una red está en las dos, Ajustes define la habitual y en cada publicación se puede elegir otra antes de confirmar.

**Un tono por red.** Cada red tiene su propia voz, definida en `TEXTO_RED` de `src/agente.js`. Si un texto casi repite el de otra red, Marketa lo avisa. **Reescribir para (red)** pide a la IA un texto nuevo solo para esa red, sin buscar en internet, y agrega un punto para que una persona confirme los datos.

### Directus (artículos de su web)

1. En Directus cree un usuario para Marketa, con permiso de lectura y creación en la colección de artículos y en los archivos (`directus_files`). Con permiso de borrar archivos, Marketa retira la imagen si Directus rechaza el artículo.
2. En la ficha de ese usuario genere el **token estático** (campo Token), cópielo y guarde. Solo se muestra una vez.
3. En **Ajustes > Conexiones > Directus** escriba la dirección y el token, y pulse "Guardar y probar".
4. Elija la colección, revise en qué campo va cada dato y con qué estado se crea. Marketa propone Borrador si existe. Si Directus exige otros datos, como el tipo o el organizador, elija ahí el valor que llevarán todos los artículos.
5. Marque Directus en **Ajustes > Redes sociales** para que la IA escriba también el artículo.

Marketa solo crea artículos nuevos. Use HTTPS si Directus está en otro servidor: sin HTTPS el token viaja sin cifrar.

### Conexión directa (opcional)

Tiene prioridad sobre Buffer y es la que permite leer resultados.

| Red | Datos | Permisos del token |
|---|---|---|
| Facebook | Identificador y token de **página** | `pages_manage_posts`, `pages_read_engagement`, `pages_show_list` |
| Instagram | Identificador de la cuenta profesional vinculada a la página | el token de Facebook con `instagram_basic` e `instagram_content_publish` |
| LinkedIn | Identificador de la empresa y token | `w_organization_social`; LinkedIn debe aprobar la aplicación |

## Conectar los resultados

| Fuente | Qué necesita |
|---|---|
| Facebook | el mismo token, con `read_insights` |
| Instagram | el mismo token, con `instagram_manage_insights` |
| LinkedIn | el mismo token, con `r_organization_social` y `rw_organization_admin` |
| Google Analytics | identificador de la propiedad y el JSON de una cuenta de servicio, agregada como lector. Active Google Analytics Data API |
| Search Console | la misma cuenta de servicio, agregada al sitio. Active Search Console API |
| Anuncios de Meta | identificador de la cuenta publicitaria y un token con `ads_read` |

Los tokens vencen: si una red responde con un error de permisos, renuévelo. LinkedIn retira cada versión de su API más o menos al año; se cambia en el mismo formulario.

## Marca e historial

En **Marca** puede editar la guía o cargar `marca.md` e `historial.md` del agente anterior. Cada cambio guarda la versión previa en `marca\anteriores`.

Ahí mismo puede subir el **logo** (PNG, JPG o WebP), que se muestra en el menú, en la pestaña del navegador y como foto de perfil en las vistas previas y se guarda en `marca\logo.png`. No cambia la foto real de sus páginas.

En **Clientes reservados** escriba los nombres que no deben publicarse: un texto que mencione a uno queda bloqueado. En una instalación nueva la lista empieza vacía.

Las fotos que la IA puede usar están en `marca/fotos.json`, y los diseños, en `plantillas`. La carpeta `marca` se crea la primera vez a partir de `marca-inicial` y no se sube al repositorio.

## Usuarios, roles y auditoría

Al instalar se entra con una clave de acceso compartida. En **Usuarios** cree primero su usuario de administrador: desde ese momento se entra con usuario y contraseña, y la clave compartida deja de servir. A los demás se les entrega una contraseña temporal, que cambian al entrar.

| Rol | Qué puede hacer |
|---|---|
| Administrador | Todo, incluidos usuarios, auditoría, conexiones, base de datos y actualización |
| Editor | Usar la IA, editar, aprobar, publicar y administrar eventos |
| Redactor | Usar la IA, editar y administrar eventos; no aprueba ni publica |
| Solo lectura | Ver el contenido |

El rol marca los permisos por defecto y cada casilla se ajusta por persona. Un cambio vale al momento. Los usuarios no se borran: se desactivan, para que la auditoría siga completa.

**Auditoría** registra cada ingreso, intento fallido, publicación y cambio, con usuario, fecha e IP. Lo que Marketa hace sola aparece como «Marketa». Desde la web no se puede borrar.

## Abrir a otras personas

En **Ajustes > Acceso a esta web** defina una clave, permita el acceso desde otras PCs y reinicie el servidor. Si sale a internet, póngala detrás de HTTPS. Escriba las credenciales desde la PC del servidor: sin HTTPS viajarían sin cifrar.

Con usuarios, quien olvidó su contraseña ejecuta `node src/clave.js <usuario>` en esa PC y reinicia el servidor. Sin usuarios, si olvida la clave, detenga el servidor, borre las líneas `CLAVE_SAL` y `CLAVE_HASH` de `datos\credenciales.json` y ponga `HOST` en `127.0.0.1`.

## Dónde queda todo

- `publicaciones\AAAA-MM-DD\`: textos, imagen y `verificacion.md` de cada día.
- `datos\credenciales.json`: claves y tokens, en texto. No lo comparta ni lo suba a un repositorio.
- `datos\marketa.db`: historial, ajustes y confirmaciones. Para respaldar todo en un archivo: `npm run respaldo`, o `sudo marketa backup` en un servidor.

Pruebas: `npm test`.
