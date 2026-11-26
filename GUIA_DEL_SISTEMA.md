# Software de Gestión de Citas — Guía Completa del Sistema

> Documento de apoyo comercial y funcional.
> Objetivo: que cualquier persona que lo lea pueda **usar, explicar y vender** el software sin conocimientos técnicos previos.
> Última actualización: 2026-11-26.

---

## 1. ¿Qué es este software? (el pitch en 30 segundos)

Es una **plataforma de gestión de citas y atención al cliente para clínicas y consultorios**, pensada para venderse como servicio (SaaS) a varios tipos de negocio: clínicas médicas, odontología, veterinarias y similares.

Reúne en un solo lugar tres cosas que normalmente se pagan por separado:

1. **Agenda de citas propia** — reemplaza herramientas como Calendly o Dentalink. El negocio administra sus doctores/profesionales, horarios, sedes y servicios, y toma citas sin depender de un sistema externo.
2. **Bot de WhatsApp inteligente** — atiende a los pacientes automáticamente 24/7: da información, agenda citas y, cuando hace falta, pasa la conversación a un asesor humano.
3. **Conexión con GoHighLevel (GHL)** — se integra con el CRM GoHighLevel, que aporta el WhatsApp oficial (API de Meta), el inbox unificado de mensajería y la base de contactos.

**La frase de venta:** *"Un sistema que agenda tus citas, atiende tu WhatsApp automáticamente y organiza a tus clientes, adaptado a tu tipo de negocio y configurable por ti mismo sin programar."*

---

## 2. ¿Para quién es? (verticales)

El mismo software sirve a distintos rubros. Cada negocio elige su **"vertical"** al darse de alta, y eso cambia automáticamente los textos y el catálogo inicial:

| Vertical | Cómo se llama el "paciente" | Profesional | Servicios que trae por defecto |
|---|---|---|---|
| **Clínica / IPS (médico)** | Paciente | Doctor | Laboratorio, Medicina Especializada, Ecografía, Radiografías, Fisioterapia, Odontología, Enfermería, Medicina General |
| **Veterinaria** | Mascota (+ Dueño) | Veterinario | Consulta General, Vacunación, Desparasitación, Cirugía, Peluquería, Laboratorio, Imagenología, Urgencias |

Esto significa que al vender a una veterinaria, el sistema ya habla de "mascotas" y "veterinarios" en lugar de "pacientes" y "doctores" — sin desarrollo adicional. Se pueden agregar más verticales en el futuro.

**Primer cliente real:** una **clínica odontológica** (3 sedes, un solo número de WhatsApp). Todo lo que se construyó está pensado para ese caso y luego generalizarse.

---

## 3. Conceptos clave (vocabulario que debes manejar al vender)

- **Organización (tenant):** cada cliente/negocio es una "organización" dentro del sistema. El software es **multi-cliente** (multi-tenant): una sola instalación puede servir a muchos negocios, cada uno con sus datos aislados.
- **Sede (branch):** una sucursal del negocio (ej. "Odontología Medellín", "Odontología Bogotá"). Un negocio puede tener varias sedes compartiendo **un solo número de WhatsApp**, pero las citas y las conversaciones se segmentan por sede.
- **Vertical:** el tipo de negocio (médico, veterinaria…). Define terminología y catálogo.
- **GoHighLevel (GHL):** el CRM externo con el que nos conectamos. Aporta el WhatsApp oficial, el inbox de mensajería y los contactos. Nosotros aportamos la agenda, el bot y los datos clínicos.
- **Bot:** el asistente automático de WhatsApp.
- **Asesor:** la persona humana que atiende el chat cuando el bot le pasa la conversación.

---

## 4. Arquitectura general (cómo está armado, sin tecnicismos)

El sistema tiene dos grandes partes y se conecta con servicios externos:

```
   ┌──────────────────────────────────────────────────────────────┐
   │                    NAVEGADOR DEL USUARIO                        │
   │     Panel web (React) — cada rol ve su propio tablero          │
   └───────────────────────────┬──────────────────────────────────┘
                               │  (internet)
   ┌───────────────────────────▼──────────────────────────────────┐
   │                   SERVIDOR (Node.js / Express)                 │
   │   • Agenda y citas        • Pacientes       • Reportes         │
   │   • Bot de WhatsApp        • Configuración   • Usuarios/roles   │
   │   • Base de datos (PostgreSQL)                                 │
   └───────┬───────────────────────────────────────┬──────────────┘
           │                                       │
   ┌───────▼────────┐                     ┌────────▼───────────────┐
   │  GoHighLevel   │                     │  WhatsApp (del cliente) │
   │  (CRM + Meta)  │◄───── webhooks ─────│   vía GHL (oficial)     │
   │  Contactos     │                     └────────────────────────┘
   │  Inbox / chat  │
   │  Calendario    │
   └────────────────┘
```

