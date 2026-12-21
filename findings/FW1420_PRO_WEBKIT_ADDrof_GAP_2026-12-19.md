# FW 14.20 PS5 Pro (CFI-7000) — WebKit User's Guide canvas UAF: same-type R/W confirmado, oracle AB muerto, addrof = gap abierto

**Reporter:** elanonimo832 (confirmador externo original del CVE)
**Fecha:** 2026-12-19
**Hardware:** PS5 Pro CFI-7000, firmware 14.20 real, User's Guide webview (WebKit 605.1.15, UA `PlayStation 5/14.20`)
**Vector:** CVE-2026-43720 (Canvas2D UAF), trigger `getContext('bitmaprenderer', {alpha getter reentrante})` → el contexto 2d interno se libera, el wrapper JS (`innerCtx`) sobrevive.
**Grade:** [M] medido en device (beacons), [R] replicado 300× same-type estable.

## Resumen ejecutivo

En el webview del User's Guide de una **PS5 Pro 14.20** el UAF de Canvas2D se dispara de forma determinista y el slot liberado (contexto 768B) se reclaima de forma **estable** con same-type spray (300 canvas 2d). El wrapper UAF (`innerCtx`) aliasa el contexto vivo del canvas reclaimó (`spray[sIdx]`), dando **R/W de los campos del state como doubles exactos** + `innerCtx.canvas` funcional. Layout del state struct calibrado.

**El oracle de lectura arbitraria de devravik (V650, AB reclaim + forge `m_stateStack.m_buffer`) NO porta al webview Pro**, y el leak de dirección (addrof) queda como gap abierto. Documentado abajo con beacons.

## Primitivo confirmado: same-type reclaim

- Trigger: `canvas.getContext('bitmaprenderer', uafOpts)` con getter `alpha` que hace `innerCtx = canvas.getContext('2d')` de forma reentrante. El outer bmr libera el 2d. `innerCtx != null`, `bmrCtx != null`. [R]
- Flush: 600× `new ArrayBuffer(16)`.
- Same-type spray: 300 canvas 1×1 con `ctx.lineWidth = 1 + s*0.001`. Uno reclaima el slot.
- Identificación: `innerCtx.lineWidth` devuelve `1 + sIdx*0.001` → `sIdx` exacto. Observado `spray[9]` (lw=1.009) y `spray[11]` (lw=1.011) en corridas distintas. [R]
- `innerCtx` aliasa el contexto vivo de `spray[sIdx]`: R/W vía `innerCtx` y vía `sprayCtx[sIdx]` son el mismo estado (lineWidth coincidente). [M]

## Layout del state struct (calibrado, f4w)

Set de dobles distintos conocidos sobre el contexto reclaimó, lectura cruda (f2h) vía `innerCtx` (alias):

| campo | valor set | hex crudo | tipo |
|---|---|---|---|
| lineWidth | 11.111 | `402638d4fdf3b646` | double |
| miterLimit | 22.222 | `403638d4fdf3b646` | double |
| globalAlpha | 0.3333 | `3fd554c985f06f69` | double |
| shadowBlur | 44.444 | `404638d500000000` | **float** (44.444000244140625) |
| shadowOffsetX | 55.555 | `404bc70a40000000` | **float** (55.55500030517578) |
| shadowOffsetY | 66.666 | `4050aa9fc0000000` | **float** (66.66600036621094) |
| lineDashOffset | 77.777 | `405371ba5e353f7d` | double |
| transform a-f | 1.5..6.5 | `3ff8..`/`4004..`/`400c..`/`4012..`/`4016..`/`401a..` | 6×double |

- shadowBlur/OffsetX/OffsetY se guardan como **float** (precisión 44.444000244140625), el resto double.
- `innerCtx.canvas` → `1x1 tag=CANVAS` (m_canvas válido con same-type, sin OOM). [M]
- `save()×3` (state al heap, m_size=4) y `restore()×2` (m_size=2): mismos dobles, sin OOB visible. [M]
- `getLineDash()` tras `setLineDash([1.1,2.2,3.3])` devuelve **6** valores `[1.1,2.2,3.3,1.1,2.2,3.3]` (patrón duplicado de WebKit, NO heap adyacente — groom con 300 contextos no lo mueve). [M]

## El wall: oracle AB + addrof muertos en el webview Pro

