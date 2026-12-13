import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { sendEmail, dispatchOutbox, scrubActionTokens } from './send';

const fetchMock = vi.fn();
const ENV = { ...process.env };

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset();
  process.env = { ...ENV, RESEND_API_KEY: 're_test', EMAIL_FROM: 'Kynea <reservas@kynea.dance>', NEXT_PUBLIC_SITE_URL: 'https://kynea.dance' };
});
afterEach(() => { vi.unstubAllGlobals(); process.env = ENV; });

describe('sendEmail', () => {
  it('sin RESEND_API_KEY no envía y lo avisa', async () => {
    delete process.env.RESEND_API_KEY;
    expect(await sendEmail({ to: 'a@b.com', subject: 's', html: 'h', text: 't' })).toEqual({ sent: false, reason: 'not_configured' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('llama a la API de Resend con remitente, asunto y cuerpos', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ id: 'e1' }) });
    const r = await sendEmail({ to: 'a@b.com', subject: 'Hola', html: '<p>h</p>', text: 't' });
    expect(r).toEqual({ sent: true });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.resend.com/emails');
    expect(init.headers.Authorization).toBe('Bearer re_test');
    expect(JSON.parse(init.body)).toMatchObject({ from: 'Kynea <reservas@kynea.dance>', to: ['a@b.com'], subject: 'Hola', html: '<p>h</p>', text: 't' });
  });

  it('devuelve el error de la API sin lanzar', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 403, text: async () => 'domain not verified' });
    const r = await sendEmail({ to: 'a@b.com', subject: 's', html: 'h', text: 't' });
    expect(r).toMatchObject({ sent: false, reason: 'error' });
    expect((r as { error: string }).error).toContain('403');
  });
});

function makeAdmin(rows: unknown[]) {
  const updates: { id: string; patch: Record<string, unknown> }[] = [];
  const rpc = vi.fn(async () => ({ data: rows, error: null }));
  const admin = {
    rpc,
    from: () => ({
      update: (patch: Record<string, unknown>) => ({ eq: async (_c: string, id: string) => { updates.push({ id, patch }); return { error: null }; } }),
    }),
  } as unknown as SupabaseClient;
  return { admin, updates, rpc };
}

const row = (over = {}) => ({
  id: 'o1', to_email: 'a@b.com', template: 'booking_confirmed', attempts: 1,
  payload: { classTitle: 'Taller', date: '2026-11-23' }, ...over,
});

