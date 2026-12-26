import { useMemo, useState } from 'react';
import {
  Bus,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  TrainFront,
} from 'lucide-react';
import { matchDirectoryBusesForTrip } from '../lib/dhakaBusDirectory';
import { formatCurrency, formatNum, UI_COPY } from '../lib/i18n';
import { buildScheduledDepartures, getTrafficLevelForTime } from '../lib/transitSchedule';
import type {
  ConnectedJourney,
  FaresConfig,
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
  primaryDistanceKm?: number;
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

function buildGoogleMapsTransitUrl(origin: LocationPoint, destination: LocationPoint): string {
  const o = `${origin.lat.toFixed(6)},${origin.lng.toFixed(6)}`;
  const d = `${destination.lat.toFixed(6)},${destination.lng.toFixed(6)}`;
  return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(o)}&destination=${encodeURIComponent(d)}&travelmode=transit`;
}

export function TransitSchedulePanel({
  origin,
  destination,
  fares,
  metroMatch,
  connectedJourneys,
  primaryDistanceKm = 0,
  lang,
  currencySymbol,
  onSelectConnected,
  defaultExpanded = false,
}: TransitSchedulePanelProps) {
  const copy = UI_COPY[lang];
  const [timeMode, setTimeMode] = useState<'now' | 'custom'>('now');
  const [pickerOpen, setPickerOpen] = useState(defaultExpanded);
  const [customDate, setCustomDate] = useState(() => toDateInputValue(new Date()));
  const [customTime, setCustomTime] = useState(() => toTimeInputValue(new Date()));
  const [showAll, setShowAll] = useState(defaultExpanded);
  const [showAllDirBuses, setShowAllDirBuses] = useState(false);
  const [expandedBusName, setExpandedBusName] = useState<string | null>(null);

  const effectiveDate = useMemo(() => {
    if (timeMode === 'now') return new Date();
    const [y, m, d] = customDate.split('-').map(Number);
    const [hh, mm] = customTime.split(':').map(Number);
    const dt = new Date();
    if (y && m && d) dt.setFullYear(y, m - 1, d);
    if (!Number.isNaN(hh) && !Number.isNaN(mm)) dt.setHours(hh, mm, 0, 0);
    return dt;
  }, [timeMode, customDate, customTime]);

  const traffic = useMemo(() => getTrafficLevelForTime(effectiveDate), [effectiveDate]);

  const departures = useMemo(() => {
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

  const directoryMatches = useMemo(() => {
    if (!origin || !destination) return [];
    return matchDirectoryBusesForTrip(origin, destination, fares, primaryDistanceKm);
  }, [origin, destination, fares, primaryDistanceKm]);

  if (!origin || !destination) return null;

  const visibleList = showAll ? departures : departures.slice(0, 2);
  const visibleDirBuses = showAllDirBuses ? directoryMatches : directoryMatches.slice(0, 4);
  const gmapsUrl = buildGoogleMapsTransitUrl(origin, destination);

  const selectedDayLabel = new Intl.DateTimeFormat(lang === 'bn' ? 'bn-BD' : 'en-US', {
    weekday: 'short',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(effectiveDate);

  return (
    <div className="overflow-hidden rounded-xl border border-[#DADCE0] bg-white">
      {/* Compact Leave Now / Depart At bar */}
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

      {pickerOpen && (
        <div className="space-y-2 border-t border-[#ECEFF1] bg-[#FCFDFF] px-2.5 py-2">
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => setTimeMode('now')}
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
              onClick={() => {
                setCustomDate(toDateInputValue(new Date()));
                setTimeMode('custom');
              }}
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
              onClick={() => {
                setCustomDate(toDateInputValue(nextWeekdayDate(5)));
                setTimeMode('custom');
              }}
              className="min-h-[26px] rounded-full border border-[#DADCE0] bg-white px-2.5 text-[10px] font-medium text-[#3C4043] hover:bg-[#F1F3F4]"
            >
              {lang === 'bn' ? 'শুক্রবার' : 'Fri'}
            </button>
            <button
              type="button"
              onClick={() => {
                setCustomDate(toDateInputValue(nextWeekdayDate(6)));
                setTimeMode('custom');
              }}
              className="min-h-[26px] rounded-full border border-[#DADCE0] bg-white px-2.5 text-[10px] font-medium text-[#3C4043] hover:bg-[#F1F3F4]"
            >
              {lang === 'bn' ? 'শনিবার' : 'Sat'}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <input
              type="date"
              value={customDate}
              onChange={(e) => {
                setCustomDate(e.target.value);
                setTimeMode('custom');
              }}
              aria-label="Departure date"
              className="h-8 rounded-lg border border-[#DADCE0] bg-white px-2 text-[11px] font-medium text-[#111827] focus:border-[#1A73E8] focus:outline-none"
            />
            <input
              type="time"
              value={customTime}
              onChange={(e) => {
                setCustomTime(e.target.value);
                setTimeMode('custom');
              }}
              aria-label="Departure time"
              className="h-8 rounded-lg border border-[#DADCE0] bg-white px-2 text-[11px] font-medium text-[#111827] focus:border-[#1A73E8] focus:outline-none"
            />
          </div>
        </div>
      )}

      {/* Matched Dhaka Local Buses from bundled 156-bus open-source directory */}
      {directoryMatches.length > 0 && (
        <div className="divide-y divide-[#ECEFF1] border-t border-[#ECEFF1]">
          <div className="flex items-center justify-between bg-[#F0FDF9] px-3 py-1.5">
            <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-[#0D6B53]">
              <Bus className="h-3 w-3" />
              {lang === 'bn'
                ? `এই রুটের বাস (${formatNum(directoryMatches.length, lang)}টি)`
                : `Matching Dhaka buses (${directoryMatches.length})`}
            </span>
            <span className="text-[9px] font-medium text-[#047857]">
              {lang === 'bn' ? 'সর্বোচ্চ জনপ্রতি ভাড়া' : 'Est. max/person'}
            </span>
          </div>

          {visibleDirBuses.map((item) => {
            const isExpanded = expandedBusName === item.bus.en;
            return (
              <div key={item.bus.en} className="bg-white">
                <button
                  type="button"
                  onClick={() => setExpandedBusName(isExpanded ? null : item.bus.en)}
                  className="w-full px-3 py-2 text-left transition-colors hover:bg-[#F8F9FA]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-bold text-white"
                          style={{ backgroundColor: item.isAc ? '#1D4ED8' : '#0D6B53' }}
                        >
                          <Bus className="h-2.5 w-2.5 shrink-0" />
                          <span>{lang === 'bn' ? item.bus.bn : item.bus.en}</span>
                        </span>
                        {item.bus.svc && (
                          <span className="truncate rounded bg-[#F1F3F4] px-1.5 py-0.5 text-[9px] text-[#3C4043]">
                            {item.bus.svc}
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 truncate text-[11px] font-medium text-[#111827]">
                        {item.fromStop} → {item.toStop}
                      </div>
                      <div className="mt-0.5 text-[10px] text-[#5F6368] tabular-nums">
                        {formatNum(item.stopCount, lang)}{' '}
                        {lang === 'bn' ? 'টি স্টপেজ' : 'stops'} ·{' '}
                        {lang === 'bn' ? 'প্রতি ১০–১৫ মিনিটে' : 'Est. every 10–15 min'}
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="font-mono text-sm font-bold leading-none text-[#111827] tabular-nums">
                        {formatCurrency(item.estimatedFare, currencySymbol, lang)}
                      </div>
                      <div className="mt-0.5 text-[9px] text-[#5F6368]">{copy.perPersonFare}</div>
                    </div>
                  </div>
                </button>

                {isExpanded && (
                  <div className="border-t border-[#F1F3F4] bg-[#F8FAFC] px-3 py-2 text-[10px] text-[#3C4043]">
                    <div className="font-semibold text-[#0D6B53]">
                      {lang === 'bn'
                        ? `${item.bus.en} — স্টপেজ তালিকা:`
                        : `${item.bus.bn} — Stop sequence:`}
                    </div>
                    <p className="mt-0.5 leading-relaxed">
                      {item.stopsBetween.join(' → ')}
                    </p>
                  </div>
                )}
              </div>
            );
          })}

          {directoryMatches.length > 4 && (
            <button
              type="button"
              onClick={() => setShowAllDirBuses((s) => !s)}
              className="flex min-h-[28px] w-full items-center justify-center gap-1 bg-[#F8F9FA] text-[10px] font-semibold text-[#0D6B53]"
            >
              <span>
                {showAllDirBuses
                  ? lang === 'bn'
                    ? 'কম বাস দেখুন'
                    : 'Show fewer buses'
                  : lang === 'bn'
                    ? `আরও ${formatNum(directoryMatches.length - 4, lang)}টি বাস দেখুন`
                    : `Show ${directoryMatches.length - 4} more buses`}
              </span>
              {showAllDirBuses ? (
                <ChevronUp className="h-3 w-3" />
              ) : (
                <ChevronDown className="h-3 w-3" />
              )}
            </button>
          )}
        </div>
      )}

      {/* Scheduled Metro / Chart Corridors */}
      {departures.length > 0 && (
        <div className="divide-y divide-[#ECEFF1] border-t border-[#ECEFF1]">
          {visibleList.map((item) => {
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
          })}
        </div>
      )}

      {departures.length === 0 && directoryMatches.length === 0 && (
        <div className="border-t border-[#ECEFF1] px-3 py-2.5 text-[11px] text-[#5F6368]">
          {copy.schedNoMatches}
        </div>
      )}

      {departures.length > 2 && (
        <button
          type="button"
          onClick={() => setShowAll((s) => !s)}
          className="flex min-h-[30px] w-full items-center justify-center gap-1 border-t border-[#ECEFF1] bg-[#F8F9FA] text-[11px] font-medium text-[#1A73E8]"
        >
          <span>
            {showAll
              ? lang === 'bn'
                ? 'কম দেখুন'
                : 'Show less'
              : lang === 'bn'
                ? `আরও ${formatNum(departures.length - 2, lang)}টি রুট দেখুন`
                : `Show ${departures.length - 2} more`}
          </span>
          {showAll ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
        </button>
      )}

      {/* 100% Free external deep-link to Google Maps Transit (no API key or billing needed!) */}
      <a
        href={gmapsUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="flex min-h-[34px] items-center justify-center gap-1.5 border-t border-[#ECEFF1] bg-[#EFF6FF] px-3 text-[11px] font-semibold text-[#174EA6] transition-colors hover:bg-[#DBEAFE]"
      >
        <ExternalLink className="h-3 w-3 shrink-0" />
        <span>
          {lang === 'bn'
            ? 'Google Maps অ্যাপে লাইভ বাস ও সময় দেখুন'
            : 'Open live transit in Google Maps'}
        </span>
      </a>
    </div>
  );
}
