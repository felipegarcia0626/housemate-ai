# Baseline HouseMate

Paquete local para el proyecto `ikrnstbdpthdejiqrzoz`. No hay vínculo de CLI ni autorización de corte. La configuración local declara PostgreSQL 17 y mantiene el seed fuera del carril de migraciones. Este paquete no contiene fixtures de plataforma, SQL de retirada ni operaciones dirigidas a otros proyectos.

## Regeneración y preflight

Desde la raíz del checkout, ejecutar en PowerShell:

```powershell
$package = (Resolve-Path './deployment/housemate').Path
$output = Join-Path $env:TEMP ('a323-' + [guid]::NewGuid())
& "$package/New-BaselinePackage.ps1" -OutputDirectory $output
$manifest = Get-Content "$package/manifest.json" -Raw | ConvertFrom-Json
$files = @($manifest.baseline, $manifest.categories.artifact, 'manifest.json')
foreach ($file in $files) {
    $sealed = (Get-FileHash -LiteralPath (Join-Path $package $file)).Hash
    $fresh = (Get-FileHash -LiteralPath (Join-Path $output $file)).Hash
    if ($sealed -ne $fresh) { throw "Package mismatch: $file" }
}
```

Conservar los hashes y confirmar que el carril contiene un solo ID y que el manifiesto excluye 0063. El generador reutiliza A3.21 en modo sin servidor y rechaza cambios en los hashes acreditados del bootstrap, la variante y 0064. Los archivos sellados conservan sus terminadores de línea.

## Secuencia de ensayo local

Usar un clúster PostgreSQL 17 desechable y recién inicializado, con `wal_level=logical`, puerto explícito en `127.0.0.1` y rol administrador del fixture. Antes de escribir, comprobar en el servidor `inet_server_addr()`, `inet_server_port()`, `current_database()`, `current_user`, `current_setting('data_directory')` y `version()`. Deben coincidir con el clúster recién inicializado, incluida su ruta exclusiva. Usar una conexión explícita al clúster sin credenciales del proyecto y `psql -X -v ON_ERROR_STOP=1`. Parar en el primer código distinto de cero.

1. Aplicar `tests/fixtures/a3-20/platform.sql` solo en el fixture local.
2. Aplicar el archivo indicado por `manifest.baseline` con `psql -f`. El SQL conserva los límites de transacción originales. Evitar `--single-transaction`, que cambiaría su semántica.
3. Aplicar `categories-only.sql` con `psql -f`.
4. Aplicar `tests/fixtures/a3-20/verify.sql` sustituyendo `__EXPECTED_CATEGORIES__` por el JSON compacto de la propiedad `categories` del manifiesto fuente indicado en `manifest.categories.inputs`. El SQL comprueba el inventario, integridad, ACL relevantes, RLS, Realtime, las 134 categorías, el hogar por usuario y la repetición idempotente.
5. Aplicar `tests/fixtures/a3-21/invited-member.sql` para verificar la incorporación MEMBER/ACTIVE y el aislamiento RLS. Guardar la edición completa del servidor, los hashes, salidas y códigos de proceso. Apagar y verificar el cierre del clúster.

Para reproducir además las ramas histórica y parcial de 0030, el ejecutor existente `scripts/run-housemate-rebuild-rehearsal.ps1 -A321` acepta el directorio `bin` instalado del servidor. Ese ejecutor aplica el bootstrap por segmentos. El ensayo del archivo sellado requiere también los pasos anteriores.

## Corte futuro y recuperación

Un corte requiere autorización propia. Antes de cualquier escritura, validar el ref y destino HouseMate con TLS verificado, comprobar el backup acordado, congelar escritores y despliegues, inventariar dependencias y exportar el ledger previo. Resolver explícitamente los objetos ajenos o desconocidos y las membresías de Realtime antes de planificar la retirada selectiva. La orden de retirada aprobada pertenece al plan de corte, no a este paquete.

La secuencia de corte propuesta es retirada autorizada, baseline, seed explícito, verificación adaptada al destino que conserva Auth, registro del único ID ejecutado y conciliación fila por fila de los IDs antiguos aprobados. Los fixtures con datos sintéticos se reservan para el clúster local. Mantener cerrado el carril automático hasta conciliar el ledger y verificar esquema, categorías, aprovisionamiento y permisos. El directorio ordinario de migraciones queda fuera de ese carril.

Si falla el bootstrap, seed o verificación, conservar el ledger anterior y registrar el último paso confirmado. Las transacciones anteriores al error pueden haber persistido. Inventariar sus efectos y los writers antes de reintentar desde un estado vacío acreditado o aprobar una recuperación específica. Si el esquema ya quedó verificado y falla la conciliación, conservar sus resultados y comparar el ledger con su exportación previa. Completar solo las operaciones pendientes autorizadas sobre ese ledger, sin repetir el bootstrap. El fallo de una operación con confirmación desconocida se resuelve primero leyendo el estado real en el futuro corte autorizado.
