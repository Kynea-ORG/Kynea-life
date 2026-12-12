import { formatLongDate } from '@/lib/bookings/dates';
import {
  resolveStudentChannels,
  resolveTeacherChannels,
} from '@/lib/bookings/contact';
import type { CancellationPolicy } from '@/lib/bookings/types';
import { formatPriceShort } from '@/lib/utils';
import { getEmailMessages, resolveEmailLocale, type EmailMessages } from './messages';
import type { AppLocale } from '@/i18n/routing';

// Plantillas de correo transaccional de reservas. HTML simple en tablas (compatible con
// Gmail/Outlook) y una versión de texto plano. Todo texto que escribe un usuario se escapa.
// Los textos viven en `lib/email/messages/{es,en,pt}.ts` y se eligen con `options.locale`
// (payload.locale al despachar la cola); sin locale válido se usa español.

export interface RenderedEmail { subject: string; html: string; text: string }
export interface RenderOptions { siteUrl: string; locale?: AppLocale | string }
type Payload = Record<string, unknown>;

interface RenderContext {
  siteUrl: string;
  locale: AppLocale;
  m: EmailMessages;
}

const BRAND = '#8a11bc';
const WA_GREEN = '#16a34a';
const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '') : []);
const safeHttpUrl = (v: unknown) => {
  const raw = str(v);
  return raw && /^https?:\/\//i.test(raw) ? raw : undefined;
};

function details(p: Payload, ctx: RenderContext) {
  const { m, locale } = ctx;
  const date = str(p.date);
  const start = str(p.startTime);
  const end = str(p.endTime);
  const isOnline = str(p.modality) === 'Online';
  const place = isOnline ? m.common.onlinePlace : [str(p.venueName), str(p.address)].filter(Boolean).join(', ');
  const seats = Number(p.seats ?? 1);
  const price = Number(p.price ?? 0);
  const currency = str(p.currency) ?? 'PEN';
  const priceFormatted = formatPriceShort(m.common.priceType, price, currency, locale);
  const paymentNote = m.common.paymentNote;
  return {
    title: str(p.classTitle) ?? m.common.classFallback,
    isOnline,
    date,
    when: date ? `${formatLongDate(date, m.dateLocale)}${start ? ` · ${start}${end ? ` – ${end}` : ''}` : ''}` : undefined,
    place: place || undefined,
    reference: isOnline ? undefined : str(p.reference),
    mapsUrl: isOnline ? undefined : safeHttpUrl(p.mapsUrl),
    seats,
    seatsText: m.common.seats(seats),
    price,
    priceFormatted,
    priceText: price > 0 ? priceFormatted : m.common.free,
    pendingPriceText: price > 0 ? `${priceFormatted} ${paymentNote}` : m.common.free,
    tips: [
      [m.common.tips.footwear, list(p.footwear).join(', ')],
      [m.common.tips.clothing, str(p.clothing) ?? ''],
      [m.common.tips.bring, list(p.toBring).join(', ')],
    ].filter(([, v]) => v) as [string, string][],
    policy: m.common.policy((str(p.cancellationPolicy) as CancellationPolicy) ?? 'moderada'),
  };
}