### AB reclaim muerto (f4e, f4v)
- Sweep de 18 size-classes (64B–32KB) post-trigger: **ningún ArrayBuffer reclaima el slot** del contexto canvas. Los ABs caen en otra zona de heap que el slot del contexto 768B. [M]
- Two-stage (f4v): same-type reclaim (contexto vivo de spray[11] con datos reales: vtable, m_canvas, m_buffer=H, state) → liberar spray[11] + presión GC (400×1MB) → AB(768)×500 → `DataView` scan: **0 ABs con datos no-cero**. El slot queda **ceroeado por Sony** al liberar el contexto. Sin DataView crudo → sin vtable/m_canvas/m_buffer. [M]

### Oracle V650 (devravik retail) no porta (f4s, f4t)
- Port exacto de V650 (canvas 1×1, bmr+alpha getter, flush 600, AB(768)×200 spray, forge `m_buffer@+112`/`m_cap@+120`/`m_size@+124` u32, read `innerCtx.lineWidth`): UAF OK, SPRAY OK, **OOM en el read `lineWidth`** en targets stack mapeados (0x7ffffffc0000, 0x7fffffffc000). [M]
- f4t diagnóstico 3 fases:
  - fase 0 (AB reclaim + forge, spray 500): UAF+SPRAY+FORGED OK, muere en el **primer read** (ni `innerCtx.canvas` beacona — m_canvas=0 ceroeado por Sony → deref null → OOM).
  - fase 1 (slot ceroeado, sin spray): `m_buffer=0 m_size=0`, OOM en read `lineWidth` (null deref).
  - fase 2 (**same-type reclaim 300 canvas**): `LW-SAMETYPE lw=1.011 hex=3ff02d0e56041893`, **funciona, cero OOM**. [R]
- Conclusión: en el webview Pro el read estable es **same-type** (contexto vivo con m_canvas/vtable/m_buffer válidos), no AB reclaim (slot ceroeado). [R]

### State fields sin punteros (f4u, f4w, f4x)
- Todos los campos expuestos por `innerCtx` (lineWidth/miterLimit/globalAlpha/shadowBlur/offsets/lineDashOffset/transform) = dobles calibrados limpios. `PTR-SCAN: 0` (hi32 en rangos eboot `0x6..`/heap `0x3..`/`0x0000000X`/stack `0x00007fff`). [M]
- lineDash OOB = patrón duplicado, no heap. [M]

## El gap abierto: leer la cabecera del contexto

El contexto reclaimó vive en `C` (768B heap): `vtable` en C+0 (puntero eboot), `m_canvas` en C+32 (puntero heap), `m_stateStack.m_buffer` en C+112 (= C+128 inline, o H heap tras save). El state inline arranca en C+128.

`innerCtx` lee el state vía `m_buffer` (C+128 inline): `innerCtx.lineWidth = *(C+128+48) = *(C+176)`. Los campos de la cabecera (C+0, C+32, C+112) están **16–128 bytes antes** del state, y ningún getter de JS los expone crudos.

Para leakar una dirección basta leer C+112 (el puntero `m_buffer` = dirección del contexto + 128): forjar `m_buffer = C+64` haría `innerCtx.lineWidth = *(C+64+48) = *(C+112) = C+128` → **dirección del contexto**. El bloqueador es que `m_buffer` lo escribe el motor (inline=C+128, o H heap al exceder la capacidad inline), no hay API JS para apuntarlo a C+64.

## Próximos ángulos (addrof en webview Pro)

1. **Forzar `m_buffer` dentro de la cabecera** vía ciclo save/restore + reallocation, y leer C+112 desde un state stack en heap adyacente a C.
2. **Overflow inline del state stack**: si la capacidad inline ≥ 2, `save()×1` pone `state[1]` en C+528 (overlakea la cola del contexto C+528..C+767 + heap adyacente C+768+). Leer offsets que caigan sobre punteros de la cola (path/backing store) antes del overwrite del motor.
3. **Subdivisión binaria del heap** (estilo V655 de devravik) adaptada a same-type: mapear C vía scan de targets stack/heap con read same-type estable.
4. **Otro objeto UAF** que no sea ceroeado por Sony al liberar (el contexto 768B sí lo es).

## Beacons de referencia

- `beacons_483c7c39` (f4t fases 0/1/2 — same-type funciona, AB OOM)
- `beacons_6e718551` (f4w — calibración state layout, innerCtx.canvas OK)
- `beacons_9ca1b00e` (f4x — lineDash OOB patrón duplicado)
- `beacons_fdcf2225` (f4v — slot ceroeado, 500 ABs cero)
- `beacons_3cceac69` (f4s — port exacto V650, OOM en read)