- **Frontend (lo que ve el usuario):** una aplicación web hecha en React. Según el rol con que inicias sesión, ves un tablero distinto.
- **Backend (el cerebro):** un servidor en Node.js que guarda todo en una base de datos PostgreSQL y expone los módulos.
- **Despliegue:** hoy corre en **Railway** (un servicio en la nube). El frontend y el backend se publican juntos en una sola dirección web.

**Dónde vive cada dato (importante para explicar la integración):**
- *Nuestro sistema* es dueño de: **citas, agenda, horarios, sedes, servicios, especialidades, resultados de laboratorio y datos clínicos**.
- *GoHighLevel* es dueño de: **contactos (CRM), toda la mensajería omnicanal (WhatsApp/Instagram/Messenger) y el calendario espejo**.

---

## 5. Roles de usuario (quién puede hacer qué)

Al iniciar sesión, el sistema lleva a cada persona a su tablero según su rol:

| Rol | Para quién | Qué hace |
|---|---|---|
| **SUPERADMIN** | Nosotros / el operador de la plataforma | Crea y administra **organizaciones** (clientes), elige su vertical, conecta GoHighLevel, gestiona sedes. Es la consola "dueña del SaaS". |
| **ADMIN** | El dueño/administrador del negocio cliente | Configura su negocio: sedes, horarios del bot, información que da el bot, servicios, doctores, agenda. **Es la superficie que se vende.** |
| **RECEPTIONIST** (Recepción / Atención) | Personal de recepción | Agenda y gestiona citas, atiende pacientes, maneja chats. |
| **DOCTOR** | Profesionales (médicos, odontólogos, veterinarios) | Ve su agenda, sus citas y sus pacientes. |
| **LAB** (Laboratorio) | Personal de laboratorio | Gestiona y entrega resultados de exámenes. |
| **PATIENT** (Paciente) | El cliente final | Consulta sus citas y resultados. |

El acceso está protegido con usuario/contraseña y tokens de seguridad; cada usuario solo ve los datos de **su** organización.

---

## 6. Los módulos, uno por uno (qué hace cada parte)

El backend está organizado en módulos independientes. Así se explica cada uno:

### 6.1. Organizaciones (`organizations`)
El alta de cada cliente. Al crear una organización se elige su **vertical** y el sistema automáticamente le carga un catálogo inicial de servicios y entidades (por ejemplo, para una veterinaria carga "Vacunación", "Peluquería", etc.). También guarda la marca (logo, colores) de cada cliente.

### 6.2. Sedes / Sucursales (`branches`)
Permite al administrador registrar sus sedes **manualmente desde el panel** (no están fijas en el código). Cada sede tiene nombre, ciudad y el asesor de GHL asignado para atender sus chats. Las citas, doctores y horarios se pueden segmentar por sede.

### 6.3. Configuración del bot (`config`)
El corazón de lo configurable por el cliente. Desde aquí el administrador define:
- **Horario de atención del bot:** en qué franja el bot atiende "completo" (agenda citas) y en qué franja solo da información y pasa a un asesor. Por defecto: bot completo de **6:00 p.m. a 9:00 a.m.** y horario de información/asesor de 9:00 a.m. a 6:00 p.m. La franja puede cruzar la medianoche y respeta la zona horaria (América/Bogotá por defecto).
- **Información que entrega el bot:** textos de atención, precios, servicios, horarios y direcciones, más el mensaje de "te paso con un asesor".

Todo esto se edita desde el panel, sin programar.

### 6.4. Citas / Agenda (`appointments`)
El núcleo del negocio. Crea, reagenda, cancela y marca "no asistió". Al crear o cambiar una cita:
- Envía notificaciones automáticas al paciente y al doctor por WhatsApp.
- **Espeja la cita en el calendario de GoHighLevel** de la sede (si está conectado).
- Corre un **trabajo automático cada 5 minutos** que envía recordatorios y marca inasistencias.

### 6.5. Doctores / Profesionales (`doctors`)
Administra los profesionales, sus **horarios de atención**, sus **bloqueos** (vacaciones, ausencias) y su asignación a sedes y especialidades.

### 6.6. Servicios y Especialidades (`services`, `specialties`)
El catálogo de lo que ofrece el negocio (ej. "Ortodoncia", "Ecografía") y las especialidades. Se usan para agendar la cita correcta con el profesional correcto.

