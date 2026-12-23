import { useSyncExternalStore } from "react";
import type { LngLat } from "@/types/citylyst";

/**
 * The city the app is looking at.
 *
 * Read once per page load from `?city=` (shareable links), then from localStorage (survives
 * navigation between pages), then the default. Switching city reloads the page, so the map,
 * the API caches and the workspace store all start clean for the new city.
 *
 * Fixture mode only has Surabaya data, so it always stays on the default.
 */
export interface CityMeta {
  id: string;
  label: string;
  center: LngLat;
  zoom: number;
  /** Pan limit for the map: [west, south, east, north]. Covers the core plus its buffer. */
  bounds: [number, number, number, number];
  /**
   * Districts (kecamatan) with the most open business room, busiest first, each with its busiest
   * kelurahan. A snapshot of the backend's `featured_areas` (GET /cities/{id}) so example prompts
   * show at once on the landing page; the workspace prefers the live list when it has loaded.
   */
  featuredAreas: FeaturedAreaName[];
}

export interface FeaturedAreaName {
  kecamatan: string;
  kelurahan: string;
}

export const DEFAULT_CITY = "surabaya";

/** Opening camera per city (matches the backend city profile; Surabaya keeps its tuned framing). */
export const CITIES: Record<string, CityMeta> = {
  surabaya: {
    id: "surabaya",
    label: "Surabaya",
    center: [112.722, -7.274],
    zoom: 11.15,
    bounds: [112.3, -7.55, 113.1, -6.98],
    featuredAreas: [
      { kecamatan: "Wonocolo", kelurahan: "Jemur Wonosari" },
      { kecamatan: "Wonokromo", kelurahan: "Sawunggaling" },
      { kecamatan: "Gubeng", kelurahan: "Mojo" },
      { kecamatan: "Gayungan", kelurahan: "Ketintang" },
      { kecamatan: "Genteng", kelurahan: "Ketabang" },
    ],
  },
  malang: {
    id: "malang",
    label: "Malang",
    center: [112.6304, -7.9666],
    zoom: 12,
    bounds: [112.38, -8.2, 112.88, -7.73],
    featuredAreas: [
      { kecamatan: "Lowokwaru", kelurahan: "Jatimulyo" },
      { kecamatan: "Klojen", kelurahan: "Oro Oro Dowo" },
      { kecamatan: "Blimbing", kelurahan: "Purwantoro" },
      { kecamatan: "Sukun", kelurahan: "Pisang Candi" },
      { kecamatan: "Kedungkandang", kelurahan: "Madyopuro" },
    ],
  },
  lumajang: {
    id: "lumajang",
    label: "Lumajang",
    center: [113.2244, -8.1335],
    zoom: 10.5,
    bounds: [112.75, -8.55, 113.6, -7.75],
    featuredAreas: [
      { kecamatan: "Lumajang", kelurahan: "Rogotrunan" },
      { kecamatan: "Sukodono", kelurahan: "Sumberejo" },
      { kecamatan: "Kunir", kelurahan: "Kunir Lor" },
      { kecamatan: "Tempeh", kelurahan: "Tempeh Tengah" },
      { kecamatan: "Pasirian", kelurahan: "Pasirian" },
    ],
  },
};

const STORAGE_KEY = "citylyst.city";
const LIVE = process.env.NEXT_PUBLIC_DATA_MODE === "live";

function readStorage(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeStorage(id: string): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, id);
  } catch {
    // Private mode or storage disabled: the ?city= parameter still works for this page.
  }
}

let current: string | null = null;

export function currentCity(): string {
  if (typeof window === "undefined" || !LIVE) return DEFAULT_CITY;
  if (current === null) {
    const fromUrl = new URLSearchParams(window.location.search).get("city");
    const candidate = fromUrl ?? readStorage() ?? DEFAULT_CITY;
    current = CITIES[candidate] ? candidate : DEFAULT_CITY;
    if (fromUrl && current === fromUrl) writeStorage(current);
  }
  return current;
}

export function cityMeta(id: string = currentCity()): CityMeta {
  return (
    CITIES[id] ?? {
      ...CITIES[DEFAULT_CITY],
      id,
      label: id.charAt(0).toUpperCase() + id.slice(1),
      featuredAreas: [],
    }
  );
}

/**
 * Names to use in example prompts for one city, busiest first. A district that shares the city's name
 * (Kecamatan Lumajang in Kabupaten Lumajang) is named by its kelurahan instead, so an example never
 * reads "in Lumajang, near Lumajang". Never borrows another city's districts.
 */
export function featuredAreaNames(id: string = currentCity(), live?: { name: string; kelurahan?: string | null }[]): string[] {
  const label = cityMeta(id).label.toLowerCase();
  const source =
    live && live.length > 0
      ? live.map((a) => ({ kecamatan: a.name, kelurahan: a.kelurahan ?? "" }))
      : cityMeta(id).featuredAreas;
  const names = source
    .map((a) => (a.kecamatan.toLowerCase() === label && a.kelurahan ? a.kelurahan : a.kecamatan))
    .filter((name) => name && name.toLowerCase() !== label);
  return [...new Set(names)];
}

/** Switch city with a full reload so every cache and store starts clean. */
export function switchCity(id: string): void {
  if (id === currentCity()) return;
  writeStorage(id);
  const url = new URL(window.location.href);
  url.searchParams.set("city", id);
  window.location.assign(url.toString());
}

const noopSubscribe = () => () => {};

/** Current city id; the default during server render and hydration, the real one after. */
export function useCurrentCity(): string {
  return useSyncExternalStore(noopSubscribe, currentCity, () => DEFAULT_CITY);
}

export const CITY_SWITCHING = LIVE;
