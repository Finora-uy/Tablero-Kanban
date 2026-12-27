# Tablero Finora · versión web

Tablero Kanban del equipo de Finora (proyecto final, Universidad ORT Uruguay).

- **Dónde vive:** en internet, en la URL de tu proyecto en Vercel (por ejemplo `https://TU-PROYECTO.vercel.app`).
- **Quién entra:** cada integrante, con su email y contraseña.
- **Tiempo real:** todos ven los cambios al instante.

**Costo: $0.**

| Servicio | Plan | Para qué |
|---|---|---|
| GitHub | Free | Guarda el código |
| Vercel | Hobby (uso no comercial) | Publica la web y conecta la base |
| Supabase | Free (se crea desde Vercel) | Base de datos, login y tiempo real |

---

## Puesta en marcha (una sola vez, unos 20 minutos)

### 1. Subir el código a GitHub

1. Creá una cuenta en <https://github.com> si no tenés.
2. Tocá **New repository**.
   - Nombre: `tablero-finora`.
   - Marcalo como **Private**.
   - No agregues README.
3. En esta carpeta, abrí una terminal y corré:

```bash
git init
git add .
git commit -m "Tablero Finora"
git branch -M main
git remote add origin https://github.com/TU-USUARIO/tablero-finora.git
git push -u origin main
```

### 2. Publicar la web en Vercel

1. Entrá a <https://vercel.com> y creá una cuenta con **Continue with GitHub**. Elegí el plan **Hobby**.
2. Tocá **Add New… → Project**, elegí `tablero-finora` y tocá **Import**.
3. No cambies nada: el archivo `vercel.json` ya dice cómo armarla. Tocá **Deploy**.
4. Anotá el link que te da (por ejemplo `https://TU-PROYECTO.vercel.app`).
   Todavía funciona en **modo local**, porque falta la base de datos.

### 3. Crear la base de datos desde Vercel

1. En tu proyecto de Vercel, andá a **Storage → Create Database → Supabase**.
2. Elegí el plan **Free** y la región **South America (São Paulo)**, que es la más cercana.
3. Conectala al proyecto, marcando **todos los entornos**.
   Esto agrega solas las variables `NEXT_PUBLIC_SUPABASE_URL` y `NEXT_PUBLIC_SUPABASE_ANON_KEY`.

### 4. Crear las tablas

1. En **Storage**, tocá **Open in Supabase**.
2. En Supabase, abrí **SQL Editor → New query**.
3. Pegá todo el contenido de [`supabase/esquema.sql`](supabase/esquema.sql) y tocá **Run**.
   Tiene que decir *Success*.
4. Para el planning poker, hacé lo mismo con [`supabase/poker.sql`](supabase/poker.sql) (en una consulta nueva).

### 5. Configurar el login en Supabase

1. Andá a **Authentication → URL Configuration**:
   - En **Site URL**, poné tu link de Vercel: `https://TU-PROYECTO.vercel.app`.
   - En **Redirect URLs**, agregá `https://TU-PROYECTO.vercel.app/**`.
2. Andá a **Authentication → Sign In / Providers → Email** y dejá activado **Confirm email**.
   Es importante: así nadie puede crear una cuenta con el email de otro.

### 6. Volver a publicar

En Vercel, andá a **Deployments**, abrí el menú **⋯** del último deploy y tocá **Redeploy**. Así la web toma las variables de la base de datos.

### 7. Entrar y sumar al equipo

1. Abrí tu link, tocá **Crear cuenta** y usá tu email.
2. Confirmá el email con el link que te llega y entrá.
   **La primera cuenta confirmada queda invitada automáticamente.**
3. Completá **Sumate al tablero** con tu apodo, rol y color.
4. Andá a **Equipo → Invitar al equipo**, cargá el email de cada amigo y pasales el link.
   Cada uno crea su cuenta con **ese mismo email**.

### 8. (Opcional) Traer lo que había en el tablero de Claude

1. En el Artifact de Claude, abrí el menú de tu perfil → **Exportar o importar** → **Respaldo completo (.json)**.
2. En la web, abrí el mismo menú → **Importar un respaldo** y elegí ese archivo.

