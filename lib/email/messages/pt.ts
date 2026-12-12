import type { CancellationPolicy } from '@/lib/bookings/types';

// Textos em português para os e-mails transacionais de reservas. Mesma estrutura de `es.ts`.
export const pt = {
  dateLocale: 'pt-BR',
  common: {
    classFallback: 'sua aula',
    studentFallback: 'Um aluno',
    studentShortFallback: 'Aluno',
    onlinePlace: 'Aula online (você combina o link com o professor)',
    paymentNote: '(você combina o pagamento diretamente com o professor)',
    free: 'Grátis',
    priceType: 'Pagamento único',
    seats: (count: number) => `${count} vaga${count === 1 ? '' : 's'}`,
    bookingCount: (count: number) => `${count} reserva${count === 1 ? '' : 's'}`,
    pendingCount: (count: number) => `${count} solicitaç${count === 1 ? 'ão pendente' : 'ões pendentes'}`,
    policy: (policy: CancellationPolicy) => ({
      flexible: 'Flexível: cancele até 24 horas antes da aula.',
      moderada: 'Moderada: cancele até 48 horas antes da aula.',
      estricta: 'Rígida: cancele até 7 dias antes da aula.',
    })[policy],
    rows: {
      status: 'Status',
      when: 'Quando',
      where: 'Onde',
      booking: 'Reserva',
      class: 'Aula',
      pending: 'Pendentes',
      contact: 'Contato',
      message: 'Mensagem',
      wasFor: 'Era para',
      reason: 'Motivo',
    },
    statusPending: 'Aguardando confirmação',
    tips: {
      title: (teacher?: string) =>
        teacher ? `${teacher.split(' ')[0]} recomenda` : 'Recomendações do professor',
      footwear: 'Calçado',
      clothing: 'Roupa',
      bring: 'Leve com você',
    },
    recommendationsText: 'Recomendações:',
    directions: 'Como chegar',
    directionsText: 'Como chegar: ',
    contact: {
      whatsapp: 'WhatsApp',
      instagram: 'Instagram',
    },
  },
  student: {
    subjectConfirmed: (title: string) => `Sua vaga em ${title} está pronta`,
    subjectApproved: (title: string) => `Reserva confirmada! ${title}`,
    subjectReminder: (title: string, days: number) =>
      days === 0 ? `Hoje você tem ${title}` : `Amanhã você tem ${title}`,
    headingConfirmed: 'Sua vaga está pronta!',
    headingApproved: 'Sua reserva foi confirmada!',
    headingReminder: (days: number) => (days === 0 ? 'Hoje é o dia da sua aula!' : 'Sua aula é amanhã!'),
    introConfirmed: (title: string, teacher?: string) =>
      `Você reservou ${title}${teacher ? ` com ${teacher}` : ''}. Aqui está tudo o que você precisa.`,
    introApproved: (title: string, teacher?: string) =>
      `${teacher ? `${teacher} confirmou` : 'Sua vaga foi confirmada'} em ${title}. Até a aula!`,
    introReminder: (title: string, teacher?: string) =>
      `Lembrando que você tem ${title}${teacher ? ` com ${teacher}` : ''}. Aproveite!`,
    footer: (policy: string) => `${policy} Você pode cancelar em “Minhas reservas”.`,
    cta: 'Ver minhas reservas',
    reservationsLine: 'Minhas reservas: ',
  },
  studentPending: {
    subject: (title: string) => `Solicitação recebida: ${title} (aguardando confirmação)`,
    heading: 'Solicitação enviada! Falta confirmar',
    intro: (title: string, seatsText: string, teacher?: string) =>
      `Reservamos ${seatsText} em ${title}${teacher ? ` com ${teacher}` : ''}. Fale diretamente com o professor para combinar o pagamento e confirmar sua vaga sem esperar.`,
    footer:
      'Enquanto estiver pendente você pode cancelar grátis a qualquer momento em “Minhas reservas”. Depois de confirmada, aplica-se a política de cancelamento da aula.',
    contactTitle: (teacher?: string) =>
      teacher
        ? `Fale com ${teacher.split(' ')[0]} para confirmar sua vaga`
        : 'Fale com o professor para confirmar sua vaga',
    whatsappCta: 'Falar no WhatsApp',
    instagramCta: 'Falar no Instagram',
    instagramHandleCta: (handle: string) => `Instagram (${handle})`,
    contactHeader: 'Contato do professor:',
    teacherWhatsappLine: 'WhatsApp do professor: ',
    teacherInstagramLine: 'Instagram do professor: ',
    reservationsLine: 'Minhas reservas: ',
  },
  teacher: {
    headingPending: (student: string) => `${student} solicitou uma vaga na sua aula`,
    headingReserved: (student: string) => `${student} reservou na sua aula`,
    introPending: (student: string, seatsText: string, title: string) =>
      `${student} reservou ${seatsText} em ${title} (aguardando confirmação). Combine o pagamento e confirme a vaga em 1 clique.`,
    introReserved: (student: string, seatsText: string, title: string) =>
      `${student} reservou ${seatsText} em ${title}.`,
    contactTitle: (student: string) => `Contatar ${student.split(' ')[0]}`,
    whatsappCta: 'WhatsApp do aluno',
    instagramCta: 'Instagram do aluno',
    instagramHandleCta: (handle: string) => `Instagram (${handle})`,
    ctaConfirm: 'Confirmar ou liberar vaga',
    ctaReservations: 'Ver reservas',
    secondaryPanel: 'Abrir meu painel',
    footerPending:
      'Você pode confirmar ou liberar esta vaga em 1 clique pelo botão acima ou em “Reservas recebidas”.',
    footerDefault: 'Acesse seu painel para ver o perfil e gerenciar suas reservas.',
    whatsappLine: 'WhatsApp do aluno: ',
    instagramLine: 'Instagram do aluno: ',
    confirmActionLine: 'Confirmar ou liberar vaga: ',
    reservationsLine: 'Reservas: ',
    subjectPending: (student: string, title: string) => `A confirmar: ${student} em ${title}`,
    subjectNew: (student: string, title: string) => `Nova reserva: ${student} em ${title}`,
  },
  teacherReminder: {
    subjectPost: (title: string, bookingCountText: string) =>
      `Último aviso: ${bookingCountText} sem confirmar em ${title}`,
    subjectPre: (title: string, bookingCountText: string) =>
      `Você tem ${bookingCountText} a confirmar · ${title}`,
    headingPost: 'Confirmamos estas reservas pendentes?',
    headingPre: 'Confirme suas reservas antes da aula',
    introPost: (title: string, pendingText: string) =>
      `Sua aula "${title}" já aconteceu e você ainda tem ${pendingText}. Confirme-as ou libere a vaga antes que sejam fechadas automaticamente como "Sem confirmar" após 48 horas.`,
    introPre: (hours: number, title: string, pendingText: string) =>
      `Faltam menos de ${hours} hora${hours === 1 ? '' : 's'} para "${title}" e você tem ${pendingText}. Entre em contato para garantir pagamento e presença, e confirme cada vaga em 1 clique.`,
    studentFallback: 'Aluno',
    messageLabel: 'Mensagem',
    confirmCta: 'Confirmar / liberar',
    footerPost:
      'Se você não agir nas próximas horas, as solicitações sem confirmação serão fechadas automaticamente.',
    footerPre:
      'Você pode gerenciar todas as suas reservas pendentes em um só lugar pelo seu painel.',
    cta: 'Ver todas no meu painel',
    panelLine: 'Painel de reservas: ',
    whatsappLine: '  WhatsApp: ',
    instagramLine: '  Instagram: ',
    actionLine: '  Confirmar ou liberar: ',
  },
  cancelled: {
    subject: (title: string) => `Sua reserva em ${title} foi cancelada`,
    heading: 'Sua reserva foi cancelada',
    intro: (title: string, teacher?: string) =>
      `Sua reserva em ${title}${teacher ? ` com ${teacher}` : ''} não está mais ativa. Sentimos pela mudança.`,
    footer:
      'Você não precisa fazer mais nada: nada foi cobrado na Kynea. Se quiser, procure outra aula ou fale com o professor.',
    cta: 'Buscar outra aula',
    searchLine: 'Buscar outra aula: ',
  },
  cancelledByStudent: {
    subject: (student: string, title: string) => `${student} cancelou a reserva em ${title}`,
    heading: (student: string) => `${student} cancelou a reserva`,
    intro: (student: string, seatsText: string, title: string) =>
      `${student} cancelou ${seatsText} em ${title}. Essa vaga ficou livre novamente.`,
    footer: 'Seus outros alunos dessa data continuam ativos.',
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
      const greeting = first ? `Olá ${first}` : 'Olá';
      const when = opts.sessionCount && opts.sessionCount > 1
        ? ` (${opts.sessionCount} datas)`
        : opts.formattedDate
          ? ` para ${opts.formattedDate}`
          : '';
      return `${greeting}, acabei de solicitar ${opts.seatsText} em "${opts.classTitle}"${when} pela Kynea. Fico à disposição para combinar o pagamento e confirmar minha vaga.`;
    },
    teacherToStudent: (opts: {
      studentName?: string;
      classTitle: string;
      formattedDate?: string;
      confirmed?: boolean;
    }) => {
      const first = opts.studentName?.trim().split(' ')[0];
      const greeting = first ? `Olá ${first}` : 'Olá';
      const when = opts.formattedDate ? ` em ${opts.formattedDate}` : '';
      if (opts.confirmed) {
        return `${greeting}, estou escrevendo sobre sua reserva em "${opts.classTitle}"${when} pela Kynea.`;
      }
      return `${greeting}, vi sua solicitação de reserva em "${opts.classTitle}"${when} pela Kynea. Estou escrevendo para combinar o pagamento e confirmar sua vaga.`;
    },
  },
};
