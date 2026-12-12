import type { CancellationPolicy } from '@/lib/bookings/types';

// Diccionario de textos de correos transaccionales en español (idioma de referencia).
// Las plantillas de `lib/email/templates.ts` leen todas sus cadenas de aquí.
export const es = {
  dateLocale: 'es-PE',
  common: {
    classFallback: 'tu clase',
    studentFallback: 'Un alumno',
    studentShortFallback: 'Alumno',
    onlinePlace: 'Clase online (coordinas el enlace con tu profesor)',
    paymentNote: '(coordinas el pago directo con el profesor)',
    free: 'Gratis',
    priceType: 'Pago único',
    seats: (count: number) => `${count} cupo${count === 1 ? '' : 's'}`,
    bookingCount: (count: number) => `${count} reserva${count === 1 ? '' : 's'}`,
    pendingCount: (count: number) =>
      `${count} solicitud${count === 1 ? '' : 'es'} pendiente${count === 1 ? '' : 's'}`,
    policy: (policy: CancellationPolicy) => ({
      flexible: 'Flexible: cancela hasta 24 horas antes de la clase.',
      moderada: 'Moderada: cancela hasta 48 horas antes de la clase.',
      estricta: 'Estricta: cancela hasta 7 días antes de la clase.',
    })[policy],
    rows: {
      status: 'Estado',
      when: 'Cuándo',
      where: 'Dónde',
      booking: 'Reserva',
      class: 'Clase',
      pending: 'Pendientes',
      contact: 'Contacto',
      message: 'Mensaje',
      wasFor: 'Era para',
      reason: 'Motivo',
    },
    statusPending: 'Pendiente de confirmación',
    tips: {
      title: (teacher?: string) =>
        teacher ? `${teacher.split(' ')[0]} te recomienda` : 'Recomendaciones del profesor',
      footwear: 'Calzado',
      clothing: 'Ropa',
      bring: 'Lleva contigo',
    },
    recommendationsText: 'Recomendaciones:',
    directions: 'Cómo llegar',
    directionsText: 'Cómo llegar: ',
    contact: {
      whatsapp: 'WhatsApp',
      instagram: 'Instagram',
    },
  },
  student: {
    subjectConfirmed: (title: string) => `Tu cupo en ${title} está listo`,
    subjectApproved: (title: string) => `¡Reserva confirmada! ${title}`,
    subjectReminder: (title: string, days: number) =>
      days === 0 ? `Hoy tienes ${title}` : `Mañana tienes ${title}`,
    headingConfirmed: '¡Tu cupo está listo!',
    headingApproved: '¡Tu reserva fue confirmada!',
    headingReminder: (days: number) => (days === 0 ? '¡Hoy es tu clase!' : '¡Mañana es tu clase!'),
    introConfirmed: (title: string, teacher?: string) =>
      `Reservaste ${title}${teacher ? ` con ${teacher}` : ''}. Aquí tienes todo lo que necesitas.`,
    introApproved: (title: string, teacher?: string) =>
      `${teacher ? `${teacher} confirmó` : 'Se confirmó'} tu cupo en ${title}. ¡Nos vemos en clase!`,
    introReminder: (title: string, teacher?: string) =>
      `Te recordamos que tienes ${title}${teacher ? ` con ${teacher}` : ''}. ¡Que lo disfrutes!`,
    footer: (policy: string) => `${policy} Puedes cancelar desde «Mis reservas».`,
    cta: 'Ver mis reservas',
    reservationsLine: 'Mis reservas: ',
  },
  studentPending: {
    subject: (title: string) => `Solicitud recibida: ${title} (pendiente de confirmación)`,
    heading: '¡Solicitud enviada! Falta confirmar',
    intro: (title: string, seatsText: string, teacher?: string) =>
      `Apartamos ${seatsText} en ${title}${teacher ? ` con ${teacher}` : ''}. Escríbele directamente para coordinar el pago y confirmar tu cupo sin esperar.`,
    footer:
      'Mientras esté pendiente puedes cancelar gratis en cualquier momento desde «Mis reservas». Una vez confirmada aplicará la política de cancelación de la clase.',
    contactTitle: (teacher?: string) =>
      teacher
        ? `Escribe a ${teacher.split(' ')[0]} para confirmar tu cupo`
        : 'Escribe al profesor para confirmar tu cupo',
    whatsappCta: 'Escribir por WhatsApp',
    instagramCta: 'Escribir por Instagram',
    instagramHandleCta: (handle: string) => `Instagram (${handle})`,
    contactHeader: 'Contacto del profesor:',
    teacherWhatsappLine: 'WhatsApp del profesor: ',
    teacherInstagramLine: 'Instagram del profesor: ',
    reservationsLine: 'Mis reservas: ',
  },
  teacher: {
    headingPending: (student: string) => `${student} solicitó un cupo en tu clase`,
    headingReserved: (student: string) => `${student} reservó en tu clase`,
    introPending: (student: string, seatsText: string, title: string) =>
      `${student} apartó ${seatsText} en ${title} (pendiente de confirmación). Coordina el pago y confirma su cupo en 1 clic.`,
    introReserved: (student: string, seatsText: string, title: string) =>
      `${student} apartó ${seatsText} en ${title}.`,
    contactTitle: (student: string) => `Contactar a ${student.split(' ')[0]}`,
    whatsappCta: 'WhatsApp del alumno',
    instagramCta: 'Instagram del alumno',
    instagramHandleCta: (handle: string) => `Instagram (${handle})`,
    ctaConfirm: 'Confirmar o liberar cupo',
    ctaReservations: 'Ver reservas',
    secondaryPanel: 'Abrir mi panel',
    footerPending:
      'Puedes confirmar o liberar este cupo en 1 clic desde el botón de arriba o desde «Reservas recibidas».',
    footerDefault: 'Entra a tu panel para ver su perfil y gestionar tus reservas.',
    whatsappLine: 'WhatsApp del alumno: ',
    instagramLine: 'Instagram del alumno: ',
    confirmActionLine: 'Confirmar o liberar cupo: ',
    reservationsLine: 'Reservas: ',
    subjectPending: (student: string, title: string) => `Por confirmar: ${student} en ${title}`,
    subjectNew: (student: string, title: string) => `Nueva reserva: ${student} en ${title}`,
  },
  teacherReminder: {
    subjectPost: (title: string, bookingCountText: string) =>
      `Último aviso: ${bookingCountText} sin confirmar en ${title}`,
    subjectPre: (title: string, bookingCountText: string) =>
      `Tienes ${bookingCountText} por confirmar · ${title}`,
    headingPost: '¿Confirmamos estas reservas pendientes?',
    headingPre: 'Confirma tus reservas antes de la clase',
    introPost: (title: string, pendingText: string) =>
      `Tu clase "${title}" ya pasó y aún tienes ${pendingText}. Confírmalas o libera el cupo antes de que se cierren automáticamente como "Sin confirmar" a las 48 horas.`,
    introPre: (hours: number, title: string, pendingText: string) =>
      `Faltan menos de ${hours} hora${hours === 1 ? '' : 's'} para "${title}" y tienes ${pendingText}. Contáctalos para asegurar pago y asistencia, y confirma cada cupo en 1 clic.`,
    studentFallback: 'Alumno',
    messageLabel: 'Mensaje',
    confirmCta: 'Confirmar / liberar',
    footerPost:
      'Si no tomas acción en las próximas horas, las solicitudes sin confirmar se cerrarán automáticamente.',
    footerPre:
      'Puedes gestionar todas tus reservas pendientes en un solo lugar desde tu panel.',
    cta: 'Ver todas en mi panel',
    panelLine: 'Panel de reservas: ',
    whatsappLine: '  WhatsApp: ',
    instagramLine: '  Instagram: ',
    actionLine: '  Confirmar o liberar: ',
  },
  cancelled: {
    subject: (title: string) => `Se canceló tu reserva en ${title}`,
    heading: 'Se canceló tu reserva',
    intro: (title: string, teacher?: string) =>
      `Tu reserva en ${title}${teacher ? ` con ${teacher}` : ''} ya no está activa. Sentimos el cambio.`,
    footer:
      'No hace falta que hagas nada más: no se te cobró nada en Kynea. Si quieres, busca otra clase o escríbele al profesor.',
    cta: 'Buscar otra clase',
    searchLine: 'Buscar otra clase: ',
  },
  cancelledByStudent: {
    subject: (student: string, title: string) => `${student} canceló su reserva en ${title}`,
    heading: (student: string) => `${student} canceló su reserva`,
    intro: (student: string, seatsText: string, title: string) =>
      `${student} canceló ${seatsText} en ${title}. Ese cupo quedó libre otra vez.`,
    footer: 'Tus otros alumnos de esa fecha siguen activos.',
    cta: 'Ver reservas',
    reservationsLine: 'Reservas: ',
  },
  contactMessages: {
    studentToTeacher: (opts: {
      teacherName?: string;
      classTitle: string;
      formattedDate?: string;
      seatsText: string;
      sessionCount?: number;
    }) => {
      const first = opts.teacherName?.trim().split(' ')[0];
      const greeting = first ? `Hola ${first}` : 'Hola';
      const when = opts.sessionCount && opts.sessionCount > 1
        ? ` (${opts.sessionCount} fechas)`
        : opts.formattedDate
          ? ` para el ${opts.formattedDate}`
          : '';
      return `${greeting}, acabo de solicitar ${opts.seatsText} en "${opts.classTitle}"${when} por Kynea. Quedo atento/a para coordinar el pago y confirmar mi cupo.`;
    },
    teacherToStudent: (opts: {
      studentName?: string;
      classTitle: string;
      formattedDate?: string;
      confirmed?: boolean;
    }) => {
      const first = opts.studentName?.trim().split(' ')[0];
      const greeting = first ? `Hola ${first}` : 'Hola';
      const when = opts.formattedDate ? ` del ${opts.formattedDate}` : '';
      if (opts.confirmed) {
        return `${greeting}, te escribo por tu reserva en "${opts.classTitle}"${when} por Kynea.`;
      }
      return `${greeting}, vi tu solicitud de reserva en "${opts.classTitle}"${when} por Kynea. Te escribo para coordinar el pago y confirmar tu cupo.`;
    },
  },
};