---

## Recordatorios por email (opcional)

En una tarea con varios responsables, el botón **Recordar OK** les manda un email para que den su OK. Lo manda el servicio `api/recordar-ok.js` (Vercel Function, gratis) a través de **Brevo** (plan gratis: 300 mails por día).

En «En revisión», el botón **Rever** (junto a cada responsable) le quita el OK a esa persona, deja anotado qué tiene que revisar (también como comentario) y le manda un email con ese texto. Sirve también en tareas con un solo responsable. La marca «A rever» se borra cuando vuelve a dar el OK o la tarea cambia de columna. Usa el mismo servicio y las mismas claves que el recordatorio.

1. En Brevo: verificá la dirección que va a mandar (**Senders**) y creá una clave en **SMTP & API → API Keys**.
2. En Vercel, **Settings → Environment Variables** (marcá *Production* y, para las claves, *Sensitive*):

| Variable | Qué es |
|---|---|
| `BREVO_API_KEY` | la clave de Brevo |
| `BREVO_SENDER_EMAIL` | el email verificado que manda los mails |
| `BREVO_SENDER_NAME` | el nombre que ve quien recibe (ej.: Tablero Finora) |
| `SUPABASE_SERVICE_ROLE_KEY` | la clave **secret** de Supabase (Project Settings → API Keys) |

3. Volvé a publicar. Sin estas variables el tablero funciona igual: solo falla el envío, con un aviso claro.

⚠️ La clave secret de Supabase da acceso total a la base: va **solo** en Vercel, nunca en el código ni en el chat. Para que nadie reciba spam, se puede recordar **una vez cada 6 horas por persona y tarea**.

## Alerta de tareas vencidas (opcional)

**Todos los lunes a las 8:00 (hora de Uruguay)** el tablero le manda un email a cada integrante que tenga tareas vencidas, con la lista y los días de atraso. Lo dispara **Vercel Cron** (gratis) sobre `api/alerta-vencidas.js` y lo manda Brevo, igual que los recordatorios de OK. Cuentan las tareas con fecha anterior a hoy que no están en la columna final, ni archivadas, ni en Ideas.

Usa las mismas variables de arriba y suma una:

| Variable | Qué es |
|---|---|
| `CRON_SECRET` | una contraseña larga y al azar (por ejemplo, 32 caracteres). Vercel se la manda sola al cron; sin ella nadie más puede disparar los mails. Marcala *Sensitive* |

- El horario del cron está en `vercel.json`: `0 11 * * 1` es lunes 11:00 UTC, o sea 8:00 en Uruguay (no tiene horario de verano). En el plan gratis Vercel lo corre **en algún momento de esa hora** (entre las 8:00 y las 8:59).
- Solo le llega a quien ya entró al tablero con su cuenta y se sumó a **Equipo**: sin cuenta no hay email al cual escribirle.
- Se manda una sola alerta por día, aunque Vercel repita la llamada.
- Para probarla sin esperar al lunes: **Vercel → Settings → Cron Jobs → Run** (corre en ese momento y manda los mails de verdad).

## Integración con GitHub (opcional)

Cada tarea muestra en la sección **Código** sus ramas, PRs (con su estado de revisión) y commits del repo del producto, el que indiques en la variable `GITHUB_REPO` (formato `dueño/repo`, obligatoria). Solo se aceptan avisos de ese repo. Lo recibe el servicio `api/github-webhook.js` cuando GitHub avisa, y lo guarda en las tablas `github_*` de Supabase. Detalle del plan: [`docs/plan-integracion-github.md`](docs/plan-integracion-github.md).

**Convención para que una tarea quede vinculada:**

- **Rama:** `fin-n` en cualquier parte del nombre, por ejemplo `feature/fin-12-importar-csv`. No importan las mayúsculas.
- **Cuerpo del PR:** una línea `Refs: FIN-12` (puede tener varias tareas: `Refs: FIN-12, FIN-13`).
- No se usa el título del PR ni el mensaje de los commits.

Reglas del repo (no las controla el tablero, pero conviene cumplirlas):

