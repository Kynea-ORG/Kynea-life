// @vitest-environment jsdom
import { describe, expect, it, afterEach } from 'vitest';
import { cleanup, render as rtlRender, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import commonMessages from '@/messages/es/common.json';
import catalogMessages from '@/messages/es/catalog.json';
import classDetailMessages from '@/messages/es/classDetail.json';
import ClassSchedule from './ClassSchedule';
import { formatFriendlyDate } from '@/lib/utils';
import type { DanceClass } from '@/lib/types';

const messages = { common: commonMessages, catalog: catalogMessages, classDetail: classDetailMessages };
function render(ui: React.ReactElement) {
  return rtlRender(
    <NextIntlClientProvider locale="es" messages={messages}>
      {ui}
    </NextIntlClientProvider>,
  );
}

afterEach(cleanup);

const makeClass = (over: Partial<DanceClass> = {}) => ({
  startDate: '2099-09-06', endDate: '2099-11-29',
  timeSlots: [{ days: ['Domingo'], startTime: '11:00:00', endTime: '12:00:00' }],
  ...over,
}) as unknown as DanceClass;

describe('ClassSchedule ("Horario", solo desktop)', () => {
  it('muestra cada turno y el rango de fechas', () => {
    render(<ClassSchedule cls={makeClass()} />);
    expect(screen.getByRole('heading', { name: 'Horario' })).toBeInTheDocument();
    expect(screen.getByText('Domingo · 11:00 – 12:00')).toBeInTheDocument();
    expect(screen.getByText(`Del ${formatFriendlyDate('2099-09-06')} al ${formatFriendlyDate('2099-11-29')}`)).toBeInTheDocument();
  });

  it('marca los días de la semana en que hay clase', () => {
    render(<ClassSchedule cls={makeClass({ timeSlots: [
      { days: ['Lunes', 'Miércoles'], startTime: '19:00:00', endTime: '20:00:00' },
      { days: ['Domingo'], startTime: '11:00:00', endTime: '12:00:00' },
    ] })} />);
    const chips = screen.getAllByTestId('weekday');
    expect(chips).toHaveLength(7);
    expect(chips.filter(c => c.getAttribute('aria-pressed') === 'true' || c.dataset.active === 'true').map(c => c.getAttribute('aria-label'))).toEqual(['Lunes', 'Miércoles', 'Domingo']);
  });

  it('sin horarios no se muestra', () => {
    const { container } = render(<ClassSchedule cls={makeClass({ timeSlots: [] })} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('sin fecha de fin dice cuándo inicia', () => {
    render(<ClassSchedule cls={makeClass({ endDate: undefined })} />);
    expect(screen.getByText(`Inicia el ${formatFriendlyDate('2099-09-06')}`)).toBeInTheDocument();
  });

  it('muestra la duración por horario incluyendo cruce de medianoche', () => {
    render(
      <ClassSchedule
        cls={makeClass({
          timeSlots: [
            { days: ['Martes'], startTime: '22:00:00', endTime: '03:00:00' },
            { days: ['Jueves'], startTime: '19:00:00', endTime: '19:45:00' },
          ],
        })}
      />,
    );
    expect(screen.getByText('Martes · 22:00 – 03:00')).toBeInTheDocument();
    expect(screen.getByText('5 h')).toBeInTheDocument();
    expect(screen.getByText('Jueves · 19:00 – 19:45')).toBeInTheDocument();
    expect(screen.getByText('45 min')).toBeInTheDocument();
  });
});
