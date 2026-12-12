# A3.35 — Validación estática posterior al cambio de WhatsApp

**Veredicto `PASS_VALIDATION_COMMANDS_IDENTIFIED`.** Lint y TypeScript pasaron en la ejecución manual. El chequeo de formato de los archivos completos falló.

## Preflight

Se verificó el checkout `C:/Users/user/Documents/Altscore/housemate-ai`, rama `main`, HEAD `1962ccff2b16474a5aac8992c22293cf0f434953` e índice vacío. El estado completo contenía 9 archivos rastreados modificados y 105 sin seguimiento. El diff funcional de A3.34 coincide con su informe y queda limitado al adaptador de eventos, al servicio WhatsApp y al harness. Los otros 6 cambios rastreados son preexistentes. El SHA-256 del baseline coincide con el manifiesto. [Informe A3.34](a3-34-paused-webhook-acknowledgement.md) · [Adaptador](../../modules/whatsapp/whatsapp-event.repository.ts) · [Servicio](../../modules/whatsapp/whatsapp.service.ts) · [Harness](../../tests/phase-4-whatsapp-functional.cjs) · [Manifiesto](../../deployment/housemate/manifest.json#L6).

A3.34 acreditó el acuse HTTP 200 `DUPLICATE` idéntico para `claim PAUSED` y `begin PAUSED`, sin agente, envíos ni RPC posteriores. El mismo harness confirmó `STARTED`, `ALREADY_STARTED` y los errores de `begin`. La ejecución fue manual, local y con dobles de prueba. [Evidencia funcional A3.34](a3-34-paused-webhook-acknowledgement.md#pruebas-añadidas).

## Comandos y alcance

| Verificación | Script de `package.json` | Alcance y resultado esperado |
|---|---|---|
| Formato | `npm.cmd run format:check` ejecuta `prettier --check .` | Global sobre archivos que reconoce Prettier, con exclusiones de `.prettierignore`, entre ellas `docs`, `adr`, `.next`, `coverage`, `node_modules` y `package-lock.json`. La comprobación focalizada usa el Prettier local con los tres archivos de A3.34. Resultado esperado: confirmación de formato y salida `0`. |
| Lint | `npm.cmd run lint` ejecuta `eslint .` | Global según la configuración de ESLint con Next Core Web Vitals. Excluye `.next/**` y `coverage/**`, además de los ignores predeterminados de ESLint. La comprobación focalizada recibe los tres archivos de A3.34. Resultado esperado: salida `0` y cero errores. Registrar advertencias si aparecen. |
| TypeScript | `npm.cmd run typecheck` ejecuta `tsc --noEmit` | Global según `tsconfig.json`. Incluye TypeScript y los tipos generados de Next.js disponibles. El harness `.cjs` queda fuera porque `allowJs` es `false`. Resultado esperado: salida `0` sin diagnósticos de error. |

El repositorio no define scripts específicos de formato, lint o TypeScript para WhatsApp. Para acotar formato y lint se invocan los binarios locales con rutas explícitas. ESLint admite el harness `.cjs`, pero el bloque principal de reglas del preset de Next no incluye esa extensión. TypeScript conserva el alcance de proyecto para resolver los aliases y las dependencias del módulo. Se comprobó la existencia de `prettier.cmd`, `eslint.cmd` y `tsc.cmd` en `node_modules/.bin`. `package.json` declara Prettier `3.9.6`, ESLint `9.39.5` y TypeScript `5.9.3`. `next-env.d.ts` y los directorios de tipos generados de `.next` existen en el checkout. Su vigencia queda sin verificar. [Scripts y dependencias](../../package.json) · [Prettier](../../.prettierrc.json) · [Exclusiones de Prettier](../../.prettierignore) · [ESLint](../../eslint.config.mjs) · [TypeScript](../../tsconfig.json).

`npm.cmd run format` ejecuta `prettier --write .` y modifica archivos. ESLint con `--fix` puede reescribir fuentes y `--cache` puede crear caché. El script de TypeScript tiene `--noEmit`, pero la configuración `incremental: true` puede escribir un archivo `.tsbuildinfo`. El bloque manual fuerza `--incremental false` para evitarlo. `npm.cmd run validate` incluye build y pruebas SQL y queda fuera de este incremento. [Orquestador de validación](../../scripts/run-validation.cjs#L12).

## Bloque manual en PowerShell

Pegar el bloque completo en el PowerShell habitual de Windows. Requiere Node.js y npm disponibles en esa sesión y las dependencias locales instaladas. Se ejecuta formato y lint sobre el diff de A3.34, seguidos del chequeo de tipos global. Se detiene al primer código distinto de `0`. Si falla, conservar el comando y el diagnóstico completo para distinguir errores del cambio de los preexistentes.

```powershell
& {
    $ErrorActionPreference = 'Stop'
    Set-Location -LiteralPath 'C:\Users\user\Documents\Altscore\housemate-ai'
    Get-Command -Name 'node.exe', 'npm.cmd' -ErrorAction Stop | Out-Null

    $archivos = @(
        'modules/whatsapp/whatsapp-event.repository.ts'
        'modules/whatsapp/whatsapp.service.ts'
        'tests/phase-4-whatsapp-functional.cjs'
    )

    & .\node_modules\.bin\prettier.cmd --check @archivos
    Write-Host "A335_FORMAT_EXIT=$LASTEXITCODE"
    if ($LASTEXITCODE -ne 0) { throw 'Falló formato. Detente y conserva la salida.' }

    & .\node_modules\.bin\eslint.cmd @archivos
    Write-Host "A335_LINT_EXIT=$LASTEXITCODE"
    if ($LASTEXITCODE -ne 0) { throw 'Falló lint. Detente y conserva la salida.' }

    npm.cmd run typecheck -- --incremental false
    Write-Host "A335_TYPECHECK_EXIT=$LASTEXITCODE"
    if ($LASTEXITCODE -ne 0) { throw 'Falló TypeScript. Detente y conserva la salida.' }
}
```

El resultado esperado son las tres líneas `A335_FORMAT_EXIT=0`, `A335_LINT_EXIT=0` y `A335_TYPECHECK_EXIT=0`. Para verificar todo el repositorio, dentro del mismo bloque se pueden sustituir las invocaciones de Prettier y ESLint por `npm.cmd run format:check` y `npm.cmd run lint`, respectivamente. Mantener las mismas verificaciones del código de salida. El comando de TypeScript ya cubre el proyecto. Los chequeos globales pueden señalar cambios fuera de A3.34.

## Resultados de la ejecución manual

| Verificación | Resultado | Alcance |
|---|---|---|
| Prettier | `A335_FORMAT_EXIT=1` | Tres archivos de A3.34. Dos con diferencias de formato. |
| ESLint | `A335_LINT_EXIT=0` | Tres archivos de A3.34. |
| TypeScript | `A335_TYPECHECK_EXIT=0` | Proyecto completo con `tsc --noEmit --incremental false`. |

El aviso de npm sobre una versión disponible fue informativo. El código de salida de TypeScript fue `0`.

## Diagnóstico de formato

Prettier señaló `modules/whatsapp/whatsapp.service.ts` y `tests/phase-4-whatsapp-functional.cjs`. El adaptador no apareció entre las advertencias. El bloque se detuvo antes de lint y TypeScript. La ejecución manual del diagnóstico devolvió `HEAD_FORMAT_EXIT=1` y `FORMAT_DIFF_EXIT=1` para ambos archivos. Se compararon las líneas removidas de las propuestas de Prettier con el diff local de A3.34 de contexto cero contra `HEAD`.

| Archivo | Procedencia de las diferencias de formato |
|---|---|
| `modules/whatsapp/whatsapp.service.ts` | Las propuestas de Prettier quedan fuera de las líneas cambiadas por A3.34. El archivo ya fallaba en `HEAD`. |
| `tests/phase-4-whatsapp-functional.cjs` | Solo una propuesta coincide con A3.34. Prettier pide dividir en varias líneas la llamada a `.filter(...)` en la comprobación del evento `event-1`. Las demás propuestas afectan líneas de `HEAD`. |

Corregir esa llamada eliminaría la única diferencia de formato atribuible a A3.34. El `--check` de los archivos completos seguiría fallando por el formato anterior. No se editaron el servicio ni el harness. [Línea del harness atribuible a A3.34](../../tests/phase-4-whatsapp-functional.cjs#L1356).

El bloque siguiente comprueba las versiones de `HEAD` con la configuración actual y muestra los cambios que Prettier propone para el contenido local. Usa tuberías nativas de `cmd.exe` para pasar el texto sin conversiones de PowerShell. No escribe código ni archivos temporales. `HEAD_FORMAT_EXIT=1` indica que el archivo en `HEAD` ya difiere del formato esperado. `FORMAT_DIFF_EXIT=1` indica que Git encontró diferencias de contenido. El diff omite diferencias de CRLF y LF. Si aparece vacío después de un `--check` fallido, revisar los finales de línea por separado.

```powershell
Set-Location -LiteralPath 'C:\Users\user\Documents\Altscore\housemate-ai'
$archivos = @(
    'modules/whatsapp/whatsapp.service.ts'
    'tests/phase-4-whatsapp-functional.cjs'
)
foreach ($archivo in $archivos) {
    "ARCHIVO=$archivo"
    cmd.exe /d /c "git show HEAD:$archivo | .\node_modules\.bin\prettier.cmd --check --stdin-filepath $archivo"
    "HEAD_FORMAT_EXIT=$LASTEXITCODE"
    cmd.exe /d /c ".\node_modules\.bin\prettier.cmd $archivo | git --no-pager diff --no-index --ignore-cr-at-eol -U0 -- $archivo -"
    "FORMAT_DIFF_EXIT=$LASTEXITCODE"
}
```

El operador obtuvo los resultados de lint y TypeScript con este bloque independiente en PowerShell.

```powershell
Set-Location -LiteralPath 'C:\Users\user\Documents\Altscore\housemate-ai'
& .\node_modules\.bin\eslint.cmd modules/whatsapp/whatsapp-event.repository.ts modules/whatsapp/whatsapp.service.ts tests/phase-4-whatsapp-functional.cjs
"A335_LINT_EXIT=$LASTEXITCODE"
npm.cmd run typecheck -- --incremental false
"A335_TYPECHECK_EXIT=$LASTEXITCODE"
```

## Cierre

`git diff --check` fue satisfactorio. Se verificó por SHA-256 que los 114 archivos con cambios preexistentes conservan su contenido. A3.35 añadió únicamente este informe. El estado final tiene 9 archivos rastreados modificados y 106 sin seguimiento, con el índice vacío. Las herramientas Node se ejecutaron únicamente en el PowerShell del operador. No hubo SQL, conexiones a Supabase o Vercel, despliegues, staging, commit ni push.