- **Nombre de la rama:** `tipo/fin-n-descripcion`, en minúsculas, con guiones y sin tildes ni ñ. Tipos válidos: `feature/`, `fix/`, `docs/` y `hotfix/`. El nombre que sugiere la sección **Código** ya sigue esta regla.
- **Título del PR:** `tipo(ámbito): descripción`, en español, en minúscula y sin punto final. Es un check obligatorio (`titulo-pr`).
- **Cuerpo del PR:** se usa la plantilla, que incluye la línea `Refs:` y la declaración de uso de IA.
- **Aprobaciones:** a `develop` se entra con 1 y a `main` con 2.
- **CI:** si GitHub Actions está bloqueado (por ejemplo, por la facturación de la organización), todos los PRs van a mostrar *CI falló* aunque el código esté bien.

**Usuario de GitHub de cada integrante:** cada uno lo carga en **Equipo → ⚙ (editar)**, en *Usuario de GitHub* (se puede pegar el link del perfil). Así, en la sección **Código** aparece su nombre en vez del @usuario, y en el historial queda, por ejemplo, *Ana vía GitHub* en lugar de *GitHub*. Dos integrantes no pueden tener el mismo usuario.

**Qué hace solo:**

- Cuando se crea la rama, la tarea pasa a **En curso**. Si no tiene estimación en puntos, no se mueve y queda una nota en el historial.
- Cuando el PR queda listo para revisión (abierto y no borrador), la tarea pasa a **En revisión**.
- Cuando alguien aprueba el PR, se marca **Revisión** en la Definition of Done. Si después piden cambios o se descarta la aprobación, se desmarca.
- Cuando el PR se mergea a `develop`, se marcan los criterios de la DoD que falten y los criterios de aceptación, y la tarea pasa a **Hecho** sin esperar el OK de los responsables. Vale para todas las tareas vinculadas al PR (por la rama o por `Refs:`).
- Si la tarea tiene otro PR abierto, no pasa a Hecho hasta que se mergee el último. Los PRs a otras ramas (por ejemplo, a `main`) no marcan la DoD ni cierran tareas.
- Las horas no se completan solas: si la tarea llega a Hecho sin horas registradas, **Seguimiento** sigue pendiente y sus puntos no suman en la velocidad hasta que se carguen.
- Nunca retrocede una tarea, ni toca las archivadas. Cada movimiento queda en el historial firmado por **GitHub**.
- Ignora los bots (Dependabot), los tags y los pushes a `main`.

**PRs para revisar:** cada tarjeta muestra la insignia de su PR (`#12 En revisión`, `Aprobado`, `Cambios`, `Mergeado`). En el panel **Requiere tu atención**, al costado del tablero, la sección **Pendientes de revisar** lista los PRs abiertos que nadie revisó todavía, del más viejo al más nuevo, sin los tuyos. Los puede revisar cualquiera. Si uno lleva más de 48 h esperando, se marca en rojo en el panel y en la tarjeta. El reloj arranca cuando el PR queda listo para revisión. Vuelve a empezar si le piden revisión de nuevo, o si pidieron cambios y el autor sube commits nuevos.

**Sin vincular a una tarea:** en el mismo panel aparecen las ramas y los PRs abiertos que no siguen la convención. Son ramas sin `fin-n` en el nombre, PRs sin la línea `Refs:` o con un número que no existe en el tablero. Cada uno dice qué falta corregir. Cada integrante ve los suyos, según su usuario de GitHub, y quien tiene el rol **SCM** ve los de todo el equipo. No cuentan `main`, `develop` ni las ramas `release/…`, ni una rama que ya tiene un PR (en ese caso se revisa el PR).

**Estado del CI:** cuando corre un workflow de GitHub Actions en una rama, la sección **Código** muestra *CI en verde*, *CI corriendo*, *CI falló* o *CI cancelado* al lado del PR, o de la rama si todavía no tiene PR. Si hay varios workflows, manda el peor, y al tocarlo se abre esa corrida. Si falla el CI de un PR abierto, la tarjeta lo marca con *CI falló* y el panel **Pendientes de revisar** también lo avisa. No se muestra el CI de `develop`.