### 6.7. Pacientes (`patients`)
La base de pacientes/clientes del negocio. Cada paciente se enlaza con su **contacto en GoHighLevel** para unificar CRM y agenda.

### 6.8. Disponibilidad (`AvailabilityService`)
El motor que calcula los **horarios libres** para agendar: combina el horario del doctor, sus bloqueos y las citas ya tomadas. Es lo que reemplaza a Calendly.

### 6.9. Chat y Chatbot (`chat`, `chatbot`, `whatsapp`)
El bot conversacional y el historial de conversaciones. (Se detalla en la sección 8.)

### 6.10. Resultados de laboratorio (`results`)
Carga y entrega de resultados de exámenes al paciente.

### 6.11. Reportes (`reports`)
Métricas e informes de citas, atención y actividad.

### 6.12. Entidades (`entities`)
Las entidades pagadoras o tipos de atención (PARTICULAR, ARL, SOAT, Medicina Prepagada, Seguro Mascota, etc.), que varían según el vertical.

### 6.13. Integraciones GHL (`integrations/ghl`) y Webhooks (`webhooks`)
La conexión con GoHighLevel. (Se detalla en la sección 7.)

---

## 7. La conexión con GoHighLevel (GHL)

### ¿Por qué GHL?
En lugar de construir nosotros la integración con Meta (WhatsApp/Instagram/Facebook) —que es compleja y costosa de mantener—, nos apoyamos en **GoHighLevel**, que ya tiene la integración oficial certificada. GHL nos da:
- **WhatsApp Business oficial** (API de Meta) — números verificados, sin riesgo de bloqueos.
- **Inbox unificado** donde los asesores responden (WhatsApp, Instagram, Messenger en un solo lugar).
- **CRM de contactos** y **calendario**.

Nosotros aportamos lo que GHL no hace bien: la **agenda inteligente**, el **bot de citas** y los **datos clínicos**.

### ¿Cómo se conecta? (el flujo comercial)
1. Cada negocio cliente corresponde a **una "Location" (subcuenta) en GoHighLevel** = un número de WhatsApp.
2. Desde la consola de SUPERADMIN se pulsa **"Conectar GoHighLevel"**. Esto abre el login de GHL (OAuth 2.0), el cliente autoriza, y el sistema guarda de forma **cifrada** los tokens de acceso.
3. A partir de ahí, el sistema puede: crear/actualizar contactos, enviar mensajes por el inbox de GHL, consultar horarios libres y espejar citas en el calendario de GHL.
4. **Webhooks:** GHL nos avisa en tiempo real cuando entra un mensaje o cambia una cita. Esos avisos vienen firmados y verificados por seguridad.

### Qué sincroniza automáticamente
- **Contactos:** cada paciente se crea/actualiza como contacto en GHL.
- **Mensajes:** todo lo que envía el bot sale por el canal oficial de GHL.
- **Citas:** cuando se agenda/cancela en nuestro sistema, se refleja en el calendario de GHL de esa sede (y viceversa, vía webhook).

> **Nota de estado:** la integración con GHL ya está **programada y lista**, pero se activa cuando el cliente conecta su cuenta de GoHighLevel. Mientras no esté conectada, el sistema funciona igual usando un canal de respaldo de WhatsApp.

---

## 8. Cómo funciona el chat de WhatsApp (el bot, paso a paso)

Este es el diferenciador más vistoso al vender. El flujo cuando un paciente escribe al WhatsApp del negocio:

```
   Paciente escribe por WhatsApp
             │
             ▼
   GHL recibe el mensaje y nos lo reenvía (webhook)
             │
             ▼
   ┌─────────────────────────────────────────┐
   │ PASO 1 — ¿A qué SEDE va?                  │
   │  • 1 sola sede → se asigna automático     │
   │  • Varias sedes → el bot muestra un menú  │
   │    ("1. Medellín, 2. Bogotá...") y el     │
   │    paciente elige. El chat queda marcado  │
   │    para esa sede.                         │
   └─────────────────────────────────────────┘
             │
             ▼
   ┌─────────────────────────────────────────┐
   │ PASO 2 — ¿En qué HORARIO estamos?         │
   │                                           │
   │  DENTRO del horario de bot completo:      │
   │    → El bot AGENDA la cita de principio   │
   │      a fin (pregunta servicio, doctor,    │
   │      fecha, confirma y la crea).          │
   │                                           │
   │  FUERA del horario (horario de asesor):   │
   │    → El bot da la INFORMACIÓN configurada │
   │      (precios, servicios, horarios...)    │
   │      y PASA la conversación a un asesor.  │
   └─────────────────────────────────────────┘
             │
             ▼
   ┌─────────────────────────────────────────┐
   │ PASO 3 — HANDOFF (pase a humano)          │
   │  • El bot se calla para ese chat.         │
   │  • Asigna la conversación en GHL al       │
   │    ASESOR de esa sede.                     │
   │  • El asesor responde desde el inbox      │
   │    nativo de GoHighLevel.                  │
   └─────────────────────────────────────────┘
```

