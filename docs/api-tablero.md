# API del Tablero Finora

## 1. Para qué sirve y cómo se conecta un agente

Un agente (por ejemplo, Claude) carga horas y actualiza tarjetas con una sola llamada, sin abrir el tablero en Chrome. Todo queda a nombre de quien creó el token.

1. **Crear el token:** menú de tu perfil → **Editar mi perfil** → **Tokens de la API**. Elegí el alcance y copialo: se muestra una sola vez.
2. **URL:** `https://TU-PROYECTO.vercel.app/api/v1`, con el encabezado `Authorization: Bearer fin_…`.
3. **Como conector MCP** (recomendado), en Claude Code:

```bash
claude mcp add --transport http tablero https://TU-PROYECTO.vercel.app/api/mcp --header "Authorization: Bearer fin_…"
```

El MCP tiene 4 herramientas: `opciones`, `horas`, `tarjetas` y `cambiar`. Los clientes que solo aceptan OAuth no pueden conectarse todavía.

## 2. Endpoints

Las tarjetas van como `FIN-12`. Integrantes, etapas, trabajos y sprints van por nombre, sin importar mayúsculas ni tildes («gestion», «sprint 2»).

| Método y ruta | Para qué | Pedido | Respuesta |
|---|---|---|---|
| GET `/opciones` | Valores válidos; una vez por sesión | | `{"etapas":[…],"dod":[…]}` |
| GET `/horas` | Entradas de un día o rango | `?usuario=ana&fecha=2026-12-21` | `{"items":[{"id":"a1","desde":"09:00","hasta":"10:30"}]}` |
| POST `/horas` | Cargar | `{"fecha":"2026-12-21","desde":"09:00","hasta":"10:30","desc":"…","etapa":"sprint 1","trabajo":"gestion","tarea":"FIN-12"}` | `{"id":"a1"}` |
| PATCH `/horas/{id}` | Corregir | `{"hasta":"11:00"}` | `{"ok":true}` |
| GET `/tarjetas` | Listar | `?responsable=yo&estado=en curso&sprint=&etiqueta=&num=FIN-1..99&fields=&limit=30&cursor=` | `{"items":[…],"cursor":30}` |
| GET `/tarjetas/{FIN-n}` | Ver completa | `?fields=dod,horas` | `{"dod":{"ok":[…],"falta":[…]}}` |
| PATCH `/tarjetas/{FIN-n}` | Cambiar campos o dar el OK | `{"vence":"2027-01-10","responsables":["Ana"]}` | `{"ok":true}` |
| PATCH `…/dor/{item}` | Tildar la DoR | `{"ok":true}` | `{"ok":true}` |
| PATCH `…/dod/{item}` | Marcar la DoD | `{"ok":true}` o `{"na":"motivo"}` | `{"ok":true}` |
| PATCH `…/criterios/{n}` | Marcar un criterio (posición o `todos`) | `{"ok":true}` | `{"ok":true}` |
| PATCH `…/estado` | Mover | `{"estado":"En revisión"}` | `{"ok":true}` |
| POST `/lote` | Hasta 500 operaciones | `{"ops":[{"op":"dor","tarjeta":"FIN-1..100","item":"datos","ok":true}]}` | `{"ok":98,"omitidas":"FIN-50..51"}` |

- **Operaciones del lote:** `horas`, `horas_editar`, `tarjeta`, `dor`, `dod`, `criterio` y `estado`. Cada una se guarda o falla por su cuenta.
- **Reintentos:** con el encabezado `Idempotency-Key`, repetir un POST no duplica. Vale 7 días.
- **`falta`:** si aparece, el ítem quedó tildado pero todavía no cuenta como cumplido, porque falta cargar ese dato.

## 3. Reglas y errores

La API ejecuta las mismas reglas que la pantalla (los archivos `src/2x-*.js`). Lo único más estricto es que **no deja superponer horas**; la pantalla solo avisa.

| Código | Error | Qué pasó |
|---|---|---|
| 401 | `token_invalido` | Falta, está revocado o ya no estás en el equipo |
| 403 | `sin_alcance` | El token no permite eso |
| 403 | `revision_ajena` | Revisión y Criterios de aceptación los marca alguien que no es responsable |
| 403 | `ajena` | La entrada de horas es de otra persona |
| 403 | `solo_produccion` | Es una vista previa: no escribe |
| 404 | `tarjeta_inexistente` | No existe esa FIN-n |
| 409 | `superpuesta` | Choca con otra entrada; viene su `id` |
| 422 | `regla` | No se cumple una regla del tablero; `detalle` dice qué falta |

- **Hecho** pide subtareas tildadas, el OK de cada responsable y, en Scrum, la DoD. Si hay un solo responsable, la mueve esa persona.
- **Listo** lo marca el PO. El **sprint** lo asignan el SM o el PO.
- Los ítems de DoR de los spikes no se tildan: se cumplen al cargar `spike` (`pregunta`, `tiempo`, `salida`).
- Se pueden cargar horas en tarjetas en Hecho de cualquier fecha.

## 4. Por qué gasta menos tokens

| Tarea | Por Chrome | Por la API |
|---|---|---|
| Cargar una entrada de horas | unos 15.000 (12 pasos) | unos 70 |
| Tildar un ítem de DoR en 100 tarjetas | unos 500.000 (4 pasos por tarjeta) | unos 40 |

Es una **estimación, no una medición**. En Chrome supone 1.250 tokens por paso (una captura o lectura de página). En la API cuenta el texto del pedido y la respuesta, a 3,5 caracteres por token. A eso se suman, una vez por sesión, unos 600 tokens de las herramientas MCP y 400 de `/opciones`.

## 5. Seguridad y cómo revocar un token

- **Revocar:** Tu perfil → Tokens de la API → **Revocar**. Deja de servir al instante. Ahí también se ve el último uso.
- Se guarda solo el hash del token. Ningún token borra datos ni administra integrantes.
- La clave `service_role` está solo en Vercel. El MCP no la usa.
- Los cambios llevan `origen: "api"` en la base; en la pantalla se ven igual.
- La API escribe únicamente en producción; una vista previa de un PR es de solo lectura.

**Riesgos conocidos**

- **El repo del tablero es público.** No hay claves en él, pero cualquiera puede leer las reglas y este documento.
- **Quien tenga tokens de dos personas puede saltear la regla de Revisión:** marca como la segunda lo que hizo la primera. La API no puede detectarlo. No compartas tu token ni le des dos a un mismo agente.
- Las reglas del tablero no están en la base: quien entra con su cuenta podría saltearlas desde el navegador, como hasta ahora.

## 6. Qué quedó afuera o pendiente

- **«No aplica» en criterios de aceptación:** pide un estado propio, visible en la pantalla y respetado por el webhook de GitHub. Hoy la API responde `no_disponible`.
- Crear, archivar o borrar tarjetas, borrar horas y cargar reuniones a varias personas.
- Cambiar la estimación (sale del planning poker) y pedir o aprobar excepciones.
- Vencimiento automático de tokens y conexión MCP con OAuth.
- Correr las pruebas en cada PR: el repo todavía no tiene CI.
