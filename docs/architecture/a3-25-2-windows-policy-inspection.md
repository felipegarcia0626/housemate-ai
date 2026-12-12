# A3.25.2 — Inspección de políticas de Windows

**Estado actual `FIREWALL_POLICY_IDENTIFIED`.** La enumeración elevada de `ActiveStore` encontró la regla habilitada de bloqueo saliente `codex_sandbox_offline_block_outbound`, ID `{550060D3-F076-4C72-85AF-D573AFF6959F}`, perfil `Any` y origen `Local`. La consulta de filtros mostró programa, protocolo y puertos `Any`, y rangos de destino que incluyen las tres IPv4 del Session Pooler. El SID de `LocalUser` coincide exactamente con la identidad Windows `DESKTOP-K0ISP59\CodexSandboxOffline` que ejecutó el intento. La regla efectiva observada cubre esa cuenta, `psql.exe` y TCP 5432. La ausencia de un 5157 impide la correlación histórica por ID de filtro WFP.

La consulta elevada de Security devolvió `WFP_5157_EN_VENTANA=0` y `WFP_COINCIDENCIAS=0`. Sin evento ni Filter Run-Time ID no hay correlación histórica con una regla o un filtro concreto. No se repitió la conexión y no se modificaron reglas, auditoría ni controles.

## Resultado de la consulta manual

El 25 de noviembre de 2026 a las 13:03:09.861 (UTC−05:00), el operador ejecutó el script fuera de Codex, como `DESKTOP-K0ISP59\user`, sin elevación, en Windows 10 22H2 build 19045.5965 y PowerShell 5.1.19041.5965.

| Consulta | Resultado |
|---|---|
| Security, eventos 5157 | `LogInfoUnavailable,Microsoft.PowerShell.Commands.GetWinEventCommand`. «No se pudo recuperar información acerca del registro Security. Error: Intento de realizar una operación no válida». La ventana no pudo inspeccionarse y no se obtuvo un Filter Run-Time ID. |
| Perfil activo | `Public`. |
| Perfiles del almacén activo | `Domain`, `Private` y `Public` habilitados, `DefaultOutboundAction=Allow` y `AllowLocalFirewallRules=True`. |
| Reglas efectivas de salida y origen de política | `Windows System Error 5,Get-NetFirewallRule Acceso denegado`. |

La cuenta habitual pudo leer perfiles y categoría de red, mientras que la cuenta aislada de Codex recibió acceso denegado al consultar perfiles. Esto demuestra una diferencia de visibilidad, pero no determina si el bloqueo TCP afecta solo a Codex. La acción predeterminada `Allow` no descarta una regla explícita ni otros filtros WFP. La intervención mínima es que una persona con acceso de lectura al registro Security y al almacén activo revise la ventana y correlacione el ID del filtro si encuentra un evento. No se probó conectividad ni se modificó configuración.

La fecha de escritura del stderr de A3.25 sitúa el intento el 25 de noviembre de 2026 a las 12:54:05 (UTC−05:00). Es una aproximación basada en metadatos del archivo. La ventana de búsqueda abarca de 12:49:05 a 12:59:05. Se filtra por ejecutable, protocolo TCP, puerto 5432 y las tres IPv4 observadas en el error. Un resultado sin eventos no descarta un bloqueo WFP si la auditoría no estaba activa o el evento no se conservó.

Abrir PowerShell normalmente desde Inicio, sin elevar, y ejecutar:

```powershell
& 'C:\Users\user\Documents\Altscore\housemate-ai\scripts\inspect-a3252-windows-policy.ps1'
```

El script registra usuario y elevación, consulta Security y enumera reglas de salida candidatas del almacén activo, con tipo de origen de política. La coincidencia por programa, protocolo y puerto no acredita que la regla aplicara a la conexión. Si aparece acceso denegado, conservar el mensaje exacto. Si hay evento coincidente, correlacionar su Filter Run-Time ID y capa con la política efectiva antes de atribuir la causa. La dirección de origen puede ocultarse al compartir la salida.

La intervención mínima pendiente, si falta visibilidad, es pedir al administrador que consulte el evento Security y la política WFP o firewall existente. No se aplicarán excepciones ni se habilitará auditoría como parte de este diagnóstico. No hubo conexiones remotas ni modificaciones de configuración.
