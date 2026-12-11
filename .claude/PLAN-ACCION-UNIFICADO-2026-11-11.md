# PLAN DE ACCIÓN UNIFICADO — 2026-11-11
> Junta el plan anterior (INFORME-PROBLEMAS-REALES, SESION-ACTIVA, pendientes P-1…P-3, K3b/K3c, importador) con el mapa maestro (`.claude/mapa/MAPA-SISTEMA-2026-11-11.md`) y las decisiones de Trini de hoy. Orden = más urgente primero. Cada fase se verifica con tsc + lint + revisión en vivo y se actualiza el mapa.

## Decisiones de Trini (2026-11-11)
1. **Dinero de reparaciones:** entregar el dinero desde el POS **o** desde Reparaciones son ambas válidas y **las dos entran a la venta del día** (un solo resultado en caja/corte).
2. **Crédito:** se puede cobrar desde POS y desde Créditos → **un solo proceso compartido** (espejo) que refleja el cambio en ambos lados y en Reparaciones. Todo pago o anticipo (de crédito o de reparación), venga de donde venga, **genera ticket**; y si el cliente no quiere ticket físico, **se le envía por WhatsApp** (enlace, sin costo).
3. **Catálogos de servicios:** ver "Los 3 catálogos" abajo.
4. **Lotes de piezas:** oculto por ahora (hecho en el menú, sin borrar código).
5. **Borrar clientes:** solo admin o super_admin (hecho).

## Los 3 catálogos de servicios (investigado hoy)
| Catálogo | Dónde vive | De quién es | Qué muestra hoy |
|---|---|---|---|
| `servicios` | tabla BD + pantalla Servicios (admin) + pestaña Servicios del POS + promociones del seguimiento | de cada tienda (`distribuidor_id`) | 2 filas, ambas de papelería: "Copias e impresiones" ($0) y "Enmicado" ($20). Con `precio_fijo`/`min`/`max`. Se cobran en el POS. Ninguna venta los ha usado aún |
| `catalogo_servicios_reparacion` | tabla BD + pantalla Admin › Catálogo Reparaciones (solo super_admin) + selector al crear una orden | de cada tienda | **0 filas.** Con marca, modelo, precio base y tiempo estimado. Lo lee el modal de nueva orden para sugerir precio |
| Lista fija del catálogo público | escrita dentro de `src/app/catalogo/page.tsx` (Cambio de pantalla $599, batería $349…) | de nadie: igual para todas las tiendas | Lo que ve el cliente en la web pública. No se puede editar desde el sistema |
**Propuesta (por aprobar):** un solo catálogo por tienda con "tipo" (papelería / reparación / otro) y, por servicio de reparación, marca-modelo-precio-tiempo. El POS, el modal de orden y el catálogo público leen de ahí. Mientras tanto no se toca nada.

## FASE 1 — Seguridad (EN CURSO, hecho hoy, sin publicar)
Hecho y verificado (tsc y lint limpios; permisos de BD comprobados):
- [x] Empleado desactivado ya no entra (`getAuthContext`).
- [x] Borrar cliente: solo admin/super_admin.
- [x] Ubicaciones, órdenes de compra y borrar producto: ahora verifican que el registro sea de **tu tienda** (`lib/auth/tienda.ts`).
- [x] `/api/configuracion` sin sesión ya no entrega datos del contador ni el token de verificación de WhatsApp.
- [x] `/api/push/send`: ya no acepta el secreto por defecto; si falta `INTERNAL_API_SECRET` queda deshabilitada.
- [x] Base: vista `empleados_activos` y función `calcular_comision_vendedor` cerradas a usuarios web (migración fase94, aplicada).
- [x] Lotes de piezas oculto del menú.
Pendiente de la fase (necesita decisión de Trini):
- [x] **Recuperar contraseña (opción a, decidida):** la ruta pública ya no devuelve el enlace; el admin lo genera desde Personal › botón "Enlace de clave" (copia el enlace y ofrece abrir WhatsApp).
- [x] **Menú Admin:** Categorías, Proveedores y Catálogo de Reparaciones abiertos a admin; Distribuidores sigue solo super_admin (layout propio).
- [ ] `cancelar-folio` sin sesión (diseñada para sendBeacon): exigir sesión o token del folio.

