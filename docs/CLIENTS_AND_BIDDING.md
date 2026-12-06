# Clientes administrados y puja abierta

## Cliente administrado
Una cuenta comercial (ej. una cadena) que maneja solo el admin: tiene registro de cliente pero **nadie inicia sesión** con él.
- Admin → Nuevo Trabajo → Cliente → **Cliente administrado** (nombre, correo de facturación, teléfono, dirección, ciudad).
- Edge function `manage-client` crea el cliente detrás de escena con un usuario bloqueado (sin contraseña conocida).
- El admin acepta las ofertas por él (botón **Aceptar por el cliente** en el detalle del trabajo) y **firma la orden de trabajo en su nombre**.
- Las facturas se envían al correo de facturación del cliente (`clients.email`).
- En la lista de clientes aparece marcado como "Administrado".

## Presupuesto único y puja abierta
- Un solo **Presupuesto** por trabajo (el rango mín/máx ya no se usa; los trabajos viejos muestran el mínimo).
- Cada proveedor aprobado puede **aceptar el presupuesto** con un toque u ofertar otro monto (más alto o más bajo).
- Todos los proveedores elegibles ven las ofertas actuales (nombre y monto, la más baja marcada); los mensajes solo los ven el cliente/admin y el autor.
- El proveedor puede **cambiar su oferta** mientras el trabajo siga abierto.
- El trabajo permanece en el listado hasta que se acepta una oferta.
- Las ofertas se muestran de la más baja a la más alta al cliente y al admin.

## Despliegue
1. Ejecutar `supabase/migrations/039_managed_clients_open_bidding.sql`.
2. `supabase functions deploy manage-client`.
(La app sigue funcionando si la migración aún no se aplicó: solo faltarán las ofertas visibles y los clientes administrados.)