function layout(opts: {
  lang: string;
  preheader: string;
  heading: string;
  intro: string;
  rows: [string, string][];
  extra?: string;
  ctaLabel: string;
  ctaUrl: string;
  secondaryCta?: { label: string; url: string };
  footer: string;
}) {
  const rows = opts.rows.map(([k, v]) =>
    `<tr><td style="padding:6px 0;color:#6b6a67;font-size:13px;width:110px;vertical-align:top">${esc(k)}</td><td style="padding:6px 0;color:#0d0d0d;font-size:14px;font-weight:600">${esc(v)}</td></tr>`).join('');
  const secondary = opts.secondaryCta
    ? ` <a href="${esc(opts.secondaryCta.url)}" style="display:inline-block;margin-left:8px;margin-top:8px;border:1px solid #d4d3cf;color:#0d0d0d;text-decoration:none;font-weight:700;font-size:14px;padding:12px 18px;border-radius:10px">${esc(opts.secondaryCta.label)}</a>`
    : '';
  return `<!doctype html><html lang="${esc(opts.lang)}"><body style="margin:0;background:#f9f8f6;font-family:Arial,Helvetica,sans-serif">
<span style="display:none;max-height:0;overflow:hidden">${esc(opts.preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:540px;background:#fff;border-radius:16px;overflow:hidden">
<tr><td style="background:${BRAND};padding:18px 24px;color:#fff;font-size:20px;font-weight:800">Kynea</td></tr>
<tr><td style="padding:28px 24px 8px"><h1 style="margin:0 0 8px;font-size:22px;color:#0d0d0d">${esc(opts.heading)}</h1><p style="margin:0;font-size:15px;line-height:1.5;color:#2e2e2c">${esc(opts.intro)}</p></td></tr>
${rows ? `<tr><td style="padding:12px 24px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #e5e4e0;border-bottom:1px solid #e5e4e0">${rows}</table></td></tr>` : ''}
${opts.extra ?? ''}
<tr><td style="padding:16px 24px 28px"><a href="${esc(opts.ctaUrl)}" style="display:inline-block;background:${BRAND};color:#fff;text-decoration:none;font-weight:700;font-size:15px;padding:13px 22px;border-radius:10px">${esc(opts.ctaLabel)}</a>${secondary}</td></tr>
<tr><td style="padding:0 24px 24px;color:#9b9a96;font-size:12px;line-height:1.5">${esc(opts.footer)}</td></tr>
</table></td></tr></table></body></html>`;
}

function tipsBlock(tips: [string, string][], m: EmailMessages, teacher?: string): string {
  if (!tips.length) return '';
  const items = tips.map(([k, v]) => `<li style="margin:4px 0"><b>${esc(k)}:</b> ${esc(v)}</li>`).join('');
  return `<tr><td style="padding:4px 24px 8px"><div style="background:#f5e8fc;border-radius:12px;padding:14px 16px;font-size:14px;color:#2e2e2c"><b>${esc(m.common.tips.title(teacher))}</b><ul style="margin:8px 0 0;padding-left:18px">${items}</ul></div></td></tr>`;
}

function contactButtonsHtml(opts: {
  title: string;
  whatsappUrl?: string | null;
  whatsappLabel?: string;
  instagramUrl?: string | null;
  instagramLabel?: string;
}): string {
  if (!opts.whatsappUrl && !opts.instagramUrl) return '';
  const buttons: string[] = [];
  if (opts.whatsappUrl) {
    buttons.push(
      `<a href="${esc(opts.whatsappUrl)}" style="display:inline-block;background:${WA_GREEN};color:#fff;text-decoration:none;font-weight:700;font-size:13px;padding:10px 14px;border-radius:8px;margin-right:8px;margin-top:6px">${esc(opts.whatsappLabel ?? 'WhatsApp')}</a>`,
    );
  }
  if (opts.instagramUrl) {
    buttons.push(
      `<a href="${esc(opts.instagramUrl)}" style="display:inline-block;background:#111827;color:#fff;text-decoration:none;font-weight:700;font-size:13px;padding:10px 14px;border-radius:8px;margin-top:6px">${esc(opts.instagramLabel ?? 'Instagram')}</a>`,
    );
  }
  return `<tr><td style="padding:8px 24px 4px"><div style="background:#f8f7f5;border:1px solid #e5e4e0;border-radius:12px;padding:14px 16px"><p style="margin:0 0 6px;font-size:13px;font-weight:700;color:#0d0d0d">${esc(opts.title)}</p>${buttons.join('')}</div></td></tr>`;
}