## FASE 2 — Dinero correcto (lo que rompe cuentas)
0. **Reparaciones — arreglar los 6 fallos de columnas inexistentes** (renotificar presupuesto, checklist QA, alerta de anticipo de técnico, resumen del cliente, cron/almacenaje, reclamo de garantía) y **conciliar los anticipos** de órdenes entregadas/canceladas ($30,840) con Trini, orden por orden. Detalle en `mapa/A-reparaciones.md` §6.
1. **Ticket de anticipo/pago** (58 mm, comprobante para el cliente) para reparaciones y créditos.
2. **Un solo proceso de cobro** (`registrarPago`): reparación desde POS o desde Reparaciones → misma venta del día; crédito desde POS o desde Créditos → mismo pago, reflejado en ambas pantallas; siempre con ticket (físico 58 mm o enlace de WhatsApp).
3. Devoluciones y cancelación de venta (P-1, P-2): sin doble reintegro de stock, movimiento de caja.
4. Venta a crédito: ampliar `metodo_pago` o guardar el crédito aparte (decisión técnica a presentar). Pagos de crédito: columna `detalle_pago`.
5. Kits en F9/F12 (expandir como el cobro normal) y comprobar el precio del kit.
6. Promociones en el POS (`servicio_id` uuid) y `incrementar_stock`.
7. Caja: bloquear venta sin caja; cierre guiado de las 4 abiertas y los 20 cierres en $0 (en la próxima sesión de Trini); alerta de descuadre.


### Avance Fase 2 (2026-11-11)
- [x] Los 6 fallos de columnas inexistentes en reparaciones (renotificar, checklist, alerta de anticipo de técnico, resumen del cliente, cron/almacenaje, motivo de garantía) + alertas internas en el panel "Por aprobar" (descuadre de caja incluido).
- [x] **Comprobante de anticipo y de abono de crédito**: ventana común con ticket térmico 58 mm, imprimir desde navegador o WhatsApp en texto (con enlace de seguimiento en reparaciones). Se abre sola al registrar un anticipo (en Reparaciones y POS, es la misma pantalla) y un abono desde la ficha del crédito.
- [x] **Pagos de crédito**: ya se pueden guardar (columna `detalle_pago`, cobrador y tienda tomados de la sesión); el crédito se marca `pagado` al liquidarse; vendedor puede registrar abonos.
- [x] **Cobro del saldo final**: desde Reparaciones se registra igual que en el POS (fila aplicada + `cobro_reparacion`), entra al "dinero del día" y al cuadre solo si es efectivo; exige caja abierta; comprobante al cobrar (Reparaciones y POS). El POS ya espera el flujo de entrega (antes quedaba sin esperar y en Cloudflare se cortaba: anticipos sin aplicar, sin bolsa virtual ni garantía).
- [x] **Anticipo por depósito bancario**: la base no lo admitía (CHECK) → corregido. El cuadre de caja ahora cuenta la parte en efectivo de pagos mixtos.
- [x] **Devoluciones**: ya no se regresa el stock dos veces (trigger corregido y probado con 3 casos en la base); "devolución total" suma todas las devoluciones de la venta.
- [x] **POS F9/F12 y kits**: un solo núcleo de cobro para botón, F9 y F12 (kits, descuento por puntos y canje de puntos iguales en los tres); precio del kit exacto; F9 no abría porque el manejador leía valores viejos.
- [ ] Pantalla de cobro de crédito dentro del POS: **aplazada por decisión de Trini** (mantener para el futuro).
- [ ] Falta (resto): pantalla de cobro de crédito dentro del POS (hoy solo en Créditos), comprobante en el cobro de saldo/entrega, venta a crédito (`metodo_pago` no admite 'credito'), tarjeta como método de abono (el CHECK de `pagos` no la admite).

## FASE 3 — Órdenes de reparación al día
1. Cerrar las 57 `listo_entrega` (mediana 117 días) con el flujo de entrega: guiado, orden por orden, con Trini.
2. Revisar las 77 `recibido` (49 sin técnico).
3. Unificar estados: un solo `EstadoBadge`/etiqueta desde `estados.ts` (10 archivos con mapa propio).
4. Unificar pantallas: Órdenes + Panel técnico como una sola; `[id]` abre el drawer.
5. Columnas de dinero de la orden: definir cuál manda.

## FASE 4 — Inventario y compras
1. Una sola regla de stock bajo (`stock.ts`) en Productos, Sugerencias, POS, Alertas y Dashboard.
2. Todas las altas/bajas de stock dejan bitácora (hoy 10 filas de movimientos).
3. Importador de notas de compra (Aronium + cámara IMEI) cuando lleguen las muestras; costos de productos (113 sin costo).
4. Menú de inventario: de 14 accesos a 4 áreas con pestañas.

