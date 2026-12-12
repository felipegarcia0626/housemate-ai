# A3.18.4 — Harness local de TLS estricto

**Resultado · `STRICT_TLS_HARNESS_VERIFIED` · 20 de noviembre de 2026**

## Preflight y alcance

Se verificaron `DESKTOP-K0ISP59`, `C:\Users\user\Documents\Altscore\housemate-ai`, rama `main`, HEAD `1962ccff2b16474a5aac8992c22293cf0f434953` e índice vacío. El inventario inicial coincidió con las doce rutas A1/A3.6, los cuatro archivos de A3.17 y los cuatro informes previos. A1/A3.6 y los informes previos quedaron intactos. El lanzador A3.17 añadió una opción de prueba y su worker expuso las funciones locales de aislamiento para reutilizarlas.

## CA y cliente

El certificado original `prod-ca-2021 (1).crt` coincide con la huella SHA-256 registrada en A3.18.3, `700723581420dd1ac98fd7e9ac529f0ef210eadcaf87fc868a3ad7d114c2f3b7`. El análisis local identificó `Supabase Root 2021 CA`, vigente hasta abril de 2031 y sin clave privada. El harness vuelve a comprobar la huella, la estructura PEM de un único certificado, el atributo CA, la vigencia y la autofirma antes de construir el contexto de prueba.

El harness usa el cliente instalado `pg` 8.23.0 y revisó `pg-connection-string` 2.14.0. En `pg`, parsear `connectionString` puede sobrescribir opciones explícitas. La prueba usa campos separados, sin URL heredada, con `sslnegotiation: "postgres"`, CA explícita y `rejectUnauthorized: true`. Conserva `tls.checkServerIdentity` e impone además un SAN DNS. El driver usa el hostname DNS como `servername`. No se usa pooling. La opción programática es para revisión del futuro cliente A3.18 y no cambia el cliente de producción.

La CA de Supabase se incorpora al conjunto de confianza local junto con una raíz sintética. Solo la raíz sintética firma la cadena positiva. El servidor de prueba acepta la negociación PostgreSQL sobre `127.0.0.1` y presenta certificados para `localhost`. La capa TLS recibe `localhost`, y el transporte se fija explícitamente a loopback. Una conexión exitosa debe acreditar cifrado, autorización y SNI. Este ensayo no demuestra que el pooler presente una cadena validable con la CA adjunta.

## Resultados

| Caso | Resultado exigido | Ejecución |
|---|---|---|
| Cadena sintética completa y SAN localhost | Conexión autorizada con SNI localhost | PASS manual |
| CA sintética no confiable | Rechazo por error de cadena | PASS manual |
| SAN DNS distinto | Rechazo por identidad | PASS manual |
| Certificado expirado | Rechazo por expiración | PASS manual |
| Sin SAN DNS, aun con CN localhost | Rechazo por identidad | PASS manual |
| Cadena sin intermediaria | Rechazo por cadena incompleta | PASS manual |
| PostgreSQL local desechable | Mismo backend y timestamp de transacción en `REPEATABLE READ READ ONLY`, error que aborta la transacción, rollback, cierre y rechazo tras desconexión | PASS manual |

La prueba transaccional reutiliza el clúster embebido supervisado y su control de host, puerto, base, directorio de datos y PID del postmaster. Es una garantía independiente del servidor TLS de prueba. Usa un cliente físico para la transacción y un cliente local aparte únicamente para provocar la desconexión sintética.

## Ejecución y limpieza

Windows PowerShell 5.1 rechazó inicialmente el script por política de ejecución. La invocación directa desde la sesión PowerShell disponible permitió iniciar el supervisor, que verificó la pertenencia al Job. Node abortó con `EPERM` al resolver `C:\Users\user` antes de cargar el worker. Ese intento se detuvo antes de ejecutar pruebas. El supervisor devolvió código 1, confirmó `active-processes=0` y emitió `CONTINUITY_CLEANUP job_empty=true root_removed=true`. No se iniciaron servidores TLS ni PostgreSQL. La sintaxis PowerShell y `git diff --check` pasaron.

La validación manual se ejecutó desde una sesión PowerShell autorizada, con Node, dependencias locales y OpenSSL instalado en la ruta comprobada:

```powershell
Set-Location 'C:\Users\user\Documents\Altscore\housemate-ai'
$nodeExe = (Get-Command node.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
& .\scripts\run-personal-continuity.ps1 -NodeExecutable $nodeExe -StrictTlsProbe
"STRICT_TLS_EXIT=$LASTEXITCODE"
```

La salida manual aportada por el usuario confirmó los seis resultados TLS, `PASS LOCAL_TRANSACTION`, `STRICT_TLS_HARNESS_COMPLETE` y `STRICT_TLS_EXIT=0`. El Job del PID 29016 terminó sin cierre forzado, quedó vacío y se eliminó su raíz temporal. La cadena TLS del pooler, la identidad y los permisos remotos siguen pendientes. No hubo conexión a Supabase, SQL remoto, cambios de configuración, staging, commit ni push.
