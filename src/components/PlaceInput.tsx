import { useCallback, useEffect, useRef, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import { Loader2, MapPin, Search, X } from 'lucide-react';
import { useAutocompleteSuggestions } from '../hooks/useAutocompleteSuggestions';
import { isInsideDhakaBounds } from '../lib/fareEngine';
import { reportIfGmpQuotaError } from '../lib/gmpQuota';
import { UI_COPY } from '../lib/i18n';
import type { Language, LocationPoint } from '../types/fares';

interface PlaceInputProps {
  id: string;
  label?: string;
  placeholder: string;
  markerBadge?: string;
  markerColor?: string;
  value: LocationPoint | null;
  lang: Language;
  compact?: boolean;
  bare?: boolean;
  autoFocus?: boolean;
  onSelect: (point: LocationPoint | null) => void;
  onOutOfBounds?: () => void;
}

export function PlaceInput({
  id,
  label,
  placeholder,
  markerBadge,
  markerColor,
  value,
  lang,
  compact = false,
  bare = false,
  autoFocus = false,
  onSelect,
  onOutOfBounds,
}: PlaceInputProps) {
  const copy = UI_COPY[lang];
  const placesLib = useMapsLibrary('places');

  const [inputValue, setInputValue] = useState(value?.label ?? '');
  const [isOpen, setIsOpen] = useState(false);
  const [fetchingDetails, setFetchingDetails] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setInputValue(value?.label ?? '');
  }, [value?.label, value?.lat, value?.lng]);

  useEffect(() => {
    const handleOutside = (event: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, []);

  const queryEnabled = isOpen && inputValue.trim() !== (value?.label ?? '').trim();
  const { suggestions, isLoading, error, retry, resetSession } = useAutocompleteSuggestions(
    inputValue,
    lang,
    queryEnabled
  );

  const handleSelectSuggestion = useCallback(
    async (suggestion: google.maps.places.AutocompleteSuggestion) => {
      if (!placesLib || !suggestion.placePrediction) return;
      const prediction = suggestion.placePrediction;
      const place = prediction.toPlace();
      setFetchingDetails(true);

      try {
        await place.fetchFields({
          fields: ['displayName', 'formattedAddress', 'location', 'id'],
        });

        const loc = place.location;
        if (!loc) throw new Error('Selected place has no coordinates.');

        const lat = typeof loc.lat === 'function' ? loc.lat() : (loc as unknown as number);
        const lng = typeof loc.lng === 'function' ? loc.lng() : (loc as unknown as number);

        if (!isInsideDhakaBounds(lat, lng)) {
          onOutOfBounds?.();
          setIsOpen(false);
          resetSession();
          return;
        }

        const displayName =
          place.displayName || prediction.mainText?.text || prediction.text.text || 'Dhaka location';

        const point: LocationPoint = {
          lat,
          lng,
          label: displayName,
          placeId: place.id ?? prediction.placeId,
          address: place.formattedAddress ?? prediction.text.text,
          source: 'place',
        };

        setInputValue(displayName);
        setIsOpen(false);
        onSelect(point);
        resetSession();
      } catch (err) {
        reportIfGmpQuotaError(err);
        console.error('Place detail fetch failed:', err);
      } finally {
        setFetchingDetails(false);
      }
    },
    [placesLib, onSelect, onOutOfBounds, resetSession]
  );

  const handleClear = () => {
    setInputValue('');
    setIsOpen(false);
    resetSession();
    onSelect(null);
  };

  return (
    <div ref={containerRef} className="relative min-w-0 flex-1">
      {!compact && !bare && label && (
        <label
          htmlFor={id}
          className="mb-1 flex items-center gap-2 text-xs font-medium text-[#4B5563]"
        >
          {markerBadge && markerColor && (
            <span
              className="inline-flex h-4 w-4 items-center justify-center rounded-sm text-[10px] font-bold text-white"
              style={{ backgroundColor: markerColor }}
            >
              {markerBadge}
            </span>
          )}
          <span>{label}</span>
        </label>
      )}

      <div className="relative flex items-center">
        {markerBadge && markerColor && compact && !bare ? (
          <span
            className="pointer-events-none absolute left-2.5 h-2.5 w-2.5 rounded-full ring-2 ring-white"
            style={{ backgroundColor: markerColor }}
            aria-hidden="true"
          />
        ) : !bare ? (
          <Search
            className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[#6B7280]"
            aria-hidden="true"
          />
        ) : null}

        <input
          id={id}
          type="text"
          value={inputValue}
          autoFocus={autoFocus}
          onChange={(e) => {
            setInputValue(e.target.value);
            setIsOpen(true);
          }}
          onFocus={() => setIsOpen(true)}
          placeholder={placeholder}
          autoComplete="off"
          aria-label={label ?? placeholder}
          className={
            bare
              ? 'h-10 w-full bg-transparent pl-1 pr-7 text-[14px] text-[#111827] placeholder:text-[#5F6368] focus:outline-none'
              : compact
                ? 'h-9 w-full rounded-lg border border-[#DADCE0] bg-[#F8F9FA] pl-7 pr-8 text-[13px] text-[#111827] placeholder:text-[#5F6368] focus:border-[#1A73E8] focus:bg-white focus:outline-none'
                : 'min-h-[42px] w-full rounded-xl border border-[#D7DCE3] bg-white pl-8 pr-9 text-sm text-[#111827] placeholder:text-[#8A94A6] focus:border-[#0D6B53] focus:outline-none focus:ring-2 focus:ring-[#0D6B53]/15'
          }
        />

        {(isLoading || fetchingDetails) && (
          <Loader2
            className="absolute right-2 h-3.5 w-3.5 animate-spin text-[#1A73E8]"
            aria-label="Loading"
          />
        )}
        {!isLoading && !fetchingDetails && inputValue && (
          <button
            type="button"
            onClick={handleClear}
            aria-label={copy.clearTrip}
            className="absolute right-0.5 flex h-8 w-8 items-center justify-center rounded-full text-[#5F6368] hover:bg-[#F1F3F4] hover:text-[#111827]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {isOpen && (error || suggestions.length > 0) && (
        <div
          className={`absolute z-50 mt-2 max-h-[52vh] overflow-y-auto rounded-xl border border-[#DADCE0] bg-white shadow-xl clean-scroll ${
            bare ? '-left-10 -right-12' : 'left-0 right-0'
          }`}
        >
          {error && (
            <div
              className="flex items-center justify-between gap-2 px-3 py-2 text-xs text-[#92400E]"
              role="alert"
            >
              <span className="truncate">{copy.routeErrorHelp}</span>
              <button
                type="button"
                onClick={retry}
                className="shrink-0 whitespace-nowrap rounded-md bg-[#FEF3C7] px-2 py-1 text-[11px] font-medium text-[#92400E]"
              >
                {copy.retryBtn}
              </button>
            </div>
          )}

          {suggestions.length > 0 && (
            <ul role="listbox" className="divide-y divide-[#F1F3F4]">
              {suggestions.map((suggestion) => {
                const pred = suggestion.placePrediction;
                if (!pred) return null;
                const main = pred.mainText?.text || pred.text.text;
                const secondary = pred.secondaryText?.text;
                return (
                  <li key={pred.placeId || pred.text.text} role="option">
                    <button
                      type="button"
                      onClick={() => {
                        void handleSelectSuggestion(suggestion);
                      }}
                      className="flex min-h-[42px] w-full items-center gap-2.5 px-3 py-2 text-left transition-colors hover:bg-[#F1F3F4]"
                    >
                      <MapPin className="h-4 w-4 shrink-0 text-[#5F6368]" aria-hidden="true" />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[13px] font-medium text-[#111827]">{main}</div>
                        {secondary && (
                          <div className="truncate text-[11px] text-[#5F6368]">{secondary}</div>
                        )}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