## FASE 5 — Servicios, clientes y limpieza
1. Catálogo único de servicios (propuesta arriba).
2. Duplicados de teléfono en clientes (22).
3. Apartados (1 mes, aviso +10 %, ticket 58 mm); descuentos (empleado ≤10 % con solicitud al admin; admin ≤100 %) validados en servidor.
4. Cron de recordatorios y almacenaje: arreglar columnas inexistentes.
5. WhatsApp: se mantiene modo enlace (sin costo); definir cómo entregar enlaces del portal del cliente.
6. Sentry pausado.

## Avance 2026-12-11
- [x] POS: el botón dice "Cobrar saldo y entregar" cuando la orden está lista; si no lo está, el pago se registra como anticipo (antes se guardaba el dinero y respondía error: riesgo de cobro doble).
- [x] Ticket de entrega con total, anticipos, saldo cobrado y garantía (térmico, navegador o WhatsApp), también al entregar sin cobro. El comprobante se muestra desde el layout (antes en Reparaciones se cerraba al pasar la orden a entregado).
- [x] Garantía confirmada por Trini (ver abajo).
- [x] **Garantía por pantalla (2026-12-11):** original/OLED 90 días, Incell 30. Se pregunta al entregar (POS y Reparaciones), obligatorio si la orden habla de pantalla; aplica a la garantía registrada, ticket, WhatsApp, PDF y términos. Regla única: `lib/reparaciones/garantia.ts`.

## Cierre de Fase 2 (2026-12-11)
- [x] Promociones se pueden cobrar; `incrementar_stock` reparada; venta a credito (enganche al corte y al dinero del dia); venta sin caja bloqueada (las capturadas sin internet se respetan).
- [x] Columnas inexistentes en dinero corregidas: devoluciones (`producto_nombre`), saldos de credito (`pagos` no tiene `estado`), resumen del cliente en POS, garantias del portal.
- Pendiente que depende de Trini: cierre guiado de cajas abiertas / cierres en $0, conciliacion de anticipos de ordenes viejas.
- [x] Abonos: el credito solo se marca pagado al cubrir capital + interes. PENDIENTE decidir: las pantallas de credito/cartera muestran saldo sin interes.

## Correccion 2026-12-11 (reporte de Trini: cobrar y entregar no avanzaba)
- Causa: el servidor exige indicar la pantalla (orden de pantalla) y el aviso se dibujaba detras del modal; en Reparaciones el selector no se dibujaba (import sin usar). Corregido: selector y errores dentro del modal en POS y Reparaciones, error visible, boton bloqueado hasta elegir pantalla.
- Aviso "hay version nueva, recargar" (/api/version + NEXT_PUBLIC_BUILD_ID) para pestanas abiertas todo el dia.

## Avance 2026-12-11 (pedido de Trini: puntos 2, 4 y 5)
- [x] Guardar cotizacion y agregar parte en la tarjeta de la orden no guardaban (llamaban a PATCH, que la ruta no tiene) y no avisaban; ahora usan PUT y muestran el error. Quitar la ultima pieza del presupuesto ahora si se guarda. El formulario de presupuesto ya no se reinicia solo.
- [x] Mensaje al cliente tras cambiar de estado: ventana global (MensajeEstadoHost) para tarjeta, drawer, cambios criticos y cancelacion; el texto de presupuesto/seguimiento lleva el enlace de seguimiento.
- [x] Boton Registrar anticipo en la tarjeta y en el encabezado del drawer (sin abrir el presupuesto); si no hay presupuesto aun, no se limita por saldo.
- [ ] Punto 1 (formulario crear orden compacto) y punto 3 (fallas por categoria): propuesta enviada a Trini, esperando visto bueno.

## Clientes (2026-12-11)
- [x] Boton "Editar cliente" en Crear orden (nombre, telefonos, correo, direccion) sin crear cliente nuevo; un cliente puede tener varios telefonos (tabla cliente_telefonos; clientes.telefono sigue siendo el principal). PUT /api/clientes/[id] ya no acepta cambiar la tienda.
- [x] Herramienta de unificacion lista (funcion SQL unificar_clientes + bitacora clientes_unificados), probada y revertida. NO se ejecuta hasta que Trini confirme grupos (lista: .claude/verificacion/clientes-posibles-repetidos-2026-12-11.csv, no se sube a Git).
- [ ] Pendiente: buscar por telefonos adicionales en seguimiento publico y portal; pantalla/API para unificar.
- [ ] Buscador de Ordenes: propuesta entregada, esperando visto bueno (normalizar acentos/espacios, nombre completo, telefono, email; servidor con cliente).
- [ ] POS 8 cambios + permisos por solicitud: por fases despues del buscador.