**Puntos clave para explicar al cliente:**
- **Un solo número de WhatsApp** para todo el negocio, pero cada sede ve solo sus propios chats.
- El bot es **configurable por el cliente**: horarios, qué dice, cuándo pasa a un asesor — todo desde el panel de administración.
- Los asesores **no usan nuestra app** para chatear: responden en el inbox de GoHighLevel, que ya conocen.
- Cuando un chat pasa a un asesor, el bot **deja de intervenir** en esa conversación hasta que se reactiva.

### Dos "cerebros" de mensajería
El sistema tiene un **despachador** único de envío de mensajes:
- Si la organización está conectada a GHL → envía por **GoHighLevel (WhatsApp oficial)**.
- Si no → usa un **canal de respaldo** (una sesión de WhatsApp directa) para que el negocio no se quede sin bot mientras conecta GHL.

Esto hace que el software **funcione desde el día uno**, incluso antes de activar GoHighLevel.

---

## 9. El panel de administración (lo que más se vende)

La superficie que convence al cliente es el **panel donde él mismo configura todo** sin depender de nosotros:

- **Sedes y Horarios** (`/configuracion`): registrar sedes, definir el horario del bot y editar la información que da el bot (precios, servicios, direcciones, etc.).
- **Agenda:** doctores, horarios, bloqueos, servicios.
- **Marca:** logo y colores de su negocio.
- **Consola SUPERADMIN** (solo para nosotros): crear clientes, elegir vertical, conectar GoHighLevel.

**Mensaje de venta:** *"Tú controlas todo desde un panel: tus sedes, tus horarios, lo que responde el bot y tu agenda. Nosotros nos encargamos de la tecnología por detrás."*

---

## 10. Estado actual y hoja de ruta

**Listo y funcionando:**
- Panel de administración (sedes, horarios del bot, información, agenda).
- Motor de citas y disponibilidad propios (reemplazo de Calendly/Dentalink).
- Bot con ruteo por sede, horarios de atención y pase a asesor.
- Soporte multi-cliente y multi-vertical (médico y veterinaria).
- Despliegue en la nube (Railway), demo en vivo.

**Programado, pendiente de activar con cada cliente:**
- Conexión en vivo con GoHighLevel (se activa cuando el cliente autoriza su cuenta).
- Asignar el asesor de GHL a cada sede.
- Probar de punta a punta el ruteo de mensajes y el pase a asesor con la cuenta real de GHL.

**Demo en vivo:** `https://ips-app-production.up.railway.app`

---

## 11. Preguntas frecuentes (para responder a prospectos)

**¿Necesito tener GoHighLevel para usarlo?**
Se recomienda, porque aporta el WhatsApp oficial y el inbox para asesores. Pero el sistema funciona con un canal de respaldo mientras se conecta.

**¿Puedo tener varias sucursales con un solo WhatsApp?**
Sí. Un número para todo el negocio; el bot pregunta la sede y enruta cada chat al asesor correcto.

**¿Sirve para mi tipo de negocio?**
Hoy está listo para clínicas médicas, odontología y veterinarias. Se pueden agregar más rubros adaptando terminología y catálogo.

**¿El cliente puede configurar sin saber de tecnología?**
Sí. Sedes, horarios del bot, textos de información y agenda se editan desde el panel.

**¿Dónde quedan guardados los contactos y los chats?**
En GoHighLevel (CRM + inbox). Las citas y datos clínicos quedan en nuestro sistema. Todo sincronizado.

**¿Reemplaza a Calendly o Dentalink?**
Sí, para agenda y disponibilidad el sistema es propio; no depende de esas herramientas.

---

## 12. Glosario rápido

- **SaaS:** software que se vende como suscripción en la nube.
- **Multi-tenant:** una instalación que atiende a muchos clientes con datos aislados.
- **Vertical:** tipo de negocio (médico, veterinaria…).
- **GHL / GoHighLevel:** CRM externo que aporta WhatsApp oficial, inbox y contactos.
- **Webhook:** aviso automático en tiempo real que GHL nos envía (mensaje entrante, cita cambiada).
- **OAuth:** el método seguro con que el cliente autoriza la conexión a su GoHighLevel.
- **Handoff:** el momento en que el bot pasa la conversación a un asesor humano.
- **Sede / branch:** sucursal del negocio.
```
