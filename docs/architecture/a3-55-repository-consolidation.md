# Reproducción del paquete HouseMate

El baseline sellado A3.24 reproduce 0001–0062 y 0064. La presencia de 0063 en Git preserva el insumo excluido y su huella. Nunca se aplica mediante un barrido del directorio de migraciones. Las correcciones posteriores se enumeran explícitamente: 0065, 0066 y 0067. Los archivos sellados conservan sus bytes mediante los atributos de Git.

Git contiene el paquete SQL, los manifests, los fixtures sintéticos y los scripts de validación. La ejecución histórica del corte remoto requiere además la captura de catálogo A3.49, la adjudicación A3.53, el backup recuperable y su evidencia, la captura DPAPI de Personal y los marcadores de intentos. Esos insumos permanecen fuera de Git. Los ejecutores que validan sus huellas y rutas se conservan como evidencia operativa del corte. Su presencia no habilita una nueva ejecución.

El build de Vercel compila la aplicación y no ejecuta migraciones. Cualquier cambio posterior en el destino sigue el procedimiento controlado del runbook. El bloqueo de WhatsApp permanece hasta completar su validación separada.
