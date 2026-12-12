# Extensión HouseMate A3.40

Este manifiesto fija el orden y las huellas de la corrección de privilegios posterior a A3.24. Todas las rutas parten de la raíz del repositorio. La migración 0065 tiene una sola fuente en `database/migrations`. El generador, el manifiesto base, los 63 cuerpos de A3.24, la variante de 0030, el seed y la exclusión de 0063 conservan su sello. La extensión no se instala en el directorio histórico de Supabase CLI ni asigna una entrada al ledger remoto.

1. Preparar el entorno y el rol de creación. Cotejar las huellas de todos los artefactos y de 0065.
2. Ejecutar A3.24 en el entorno autorizado y preparado. Su migración 0031 construye la tabla de notificaciones en el rebuild limpio.
3. Confirmar que `public.tb_notifications` tiene su estructura reconstruida, incluida RLS y el helper de 0039. La tabla puede quedar vacía. Sus filas anteriores no se exportan, migran ni restauran.
4. Aplicar 0065 después de la última creación de la tabla. Los defaults del creador vuelven a conceder TRUNCATE a los roles cliente cuando se crea una tabla nueva. Si se recrea la tabla, volver a aplicar 0065 antes de exponerla.
5. Aplicar el seed de categorías en la fase de datos y verificar ACL y RLS. Ejecutar pruebas de lectura, cambio de estado de lectura y denegaciones, además de la verificación integral del baseline.
6. Verificar por separado la pertenencia a Realtime, incluida su modalidad, columnas, filtro y miembros ajenos. La corrección 0065 no gestiona publicaciones ni membresías. Detenerse si la evidencia es insuficiente o existe una diferencia sin adjudicar.
7. Considerar la apertura de tráfico solo después de las verificaciones independientes y con autorización de corte.

0065 es transaccional y repetible mientras existan la tabla, la política y el helper esperados. El lector sigue dependiendo del grant por columna de 0031. Si falla una fase, conservar la evidencia y mantener cerrado el tráfico; el estado del ledger requiere una decisión separada. Esta extensión es un candidato local y no autoriza comandos contra Supabase.
