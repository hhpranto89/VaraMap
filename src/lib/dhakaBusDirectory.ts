import rawBuses from '../data/dhakaLocalBuses.json';
import { calculateSimpleFareForRule } from './fareEngine';
import type { FaresConfig, LocationPoint } from '../types/fares';

export interface DhakaDirectoryBus {
  en: string;
  bn: string;
  stops: string[];
  svc?: string;
  time?: string;
}

export interface MatchedDirectoryBus {
  bus: DhakaDirectoryBus;
  fromStop: string;
  toStop: string;
  stopsBetween: string[];
  stopCount: number;
  estimatedFare: number;
  isAc: boolean;
}

export const DHAKA_LOCAL_BUSES = rawBuses as DhakaDirectoryBus[];

// Bilingual Dhaka neighborhood synonyms so Bangla/English Photon/OSRM labels match bus stop lists
const AREA_SYNONYMS: Array<[string, string[]]> = [
  ['mirpur 10', ['মিরপুর ১০', 'মিরপুর-১০', 'mirpur-10', 'mirpur 10']],
  ['mirpur 11', ['মিরপুর ১১', 'মিরপুর-১১', 'mirpur-11', 'mirpur 11']],
  ['mirpur 12', ['মিরপুর ১২', 'মিরপুর-১২', 'mirpur-12', 'mirpur 12']],
  ['mirpur 14', ['মিরপুর ১৪', 'মিরপুর-১৪', 'mirpur-14', 'mirpur 14']],
  ['mirpur 1', ['মিরপুর ১', 'মিরপুর-১', 'mirpur-1', 'mirpur 1']],
  ['mirpur 2', ['মিরপুর ২', 'মিরপুর-২', 'mirpur-2', 'mirpur 2']],
  ['uttara', ['উত্তরা', 'uttara', 'house building', 'azampur', 'জসিমউদ্দিন', 'আজমপুর', 'হাউজ বিল্ডিং']],
  ['abdullahpur', ['আব্দুল্লাহপুর', 'আবদুল্লাহপুর', 'abdullahpur']],
  ['airport', ['বিমানবন্দর', 'এয়ারপোর্ট', 'এয়ারপোর্ট', 'airport', 'hazrat shahjalal']],
  ['khilkhet', ['খিলক্ষেত', 'khilkhet']],
  ['kuril', ['কুড়িল', 'কুড়িল', 'kuril', 'bishwa road']],
  ['bashundhara', ['বসুন্ধরা', 'bashundhara', 'jamuna future park']],
  ['notun bazar', ['নতুন বাজার', 'notun bazar', 'natun bazar']],
  ['badda', ['বাড্ডা', 'badda', 'shahjadpur', 'madhya badda', 'uttar badda']],
  ['rampura', ['রামপুরা', 'rampura', 'banasree', 'বনশ্রী']],
  ['malibagh', ['মালিবাগ', 'malibagh', 'mouchak', 'মৌচাক']],
  ['moghbazar', ['মগবাজার', 'moghbazar', 'mogbazar']],
  ['motijheel', ['মতিঝিল', 'motijheel', 'shapla chattar']],
  ['gulistan', ['গুলিস্তান', 'gulistan', 'zero point', 'জিরো পয়েন্ট']],
  ['paltan', ['পল্টন', 'paltan', 'kakrail', 'কাকরাইল']],
  ['shahbag', ['শাহবাগ', 'shahbag', 'shahbagh']],
  ['farmgate', ['ফার্মগেট', 'farmgate']],
  ['karwan bazar', ['কারওয়ান বাজার', 'কাওরান বাজার', 'kawran bazar', 'karwan bazar']],
  ['banglamotor', ['বাংলা মোটর', 'বাংলামোটর', 'banglamotor', 'bangla motor']],
  ['mohakhali', ['মহাখালী', 'mohakhali']],
  ['banani', ['বনানী', 'banani']],
  ['gulshan', ['গুলশান', 'gulshan']],
  ['agargaon', ['আগারগাঁও', 'agargaon']],
  ['bijoy sarani', ['বিজয় সরণি', 'বিজয় সরণি', 'bijoy sarani']],
  ['kazipara', ['কাজীপাড়া', 'কাজীপাড়া', 'kazipara']],
  ['shewrapara', ['শেওড়াপাড়া', 'শেওড়াপাড়া', 'shewrapara']],
  ['gabtoli', ['গাবতলী', 'gabtoli']],
  ['technical', ['টেকনিক্যাল', 'technical']],
  ['kallyanpur', ['কল্যাণপুর', 'kallyanpur', 'kalyanpur']],
  ['shyamoli', ['শ্যামলী', 'shyamoli']],
  ['college gate', ['কলেজ গেট', 'college gate']],
  ['asad gate', ['আসাদ গেট', 'asad gate']],
  ['dhanmondi', ['ধানমন্ডি', 'dhanmondi', 'jigatola', 'জিগাতলা', 'shankar', 'শংকর']],
  ['science lab', ['সায়েন্স ল্যাব', 'সাইন্স ল্যাব', 'science lab']],
  ['new market', ['নিউ মার্কেট', 'new market', 'nilkhet', 'নীলক্ষেত']],
  ['azimpur', ['আজিমপুর', 'azimpur']],
  ['mohammadpur', ['মোহাম্মদপুর', 'mohammadpur', 'bosila', 'বসিলা']],
  ['jatrabari', ['যাত্রাবাড়ী', 'যাত্রাবাড়ী', 'jatrabari']],
  ['sayedabad', ['সায়েদাবাদ', 'সায়েদাবাদ', 'sayedabad']],
  ['sadarghat', ['সদরঘাট', 'sadarghat']],
  ['kamalapur', ['কমলাপুর', 'kamalapur']],
  ['khilgaon', ['খিলগাঁও', 'khilgaon']],
  ['demra', ['ডেমরা', 'demra', 'staff quarter']],
  ['savar', ['সাভার', 'savar', 'hemayetpur', 'হেমায়েতপুর']],
  ['tongi', ['টঙ্গী', 'tongi']],
  ['gazipur', ['গাজীপুর', 'gazipur', 'chourasta', 'জয়দেবপুর']],
  ['kalshi', ['কালশী', 'kalshi']],
  ['purobi', ['পূরবী', 'purobi']],
  ['ecb', ['ইসিবি', 'ecb']],
  ['kakoli', ['কাকলী', 'kakoli']],
  ['chankharpul', ['চাঁনখারপুল', 'chankharpul']],
  ['press club', ['প্রেস ক্লাব', 'press club']],
  ['tsc', ['টিএসসি', 'tsc', 'dhaka university', 'ঢাকা বিশ্ববিদ্যালয়']],
  ['bata signal', ['বাটা সিগন্যাল', 'bata signal']],
  ['katabon', ['কাঁটাবন', 'katabon']],
];

