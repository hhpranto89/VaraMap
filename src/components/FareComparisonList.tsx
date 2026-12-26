import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Clock,
  Footprints,
  Navigation,
  Route,
  Scissors,
  TrainFront,
} from 'lucide-react';
import { formatCurrency, formatDhakaDateTime, formatNum, UI_COPY } from '../lib/i18n';
import type {
  CachedTariffRecord,
  CalculatedVehicleFare,
  ConnectedJourney,
  FeederChoice,
  GoogleTransitOption,
  Language,
  LocationPoint,
  MetroTripMatch,
  VehicleCategory,
} from '../types/fares';
import { SplitTripBuilder } from './SplitTripBuilder';
import { TransitSchedulePanel } from './TransitSchedulePanel';
import { VehicleIcon } from './VehicleIcon';

interface FareComparisonListProps {
  items: CalculatedVehicleFare[];
  connectedJourneys: ConnectedJourney[];
  googleTransitOptions: GoogleTransitOption[];
  isLoadingTransit: boolean;
  selectedGoogleTransitId: string | null;
  onSelectGoogleTransit: (optionId: string) => void;
  transitDepartureTime: Date | null;
  onChangeTransitDepartureTime: (dt: Date | null) => void;
  origin?: LocationPoint | null;
  destination?: LocationPoint | null;
  metroMatch: MetroTripMatch | null;
  feederChoice: FeederChoice;
  onChangeFeederChoice: (choice: FeederChoice) => void;
  primaryDistanceKm: number;
  primaryDurationMin: number;
  selectedVehicleId: string;
  selectedConnectedId: string | null;
  onSelectVehicle: (vehicleId: string) => void;
  onSelectConnected: (journeyId: string) => void;
  onSelectMetroJourney?: () => void;
  onStartTracking: (vehicleId: string) => void;
  tariffRecord: CachedTariffRecord;
  isOfflineFallback: boolean;
  altRoutesCount: number;
  lang: Language;
  currencySymbol: string;
  isLoading: boolean;
}

type FilterTab = 'all' | 'schedule' | 'connected' | 'split' | VehicleCategory;

