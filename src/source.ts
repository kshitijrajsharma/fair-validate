import type { Feature, Geometry } from "geojson";
import type {
  LatLng,
  LatLngBounds,
  Map as LeafletMap,
  MapOptions,
} from "leaflet";

import type { LabelClasses, Tile } from "./tiles";

export const YES_NO = ["Yes", "No"];

/** `choice` is the position in the project's answers. */
export type MyAnswer = {
  tileId: number;
  choice: number;
  at: number;
  reasons?: string[];
};

export type Progress = {
  list: Tile[];
  bits: Uint8Array;
  mine: MyAnswer[];
  done: number;
};

export type View = { center: LatLng; zoom: number; limit?: LatLngBounds };

export type Picture = {
  features: Feature[];
  /** Places to look at, drawn apart from the features. */
  marks?: Geometry;
  /** Draws the imagery and gives the view that fits the map's current size. */
  place: (map: LeafletMap) => View;
};

export type Imagery = {
  options: MapOptions;
  tall: boolean;
  classes?: LabelClasses;
  /** Loads what the item needs to open, or with `whole` everything its first view shows. */
  load: (
    tile: Tile,
    whole?: boolean,
  ) => Promise<"saved" | "absent" | "offline">;
  read: (tile: Tile) => Promise<Picture>;
};

export type Offline = {
  isOn: () => boolean;
  label: () => Promise<string>;
  /** Resolves to a message when only part was saved. */
  keep: (
    open: Tile[],
    onStep: (text: string, part: number) => void,
    signal: AbortSignal,
  ) => Promise<string | undefined>;
  drop: () => Promise<void>;
};

/** One project to check, whatever its data comes from. The screens know nothing else. */
export type Source = {
  id: string;
  href: string;
  icon: string;
  title: string;
  question: string;
  /** A swipe right gives the first, left the second; a third is only a button. */
  answers: string[];
  /** Offered after the second answer. */
  reasons?: string[];
  multipleReasons?: boolean;
  /** What a model says about the item, for people to check. */
  suggestion?: (tile: Tile) => string[];
  /** Who made the picture, in Markdown. */
  credit?: (tile: Tile) => string;
  description: string;
  noun: "tile" | "feature" | "photo";
  finished: boolean;
  contributors?: number;
  /** Several people answer, so others take the skipped ones. */
  shared: boolean;
  swipe: boolean;
  zoom: boolean;
  prefetch: number;
  note?: string;
  /** Absent when no link opens the project on another device. */
  link?: { href: string; warning?: string };
  /** Absent when the device already holds the only copy. */
  offline?: Offline;
  progress: () => Promise<Progress>;
  order: (list: Tile[]) => Tile[];
  savedOffline: () => Promise<boolean>;
  answer: (tile: Tile, choice: number, reasons?: string[]) => Promise<void>;
  imagery: () => Promise<Imagery>;
  results?: string | (() => Promise<{ url: string; name: string }>);
  onPending?: (
    listener: (pending: number, problem?: string) => void,
  ) => () => void;
  remove?: () => Promise<void>;
};

export type Mode = {
  name: "fair" | "local";
  about: string;
  empty: string;
  list: () => Promise<Source[]>;
  open: (id: string) => Promise<Source>;
  footer?: { html: string; bind: (current: () => boolean) => void };
};
