import type { CancellationPolicy } from '@/lib/bookings/types';

// English copy for booking transactional emails. Mirrors the shape of `es.ts`.
export const en = {
  dateLocale: 'en-US',
  common: {
    classFallback: 'your class',
    studentFallback: 'A student',
    studentShortFallback: 'Student',
    onlinePlace: 'Online class (you arrange the link with your teacher)',
    paymentNote: '(you arrange payment directly with the teacher)',
    free: 'Free',
    priceType: 'One-time payment',
    seats: (count: number) => `${count} spot${count === 1 ? '' : 's'}`,
    bookingCount: (count: number) => `${count} booking${count === 1 ? '' : 's'}`,
    pendingCount: (count: number) => `${count} pending request${count === 1 ? '' : 's'}`,
    policy: (policy: CancellationPolicy) => ({
      flexible: 'Flexible: cancel up to 24 hours before class.',
      moderada: 'Moderate: cancel up to 48 hours before class.',
      estricta: 'Strict: cancel up to 7 days before class.',
    })[policy],
    rows: {
      status: 'Status',
      when: 'When',
      where: 'Where',
      booking: 'Booking',
      class: 'Class',
      pending: 'Pending',
      contact: 'Contact',
      message: 'Message',
      wasFor: 'Was for',
      reason: 'Reason',
    },
    statusPending: 'Pending confirmation',
    tips: {
      title: (teacher?: string) =>
        teacher ? `${teacher.split(' ')[0]} recommends` : 'Teacher recommendations',
      footwear: 'Footwear',
      clothing: 'Clothing',
      bring: 'Bring',
    },
    recommendationsText: 'Recommendations:',
    directions: 'Get directions',
    directionsText: 'Get directions: ',
    contact: {
      whatsapp: 'WhatsApp',
      instagram: 'Instagram',
    },
  },
  student: {
    subjectConfirmed: (title: string) => `Your spot in ${title} is ready`,
    subjectApproved: (title: string) => `Booking confirmed! ${title}`,
    subjectReminder: (title: string, days: number) =>
      days === 0 ? `You have ${title} today` : `You have ${title} tomorrow`,
    headingConfirmed: 'Your spot is ready!',
    headingApproved: 'Your booking was confirmed!',
    headingReminder: (days: number) => (days === 0 ? "It's class day!" : 'Your class is tomorrow!'),
    introConfirmed: (title: string, teacher?: string) =>
      `You booked ${title}${teacher ? ` with ${teacher}` : ''}. Here is everything you need.`,
    introApproved: (title: string, teacher?: string) =>
      `${teacher ? `${teacher} confirmed` : 'Your spot was confirmed'} in ${title}. See you in class!`,
    introReminder: (title: string, teacher?: string) =>
      `Reminder: you have ${title}${teacher ? ` with ${teacher}` : ''}. Enjoy it!`,
    footer: (policy: string) => `${policy} You can cancel from “My bookings”.`,
    cta: 'View my bookings',
    reservationsLine: 'My bookings: ',
  },
  studentPending: {
    subject: (title: string) => `Request received: ${title} (pending confirmation)`,
    heading: 'Request sent! Confirmation pending',
    intro: (title: string, seatsText: string, teacher?: string) =>
      `We held ${seatsText} in ${title}${teacher ? ` with ${teacher}` : ''}. Message the teacher directly to arrange payment and confirm your spot without waiting.`,
    footer:
      'While your request is pending you can cancel for free at any time from “My bookings”. Once confirmed, the class cancellation policy applies.',
    contactTitle: (teacher?: string) =>
      teacher
        ? `Message ${teacher.split(' ')[0]} to confirm your spot`
        : 'Message the teacher to confirm your spot',
    whatsappCta: 'Message on WhatsApp',
    instagramCta: 'Message on Instagram',
    instagramHandleCta: (handle: string) => `Instagram (${handle})`,
    contactHeader: 'Teacher contact:',
    teacherWhatsappLine: 'Teacher WhatsApp: ',
    teacherInstagramLine: 'Teacher Instagram: ',
    reservationsLine: 'My bookings: ',
  },
  teacher: {
    headingPending: (student: string) => `${student} requested a spot in your class`,
    headingReserved: (student: string) => `${student} booked your class`,
    introPending: (student: string, seatsText: string, title: string) =>
      `${student} held ${seatsText} in ${title} (pending confirmation). Arrange payment and confirm the spot in one click.`,
    introReserved: (student: string, seatsText: string, title: string) =>
      `${student} held ${seatsText} in ${title}.`,
    contactTitle: (student: string) => `Contact ${student.split(' ')[0]}`,
    whatsappCta: 'Student WhatsApp',
    instagramCta: 'Student Instagram',
    instagramHandleCta: (handle: string) => `Instagram (${handle})`,
    ctaConfirm: 'Confirm or release spot',
    ctaReservations: 'View bookings',
    secondaryPanel: 'Open my dashboard',
    footerPending:
      'You can confirm or release this spot in one click from the button above or from “Received bookings”.',
    footerDefault: 'Open your dashboard to see their profile and manage your bookings.',
    whatsappLine: 'Student WhatsApp: ',
    instagramLine: 'Student Instagram: ',
    confirmActionLine: 'Confirm or release spot: ',
    reservationsLine: 'Bookings: ',
    subjectPending: (student: string, title: string) => `Pending: ${student} in ${title}`,
    subjectNew: (student: string, title: string) => `New booking: ${student} in ${title}`,
  },
  teacherReminder: {
    subjectPost: (title: string, bookingCountText: string) =>
      `Final notice: ${bookingCountText} unconfirmed in ${title}`,
    subjectPre: (title: string, bookingCountText: string) =>
      `You have ${bookingCountText} pending · ${title}`,
    headingPost: 'Shall we confirm these pending bookings?',
    headingPre: 'Confirm your bookings before class',
    introPost: (title: string, pendingText: string) =>
      `Your class "${title}" has already taken place and you still have ${pendingText}. Confirm them or release the spot before they automatically close as "Unconfirmed" after 48 hours.`,
    introPre: (hours: number, title: string, pendingText: string) =>
      `Less than ${hours} hour${hours === 1 ? '' : 's'} to go until "${title}" and you have ${pendingText}. Reach out to secure payment and attendance, then confirm each spot in one click.`,
    studentFallback: 'Student',
    messageLabel: 'Message',
    confirmCta: 'Confirm / release',
    footerPost:
      'If you take no action in the next few hours, unconfirmed requests will close automatically.',
    footerPre:
      'You can manage all your pending bookings in one place from your dashboard.',
    cta: 'View all in my dashboard',
    panelLine: 'Bookings dashboard: ',
    whatsappLine: '  WhatsApp: ',
    instagramLine: '  Instagram: ',
    actionLine: '  Confirm or release: ',
  },
  cancelled: {
    subject: (title: string) => `Your booking in ${title} was cancelled`,
    heading: 'Your booking was cancelled',
    intro: (title: string, teacher?: string) =>
      `Your booking in ${title}${teacher ? ` with ${teacher}` : ''} is no longer active. We are sorry about the change.`,
    footer:
      'You do not need to do anything else: you were not charged anything on Kynea. If you like, find another class or message the teacher.',
    cta: 'Find another class',
    searchLine: 'Find another class: ',
  },
  cancelledByStudent: {
    subject: (student: string, title: string) => `${student} cancelled their booking in ${title}`,
    heading: (student: string) => `${student} cancelled their booking`,
    intro: (student: string, seatsText: string, title: string) =>
      `${student} cancelled ${seatsText} in ${title}. That spot is available again.`,
    footer: 'Your other students for that date are still active.',
    cta: 'View bookings',
    reservationsLine: 'Bookings: ',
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
      const greeting = first ? `Hi ${first}` : 'Hi';
      const when = opts.sessionCount && opts.sessionCount > 1
        ? ` (${opts.sessionCount} dates)`
        : opts.formattedDate
          ? ` for ${opts.formattedDate}`
          : '';
      return `${greeting}, I just requested ${opts.seatsText} in "${opts.classTitle}"${when} through Kynea. I am available to coordinate payment and confirm my spot.`;
    },
    teacherToStudent: (opts: {
      studentName?: string;
      classTitle: string;
      formattedDate?: string;
      confirmed?: boolean;
    }) => {
      const first = opts.studentName?.trim().split(' ')[0];
      const greeting = first ? `Hi ${first}` : 'Hi';
      const when = opts.formattedDate ? ` on ${opts.formattedDate}` : '';
      if (opts.confirmed) {
        return `${greeting}, I am writing about your booking in "${opts.classTitle}"${when} through Kynea.`;
      }
      return `${greeting}, I saw your booking request for "${opts.classTitle}"${when} through Kynea. I am writing to coordinate payment and confirm your spot.`;
    },
  },
};
