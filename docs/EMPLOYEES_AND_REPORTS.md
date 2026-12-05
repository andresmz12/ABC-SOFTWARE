# Empleados y reportes de campo

Flujo completo, de la asignación a la factura:

1. **Empresa → Perfil → Mi equipo**: crea un acceso (correo + contraseña temporal) para cada empleado. El empleado entra con ese correo y ve solo su app: *Mis trabajos* y *Perfil*.
2. **Empresa → Mis Trabajos → Reporte y equipo**: asigna empleados al trabajo ganado.
3. **Empleado** (en sitio): abre el trabajo y sube fotos y notas — *Antes*, *Durante*, *Después*, *Problema*. Puede borrar lo suyo mientras el reporte no se haya enviado.
4. **Empresa** revisa todo en el mismo reporte: puede excluir registros del PDF, borrar, agregar los suyos y escribir el resumen. **Ver PDF** genera el documento con todas las fotos.
5. **Empresa → Enviar reporte a revisión**: queda bloqueado (nadie puede editar).
6. **Admin → Dashboard → Reportes por revisar**: ve fotos, notas y PDF; **Aprobar** o **Pedir cambios** (la empresa corrige y reenvía).
7. **Empresa → Generar factura**: disponible cuando el reporte está enviado o aprobado (si el trabajo no tuvo empleados asignados, no se exige reporte). Luego sigue el flujo de factura ya existente (revisar → enviar → aprobación del admin → correo al cliente).

## Piezas técnicas
- Migración `038_employees_field_reports.sql`: tablas `employees`, `job_assignments`, `job_reports`, `job_report_entries`; RLS por rol; bloqueo de edición una vez enviado el reporte; `create_invoice_draft()` exige reporte enviado si hubo empleados.
- Edge function `manage-employee`: crear empleado, cambiar contraseña, activar/desactivar (solo empresas aprobadas; solo sus propios empleados).
- Edge function `job-report-pdf`: genera el PDF en el servidor (hasta 40 fotos), lo guarda en el bucket privado `job-reports` y devuelve un enlace firmado de 1 hora. Lo pueden pedir el proveedor del trabajo o un admin.
- Rol nuevo `employee` (ruta `/(employee)/…`). Un empleado desactivado queda bloqueado en Supabase Auth (no puede iniciar sesión).

## Decisiones tomadas (cámbialas si no aplican)
- El **empleado no inicia ni completa** el trabajo: lo hace la empresa (firma de la orden de trabajo y fotos finales siguen igual). Si la empresa ya tiene fotos "Después" en el reporte, no necesita subirlas otra vez al completar.
- Las contraseñas temporales las define la empresa y se muestran **una sola vez** para compartirlas; el empleado puede cambiarlas en su perfil.
- No hay control de horas/ubicación (check-in/out) ni notificaciones push a empleados todavía.
