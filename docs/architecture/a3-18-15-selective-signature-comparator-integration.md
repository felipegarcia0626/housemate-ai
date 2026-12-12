# A3.18.15 — Integración selectiva del comparador de firmas

**LOCAL_INTEGRATION_READY.** El bloque Types usa el comparador generalizado. La ejecución manual desde PowerShell aprobó las tres suites y el harness desechable en PostgreSQL 18.4.

## Preflight y archivos

Se verificaron `DESKTOP-K0ISP59`, `C:/Users/user/Documents/Altscore/housemate-ai`, rama `main`, HEAD `1962ccff2b16474a5aac8992c22293cf0f434953` e índice vacío. El working tree conservaba los doce cambios históricos, los informes hasta A3.18.14 y cambios preexistentes, entre ellos FINDING-019. A3.18.14 dejó el comparador, su suite de 18 casos, el informe y el registro del hallazgo. Se revisaron además A3.18.11–13 y los harnesses selectivos.

| Archivo | Cambio |
| --- | --- |
| `scripts/personal-selective-readonly.cjs` | Types adapta A3.6, empareja identidades y publica los nuevos contadores. |
| `scripts/postgres-signature-comparator.cjs` | Expone la clave normalizada de entrada, compartiendo las reglas de normalización existentes. |
| `tests/personal-selective-signature-diagnostics.test.cjs` | Verifica el contrato nuevo sobre los casos diagnósticos anteriores. |
| `tests/personal-selective-readonly.cjs` | Adapta el fixture del harness desechable a la referencia con rutinas y tipos. |
| `tests/personal-selective-readonly.test.cjs` | Nueva suite de integración con descriptores reproducibles, sin sockets. La ruta solicitada no existía. |
| `docs/architecture/audit_findings.md` | Registra el avance de FINDING-019. |

Este informe se añadió sin modificar la evidencia previa. El bloque Categories, sus guards, el SQL y el ciclo de TLS y transacción se conservaron.

## Contrato

Antes, el ejecutor admitía solo dos enums en la comparación de firmas y acumulaba incompatibilidad e incertidumbre. Ahora lee las rutinas y los tipos del artefacto A3.6 con huella fijada. Empareja por namespace, nombre y vector ordenado de identidades de entrada, con alias de PostgreSQL normalizados por el módulo compartido. Los OID se resuelven dentro de cada captura. IN, INOUT y VARIADIC forman la identidad de entrada. OUT y TABLE se verifican dentro del vector completo de argumentos cuando existe evidencia.

Una pareja con identidad exacta entra una vez en uno de estos contadores:

| Estado | Contador | Significado |
| --- | --- | --- |
| MATCH | `matched` | Estructura comparable completa y equivalente. |
| INCOMPATIBLE | `incompatible` | Diferencia estructural demostrada dentro de una pareja. |
| UNVERIFIED | `unverified` | Metadatos insuficientes o incoherentes. |
| UNSUPPORTED | `unsupported` | La estructura identificada queda fuera del comparador. |

Las identidades conocidas que solo aparecen en una captura cuentan en `missing` o `additional`, respectivamente. Un cambio de namespace o nombre del enum de entrada cambia la identidad de la sobrecarga. Si quedan identidades desconocidas bajo un mismo nombre, el remanente se contabiliza de forma conservadora en `unverified` como el máximo de los remanentes de cada lado. Este número representa candidatos sin acreditar. Los candidatos ya emparejados quedan excluidos de ese cálculo y no se asignan falsas ausencias. Una identidad conocida duplicada o un catálogo con OID duplicados conserva el fallo cerrado.

El adaptador A3.6 dispone de tipos de entrada y modos, pero carece del vector completo estructurado de tipos OUT/TABLE. Esas parejas conservan su identidad y dan `UNVERIFIED`. Para acreditarlas se necesita el vector estructurado de tipos de todos los argumentos y sus modos en ambos lados. Los snapshots completos sí permiten al comparador distinguir OUT/TABLE en su suite unitaria. Dominios, arrays y compuestos continúan fuera del contrato estructural admitido. Las columnas conservan sus indicadores previos. No se publican descriptores por firma.

