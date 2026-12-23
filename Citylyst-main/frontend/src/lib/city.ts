import { useSyncExternalStore } from "react";
import type { LngLat } from "@/types/launchgrid";

/**
 * The active Indian metro in LaunchGrid.
 *
 * Read once per page load from `?city=` (shareable links), then localStorage, then the default (`chennai`).
 * Switching city reloads the page so map layers, API caches, and workspace state reset cleanly.
 */
export interface CityMeta {
  id: string;
  label: string;
  state: string;
  zoningAuthority: string;
  zoningPortalUrl: string;
  center: LngLat;
  zoom: number;
  /** Pan limit for the map: [west, south, east, north]. */
  bounds: [number, number, number, number];
  /** Prominent zones and wards used in quick prompts and initial examples. */
  featuredAreas: FeaturedAreaName[];
}

export interface FeaturedAreaName {
  zone: string;
  ward: string;
}

export const DEFAULT_CITY = "chennai";

export const CITIES: Record<string, CityMeta> = {
  chennai: {
    id: "chennai",
    label: "Chennai",
    state: "Tamil Nadu",
    zoningAuthority: "CMDA",
    zoningPortalUrl: "https://cmdachennai.gov.in/",
    center: [80.245, 13.045],
    zoom: 11.4,
    bounds: [79.95, 12.75, 80.42, 13.3],
    featuredAreas: [
      { zone: "Adyar", ward: "Indira Nagar" },
      { zone: "Velachery", ward: "Vijayanagar" },
      { zone: "Anna Nagar", ward: "Anna Nagar West" },
      { zone: "T. Nagar", ward: "Pondy Bazaar" },
      { zone: "Perungudi", ward: "OMR Corridor" },
    ],
  },
  bengaluru: {
    id: "bengaluru",
    label: "Bengaluru",
    state: "Karnataka",
    zoningAuthority: "BDA",
    zoningPortalUrl: "https://bdabangalore.org/",
    center: [77.605, 12.955],
    zoom: 11.4,
    bounds: [77.35, 12.75, 77.85, 13.2],
    featuredAreas: [
      { zone: "Indiranagar", ward: "100 Feet Road" },
      { zone: "Koramangala", ward: "4th Block" },
      { zone: "HSR Layout", ward: "Sector 2" },
      { zone: "Whitefield", ward: "ITPL Main Road" },
      { zone: "Jayanagar", ward: "4th Block" },
    ],
  },
  hyderabad: {
    id: "hyderabad",
    label: "Hyderabad",
    state: "Telangana",
    zoningAuthority: "HMDA",
    zoningPortalUrl: "https://www.hmda.gov.in/",
    center: [78.445, 17.425],
    zoom: 11.4,
    bounds: [78.18, 17.2, 78.72, 17.65],
    featuredAreas: [
      { zone: "Madhapur", ward: "HITEC City" },
      { zone: "Gachibowli", ward: "Financial District" },
      { zone: "Jubilee Hills", ward: "Road No. 36" },
      { zone: "Kondapur", ward: "Botanical Garden" },
      { zone: "Kukatpally", ward: "KPHB Colony" },
    ],
  },
  delhi: {
    id: "delhi",
    label: "Delhi",
    state: "NCT of Delhi",
    zoningAuthority: "DDA",
    zoningPortalUrl: "https://dda.gov.in/",
    center: [77.215, 28.615],
    zoom: 11.1,
    bounds: [76.85, 28.4, 77.45, 28.88],
    featuredAreas: [
      { zone: "Saket", ward: "District Centre" },
      { zone: "Hauz Khas", ward: "SDA Market" },
      { zone: "Lajpat Nagar", ward: "Central Market" },
      { zone: "Dwarka", ward: "Sector 12" },
      { zone: "Rohini", ward: "Sector 7" },
    ],
  },
};

const STORAGE_KEY = "launchgrid.city";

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
    // Private mode or storage disabled: ?city= still works for this page.
  }
}

let current: string | null = null;

export function currentCity(): string {
  if (typeof window === "undefined") return DEFAULT_CITY;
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

export function featuredAreaNames(id: string = currentCity(), live?: { name: string; ward?: string | null }[]): string[] {
  const label = cityMeta(id).label.toLowerCase();
  const source =
    live && live.length > 0
      ? live.map((a) => ({ zone: a.name, ward: a.ward ?? "" }))
      : cityMeta(id).featuredAreas;
  const names = source
    .map((a) => (a.zone.toLowerCase() === label && a.ward ? a.ward : a.zone))
    .filter((name) => name && name.toLowerCase() !== label);
  return [...new Set(names)];
}

export function switchCity(id: string): void {
  if (id === currentCity()) return;
  writeStorage(id);
  const url = new URL(window.location.href);
  url.searchParams.set("city", id);
  window.location.assign(url.toString());
}

const noopSubscribe = () => () => {};

export function useCurrentCity(): string {
  return useSyncExternalStore(noopSubscribe, currentCity, () => DEFAULT_CITY);
}

/** City switching works across all 4 Indian metros in both fixture and live modes. */
export const CITY_SWITCHING = true;
