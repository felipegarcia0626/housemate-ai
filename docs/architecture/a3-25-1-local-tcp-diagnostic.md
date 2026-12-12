# A3.25.1 — Diagnóstico local del bloqueo TCP

**Veredicto `LOCAL_NETWORK_BLOCKED`** (25 de noviembre de 2026). La evidencia acredita una denegación TCP en el contexto de ejecución de A3.25. La política concreta y el alcance fuera de ese contexto siguen indeterminados.

## Evidencia original

Se revisó la invocación registrada de `C:\Program Files\PostgreSQL\17\bin\psql.exe` con `-X -w -At -d <configuración verificada> -f <inventory.sql>`. El destino fue `aws-0-us-east-1.pooler.supabase.com:5432` con `sslmode=verify-full`. La invocación salió con código 2. El [stderr original](../../../../Codex/a325-f2eb1dcf-e10c-47bb-96d4-56962aef3433/stderr.txt) registró `Permission denied (0x0000271D/10013)` en las tres IPv4 resueltas para ese hostname: `52.45.94.125`, `44.208.221.186` y `44.216.29.125`. El error corresponde al intento de establecer TCP después de resolver DNS. El mensaje no permite atribuir la denegación a una capa de filtrado específica. No se observó inicio de TLS, sesión PostgreSQL ni salida de inventario. El archivo `remote.jsonl` tiene cero bytes.

## Diagnóstico local

| Consulta | Resultado |
|---|---|
| Identidad Windows | `desktop-k0isp59\codexsandboxoffline`. |
| `Get-NetFirewallProfile`, `Get-NetFirewallRule` en ActiveStore | Acceso denegado. No se pudieron verificar la política efectiva ni las reglas de salida para `psql.exe`. |
| `Get-NetTCPConnection`, `Get-NetRoute`, `Get-NetAdapter` | Acceso denegado. No se pudo determinar el estado de rutas, sockets o adaptadores virtuales en esta sesión. |
| `netsh winsock show catalog` | Salida 0. La consulta enumeró proveedores sin acreditar cuál procesó la conexión original. |
| Exclusiones IPv4 TCP | La lista local no incluye 5432. Este listado se refiere a reservas de puertos locales y no prueba acceso saliente al puerto remoto. |
| Servicios de seguridad y VPN consultados | Los servicios identificados de ProtonVPN, Defender y Sense estaban detenidos al consultar. Eso no acredita la ausencia de otros filtros, drivers o políticas. |
| `Test-NetConnection` | No se ejecutó. Se conservó el alcance de diagnóstico local sin emitir tráfico nuevo al destino desde la misma cuenta restringida. |

## Hipótesis y siguiente comprobación

1. **Restricción de salida del contexto de Codex.** Es la hipótesis principal por la cuenta restringida y el mismo 10013 en todas las direcciones resueltas. No hay evidencia comparativa desde la cuenta Windows habitual.
2. **Regla de Firewall, WFP, EDR o política específica de proceso.** Sigue abierta. El almacén de reglas no fue legible. Solo hay evidencia de la denegación para `psql.exe`.
3. **Restricción de red o ruta.** Sigue abierta. No se verificaron adaptadores ni rutas y DNS sí resolvió el hostname.

El paso mínimo es que el operador o administrador lea las reglas de salida efectivas y, si hay auditoría WFP disponible, busque eventos de conexión bloqueada (5157) de la hora del intento por ejecutable y puerto. Una prueba TCP desde la cuenta Windows habitual permitiría distinguir contextos, pero requiere emitir tráfico nuevo al destino. Si se identifica una política concreta, evaluar únicamente una excepción de salida TCP para el ejecutable o contexto autorizado y ese endpoint en 5432. Cualquier excepción, cambio de política o nuevo intento PostgreSQL requiere autorización propia.

No se cambió configuración, no se ejecutó ningún cliente PostgreSQL y no se validó la identidad del servidor.