**Matriz de trazabilidad:** en **Resumen → Matriz de trazabilidad (.xlsx)** se descarga un Excel para la documentación. Arma una fila por requisito y tarea, con su PR, el estado de revisión, el CI, las ramas y los commits. Una segunda hoja muestra la cobertura de cada requisito: cuántas de sus tareas están terminadas y qué PRs ya se mergearon. El requisito sale del campo **Requerimiento** de la tarea (por ejemplo `RF-12`; se pueden poner varios separados por coma). Las tareas con código pero sin requisito aparecen al final como *Sin requisito*, y las archivadas no se incluyen.

**Puesta en marcha:**

1. Confirmar que el repo del producto permite crear webhooks (hace falta ser admin del repo o de la organización).
2. Volver a correr [`supabase/esquema.sql`](supabase/esquema.sql) en el SQL Editor. No borra nada: solo suma las tablas de GitHub.
3. Generar un secreto largo y al azar y cargarlo en Vercel como `GITHUB_WEBHOOK_SECRET` (*Production*, *Sensitive*). También hacen falta `GITHUB_REPO` (el repo del producto, formato `dueño/repo`) y `SUPABASE_SERVICE_ROLE_KEY` (la misma de los recordatorios).
4. Volver a publicar.
5. En GitHub, en el repo del producto (no en el del tablero): **Settings → Webhooks → Add webhook**:
   - **Payload URL:** `https://TU-PROYECTO.vercel.app/api/github-webhook`.
   - **Content type:** `application/json`.
   - **Secret:** el mismo valor de `GITHUB_WEBHOOK_SECRET`.
   - **Events:** *Let me select individual events* → **Branch or tag creation**, **Branch or tag deletion**, **Pushes**, **Pull requests**, **Pull request reviews**, **Workflow runs**.
6. GitHub manda un *ping*: en **Recent Deliveries** tiene que aparecer con respuesta **200**.

Cada aviso se procesa una sola vez (se anota en `github_entregas`). Si uno falló, en **Recent Deliveries → Redeliver** se vuelve a procesar.

## Scrum: sprints, Definition of Ready y Definition of Done

La pestaña **Scrum** tiene el calendario del 13/12 al 14/02, los sprints y la planificación. No hace falta tocar la base de datos: los sprints se guardan como un documento más.