function studentEmail(p: Payload, ctx: RenderContext, kind: 'confirmed' | 'reminder' | 'approved'): RenderedEmail {
  const { m } = ctx;
  const d = details(p, ctx);
  const days = Number(p.daysAway ?? NaN);
  const teacher = str(p.teacherName);
  const url = `${ctx.siteUrl}/dashboard/mis-reservas`;
  const rows: [string, string][] = [
    ...(d.when ? [[m.common.rows.when, d.when] as [string, string]] : []),
    ...(d.place ? [[m.common.rows.where, d.place + (d.reference ? ` (${d.reference})` : '')] as [string, string]] : []),
    [m.common.rows.booking, `${d.seatsText} · ${d.priceText}`],
  ];
  const subject = kind === 'confirmed'
    ? m.student.subjectConfirmed(d.title)
    : kind === 'approved'
      ? m.student.subjectApproved(d.title)
      : m.student.subjectReminder(d.title, days);
  const heading = kind === 'confirmed'
    ? m.student.headingConfirmed
    : kind === 'approved'
      ? m.student.headingApproved
      : m.student.headingReminder(days);
  const intro = kind === 'confirmed'
    ? m.student.introConfirmed(d.title, teacher)
    : kind === 'approved'
      ? m.student.introApproved(d.title, teacher)
      : m.student.introReminder(d.title, teacher);
  const footer = m.student.footer(d.policy);
  const extra = tipsBlock(d.tips, m, teacher)
    + (d.mapsUrl ? `<tr><td style="padding:4px 24px"><a href="${esc(d.mapsUrl)}" style="color:${BRAND};font-weight:700;font-size:14px">${esc(m.common.directions)}</a></td></tr>` : '');
  const text = [
    heading, '', intro, '',
    ...rows.map(([k, v]) => `${k}: ${v}`),
    ...(d.mapsUrl ? [`${m.common.directionsText}${d.mapsUrl}`] : []),
    ...(d.tips.length ? ['', m.common.recommendationsText, ...d.tips.map(([k, v]) => `- ${k}: ${v}`)] : []),
    '', footer, `${m.student.reservationsLine}${url}`,
  ].join('\n');
  return { subject, html: layout({ lang: ctx.locale, preheader: intro, heading, intro, rows, extra, ctaLabel: m.student.cta, ctaUrl: url, footer }), text };
}

function studentPendingEmail(p: Payload, ctx: RenderContext): RenderedEmail {
  const { m } = ctx;
  const d = details(p, ctx);
  const teacher = str(p.teacherName);
  const url = `${ctx.siteUrl}/dashboard/mis-reservas`;
  const waMsg = m.contactMessages.studentToTeacher({
    teacherName: teacher,
    classTitle: d.title,
    formattedDate: d.date ? formatLongDate(d.date, m.dateLocale) : undefined,
    seatsText: d.seatsText,
  });
  const channels = resolveTeacherChannels({
    contactMode: str(p.contactMode),
    whatsapp: str(p.teacherWhatsapp),
    instagram: str(p.teacherInstagram),
    showWhatsapp: typeof p.teacherShowWhatsapp === 'boolean' ? p.teacherShowWhatsapp : undefined,
    message: waMsg,
  });

  const rows: [string, string][] = [
    [m.common.rows.status, m.common.statusPending],
    ...(d.when ? [[m.common.rows.when, d.when] as [string, string]] : []),
    ...(d.place ? [[m.common.rows.where, d.place + (d.reference ? ` (${d.reference})` : '')] as [string, string]] : []),
    [m.common.rows.booking, `${d.seatsText} · ${d.pendingPriceText}`],
  ];
  const subject = m.studentPending.subject(d.title);
  const heading = m.studentPending.heading;
  const intro = m.studentPending.intro(d.title, d.seatsText, teacher);
  const footer = m.studentPending.footer;

  const extra = contactButtonsHtml({
    title: m.studentPending.contactTitle(teacher),
    whatsappUrl: channels.whatsappUrl,
    whatsappLabel: m.studentPending.whatsappCta,
    instagramUrl: channels.instagramUrl,
    instagramLabel: channels.instagramHandle ? m.studentPending.instagramHandleCta(channels.instagramHandle) : m.studentPending.instagramCta,
  }) + tipsBlock(d.tips, m, teacher);

  const contactLines = [
    ...(channels.whatsappUrl ? [`${m.studentPending.teacherWhatsappLine}${channels.whatsappUrl}`] : []),
    ...(channels.instagramUrl ? [`${m.studentPending.teacherInstagramLine}${channels.instagramUrl}`] : []),
  ];
  const text = [
    heading, '', intro, '',
    ...rows.map(([k, v]) => `${k}: ${v}`),
    ...(contactLines.length ? ['', m.studentPending.contactHeader, ...contactLines] : []),
    '', footer, `${m.studentPending.reservationsLine}${url}`,
  ].join('\n');

  return {
    subject,
    html: layout({ lang: ctx.locale, preheader: intro, heading, intro, rows, extra, ctaLabel: m.student.cta, ctaUrl: url, footer }),
    text,
  };
}

