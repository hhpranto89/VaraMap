import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Bus,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  Clock,
  Footprints,
  Loader2,
  TrainFront,
} from 'lucide-react';
import { formatCurrency, formatNum, UI_COPY } from '../lib/i18n';
import { buildScheduledDepartures, getTrafficLevelForTime } from '../lib/transitSchedule';
import type {
  ConnectedJourney,
  FaresConfig,
  GoogleTransitOption,
  Language,
  LocationPoint,
  MetroTripMatch,
} from '../types/fares';
import { VehicleIcon } from './VehicleIcon';

interface TransitSchedulePanelProps {
  origin: LocationPoint | null;
  destination: LocationPoint | null;
  fares: FaresConfig;
  metroMatch: MetroTripMatch | null;
  connectedJourneys: ConnectedJourney[];
  googleTransitOptions: GoogleTransitOption[];
  isLoadingTransit: boolean;
  selectedGoogleTransitId: string | null;
  onSelectGoogleTransit?: (optionId: string) => void;
  departureTime: Date | null;
  onChangeDepartureTime?: (dt: Date | null) => void;
  lang: Language;
  currencySymbol: string;
  onSelectConnected?: (journeyId: string) => void;
  defaultExpanded?: boolean;
}

function toDateInputValue(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function toTimeInputValue(d: Date): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function nextWeekdayDate(targetDay: number): Date {
  const d = new Date();
  const diff = (targetDay + 7 - d.getDay()) % 7;
  d.setDate(d.getDate() + (diff === 0 ? 0 : diff));
  return d;
}

function formatClockIso(iso: string | undefined, lang: Language): string | null {
  if (!iso) return null;
  try {
    return new Intl.DateTimeFormat(lang === 'bn' ? 'bn-BD' : 'en-US', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
      timeZone: 'Asia/Dhaka',
    }).format(new Date(iso));
  } catch {
    return null;
  }
}