function extractTokens(point: LocationPoint): string[] {
  const combined = `${point.label} ${point.address ?? ''}`.toLowerCase();
  const tokens = new Set<string>();

  for (const [canonical, synonyms] of AREA_SYNONYMS) {
    if (synonyms.some((syn) => combined.includes(syn.toLowerCase()))) {
      tokens.add(canonical);
    }
  }

  // Also add clean label words (length >= 4) for direct English stop hits
  const rawLabel = point.label
    .toLowerCase()
    .replace(/[,./()-]+/g, ' ')
    .trim();
  if (rawLabel.length >= 4 && !/^\d/.test(rawLabel)) {
    tokens.add(rawLabel);
  }
  for (const word of rawLabel.split(/\s+/)) {
    if (word.length >= 5 && !['dhaka', 'bangladesh', 'road', 'street', 'circle', 'mor', 'station'].includes(word)) {
      tokens.add(word);
    }
  }

  return Array.from(tokens);
}

function findStopIndex(stops: string[], tokens: string[]): number {
  if (tokens.length === 0) return -1;
  // Pass 1: exact / strong canonical match
  for (let i = 0; i < stops.length; i++) {
    const s = stops[i].toLowerCase().replace(/-/g, ' ');
    for (const tok of tokens) {
      if (s === tok || s.includes(tok) || tok.includes(s)) {
        if (s.length >= 3) return i;
      }
    }
  }
  return -1;
}

export function matchDirectoryBusesForTrip(
  origin: LocationPoint | null,
  destination: LocationPoint | null,
  fares: FaresConfig,
  roadDistanceKm: number
): MatchedDirectoryBus[] {
  if (!origin || !destination) return [];

  const oTokens = extractTokens(origin);
  const dTokens = extractTokens(destination);
  if (oTokens.length === 0 || dTokens.length === 0) return [];

  const nonAcRule =
    fares.vehicles.find((v) => v.id === 'bus_non_ac') ??
    fares.vehicles.find((v) => v.category === 'bus') ??
    fares.vehicles[0];
  const acRule = fares.vehicles.find((v) => v.id === 'bus_ac') ?? nonAcRule;

  const estKm = roadDistanceKm > 0.4 ? roadDistanceKm : 5;
  const estMin = Math.max(8, Math.round(estKm * 4));

  const matches: MatchedDirectoryBus[] = [];
  const seenBus = new Set<string>();

  for (const bus of DHAKA_LOCAL_BUSES) {
    const oIdx = findStopIndex(bus.stops, oTokens);
    const dIdx = findStopIndex(bus.stops, dTokens);
    if (oIdx === -1 || dIdx === -1 || oIdx === dIdx) continue;

    const dedupeKey = bus.en.toLowerCase();
    if (seenBus.has(dedupeKey)) continue;
    seenBus.add(dedupeKey);

    const start = Math.min(oIdx, dIdx);
    const end = Math.max(oIdx, dIdx);
    const slice = bus.stops.slice(start, end + 1);
    if (oIdx > dIdx) slice.reverse();

    const isAc = /\bac\b|air[- ]?con/i.test(`${bus.en} ${bus.svc ?? ''}`);
    const rule = isAc ? acRule : nonAcRule;
    const fare = rule ? calculateSimpleFareForRule(rule, estKm, estMin).fare : Math.max(10, Math.round(estKm * 2.7));

    matches.push({
      bus,
      fromStop: slice[0],
      toStop: slice[slice.length - 1],
      stopsBetween: slice,
      stopCount: Math.max(1, slice.length - 1),
      estimatedFare: fare,
      isAc,
    });
  }

  // Sort by fewest intermediate stops (most direct bus first)
  return matches.sort((a, b) => a.stopCount - b.stopCount);
}

export function searchDirectoryBuses(query: string): DhakaDirectoryBus[] {
  const q = query.trim().toLowerCase();
  if (!q) return DHAKA_LOCAL_BUSES;
  return DHAKA_LOCAL_BUSES.filter((b) => {
    if (b.en.toLowerCase().includes(q) || b.bn.toLowerCase().includes(q)) return true;
    if (b.svc && b.svc.toLowerCase().includes(q)) return true;
    return b.stops.some((s) => s.toLowerCase().includes(q));
  });
}