function teacherEmail(p: Payload, ctx: RenderContext): RenderedEmail {
  const { m } = ctx;
  const d = details(p, ctx);
  const student = str(p.studentName) ?? m.common.studentFallback;
  const note = str(p.note);
  const isPending = str(p.status) === 'pending_confirmation';
  const actionToken = str(p.actionToken);
  const actionUrl = actionToken ? `${ctx.siteUrl}/reservas/accion?t=${encodeURIComponent(actionToken)}` : undefined;
  const panelUrl = `${ctx.siteUrl}/dashboard/reservas`;

  const waMsg = m.contactMessages.teacherToStudent({
    studentName: student,
    classTitle: d.title,
    formattedDate: d.date ? formatLongDate(d.date, m.dateLocale) : undefined,
    confirmed: !isPending,
  });
  const studentChannels = resolveStudentChannels({
    whatsapp: str(p.studentWhatsapp),
    instagram: str(p.studentInstagram),
    message: waMsg,
  });

  const heading = isPending
    ? m.teacher.headingPending(student)
    : m.teacher.headingReserved(student);
  const intro = isPending
    ? m.teacher.introPending(student, d.seatsText, d.title)
    : m.teacher.introReserved(student, d.seatsText, d.title);

  const contactSummary = [
    studentChannels.whatsappDisplay ? `${m.common.contact.whatsapp}: ${studentChannels.whatsappDisplay}` : null,
    studentChannels.instagramHandle ? `${m.common.contact.instagram}: ${studentChannels.instagramHandle}` : null,
  ].filter(Boolean).join(' · ');

  const rows: [string, string][] = [
    ...(isPending ? [[m.common.rows.status, m.common.statusPending] as [string, string]] : []),
    ...(d.when ? [[m.common.rows.when, d.when] as [string, string]] : []),
    [m.common.rows.booking, `${d.seatsText} · ${isPending ? d.pendingPriceText : d.priceText}`],
    ...(contactSummary ? [[m.common.rows.contact, contactSummary] as [string, string]] : []),
    ...(note ? [[m.common.rows.message, note] as [string, string]] : []),
  ];

  const extra = contactButtonsHtml({
    title: m.teacher.contactTitle(student),
    whatsappUrl: studentChannels.whatsappUrl,
    whatsappLabel: m.teacher.whatsappCta,
    instagramUrl: studentChannels.instagramUrl,
    instagramLabel: studentChannels.instagramHandle ? m.teacher.instagramHandleCta(studentChannels.instagramHandle) : m.teacher.instagramCta,
  });

  const ctaLabel = isPending && actionUrl ? m.teacher.ctaConfirm : m.teacher.ctaReservations;
  const ctaUrl = isPending && actionUrl ? actionUrl : panelUrl;
  const secondaryCta = isPending && actionUrl ? { label: m.teacher.secondaryPanel, url: panelUrl } : undefined;
  const footer = isPending ? m.teacher.footerPending : m.teacher.footerDefault;

  const text = [
    heading, '', intro, '',
    ...rows.map(([k, v]) => `${k}: ${v}`),
    ...(studentChannels.whatsappUrl ? [`${m.teacher.whatsappLine}${studentChannels.whatsappUrl}`] : []),
    ...(studentChannels.instagramUrl ? [`${m.teacher.instagramLine}${studentChannels.instagramUrl}`] : []),
    '',
    footer,
    ...(isPending && actionUrl ? [`${m.teacher.confirmActionLine}${actionUrl}`] : []),
    `${m.teacher.reservationsLine}${panelUrl}`,
  ].join('\n');

  const subject = isPending
    ? m.teacher.subjectPending(student, d.title)
    : m.teacher.subjectNew(student, d.title);

  return {
    subject,
    html: layout({ lang: ctx.locale, preheader: intro, heading, intro, rows, extra, ctaLabel, ctaUrl, secondaryCta, footer }),
    text,
  };
}

interface PendingReminderItem {
  bookingId?: string;
  studentName?: string;
  seats?: number;
  price?: number;
  currency?: string;
  note?: string;
  studentWhatsapp?: string;
  studentInstagram?: string;
  actionToken?: string;
}

