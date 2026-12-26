import { ArrowRight, Bus } from 'lucide-react';
import { formatCurrency, formatNum, UI_COPY } from '../lib/i18n';
import type { BusRoute, FaresConfig, Language, LocationPoint } from '../types/fares';

interface BusRoutesViewProps {
  fares: FaresConfig;
  lang: Language;
  onLoadRouteOnMap: (origin: LocationPoint, destination: LocationPoint) => void;
}

export function BusRoutesView({ fares, lang, onLoadRouteOnMap }: BusRoutesViewProps) {
  const copy = UI_COPY[lang];
  const sym = fares.currencySymbol || '৳';

  const handleLoad = (route: BusRoute) => {
    if (route.stops.length < 2) return;
    const first = route.stops[0];
    const last = route.stops[route.stops.length - 1];
    onLoadRouteOnMap(
      {
        lat: first.lat,
        lng: first.lng,
        label: lang === 'bn' ? first.nameBn : first.name,
        source: 'chart',
      },
      {
        lat: last.lat,
        lng: last.lng,
        label: lang === 'bn' ? last.nameBn : last.name,
        source: 'chart',
      }
    );
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
      <div className="mb-6">
        <h1 className="text-2xl font-bold tracking-tight text-[#111827]">
          {copy.busRoutesHeading}
        </h1>
        <p className="mt-1.5 max-w-2xl text-sm text-[#525B6B]">{copy.busRoutesSub}</p>
        <div className="mt-2 flex flex-wrap items-center gap-x-2 text-xs text-[#6B7280] font-mono">
          <span>{fares.version}</span>
          <span aria-hidden="true">·</span>
          <span>
            {copy.tariffMetaEffective}: {fares.effectiveDate}
          </span>
          <span aria-hidden="true">·</span>
          <span>{lang === 'bn' ? fares.sourceLabelBn : fares.sourceLabel}</span>
        </div>
      </div>

      <div className="space-y-4">
        {fares.busRoutes.map((route) => {
          const totalKm = route.stops[route.stops.length - 1]?.kmFromStart ?? 0;
          const totalFare = route.stops[route.stops.length - 1]?.fareFromStart ?? 0;
          return (
            <article
              key={route.id}
              className="rounded-2xl border border-[#E2E6EC] bg-white p-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EDF5F2] text-[#0D6B53]">
                    <Bus className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-x-2">
                      <span className="font-mono text-xs font-semibold text-[#0D6B53]">
                        {route.code}
                      </span>
                      <span className="text-[#9CA3AF]" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-xs text-[#6B7280]">
                        {formatNum(route.stops.length, lang)} {copy.stopsCount} ·{' '}
                        {formatNum(totalKm, lang, 1)} {copy.distanceUnit} ·{' '}
                        {formatCurrency(totalFare, sym, lang)} max
                      </span>
                    </div>
                    <h2 className="mt-0.5 text-base font-semibold text-[#111827]">
                      {lang === 'bn' ? route.nameBn : route.name}
                    </h2>
                    <p className="mt-0.5 text-xs text-[#6B7280]">{route.operators}</p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => handleLoad(route)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl bg-[#0D6B53] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-[#095340]"
                >
                  <span>{copy.useRouteEndpoints}</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>

              <div className="mt-4 overflow-x-auto clean-scroll">
                <table className="w-full min-w-[440px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#E5E7EB] text-[#6B7280]">
                      <th className="py-2 pr-3 font-medium">#</th>
                      <th className="py-2 pr-3 font-medium">Stop</th>
                      <th className="py-2 pr-3 font-medium text-right">Distance</th>
                      <th className="py-2 font-medium text-right">Fare from start</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F3F5]">
                    {route.stops.map((stop, idx) => (
                      <tr key={stop.id} className="text-[#1F2937]">
                        <td className="py-2 pr-3 font-mono text-[#6B7280] tabular-nums">
                          {formatNum(idx + 1, lang)}
                        </td>
                        <td className="py-2 pr-3 font-medium">
                          {lang === 'bn' ? stop.nameBn : stop.name}
                          <span className="ml-2 font-normal text-[#6B7280]">
                            {lang === 'bn' ? stop.name : stop.nameBn}
                          </span>
                        </td>
                        <td className="py-2 pr-3 text-right font-mono tabular-nums text-[#4B5563]">
                          {formatNum(stop.kmFromStart, lang, 1)} {copy.distanceUnit}
                        </td>
                        <td className="py-2 text-right font-mono font-medium tabular-nums text-[#111827]">
                          {formatCurrency(stop.fareFromStart, sym, lang)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
