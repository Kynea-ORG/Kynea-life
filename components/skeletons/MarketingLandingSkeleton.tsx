import Header from '@/components/Header';
import Footer from '@/components/Footer';

interface MarketingLandingSkeletonProps {
  variant?: 'signup' | 'marketing';
}

// Esqueleto sobrio para las landings de captación (registro de profesores y
// academias) y para /unete/beneficios. No replica cada sección de marketing:
// reserva el espacio del hero y del formulario para que el contenido real no
// empuje el layout al aparecer.
export default function MarketingLandingSkeleton({
  variant = 'signup',
}: MarketingLandingSkeletonProps) {
  if (variant === 'marketing') {
    return (
      <div
        className="min-h-screen bg-white flex flex-col animate-pulse"
        aria-busy="true"
        aria-label="Cargando página…"
      >
        <div className="bg-pink-800">
          <Header transparent={true} />
          <div className="max-w-[1200px] mx-auto px-6 pt-14 pb-16 lg:pt-16 lg:pb-24">
            <div className="grid lg:grid-cols-2 gap-10 items-center">
              <div className="space-y-5">
                <div className="h-4 w-28 rounded-full bg-white/25" />
                <div className="space-y-3">
                  <div className="h-10 lg:h-14 w-full max-w-md rounded-lg bg-white/25" />
                  <div className="h-10 lg:h-14 w-4/5 max-w-md rounded-lg bg-white/25" />
                  <div className="h-10 lg:h-14 w-3/5 max-w-md rounded-lg bg-white/20" />
                </div>
                <div className="space-y-2">
                  <div className="h-4 w-full max-w-sm rounded bg-white/20" />
                  <div className="h-4 w-4/5 max-w-xs rounded bg-white/20" />
                </div>
                <div className="h-11 w-40 rounded-btn bg-white/30" />
              </div>
              <div className="hidden lg:block h-[520px] rounded-3xl bg-white/10" />
            </div>
          </div>
        </div>

        <section className="max-w-[1100px] w-full mx-auto px-6 py-16 lg:py-24">
          <div className="h-4 w-24 rounded-full bg-neutral-100 mb-5" />
          <div className="h-9 w-72 max-w-full rounded-lg bg-neutral-200/80 mb-12" />
          <div className="grid md:grid-cols-3 gap-x-10 gap-y-12">
            {[0, 1, 2].map((i) => (
              <div key={i} className="space-y-3">
                <div className="h-5 w-20 rounded bg-neutral-200/80" />
                <div className="h-5 w-40 max-w-full rounded bg-neutral-200/80" />
                <div className="space-y-2">
                  <div className="h-4 w-full rounded bg-neutral-100" />
                  <div className="h-4 w-5/6 rounded bg-neutral-100" />
                </div>
              </div>
            ))}
          </div>
        </section>

        <Footer />
      </div>
    );
  }

  return (
    <div
      className="min-h-screen flex flex-col bg-white animate-pulse"
      aria-busy="true"
      aria-label="Cargando formulario…"
    >
      {/* Logo header */}
      <header className="border-b border-neutral-200 px-6 py-4">
        <div className="h-8 w-24 rounded bg-neutral-200" />
      </header>

      <div className="flex-1 flex flex-col-reverse lg:flex-row">
        {/* Form column */}
        <div className="relative z-10 -mt-7 lg:mt-0 flex-1 flex items-start lg:items-center justify-center px-5 pt-8 pb-12 lg:py-16 bg-white rounded-t-[28px] lg:rounded-none">
          <div className="w-full max-w-md space-y-5">
            <div className="space-y-2">
              <div className="h-8 w-56 max-w-full rounded bg-neutral-200" />
              <div className="h-4 w-72 max-w-full rounded bg-neutral-100" />
            </div>

            <div className="space-y-4">
              {[0, 1, 2].map((i) => (
                <div key={i} className="space-y-1.5">
                  <div className="h-3.5 w-28 rounded bg-neutral-200" />
                  <div className="h-11 w-full rounded-btn bg-neutral-100 border border-neutral-200" />
                </div>
              ))}
            </div>

            <div className="flex items-center justify-center gap-2 py-1">
              <div className="h-px flex-1 bg-neutral-100" />
              <div className="h-3 w-16 rounded bg-neutral-100" />
              <div className="h-px flex-1 bg-neutral-100" />
            </div>

            <div className="h-11 w-full rounded-btn bg-neutral-200" />

            <div className="space-y-2 pt-1">
              <div className="h-3.5 w-full rounded bg-neutral-100" />
              <div className="h-3.5 w-2/3 rounded bg-neutral-100" />
            </div>
          </div>
        </div>

        {/* Brand / illustration column */}
        <div className="hidden lg:flex flex-1 items-center justify-center bg-neutral-900 px-12 py-16">
          <div className="w-full max-w-md space-y-6">
            <div className="h-5 w-32 rounded-full bg-white/20" />
            <div className="space-y-3">
              <div className="h-10 w-4/5 rounded-lg bg-white/20" />
              <div className="h-10 w-3/5 rounded-lg bg-white/15" />
            </div>
            <div className="space-y-2">
              <div className="h-4 w-full rounded bg-white/10" />
              <div className="h-4 w-5/6 rounded bg-white/10" />
            </div>
            <div className="h-64 w-full rounded-2xl bg-white/10" />
          </div>
        </div>
      </div>
    </div>
  );
}