function teacherPendingReminderEmail(p: Payload, ctx: RenderContext): RenderedEmail {
  const { m } = ctx;
  const d = details(p, ctx);
  const kind = str(p.kind) === 'post_class' ? 'post_class' : 'pre_class';
  const hoursBefore = Number(p.reminderHoursBefore ?? 24);
  const rawItems = Array.isArray(p.items) ? (p.items as PendingReminderItem[]) : [];
  const count = rawItems.length;
  const panelUrl = `${ctx.siteUrl}/dashboard/reservas`;
  const bookingCountText = m.common.bookingCount(count);

  const subject = kind === 'post_class'
    ? m.teacherReminder.subjectPost(d.title, bookingCountText)
    : m.teacherReminder.subjectPre(d.title, bookingCountText);
  const heading = kind === 'post_class'
    ? m.teacherReminder.headingPost
    : m.teacherReminder.headingPre;
  const intro = kind === 'post_class'
    ? m.teacherReminder.introPost(d.title, m.common.pendingCount(count))
    : m.teacherReminder.introPre(hoursBefore, d.title, m.common.pendingCount(count));

  const rows: [string, string][] = [
    [m.common.rows.class, d.title],
    ...(d.when ? [[m.common.rows.when, d.when] as [string, string]] : []),
    [m.common.rows.pending, bookingCountText],
  ];

  const cardsHtml = rawItems.map(item => {
    const name = str(item.studentName) ?? m.teacherReminder.studentFallback;
    const seats = Number(item.seats ?? 1);
    const price = Number(item.price ?? 0);
    const currency = str(item.currency) ?? 'PEN';
    const priceStr = price > 0 ? formatPriceShort(m.common.priceType, price, currency, ctx.locale) : m.common.free;
    const note = str(item.note);
    const waMsg = m.contactMessages.teacherToStudent({ studentName: name, classTitle: d.title, formattedDate: d.date ? formatLongDate(d.date, m.dateLocale) : undefined });
    const ch = resolveStudentChannels({
      whatsapp: str(item.studentWhatsapp),
      instagram: str(item.studentInstagram),
      message: waMsg,
    });
    const actionUrl = str(item.actionToken)
      ? `${ctx.siteUrl}/reservas/accion?t=${encodeURIComponent(str(item.actionToken)!)}`
      : panelUrl;

    const links: string[] = [];
    if (ch.whatsappUrl) {
      links.push(`<a href="${esc(ch.whatsappUrl)}" style="display:inline-block;background:${WA_GREEN};color:#fff;text-decoration:none;font-weight:700;font-size:12px;padding:7px 11px;border-radius:7px;margin-right:6px;margin-top:6px">${esc(m.common.contact.whatsapp)}</a>`);
    }
    if (ch.instagramUrl) {
      links.push(`<a href="${esc(ch.instagramUrl)}" style="display:inline-block;background:#111827;color:#fff;text-decoration:none;font-weight:700;font-size:12px;padding:7px 11px;border-radius:7px;margin-right:6px;margin-top:6px">Instagram${ch.instagramHandle ? ` (${esc(ch.instagramHandle)})` : ''}</a>`);
    }
    links.push(`<a href="${esc(actionUrl)}" style="display:inline-block;background:${BRAND};color:#fff;text-decoration:none;font-weight:700;font-size:12px;padding:7px 12px;border-radius:7px;margin-top:6px">${esc(m.teacherReminder.confirmCta)}</a>`);

    return `<div style="border:1px solid #e5e4e0;border-radius:12px;padding:12px 14px;margin-bottom:10px;background:#faf9f7">
      <p style="margin:0;font-size:14px;font-weight:700;color:#0d0d0d">${esc(name)} <span style="font-weight:500;color:#6b6a67">· ${esc(m.common.seats(seats))} · ${esc(priceStr)}</span></p>
      ${note ? `<p style="margin:4px 0 0;font-size:12px;color:#4a4946">${esc(m.teacherReminder.messageLabel)}: "${esc(note)}"</p>` : ''}
      <div style="margin-top:6px">${links.join('')}</div>
    </div>`;
  }).join('');

  const extra = cardsHtml ? `<tr><td style="padding:8px 24px 4px">${cardsHtml}</td></tr>` : '';

  const textItems = rawItems.map(item => {
    const name = str(item.studentName) ?? m.teacherReminder.studentFallback;
    const seats = Number(item.seats ?? 1);
    const ch = resolveStudentChannels({ whatsapp: str(item.studentWhatsapp), instagram: str(item.studentInstagram) });
    const actionUrl = str(item.actionToken)
      ? `${ctx.siteUrl}/reservas/accion?t=${encodeURIComponent(str(item.actionToken)!)}`
      : panelUrl;
    return [
      `- ${name} (${m.common.seats(seats)})`,
      ...(ch.whatsappUrl ? [`${m.teacherReminder.whatsappLine}${ch.whatsappUrl}`] : []),
      ...(ch.instagramUrl ? [`${m.teacherReminder.instagramLine}${ch.instagramUrl}`] : []),
      `${m.teacherReminder.actionLine}${actionUrl}`,
    ].join('\n');
  });

  const footer = kind === 'post_class'
    ? m.teacherReminder.footerPost
    : m.teacherReminder.footerPre;

  const text = [
    heading, '', intro, '',
    ...rows.map(([k, v]) => `${k}: ${v}`),
    ...(textItems.length ? ['', ...textItems] : []),
    '', footer, `${m.teacherReminder.panelLine}${panelUrl}`,
  ].join('\n');

  return {
    subject,
    html: layout({ lang: ctx.locale, preheader: intro, heading, intro, rows, extra, ctaLabel: m.teacherReminder.cta, ctaUrl: panelUrl, footer }),
    text,
  };
}