La evidencia de A3.18.12 conserva sus campos originales, incluidos ocho coincidencias y un `incompatible_or_unverified`. El nuevo contrato no recalcula ese resultado. Las pruebas nuevas usan descriptores sintéticos y las etiquetas locales de migración 0001. No hay fixture remoto completo. FINDING-019 permanece abierto y la compatibilidad remota sigue pendiente.

## Huellas SHA-256

| Componente | Huella |
| --- | --- |
| Ejecutor selectivo integrado | `b0280399d9e96da8a3c4d10f337286e32147d29d73e2ca47221e96203b156c61` |
| Comparador generalizado | `3041658dc617e6ecd916df7c33216527a7d1a41b807f326fb6b49a9e7b20e106` |
| Módulo de SQL selectivo, intacto | `572407be9cf01253d39e740fdd239c1efcc59833c0c6eab1c12337ae28fb251c` |
| Ciclo remoto compartido, intacto | `8ae9f62d81cb366bee7c75f1d5156a306f0d037b75eaf17c9da655ca73021ee5` |
| Consultas compartidas, intactas | `7d772d207cdf7ad6bd0ea002bb29fd4126559276faba936f227971a28202a1ca` |
| TLS estricto, intacto | `c1f3e01c47701ec383826724b1ca88bee5062ab6118c69394e4a55e19b244627` |

Huellas SQL UTF-8 LF conservadas de A3.18.11: Types `c041db258896e7d3910be6c1c36f7c576f4c848273cf3dce7220e579b3a640bd`, Categories `10f4d62a3d1b1f39f321d9bbcd9416ad4c160fa553ee3f43af688dfa91d69b10`, guard `30c99e9a1225074515fdbbeb37dfd1a738e2f841d14cec3f3198c99fb9d85b49`.

## Ensayos

Codex intentó `node --test .\tests\postgres-signature-comparator.test.cjs`. Node terminó con salida 1 por `EPERM` en `lstat C:\Users\user`, antes de cargar el archivo. Se detuvieron los intentos automáticos. La ejecución manual reportada confirmó 18 pruebas aprobadas del comparador, 7 de diagnóstico y 15 de integración, todas con salida 0, sin fallos ni omisiones. El harness local registró 16 guardas, tres casos de ciclo de sesión y las tres selecciones aprobadas en PostgreSQL 18.4. El supervisor confirmó cero procesos activos, limpieza de la raíz temporal y `A31815_LOCAL_HARNESS_EXIT=0`.

```powershell
Set-Location 'C:\Users\user\Documents\Altscore\housemate-ai'
$nodeExe = (Get-Command node.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
foreach ($suite in @(
  '.\tests\postgres-signature-comparator.test.cjs',
  '.\tests\personal-selective-signature-diagnostics.test.cjs',
  '.\tests\personal-selective-readonly.test.cjs'
)) {
  & $nodeExe --test $suite
  $suiteExit = $LASTEXITCODE
  "A31815_SUITE_EXIT=$suiteExit FILE=$suite"
  if ($suiteExit -ne 0) { throw "Falló $suite" }
}
$powershellExe = (Get-Process -Id $PID).Path
& $powershellExe -NoProfile -File .\scripts\run-personal-continuity.ps1 -NodeExecutable $nodeExe -SelectiveProbe
$harnessExit = $LASTEXITCODE
"A31815_LOCAL_HARNESS_EXIT=$harnessExit"
if ($harnessExit -ne 0) { throw 'Falló el harness local.' }
```

Todos los comandos son locales. No hubo conexión ni consulta remota, mutaciones, despliegue, stage, commit o push.