export function TransitSchedulePanel({
  origin,
  destination,
  fares,
  metroMatch,
  connectedJourneys,
  googleTransitOptions,
  isLoadingTransit,
  selectedGoogleTransitId,
  onSelectGoogleTransit,
  departureTime,
  onChangeDepartureTime,
  lang,
  currencySymbol,
  onSelectConnected,
  defaultExpanded = false,
}: TransitSchedulePanelProps) {
  const copy = UI_COPY[lang];
  const [pickerOpen, setPickerOpen] = useState(defaultExpanded);
  const [customDate, setCustomDate] = useState(() => toDateInputValue(departureTime ?? new Date()));
  const [customTime, setCustomTime] = useState(() => toTimeInputValue(departureTime ?? new Date()));
  const [showAllLocal, setShowAllLocal] = useState(defaultExpanded);
  const [expandedGoogleId, setExpandedGoogleId] = useState<string | null>(null);

  const timeMode: 'now' | 'custom' = departureTime ? 'custom' : 'now';

  const effectiveDate = useMemo(() => {
    return departureTime ?? new Date();
  }, [departureTime]);

  const applyCustomDateTime = (nextDateStr: string, nextTimeStr: string) => {
    setCustomDate(nextDateStr);
    setCustomTime(nextTimeStr);
    if (!onChangeDepartureTime) return;
    const [y, m, d] = nextDateStr.split('-').map(Number);
    const [hh, mm] = nextTimeStr.split(':').map(Number);
    const dt = new Date();
    if (y && m && d) dt.setFullYear(y, m - 1, d);
    if (!Number.isNaN(hh) && !Number.isNaN(mm)) dt.setHours(hh, mm, 0, 0);
    onChangeDepartureTime(dt);
  };

  const traffic = useMemo(() => getTrafficLevelForTime(effectiveDate), [effectiveDate]);

  const localDepartures = useMemo(() => {
    if (!origin || !destination) return [];
    return buildScheduledDepartures(
      origin,
      destination,
      fares,
      metroMatch,
      connectedJourneys,
      effectiveDate,
      lang
    );
  }, [origin, destination, fares, metroMatch, connectedJourneys, effectiveDate, lang]);

  if (!origin || !destination) return null;

  const visibleLocalList = showAllLocal ? localDepartures : localDepartures.slice(0, 2);

  const selectedDayLabel = new Intl.DateTimeFormat(lang === 'bn' ? 'bn-BD' : 'en-US', {
    weekday: 'short',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(effectiveDate);

  return (
    <div className="overflow-hidden rounded-xl border border-[#DADCE0] bg-white">
      {/* Compact Google Maps-style Leave Now / Depart At bar */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 bg-[#F8F9FA] px-2.5 py-2">
        <button
          type="button"
          onClick={() => setPickerOpen((o) => !o)}
          className="inline-flex min-h-[28px] items-center gap-1 rounded-full border border-[#DADCE0] bg-white px-2.5 text-[11px] font-semibold text-[#174EA6] hover:bg-[#E8F0FE]"
        >
          <CalendarClock className="h-3.5 w-3.5 shrink-0" />
          <span>{timeMode === 'now' ? copy.leaveNow : selectedDayLabel}</span>
          {pickerOpen ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
        </button>

        <span
          className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
            traffic.isPeak
              ? 'bg-[#FEE2E2] text-[#991B1B]'
              : 'bg-[#E8F5E9] text-[#0D6B53]'
          }`}
        >
          {lang === 'bn' ? traffic.labelBn : traffic.labelEn}
        </span>
      </div>

      {/* Expandable Day & Time Picker */}
      {pickerOpen && (
        <div className="space-y-2 border-t border-[#ECEFF1] bg-[#FCFDFF] px-2.5 py-2">
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => onChangeDepartureTime?.(null)}
              className={`min-h-[26px] rounded-full border px-2.5 text-[10px] font-semibold ${
                timeMode === 'now'
                  ? 'border-[#1A73E8] bg-[#1A73E8] text-white'
                  : 'border-[#DADCE0] bg-white text-[#3C4043]'
              }`}
            >
              {copy.leaveNow}
            </button>
            <button
              type="button"
              onClick={() => applyCustomDateTime(toDateInputValue(new Date()), customTime)}
              className={`min-h-[26px] rounded-full border px-2.5 text-[10px] font-medium ${
                timeMode === 'custom' && customDate === toDateInputValue(new Date())
                  ? 'border-[#0D6B53] bg-[#0D6B53] text-white'
                  : 'border-[#DADCE0] bg-white text-[#3C4043]'
              }`}
            >
              {lang === 'bn' ? 'আজ' : 'Today'}
            </button>
            <button
              type="button"
              onClick={() => applyCustomDateTime(toDateInputValue(nextWeekdayDate(5)), customTime)}
              className="min-h-[26px] rounded-full border border-[#DADCE0] bg-white px-2.5 text-[10px] font-medium text-[#3C4043] hover:bg-[#F1F3F4]"
            >
              {lang === 'bn' ? 'শুক্রবার' : 'Fri'}
            </button>
            <button
              type="button"
              onClick={() => applyCustomDateTime(toDateInputValue(nextWeekdayDate(6)), customTime)}
              className="min-h-[26px] rounded-full border border-[#DADCE0] bg-white px-2.5 text-[10px] font-medium text-[#3C4043] hover:bg-[#F1F3F4]"
            >
              {lang === 'bn' ? 'শনিবার' : 'Sat'}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <input
              type="date"
              value={customDate}
              onChange={(e) => applyCustomDateTime(e.target.value, customTime)}
              aria-label="Departure date"
              className="h-8 rounded-lg border border-[#DADCE0] bg-white px-2 text-[11px] font-medium text-[#111827] focus:border-[#1A73E8] focus:outline-none"
            />
            <input
              type="time"
              value={customTime}
              onChange={(e) => applyCustomDateTime(customDate, e.target.value)}
              aria-label="Departure time"
              className="h-8 rounded-lg border border-[#DADCE0] bg-white px-2 text-[11px] font-medium text-[#111827] focus:border-[#1A73E8] focus:outline-none"
            />
          </div>
        </div>
      )}

      {/* LIVE Google Maps Transit Section */}
      {isLoadingTransit ? (
        <div className="flex items-center gap-2 border-t border-[#ECEFF1] bg-[#F8FAFF] px-3 py-2.5 text-[11px] font-medium text-[#174EA6]">
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
          <span>{copy.googleTransitLoading}</span>
        </div>
      ) : googleTransitOptions.length > 0 ? (
        <div className="divide-y divide-[#ECEFF1] border-t border-[#ECEFF1]">
          <div className="flex items-center justify-between bg-[#EEF4FF] px-3 py-1.5">
            <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-[#174EA6]">
              <Bus className="h-3 w-3" />
              {copy.googleTransitBadge}
            </span>
            <span className="text-[9px] font-medium text-[#3B5998]">
              {copy.googleTransitFareEst}
            </span>
          </div>

          {googleTransitOptions.map((opt) => {
            const isSelected = selectedGoogleTransitId === opt.id;
            const isExpanded = expandedGoogleId === opt.id;
            const depClock = formatClockIso(opt.departureTimeIso, lang);
            const arrClock = formatClockIso(opt.arrivalTimeIso, lang);
            const firstTransit = opt.steps.find((s) => s.travelMode === 'TRANSIT');
            const lastTransit = [...opt.steps].reverse().find((s) => s.travelMode === 'TRANSIT');

            return (
              <div
                key={opt.id}
                className={isSelected ? 'bg-[#EBF3FF]' : 'bg-white'}
              >
                <button
                  type="button"
                  onClick={() => onSelectGoogleTransit?.(opt.id)}
                  className="w-full px-3 py-2.5 text-left transition-colors hover:bg-[#F4F8FF]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      {/* Transit line pills (Google Maps style) */}
                      <div className="flex flex-wrap items-center gap-1">
                        {opt.steps.map((step, sIdx) => (
                          <div key={`${opt.id}-st-${sIdx}`} className="flex items-center gap-0.5">
                            {sIdx > 0 && (
                              <ArrowRight className="h-2.5 w-2.5 text-[#9AA0A6]" aria-hidden="true" />
                            )}
                            {step.travelMode === 'WALKING' ? (
                              <span className="inline-flex items-center gap-0.5 rounded bg-[#F1F3F4] px-1.5 py-0.5 text-[10px] font-medium text-[#3C4043]">
                                <Footprints className="h-2.5 w-2.5" aria-hidden="true" />
                                {formatNum(step.durationMin, lang)}
                              </span>
                            ) : (
                              <span
                                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-bold shadow-xs"
                                style={{
                                  backgroundColor: step.color,
                                  color: step.textColor,
                                }}
                              >
                                {step.isMetro ? (
                                  <TrainFront className="h-2.5 w-2.5 shrink-0" />
                                ) : (
                                  <Bus className="h-2.5 w-2.5 shrink-0" />
                                )}
                                <span className="truncate max-w-[140px]">
                                  {step.lineShortName && step.lineName && step.lineShortName !== step.lineName
                                    ? `${step.lineShortName} · ${step.lineName}`
                                    : step.lineName ?? step.lineShortName ?? (step.isMetro ? 'MRT' : 'Bus')}
                                </span>
                              </span>
                            )}
                          </div>
                        ))}
                      </div>

                      {/* Real Google departure -> arrival stops */}
                      {firstTransit && (firstTransit.departureStop || lastTransit?.arrivalStop) && (
                        <div className="mt-1 truncate text-[11px] font-medium text-[#111827]">
                          {firstTransit.departureStop ?? '—'} → {lastTransit?.arrivalStop ?? '—'}
                        </div>
                      )}

                      {/* Live schedule times + duration + transfer count */}
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10px] text-[#3C4043] tabular-nums">
                        {depClock && arrClock && (
                          <span className="inline-flex items-center gap-1 font-semibold text-[#174EA6]">
                            <Clock className="h-2.5 w-2.5" />
                            {depClock} – {arrClock}
                          </span>
                        )}
                        <span>
                          {formatNum(opt.totalDistanceKm, lang, 1)} {copy.distanceUnit} ·{' '}
                          {formatNum(opt.totalDurationMin, lang)} {copy.minUnit}
                        </span>
                        <span className="text-[#5F6368]">
                          ·{' '}
                          {opt.transfers === 0
                            ? copy.googleTransitDirect
                            : `${formatNum(opt.transfers, lang)} ${
                                opt.transfers === 1
                                  ? copy.googleTransitTransfer
                                  : copy.googleTransitTransfers
                              }`}
                        </span>
                      </div>

                      {firstTransit?.headwayMin && (
                        <div className="mt-0.5 text-[10px] text-[#0D6B53]">
                          {copy.googleTransitEvery} {formatNum(firstTransit.headwayMin, lang)}{' '}
                          {copy.minUnit}
                        </div>
                      )}
                    </div>

                    <div className="shrink-0 text-right">
                      <div className="font-mono text-sm font-bold leading-none text-[#111827] tabular-nums">
                        {formatCurrency(opt.totalFare, currencySymbol, lang)}
                      </div>
                      <div className="mt-0.5 text-[9px] text-[#5F6368]">{copy.perPersonFare}</div>
                    </div>
                  </div>
                </button>

                {/* Expandable step-by-step Google Maps stop list */}
                <div className="border-t border-[#E6ECF5] px-3 py-1">
                  <button
                    type="button"
                    onClick={() => setExpandedGoogleId(isExpanded ? null : opt.id)}
                    className="flex min-h-[26px] w-full items-center justify-between text-[10px] font-semibold text-[#1A73E8]"
                  >
                    <span>
                      {isExpanded ? copy.hideBreakdown : copy.segmentBreakdown} (
                      {formatNum(opt.steps.length, lang)})
                    </span>
                    {isExpanded ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                  </button>

                  {isExpanded && (
                    <ol className="space-y-2 pb-2 pt-0.5 text-[11px]">
                      {opt.steps.map((step, i) => (
                        <li key={i} className="flex items-start justify-between gap-2">
                          <div className="flex min-w-0 items-start gap-2">
                            <span
                              className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full"
                              style={{ backgroundColor: step.color }}
                            />
                            <div className="min-w-0">
                              <div className="font-semibold text-[#111827]">
                                {step.travelMode === 'WALKING'
                                  ? `${copy.googleTransitWalk} · ${formatNum(step.durationMin, lang)} ${copy.minUnit}`
                                  : step.lineName ?? step.lineShortName ?? 'Bus'}
                                {step.agencyName ? (
                                  <span className="ml-1 font-normal text-[#5F6368]">
                                    ({step.agencyName})
                                  </span>
                                ) : null}
                              </div>
                              {step.travelMode === 'TRANSIT' && (
                                <>
                                  <div className="text-[10px] text-[#3C4043]">
                                    {step.departureStop ?? '—'} → {step.arrivalStop ?? '—'}
                                  </div>
                                  <div className="text-[10px] text-[#70757A] tabular-nums">
                                    {step.stopCount > 0 && (
                                      <>
                                        {formatNum(step.stopCount, lang)} {copy.googleTransitStops} ·{' '}
                                      </>
                                    )}
                                    {formatNum(step.distanceKm, lang, 1)} {copy.distanceUnit} ·{' '}
                                    {formatNum(step.durationMin, lang)} {copy.minUnit}
                                    {step.headsign ? ` · ${step.headsign}` : ''}
                                  </div>
                                </>
                              )}
                            </div>
                          </div>
                          <div className="shrink-0 text-right font-mono text-[10px] font-semibold text-[#111827] tabular-nums">
                            {step.fare === 0
                              ? lang === 'bn'
                                ? 'ফ্রি'
                                : 'Free'
                              : formatCurrency(step.fare, currencySymbol, lang)}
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
      ) : (
        <div className="border-t border-[#ECEFF1] bg-[#F8FAFC] px-3 py-2 text-[10px] text-[#5F6368]">
          {copy.googleTransitEmptyNote}
        </div>
      )}

      {/* Local VMdata.json Chart Schedules (Supplement / Fallback) */}
      <div className="divide-y divide-[#ECEFF1] border-t border-[#ECEFF1]">
        {googleTransitOptions.length > 0 && localDepartures.length > 0 && (
          <div className="bg-[#F8F9FA] px-3 py-1 text-[10px] font-semibold uppercase tracking-wide text-[#5F6368]">
            {copy.googleTransitLocalHeading}
          </div>
        )}

        {localDepartures.length === 0 ? (
          googleTransitOptions.length === 0 && (
            <div className="px-3 py-2.5 text-[11px] text-[#5F6368]">{copy.schedNoMatches}</div>
          )
        ) : (
          visibleLocalList.map((item) => {
            const isMetro = item.mode === 'metro';
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.connectedJourneyId && onSelectConnected) {
                    onSelectConnected(item.connectedJourneyId);
                  }
                }}
                className="w-full px-3 py-2 text-left transition-colors hover:bg-[#F8F9FA]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-bold text-white"
                        style={{
                          backgroundColor: isMetro
                            ? '#008060'
                            : item.mode === 'bus_ac'
                              ? '#1D4ED8'
                              : '#0D6B53',
                        }}
                      >
                        {isMetro ? (
                          <TrainFront className="h-2.5 w-2.5" />
                        ) : (
                          <VehicleIcon id={item.mode} className="h-2.5 w-2.5" />
                        )}
                        {item.code}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 text-[10px] font-semibold ${
                          item.status === 'running'
                            ? 'text-[#0D6B53]'
                            : item.status === 'limited'
                              ? 'text-[#B45309]'
                              : 'text-[#6B7280]'
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            item.status === 'running'
                              ? 'bg-[#0D6B53]'
                              : item.status === 'limited'
                                ? 'bg-[#D97706]'
                                : 'bg-[#9CA3AF]'
                          }`}
                        />
                        {lang === 'bn' ? item.statusLabelBn : item.statusLabelEn}
                      </span>
                    </div>

                    <div className="mt-0.5 truncate text-[11px] font-medium text-[#111827]">
                      {lang === 'bn' ? item.fromStopNameBn : item.fromStopName} →{' '}
                      {lang === 'bn' ? item.toStopNameBn : item.toStopName}
                    </div>

                    {item.nextDepartures.length > 0 && (
                      <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[10px] text-[#3C4043] tabular-nums">
                        <Clock className="h-2.5 w-2.5 shrink-0 text-[#5F6368]" />
                        <span className="font-medium">{copy.schedNext}:</span>
                        <span className="font-mono text-[#174EA6]">
                          {item.nextDepartures.join(' · ')}
                        </span>
                      </div>
                    )}

                    <div className="mt-0.5 text-[10px] text-[#70757A]">
                      {lang === 'bn' ? item.operatingWindowBn : item.operatingWindowEn}
                      {item.estimatedArrival !== '—' && (
                        <>
                          {' '}
                          · {copy.schedArrive}: <strong>{item.estimatedArrival}</strong> (
                          {formatNum(item.estimatedDurationMin, lang)} {copy.minUnit})
                        </>
                      )}
                    </div>
                  </div>

                  <div className="shrink-0 text-right">
                    <div className="font-mono text-sm font-bold leading-none text-[#111827] tabular-nums">
                      {formatCurrency(item.fare, currencySymbol, lang)}
                    </div>
                    <div className="mt-0.5 text-[9px] text-[#5F6368]">{copy.perPersonFare}</div>
                  </div>
                </div>
              </button>
            );
          })
        )}
      </div>

      {localDepartures.length > 2 && (
        <button
          type="button"
          onClick={() => setShowAllLocal((s) => !s)}
          className="flex min-h-[30px] w-full items-center justify-center gap-1 border-t border-[#ECEFF1] bg-[#F8F9FA] text-[11px] font-medium text-[#1A73E8]"
        >
          <span>
            {showAllLocal
              ? lang === 'bn'
                ? 'কম দেখুন'
                : 'Show less'
              : lang === 'bn'
                ? `আরও ${formatNum(localDepartures.length - 2, lang)}টি রুট দেখুন`
                : `Show ${localDepartures.length - 2} more`}
          </span>
          {showAllLocal ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
        </button>
      )}
    </div>
  );
}