const PRIVATE_REASONS = new Set(['session_cancelled', 'access_revoked']);

function cancelledEmail(p: Payload, ctx: RenderContext): RenderedEmail {
  const { m } = ctx;
  const d = details(p, ctx);
  const teacher = str(p.teacherName);
  const reasonRaw = str(p.reason);
  const reason = reasonRaw && !PRIVATE_REASONS.has(reasonRaw) ? reasonRaw : undefined;
  const url = `${ctx.siteUrl}/clases`;
  const heading = m.cancelled.heading;
  const intro = m.cancelled.intro(d.title, teacher);
  const rows: [string, string][] = [
    ...(d.when ? [[m.common.rows.wasFor, d.when] as [string, string]] : []),
    ...(reason ? [[m.common.rows.reason, reason] as [string, string]] : []),
  ];
  const footer = m.cancelled.footer;
  const text = [heading, '', intro, '', ...rows.map(([k, v]) => `${k}: ${v}`), '', footer, `${m.cancelled.searchLine}${url}`].join('\n');
  return { subject: m.cancelled.subject(d.title), html: layout({ lang: ctx.locale, preheader: intro, heading, intro, rows, ctaLabel: m.cancelled.cta, ctaUrl: url, footer }), text };
}

function cancelledByStudentEmail(p: Payload, ctx: RenderContext): RenderedEmail {
  const { m } = ctx;
  const d = details(p, ctx);
  const student = str(p.studentName) ?? m.common.studentFallback;
  const url = `${ctx.siteUrl}/dashboard/reservas`;
  const heading = m.cancelledByStudent.heading(student);
  const intro = m.cancelledByStudent.intro(student, d.seatsText, d.title);
  const rows: [string, string][] = d.when ? [[m.common.rows.wasFor, d.when]] : [];
  const footer = m.cancelledByStudent.footer;
  const text = [heading, '', intro, '', ...rows.map(([k, v]) => `${k}: ${v}`), '', footer, `${m.cancelledByStudent.reservationsLine}${url}`].join('\n');
  return { subject: m.cancelledByStudent.subject(student, d.title), html: layout({ lang: ctx.locale, preheader: intro, heading, intro, rows, ctaLabel: m.cancelledByStudent.cta, ctaUrl: url, footer }), text };
}

export function renderEmail(template: string, payload: Payload, options: RenderOptions): RenderedEmail {
  const locale = resolveEmailLocale(options.locale);
  const ctx: RenderContext = { siteUrl: options.siteUrl, locale, m: getEmailMessages(locale) };
  switch (template) {
    case 'booking_confirmed': return studentEmail(payload, ctx, 'confirmed');
    case 'booking_pending': return studentPendingEmail(payload, ctx);
    case 'booking_approved': return studentEmail(payload, ctx, 'approved');
    case 'booking_reminder': return studentEmail(payload, ctx, 'reminder');
    case 'booking_received': return teacherEmail(payload, ctx);
    case 'teacher_pending_reminder': return teacherPendingReminderEmail(payload, ctx);
    case 'booking_cancelled': return cancelledEmail(payload, ctx);
    case 'booking_cancelled_by_student': return cancelledByStudentEmail(payload, ctx);
    default: throw new Error(`Plantilla de correo desconocida: ${template}`);
  }
}