describe('dispatchOutbox', () => {
  it('envía los pendientes y los marca como enviados', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({}) });
    const { admin, updates } = makeAdmin([row()]);
    expect(await dispatchOutbox(admin)).toEqual({ sent: 1, failed: 0, skipped: 0 });
    expect(updates[0]).toMatchObject({ id: 'o1', patch: { status: 'sent', attempts: 1 } });
  });

  it('si falla, deja el correo pendiente con el error y conserva el intento reclamado', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 500, text: async () => 'boom' });
    const { admin, updates } = makeAdmin([row({ attempts: 1 })]);
    expect(await dispatchOutbox(admin)).toEqual({ sent: 0, failed: 1, skipped: 0 });
    expect(updates[0].patch).toMatchObject({ status: 'pending', attempts: 1 });
    expect(String(updates[0].patch.last_error)).toContain('500');
  });

  it('al quinto intento fallido lo marca como fallido', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 500, text: async () => 'boom' });
    const { admin, updates } = makeAdmin([row({ attempts: 5 })]);
    await dispatchOutbox(admin);
    expect(updates[0].patch).toMatchObject({ status: 'failed', attempts: 5 });
  });

  it('sin configurar devuelve el correo a la cola revirtiendo el intento del claim', async () => {
    delete process.env.RESEND_API_KEY;
    const { admin, updates } = makeAdmin([row({ attempts: 3 })]);
    expect(await dispatchOutbox(admin)).toEqual({ sent: 0, failed: 0, skipped: 1 });
    expect(updates).toHaveLength(1);
    expect(updates[0].patch).toMatchObject({ status: 'pending', attempts: 2, claimed_at: null });
  });

  it('renderiza con payload.locale y mantiene en español las filas antiguas sin locale', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({}) });
    const oldRow = row({ id: 'old' });
    const enRow = row({ id: 'en', payload: { ...row().payload, locale: 'en' } });
    await dispatchOutbox(makeAdmin([oldRow, enRow]).admin);

    const bodies = fetchMock.mock.calls.map(([, init]) => JSON.parse(init.body));
    expect(bodies[0].subject).toMatch(/Tu cupo/);
    expect(bodies[0].html).toContain('lang="es"');
    expect(bodies[1].subject).toMatch(/Your spot/);
    expect(bodies[1].html).toContain('lang="en"');
  });

  it('reclama los correos de forma atómica con el límite pedido (sin duplicar envíos)', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({}) });
    const { admin, rpc } = makeAdmin([]);
    await dispatchOutbox(admin, 7);
    expect(rpc).toHaveBeenCalledWith('claim_email_outbox', { p_limit: 7 });
  });

  it('una plantilla rota se marca como fallida sin detener a las demás', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({}) });
    const { admin, updates } = makeAdmin([row({ id: 'bad', template: 'nope' }), row({ id: 'ok' })]);
    expect(await dispatchOutbox(admin)).toEqual({ sent: 1, failed: 1, skipped: 0 });
    expect(updates.find(u => u.id === 'bad')?.patch).toMatchObject({ status: 'failed' });
    expect(updates.find(u => u.id === 'ok')?.patch).toMatchObject({ status: 'sent' });
  });

  it('registra el error y no falla si claim_email_outbox devuelve error', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const admin = {
      rpc: vi.fn(async () => ({ data: null, error: { message: 'ambiguous' } })),
      from: vi.fn(),
    } as unknown as SupabaseClient;
    expect(await dispatchOutbox(admin)).toEqual({ sent: 0, failed: 0, skipped: 0 });
    expect(errSpy).toHaveBeenCalledWith('[dispatchOutbox] claim_email_outbox', { message: 'ambiguous' });
    errSpy.mockRestore();
  });

  it('limpia actionToken del payload en booking_received tras status=sent pero lo incluye en el correo enviado', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({}) });
    const bookingReceivedRow = row({
      id: 'o-tok',
      template: 'booking_received',
      payload: {
        classTitle: 'Bachata',
        date: '2026-11-23',
        status: 'pending_confirmation',
        studentName: 'Valentina',
        actionToken: 'secret-token-123',
      },
    });
    const { admin, updates } = makeAdmin([bookingReceivedRow]);
    expect(await dispatchOutbox(admin)).toEqual({ sent: 1, failed: 0, skipped: 0 });

    const sentBody = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(sentBody.html).toContain('/reservas/accion?t=secret-token-123');

    expect(updates[0].patch.status).toBe('sent');
    expect(updates[0].patch.payload).toEqual({
      classTitle: 'Bachata',
      date: '2026-11-23',
      status: 'pending_confirmation',
      studentName: 'Valentina',
    });
    expect('actionToken' in (updates[0].patch.payload as Record<string, unknown>)).toBe(false);
  });

  it('limpia actionToken dentro de items[] en teacher_pending_reminder tras status=sent', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({}) });
    const reminderRow = row({
      id: 'o-rem',
      template: 'teacher_pending_reminder',
      payload: {
        kind: 'pre_class',
        classTitle: 'Salsa',
        date: '2026-11-23',
        items: [
          { studentName: 'Valentina', seats: 1, price: 40, currency: 'PEN', actionToken: 'tok-1' },
          { studentName: 'Mateo', seats: 2, price: 80, currency: 'PEN', actionToken: 'tok-2' },
        ],
      },
    });
    const { admin, updates } = makeAdmin([reminderRow]);
    expect(await dispatchOutbox(admin)).toEqual({ sent: 1, failed: 0, skipped: 0 });

    const scrubbedItems = (updates[0].patch.payload as { items: Record<string, unknown>[] }).items;
    expect(scrubbedItems).toEqual([
      { studentName: 'Valentina', seats: 1, price: 40, currency: 'PEN' },
      { studentName: 'Mateo', seats: 2, price: 80, currency: 'PEN' },
    ]);
  });

  it('conserva actionToken si el envío falla y se reintentará, pero lo limpia en fallo definitivo', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 500, text: async () => 'boom' });
    const retryRow = row({
      id: 'o-retry',
      template: 'booking_received',
      attempts: 1,
      payload: { classTitle: 'Salsa', date: '2026-11-23', status: 'pending_confirmation', studentName: 'Ana', actionToken: 'tok-retry' },
    });
    const terminalRow = row({
      id: 'o-fail',
      template: 'booking_received',
      attempts: 5,
      payload: { classTitle: 'Salsa', date: '2026-11-23', status: 'pending_confirmation', studentName: 'Ana', actionToken: 'tok-fail' },
    });
    const { admin, updates } = makeAdmin([retryRow, terminalRow]);
    await dispatchOutbox(admin);

    const retryPatch = updates.find(u => u.id === 'o-retry')!.patch;
    expect(retryPatch.status).toBe('pending');
    expect(retryPatch.payload).toBeUndefined();

    const failPatch = updates.find(u => u.id === 'o-fail')!.patch;
    expect(failPatch.status).toBe('failed');
    expect('actionToken' in (failPatch.payload as Record<string, unknown>)).toBe(false);
  });
});

describe('scrubActionTokens', () => {
  it('no modifica payloads sin actionToken', () => {
    const input = { classTitle: 'Salsa', seats: 1 };
    const res = scrubActionTokens(input);
    expect(res.scrubbed).toBe(false);
    expect(res.payload).toBe(input);
  });
});