- **Roles:** el Scrum Master y el Product Owner se eligen entre los integrantes en **Equipo → Roles del proyecto**. Mientras no se haya elegido nada, sigue valiendo lo que diga el **Rol** del perfil. Hasta que haya alguien en el rol, no se bloquea a nadie. Es una regla de la pantalla: la base de datos solo distingue «del equipo» o no.
- **Suplentes:** en el mismo panel, cada rol puede tener varios. Una suplencia vale *siempre que falte el titular* o solo en un sprint (entero o una semana). El suplente tiene los permisos del rol en esas fechas (el titular no los pierde). Las de un sprint que todavía no se creó empiezan a valer cuando se crea.
- **Sprints:** arrancan el lunes 14/12 y van uno a continuación del otro. El SM o el PO los crean (hay un botón para los 4 de 2 semanas) y eligen cuántas semanas dura cada uno. Al crear «Sprint N» aparecen solas su **etiqueta** y su **etapa** (esta última sirve para cargar horas). No se editan en Ajustes: se borran borrando el sprint, que no puede tener tareas.
- **Título:** en la tarjeta de cada sprint, el SM o el PO pueden ponerle un título; se muestra como «Sprint N: título».
- **Ceremonias en el calendario:** planificación y refinamiento 1 el primer día; refinamiento 2 (SM y PO) a mitad del sprint; revisión y retrospectiva el último viernes.
- **Columna «Listo»:** va entre «Por hacer» y «En curso». Solo el PO pasa una tarea ahí, y solo si cumple la DoR.
- **Etiqueta Sprint:** no se tilda a mano. Se asigna desde Scrum (arrastrando o con «Sumar a…») o desde el campo **Sprint** del detalle, y solo la pone el SM o el PO. La tarea tiene que estar **Lista** (DoR completa + PO) o tener una **excepción** aprobada.
- **Definition of Ready (v1.1, FIN-67):** en el detalle de cada tarea, 10 criterios con quién verifica cada uno. Algunos se comprueban solos (estimación, criterios de aceptación cargados, responsable, RF y MoSCoW); el resto se tilda y queda registrado quién y cuándo. Las investigaciones (spike) y los bugs tienen su propia lista corta. Un ítem de 13 puntos necesita al menos 2 subtareas, cada una con sus puntos.
- **Excepción:** se pide con qué falta, quién lo resuelve y el plazo; entra cuando el SM y el PO dan su acuerdo, cada uno desde su cuenta. Queda en el historial, se ve en la tarjeta y, si el plazo vence sin resolverse, Scrum la marca en rojo.
- **Definition of Done, nivel A (v1.2, FIN-66):** en el detalle de cada tarea de Scrum, 10 criterios. Sin cumplirlos no pasa a «Hecho». Si la tarea tiene un PR, **Revisión** se marca sola al aprobarlo y el resto al mergearlo a `develop` (ver *Integración con GitHub*). Si no tiene PR, los marcan los responsables, salvo **Revisión** y **Criterios de aceptación**, que marca alguien que no sea responsable (si todo el equipo es responsable, cualquiera). Cada criterio admite «No aplica», con el motivo. **Seguimiento** además exige horas registradas y puntos (los spikes no llevan puntos). No se aplica hacia atrás a lo que ya estaba en «Hecho».
- **Excepción de DoD:** motivo, tarea que lo salda y acta del acuerdo del equipo; la aprueban el SM y el PO. Vale solo para los criterios que faltaban al pedirla y aparece en la tarjeta del sprint, para la retrospectiva.
- **Niveles B y C:** el B es una lista en cada tarjeta de sprint (la marca quien tiene el rol **SQA**) y el C una lista en cada hito que no sea de tipo Sprint (la marca el **Gerente de proyecto**). Son informativas: no bloquean nada. Si nadie tiene el rol, las marca cualquiera.
- **Pendiente de acuerdo:** los suplentes de revisión de la sección 06 de la DoD no están programados (los suplentes del tablero son los de SM y PO).

## Planning poker

La pestaña **Planning poker** (solo en la web) sirve para estimar en la primera reunión de cada sprint. Cada uno vota desde su compu mientras hablan por videollamada, y la estimación queda guardada en la tarea sin pasos manuales. Necesita haber corrido [`supabase/poker.sql`](supabase/poker.sql) una vez.

1. **Preparación:** se elige el sprint, quiénes votan y las tareas. Solo entran las que cumplen la DoR salvo la estimación (que sale del poker) o tienen una excepción aprobada. El PO define el orden. La sesión puede quedar armada de antes.
2. **Sala previa:** objetivo del sprint, tareas y quién está conectado. «Comenzar» abre la primera tarea.
3. **Votación:** tras la lectura se inicia el reloj (15 s, se puede cambiar). Cartas 1, 2, 3, 5, 8, 13, «?» y ☕; un punto es una hora. Solo se ve quién ya votó.
4. **Revelado:** con todos los votos o al terminar el reloj. Se guarda la estimación o se debate 1 minuto y se vuelve a votar, según las reglas del equipo (primera y segunda ronda). Con ☕ hay una pausa de 3 minutos, o hasta que alguien toque «Volver a planificación».
5. **Guardado:** la tarea recibe la estimación y la etiqueta del sprint juntas. Si con eso cumple la DoR, queda **Lista**. Las de 13 quedan marcadas «Dividir»: al dividirlas en subtareas con puntos, esos puntos reemplazan los 13 en la capacidad.
6. **Avance y resumen:** a los 5 segundos pasa a la tarea siguiente (se puede pausar). Al final: horas estimadas, pendientes, cards en 13, responsables y la carga de cada uno contra su disponibilidad.