export function FareComparisonList({
  items,
  connectedJourneys,
  googleTransitOptions,
  isLoadingTransit,
  selectedGoogleTransitId,
  onSelectGoogleTransit,
  transitDepartureTime,
  onChangeTransitDepartureTime,
  origin = null,
  destination = null,
  metroMatch,
  feederChoice,
  onChangeFeederChoice,
  primaryDistanceKm,
  primaryDurationMin,
  selectedVehicleId,
  selectedConnectedId,
  onSelectVehicle,
  onSelectConnected,
  onSelectMetroJourney,
  onStartTracking,
  tariffRecord,
  isOfflineFallback,
  altRoutesCount,
  lang,
  currencySymbol,
  isLoading,
}: FareComparisonListProps) {
  const copy = UI_COPY[lang];
  const [filter, setFilter] = useState<FilterTab>('all');
  const [expandedBusId, setExpandedBusId] = useState<string | null>(null);
  const [expandedConnectedId, setExpandedConnectedId] = useState<string | null>(null);

  const feederOptions: Array<{ id: FeederChoice; label: string }> = [
    { id: 'auto', label: copy.feederAuto },
    { id: 'walk', label: copy.feederWalk },
    { id: 'rickshaw', label: copy.feederRickshaw },
    { id: 'e_rickshaw', label: copy.feederERickshaw },
    { id: 'cng', label: copy.feederCng },
    { id: 'bike', label: copy.feederBike },
  ];

  const tabs: Array<{ id: FilterTab; label: string }> = [
    { id: 'all', label: copy.tabAll },
    { id: 'schedule', label: copy.tabSchedule },
    ...(connectedJourneys.length > 0 || metroMatch
      ? [{ id: 'connected' as FilterTab, label: copy.tabConnected }]
      : []),
    { id: 'split', label: copy.tabSplit },
    { id: 'bus', label: copy.catBus },
    { id: 'local', label: copy.catLocal },
    { id: 'two_wheeler', label: copy.catTwoWheeler },
    { id: 'car', label: copy.catCar },
  ];

  const showMetroCard = Boolean(metroMatch) && (filter === 'all' || filter === 'connected');
  const showConnected =
    (filter === 'all' || filter === 'connected') && connectedJourneys.length > 0;
  const visibleDirect =
    filter === 'connected' || filter === 'split' || filter === 'schedule'
      ? []
      : filter === 'all'
        ? items
        : items.filter((entry) => entry.rule.category === filter);

  const anyFallback = items.some((i) => i.isEstimatedFallback);
  const isMetroSelected = Boolean(selectedConnectedId?.startsWith('metro-'));

  return (
    <section aria-label={copy.resultsHeading} className="space-y-2 px-3 pb-4 pt-2">
      {/* Prominent Actual Distance & Duration Summary Bar */}
      {primaryDistanceKm > 0 && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-[#C6DCD4] bg-[#F2F8F6] px-3 py-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#0D6B53] text-white">
              <Route className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-[#0D6B53]">
                {copy.actualDistanceLabel} · {copy.closestRouteBadge}
              </div>
              <div className="font-mono text-sm font-bold leading-tight text-[#111827] tabular-nums">
                {formatNum(primaryDistanceKm, lang, 1)} {copy.distanceUnit}
                <span className="mx-1.5 font-normal text-[#70757A]">·</span>
                <span className="font-sans text-xs font-semibold text-[#3C4043]">
                  {formatNum(Math.max(1, Math.round(primaryDurationMin)), lang)} {copy.minUnit}
                </span>
              </div>
            </div>
          </div>

          <div className="flex shrink-0 flex-col items-end gap-0.5">
            {altRoutesCount > 0 && (
              <span className="text-[10px] font-medium text-[#5F6368]">
                +{formatNum(altRoutesCount, lang)} {copy.altRouteLabel}
              </span>
            )}
            {isOfflineFallback && (
              <span className="inline-flex items-center gap-1 rounded bg-[#FFFBEB] px-1.5 py-0.5 text-[10px] font-medium text-[#92400E]">
                <AlertTriangle className="h-3 w-3 shrink-0" />
                {copy.cachedBadge}
              </span>
            )}
          </div>
        </div>
      )}

      {/* Compact filter tabs including Schedule & Split Trip */}
      <div
        role="tablist"
        aria-label="Transport modes"
        className="flex items-center gap-1 overflow-x-auto pb-0.5 clean-scroll"
      >
        {tabs.map((tab) => {
          const active = filter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setFilter(tab.id)}
              className={`inline-flex min-h-[30px] items-center gap-1 whitespace-nowrap shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                active
                  ? 'border-[#1A73E8] bg-[#E8F0FE] text-[#174EA6]'
                  : 'border-[#DADCE0] bg-white text-[#3C4043] hover:bg-[#F1F3F4]'
              }`}
            >
              {tab.id === 'schedule' && <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />}
              {tab.id === 'split' && <Scissors className="h-3 w-3 shrink-0" aria-hidden="true" />}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Google Maps-style Departure Time Picker & Scheduled Buses/Metro */}
      {(filter === 'all' || filter === 'schedule') && origin && destination && (
        <TransitSchedulePanel
          key={`sched-${filter}`}
          origin={origin}
          destination={destination}
          fares={tariffRecord.data}
          metroMatch={metroMatch}
          connectedJourneys={connectedJourneys}
          googleTransitOptions={googleTransitOptions}
          isLoadingTransit={isLoadingTransit}
          selectedGoogleTransitId={selectedGoogleTransitId}
          onSelectGoogleTransit={onSelectGoogleTransit}
          departureTime={transitDepartureTime}
          onChangeDepartureTime={onChangeTransitDepartureTime}
          lang={lang}
          currencySymbol={currencySymbol}
          onSelectConnected={onSelectConnected}
          defaultExpanded={filter === 'schedule'}
        />
      )}

      {filter === 'split' && (
        <SplitTripBuilder
          key={`split-${Math.round(primaryDistanceKm * 10)}`}
          totalTripDistanceKm={primaryDistanceKm > 0 ? primaryDistanceKm : 5}
          fares={tariffRecord.data}
          lang={lang}
          currencySymbol={currencySymbol}
        />
      )}

      {anyFallback && !isLoading && filter !== 'split' && (
        <div className="rounded-lg bg-[#F1F3F4] px-2.5 py-1.5 text-[11px] text-[#5F6368]">
          {copy.routeFallbackNotice}
        </div>
      )}

      {/* Highlighted Dhaka Metro Rail (MRT Line-6) Card */}
      {showMetroCard && metroMatch && (
        <button
          type="button"
          onClick={() => onSelectMetroJourney?.()}
          className={`w-full rounded-xl border p-3 text-left transition-colors ${
            isMetroSelected
              ? 'border-[#008060] bg-[#ECFDF5] ring-1 ring-[#008060]/30'
              : 'border-[#A7F3D0] bg-[#F0FDF9] hover:bg-[#ECFDF5]'
          }`}
        >
          <div className="flex items-start justify-between gap-2.5">
            <div className="flex min-w-0 items-start gap-2.5">
              <span
                className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white"
                style={{ backgroundColor: metroMatch.line.color || '#008060' }}
              >
                <TrainFront className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[13px] font-bold text-[#064E3B]">
                    {copy.metroTitle} ({metroMatch.line.code})
                  </span>
                  <span className="rounded bg-[#D1FAE5] px-1.5 py-0.5 text-[9px] font-semibold text-[#065F46]">
                    {copy.metroRapidPass} {formatCurrency(metroMatch.rapidPassFare, currencySymbol, lang)}
                  </span>
                </div>
                <div className="mt-0.5 truncate text-[11px] font-medium text-[#111827]">
                  {lang === 'bn' ? metroMatch.originStation.nameBn : metroMatch.originStation.name} →{' '}
                  {lang === 'bn' ? metroMatch.destStation.nameBn : metroMatch.destStation.name}
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[10px] text-[#047857] tabular-nums">
                  <span>
                    {formatNum(metroMatch.railDistanceKm, lang, 1)} {copy.distanceUnit}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {formatNum(metroMatch.durationMin, lang)} {copy.minUnit}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {formatNum(metroMatch.stopsCount, lang)} {copy.metroStationsLabel}
                  </span>
                </div>
                <div className="mt-0.5 text-[10px] font-medium text-[#065F46]">
                  {copy.maxFareLabel} · {copy.perPersonFare}
                </div>
              </div>
            </div>

            <div className="shrink-0 text-right">
              <div className="font-mono text-lg font-bold leading-none text-[#064E3B] tabular-nums">
                {formatCurrency(metroMatch.fare, currencySymbol, lang)}
              </div>
              <div className="mt-0.5 text-[9px] font-medium text-[#047857]">
                {metroMatch.line.code}
              </div>
            </div>
          </div>
        </button>
      )}

      {/* Multi-modal & Connected transfer journeys with interactive feeder switcher */}
      {showConnected && (
        <div className="overflow-hidden rounded-xl border border-[#DADCE0] bg-white divide-y divide-[#ECEFF1]">
          <div className="space-y-1.5 bg-[#F8F9FA] px-3 py-2">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-[#5F6368]">
              {copy.connectedHeading}
            </div>
            <div className="flex items-center gap-1 overflow-x-auto pb-0.5 clean-scroll">
              <span className="shrink-0 text-[10px] font-medium text-[#5F6368]">
                {copy.feederLabel}
              </span>
              {feederOptions.map((opt) => {
                const active = feederChoice === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChangeFeederChoice(opt.id)}
                    className={`min-h-[24px] shrink-0 whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-medium transition-colors ${
                      active
                        ? 'border-[#0D6B53] bg-[#0D6B53] text-white'
                        : 'border-[#DADCE0] bg-white text-[#3C4043] hover:bg-[#F1F3F4]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
          {connectedJourneys.map((journey) => {
            const isSelected = selectedConnectedId === journey.id;
            const isExpanded = expandedConnectedId === journey.id;

            return (
              <div
                key={journey.id}
                className={isSelected ? 'bg-[#F0F6FF]' : 'bg-white'}
              >
                <button
                  type="button"
                  onClick={() => onSelectConnected(journey.id)}
                  className="w-full px-3 py-2.5 text-left transition-colors hover:bg-[#F8F9FA]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[12px] font-semibold text-[#111827]">
                          {lang === 'bn' ? journey.titleBn : journey.title}
                        </span>
                        <span className="rounded bg-[#E8F0FE] px-1 py-0.5 text-[9px] font-semibold text-[#174EA6]">
                          {lang === 'bn' ? journey.badgeBn : journey.badge}
                        </span>
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        {journey.legs.map((leg, idx) => (
                          <div key={`${journey.id}-leg-${idx}`} className="flex items-center gap-0.5">
                            {idx > 0 && (
                              <ArrowRight className="h-2.5 w-2.5 text-[#9AA0A6]" aria-hidden="true" />
                            )}
                            <span
                              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold text-white"
                              style={{ backgroundColor: leg.color }}
                            >
                              {leg.mode === 'walk' ? (
                                <Footprints className="h-2.5 w-2.5" aria-hidden="true" />
                              ) : (
                                <VehicleIcon id={leg.mode} className="h-2.5 w-2.5" />
                              )}
                              <span>
                                {leg.routeCode ?? (lang === 'bn' ? leg.labelBn : leg.label)}
                              </span>
                            </span>
                          </div>
                        ))}
                      </div>

                      <div className="mt-1 text-[11px] text-[#5F6368] tabular-nums">
                        {formatNum(journey.totalDistanceKm, lang, 1)} {copy.distanceUnit} ·{' '}
                        {formatNum(journey.totalDurationMin, lang)} {copy.minUnit}
                      </div>
                    </div>

                    <div className="shrink-0 text-right">
                      <div className="font-mono text-lg font-bold leading-none text-[#111827] tabular-nums">
                        {formatCurrency(journey.totalFare, currencySymbol, lang)}
                      </div>
                      <div className="mt-0.5 text-[9px] font-medium text-[#5F6368]">
                        {copy.maxTotalFare}
                      </div>
                    </div>
                  </div>
                </button>

                <div className="border-t border-[#F1F3F4] px-3 py-1">
                  <button
                    type="button"
                    onClick={() => setExpandedConnectedId(isExpanded ? null : journey.id)}
                    className="flex min-h-[28px] w-full items-center justify-between text-[11px] font-medium text-[#1A73E8]"
                  >
                    <span>
                      {isExpanded ? copy.hideBreakdown : copy.segmentBreakdown} (
                      {formatNum(journey.legs.length, lang)})
                    </span>
                    {isExpanded ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                  </button>

                  {isExpanded && (
                    <ol className="space-y-1.5 pb-1.5 text-[11px]">
                      {journey.legs.map((leg, i) => (
                        <li key={i} className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-medium text-[#111827]">
                              {leg.routeCode ? `${leg.routeCode} · ` : ''}
                              {lang === 'bn' ? leg.labelBn : leg.label}
                            </div>
                            <div className="truncate text-[10px] text-[#5F6368]">
                              {lang === 'bn' ? leg.fromNameBn : leg.fromName} →{' '}
                              {lang === 'bn' ? leg.toNameBn : leg.toName}
                            </div>
                          </div>
                          <div className="shrink-0 text-right font-mono text-[10px] tabular-nums text-[#3C4043]">
                            <div>
                              {leg.fare === 0
                                ? lang === 'bn'
                                  ? 'ফ্রি'
                                  : 'Free'
                                : formatCurrency(leg.fare, currencySymbol, lang)}
                            </div>
                            <div className="text-[#70757A]">
                              {formatNum(leg.distanceKm, lang, 1)} {copy.distanceUnit}
                            </div>
                          </div>
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Direct vehicles — compact Google Maps list layout with clear Max / Per-Person / Full-Reserve labels */}
      {visibleDirect.length > 0 && (
        <div className="overflow-hidden rounded-xl border border-[#DADCE0] bg-white divide-y divide-[#ECEFF1]">
          {showConnected && (
            <div className="bg-[#F8F9FA] px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-[#5F6368]">
              {copy.directHeading}
            </div>
          )}

          {isLoading ? (
            <div className="space-y-2 p-3">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-14 animate-pulse rounded-lg bg-[#F1F3F4]" />
              ))}
            </div>
          ) : (
            visibleDirect.map((entry) => {
              const { rule } = entry;
              const isSelected = !selectedConnectedId && rule.id === selectedVehicleId;
              const isExpanded = expandedBusId === rule.id;
              const isBus = rule.category === 'bus';
              const fareUnitLabel = isBus ? copy.perPersonFare : copy.fullReserveFare;

              return (
                <div
                  key={rule.id}
                  className={isSelected ? 'bg-[#F2F8F6]' : 'bg-white'}
                >
                  <button
                    type="button"
                    onClick={() => onSelectVehicle(rule.id)}
                    className="w-full px-3 py-2.5 text-left transition-colors hover:bg-[#F8F9FA]"
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex min-w-0 items-start gap-2.5">
                        <span
                          className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white"
                          style={{ backgroundColor: rule.color }}
                        >
                          <VehicleIcon id={rule.id} className="h-4 w-4" />
                        </span>
                        <div className="min-w-0">
                          <div className="truncate text-[13px] font-semibold text-[#111827]">
                            {lang === 'bn' ? rule.nameBn : rule.name}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-1.5 text-[11px] text-[#5F6368] tabular-nums">
                            <span>
                              {formatNum(entry.distanceKm, lang, 1)} {copy.distanceUnit}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>
                              {formatNum(Math.round(entry.durationMin), lang)} {copy.minUnit}
                            </span>
                            {entry.usedChartFare && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-medium text-[#0D6B53]">
                                  {copy.chartMatched}
                                </span>
                              </>
                            )}
                          </div>
                          <div className="mt-0.5 text-[10px] font-medium text-[#3C4043]">
                            {copy.maxFareLabel} ·{' '}
                            <span className={isBus ? 'text-[#0D6B53]' : 'text-[#174EA6]'}>
                              {fareUnitLabel}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="shrink-0 text-right">
                        <div className="font-mono text-lg font-bold leading-none text-[#111827] tabular-nums">
                          {formatCurrency(entry.fare, currencySymbol, lang)}
                        </div>
                        <div className="mt-1 flex flex-col items-end gap-0.5">
                          {rule.verifyGazette && (
                            <span className="inline-flex items-center gap-0.5 rounded bg-[#FFFBEB] px-1 py-0.5 text-[9px] font-medium text-[#92400E]">
                              <AlertTriangle className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                              {copy.verifyGazette}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </button>

                  {isSelected && (
                    <div className="flex items-center gap-2 border-t border-[#D6E6E0] px-3 py-2">
                      <button
                        type="button"
                        onClick={() => onStartTracking(rule.id)}
                        className="inline-flex min-h-[36px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#1A73E8] px-3 text-xs font-semibold text-white hover:bg-[#1557B0]"
                      >
                        <Navigation className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{copy.trackRideBtn}</span>
                      </button>

                      {entry.matchedBus && entry.matchedBus.segments.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setExpandedBusId(isExpanded ? null : rule.id)}
                          className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#C6DCD4] bg-white px-2.5 text-[11px] font-medium text-[#0D6B53]"
                        >
                          <span>{isExpanded ? copy.hideBreakdown : copy.segmentBreakdown}</span>
                          {isExpanded ? (
                            <ChevronUp className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" />
                          )}
                        </button>
                      )}
                    </div>
                  )}

                  {isExpanded && entry.matchedBus && entry.matchedBus.segments.length > 0 && (
                    <ol className="space-y-1 border-t border-[#E6EAF0] bg-white px-3 py-2 text-[11px]">
                      {entry.matchedBus.segments.map((seg, idx) => (
                        <li
                          key={`${seg.fromStop.id}-${seg.toStop.id}-${idx}`}
                          className="flex items-center justify-between gap-2 text-[#3C4043]"
                        >
                          <span className="truncate">
                            {lang === 'bn' ? seg.fromStop.nameBn : seg.fromStop.name} →{' '}
                            {lang === 'bn' ? seg.toStop.nameBn : seg.toStop.name}
                          </span>
                          <span className="shrink-0 font-mono text-[10px] text-[#5F6368] tabular-nums">
                            {formatNum(seg.distanceKm, lang, 1)} {copy.distanceUnit} · +
                            {formatCurrency(seg.segmentFare, currencySymbol, lang)}
                          </span>
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Quiet tariff metadata footer */}
      <div className="flex flex-wrap items-center gap-x-2 pt-1 font-mono text-[10px] text-[#70757A]">
        <span>
          {copy.tariffMetaVersion}: {tariffRecord.data.version}
        </span>
        <span aria-hidden="true">·</span>
        <span>
          {copy.tariffMetaSynced}: {formatDhakaDateTime(tariffRecord.fetchedAt, lang)}
        </span>
      </div>
    </section>
  );
}
