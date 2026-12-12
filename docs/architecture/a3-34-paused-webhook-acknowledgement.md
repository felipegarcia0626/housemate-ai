# A3.34 — Acuse del webhook para eventos WhatsApp pausados

**Veredicto `PASS_PAUSED_WEBHOOK_ACKNOWLEDGED`.** La ejecución manual del harness en PowerShell del 30 de noviembre de 2026 confirmó que `fn_begin_whatsapp_event` con resultado `PAUSED` produce el acuse HTTP 200 `{"ok":true,"status":"DUPLICATE"}`, sin trabajo ni RPC posteriores sobre el evento. El mismo harness confirmó las regresiones de `STARTED`, `ALREADY_STARTED` y errores de `begin`.

## Preflight y comportamiento

Se verificó el checkout `C:/Users/user/Documents/Altscore/housemate-ai`, rama `main`, con HEAD `1962ccff2b16474a5aac8992c22293cf0f434953`. Antes de editar, el diff contra ese SHA estaba vacío para la ruta, el servicio, el adaptador y los tests WhatsApp consultados. La evidencia de A3.30–A3.33 sitúa el error en el caller. `claim` admitía `PAUSED` y respondía `DUPLICATE`, mientras que el adaptador de `begin` rechazaba el mismo estado. El rechazo entraba al manejo de errores e intentaba `fail` y liberar el lease antes de devolver 500. [A3.30](a3-30-deployment-version-and-whatsapp-compatibility.md) · [A3.31](a3-31-deployed-code-r3-compatibility.md) · [A3.32](a3-32-whatsapp-rpc-contract-reconstruction.md) · [A3.33](a3-33-whatsapp-paused-event-semantics.md).

El adaptador acepta ahora `PAUSED` específicamente para `begin`. La rama del servicio retorna `DUPLICATE` antes de leer el contexto, vincular el evento o entrar al agente. Al salir cancela el heartbeat local y omite el RPC de liberación. Tampoco llama a `fail`, `finish`, RPC de borradores o de entrega. El webhook serializa el mismo resultado que para `claim PAUSED`. Se conserva la limpieza previa en `ALREADY_STARTED` y en errores de `begin`. El heartbeat conserva su momento de inicio original. Una renovación iniciada mientras `begin` estaba pendiente queda sujeta al fence SQL existente y la rama pausada no inicia ninguna renovación adicional. [Adaptador](../../modules/whatsapp/whatsapp-event.repository.ts#L46) · [Servicio](../../modules/whatsapp/whatsapp.service.ts#L1063) · [Limpieza](../../modules/whatsapp/whatsapp.service.ts#L1114) · [Respuesta HTTP](../../app/api/webhooks/whatsapp/route.ts#L96) · [Guard y renovación](../../database/migrations/0051_whatsapp_admission_drain_barrier.sql#L198).

## Pruebas añadidas

El harness existente invoca el POST firmado y recorre el servicio y el adaptador reales con Supabase, el agente y el transporte saliente sustituidos por dobles de prueba. La salida compartida de la ejecución manual contiene los dos `PASS` específicos de A3.34 y el `PASS` final del harness (`Route, Adapter and Channel have no direct persistence access`). Las aserciones aprobadas se detallan a continuación. [Harness](../../tests/phase-4-whatsapp-functional.cjs#L1324).

| Caso | Aserciones |
|---|---|
| `CLAIMED` → `begin PAUSED` | HTTP 200 y cuerpo `DUPLICATE`. El registro de operaciones solo admite `claim` y `begin`. El recibo simulado conserva `PAUSED`, el token anulado y su entrada de deduplicación. |
| Reenvío firmado del mismo evento → `claim PAUSED` | HTTP 200, cuerpo idéntico byte por byte y una sola llamada a `claim`. Los contadores del agente y de mensajes salientes permanecen iguales durante los casos sin trabajo. |
| `STARTED` | HTTP 200 `PROCESSED`. Se verifica el orden `claim` → `begin` y se conservan las aserciones sobre el contexto, el agente y el envío esperado. |
| `ALREADY_STARTED` | HTTP 200 `DUPLICATE` con la liberación de contexto que ya tenía esa rama, sin agente ni envío. |
| Error de RPC de `begin` y estado inválido `DUPLICATE` desde `begin` | HTTP 500 sanitizado, con la secuencia existente `fail` y liberación, sin agente ni envío. |

`git diff --check` fue satisfactorio. El intento inicial en Codex terminó con `EPERM` (`lstat 'C:\Users\user'`, salida 1) antes de cargar el harness. La ejecución manual aportó la evidencia del webhook. No se aportaron resultados de los harnesses relacionados, formato, ESLint ni TypeScript. El ensayo usa mocks. La concurrencia del servidor y el comportamiento en producción quedan fuera de lo validado. La prueba SQL de la carrera descrita en A3.33 solo se revisó.

## Verificaciones complementarias en PowerShell

Los siguientes comandos quedan disponibles para verificar la vinculación, el agente y las comprobaciones estáticas en PowerShell. El bloque se detiene al primer error y usa mocks y comprobaciones locales. El harness principal, `node .\tests\phase-4-whatsapp-functional.cjs`, ya se ejecutó manualmente.

```powershell
& {
    Set-Location -LiteralPath 'C:\Users\user\Documents\Altscore\housemate-ai'

    node .\tests\phase-4-whatsapp-linking-http-functional.cjs
    if ($LASTEXITCODE -ne 0) { throw 'Falló el harness de vinculación.' }

    node .\tests\phase-4-agent-functional.cjs
    if ($LASTEXITCODE -ne 0) { throw 'Falló el harness del agente.' }

    $archivos = @(
        'modules/whatsapp/whatsapp-event.repository.ts'
        'modules/whatsapp/whatsapp.service.ts'
        'tests/phase-4-whatsapp-functional.cjs'
    )
    & .\node_modules\.bin\prettier.cmd --check @archivos
    if ($LASTEXITCODE -ne 0) { throw 'Falló el chequeo de formato.' }

    & .\node_modules\.bin\eslint.cmd @archivos
    if ($LASTEXITCODE -ne 0) { throw 'Falló ESLint.' }

    npm.cmd run typecheck
    if ($LASTEXITCODE -ne 0) { throw 'Falló TypeScript.' }

    git diff --check
    if ($LASTEXITCODE -ne 0) { throw 'Falló git diff --check.' }
}
```

## Archivos y cierre Git

- [Adaptador de eventos](../../modules/whatsapp/whatsapp-event.repository.ts) y [servicio WhatsApp](../../modules/whatsapp/whatsapp.service.ts) modificados.
- [Harness funcional del webhook](../../tests/phase-4-whatsapp-functional.cjs) modificado.
- Este informe es el único archivo nuevo.

HEAD y rama permanecen iguales. El preflight encontró 6 archivos rastreados modificados y 104 archivos sin seguimiento, incluidos los 103 indicados y el informe previo A3.33. Se preservaron los 110 archivos preexistentes. A3.34 deja 9 archivos rastreados modificados y 105 sin seguimiento en total, con el índice vacío. No hubo SQL, conexiones a Supabase o Vercel, cambios en migraciones, baseline ni producción, deploy, staging, commit o push.