- **Controles:** iniciar el reloj, pausar el avance, repetir, posponer y volver a la tarea anterior. Los usa el SM o su suplente por acuerdo del equipo: el sistema no los bloquea por rol.
- **Lo que cuida la base de datos:** el reloj lo fija el servidor y rechaza los votos fuera de plazo; los votos no se pueden leer hasta el revelado (cada uno ve solo el suyo); el último voto y el fin del reloj no dan dos resultados; y si falla el guardado en la tarea, la sesión no avanza.
- **Reconexión:** si alguien recarga o se le corta la conexión, al volver ve la sesión donde está, con su voto.
- **Historial:** las sesiones cerradas quedan abajo, con cada ronda, quién votó qué y quién no llegó a votar. Sirven para comparar después lo estimado con las horas reales; no para evaluar personas.

## API para agentes (opcional)

Un agente puede cargar horas y editar tarjetas con una sola llamada, sin abrir el tablero. Cada integrante crea y revoca sus tokens en **menú de tu perfil → Editar mi perfil → Tokens de la API**.

1. En Supabase → **SQL Editor**, corré [`supabase/api.sql`](supabase/api.sql) (después de `esquema.sql`).
2. En Vercel tiene que estar `SUPABASE_SERVICE_ROLE_KEY` (la misma de los recordatorios). No hay secretos nuevos.
3. Volvé a publicar. La API queda en `https://TU-PROYECTO.vercel.app/api/v1/…`.

La API **solo escribe en producción**: en una vista previa responde `403 solo_produccion`.

Guía de uso, endpoints y conexión por MCP: [`docs/api-tablero.md`](docs/api-tablero.md).

**Pruebas:** con Docker prendido, corré `npx supabase init`, `npx supabase start` y `npm test`. Usan solo Supabase local y **borran lo que haya en esa base local**; nunca tocan la del equipo.

## Cosas a saber

- **Si nadie entra en 7 días, Supabase pausa el proyecto.**
  - La web muestra "No pudimos conectar con la base de datos".
  - Se arregla entrando a Supabase y tocando **Restore project**. No se pierde nada.
- **Los emails de confirmación y recuperación los manda Supabase, y solo manda pocos por hora.**
  - Si a alguien no le llega, que espere unos minutos y revise spam.
  - Si molesta, se puede configurar un servicio de correo propio en **Authentication → Emails → SMTP** (por ejemplo, Resend tiene plan gratis).
- **Quitar a alguien:** en **Equipo → Invitar al equipo → Quitar**. Deja de poder entrar al instante.
- **Seguridad:**
  - La clave de Supabase que va en la web es la *anon*, que es pública por diseño.
  - Los datos los protegen las reglas del archivo `esquema.sql`: solo los emails invitados y confirmados leen o escriben.
  - Nunca pongas la clave *service_role* en Vercel ni en el código.

---

## Para el que programa

```
src/                    piezas del tablero (se unen en un solo HTML)
  1x-*.css              estilos (13-login.css es solo de la web)
  20-28-*.js            interfaz y lógica compartidas
  29-arranque-claude.js arranque del Artifact de Claude
  30-32-*.js            versión web: Supabase, login, planning poker y arranque
  18-poker.css          estilos del planning poker (solo web)
supabase/esquema.sql    tablas, reglas de acceso y funciones
supabase/poker.sql      planning poker: sesiones, rondas, votos y funciones
supabase/api.sql        API: tokens personales y funciones
api/tablero.js          API para agentes (/api/v1); la lógica está en servidor/ y usa las reglas de src/2x-*.js
pruebas/                pruebas de la API (solo contra Supabase local)
build.mjs               arma dist/index.html (lo corre Vercel)
armar.sh                arma finora-tablero.html (Artifact de Claude)
```

**Para probar en tu compu:**

1. Armá la web:

   ```bash
   node build.mjs
   ```

2. Levantá un servidor local:

   ```bash
   python -m http.server 4173 --directory dist
   ```

3. Abrí `http://localhost:4173`.

Sin variables, la web anda en **modo local**. Para conectarla a la base real, creá un archivo `.env.local` con `NEXT_PUBLIC_SUPABASE_URL=…` y `NEXT_PUBLIC_SUPABASE_ANON_KEY=…`. Ese archivo no se sube a GitHub.

Cada `git push` a `main` vuelve a publicar la web en Vercel.
