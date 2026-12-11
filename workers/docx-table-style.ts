import type { DocxShading } from "./docx-colors";

export const tableFillOrder = [
  "band1Horz", "band2Horz", "band1Vert", "band2Vert", "firstCol", "lastCol",
  "firstRow", "lastRow", "nwCell", "neCell", "swCell", "seCell",
] as const;
export type TableFillRegion = (typeof tableFillOrder)[number];
type Fill = { table?: DocxShading; cell?: DocxShading };
export type TableStyleFill = { whole?: Fill; regions?: Partial<Record<TableFillRegion, Fill>>; rowBand?: number; colBand?: number };
const knownRegions = new Set<string>(tableFillOrder);

export const isTableFillRegion = (value: string | undefined): value is TableFillRegion => value !== undefined && knownRegions.has(value);
export const WORD_TABLE_LOOK = 0x04a0;
const lookFlags = { firstRow: 0x20, lastRow: 0x40, firstColumn: 0x80, lastColumn: 0x100, noHBand: 0x200, noVBand: 0x400 } as const;
export function readTableLook(read: (name: string) => string | undefined): number {
  let named = false, mask = 0;
  for (const [name, flag] of Object.entries(lookFlags)) {
    const value = read(name);
    if (value === undefined) continue;
    named = true;
    if (tableOnOff(value)) mask |= flag;
  }
  if (named) return mask;
  const legacy = read("val");
  if (legacy === undefined) return WORD_TABLE_LOOK;
  if (!/^[a-f0-9]{4}$/i.test(legacy)) throw new Error("DOCX table look has an invalid legacy mask.");
  return Number.parseInt(legacy, 16);
}

export function tableOnOff(value?: string): boolean {
  if (value === undefined || value === "1" || value === "on" || value === "true") return true;
  if (value === "0" || value === "off" || value === "false") return false;
  throw new Error("DOCX table setting has an invalid on/off value.");
}

export function tableBandSize(value?: string): number {
  if (value === undefined || !/^\+?\d{1,3}$/.test(value)) throw new Error("DOCX table band size must be between 0 and 999.");
  return Number(value);
}

export function cascadeTableFill(parent: TableStyleFill | undefined, child: TableStyleFill | undefined): TableStyleFill {
  const regions: TableStyleFill["regions"] = {};
  for (const key of tableFillOrder) {
    const a = parent?.regions?.[key], b = child?.regions?.[key];
    if (a || b) regions[key] = { ...a, ...b };
  }
  const whole = parent?.whole || child?.whole ? { ...parent?.whole, ...child?.whole } : undefined;
  return { whole, regions: Object.keys(regions).length ? regions : undefined,
    rowBand: child?.rowBand ?? parent?.rowBand, colBand: child?.colBand ?? parent?.colBand };
}

export function resolveTableStyleFill(style: TableStyleFill, table: {
  look: number; firstRow: boolean; lastRow: boolean; bandRow: number; column: number; span: number;
  gridWidth: number; rowBand?: number; colBand?: number; explicitConditions?: boolean;
}): DocxShading | undefined {
  const whole = style.whole?.cell ?? style.whole?.table;
  if (table.explicitConditions || !style.regions) return whole;
  const has = (flag: keyof typeof lookFlags) => (table.look & lookFlags[flag]) !== 0;
  const firstRow = has("firstRow") && table.firstRow, lastRow = has("lastRow") && table.lastRow;
  const firstCol = has("firstColumn") && table.column === 0;
  const lastCol = has("lastColumn") && table.gridWidth > 0 && table.column + table.span === table.gridWidth;
  const rowBand = table.rowBand ?? style.rowBand ?? 1, colBand = table.colBand ?? style.colBand ?? 1;
  const row = !has("noHBand") && !firstRow && !lastRow && rowBand > 0 ? Math.floor(table.bandRow / rowBand) % 2 : -1;
  const col = !has("noVBand") && !firstCol && !lastCol && colBand > 0 ?
    Math.floor((table.column - (has("firstColumn") ? 1 : 0)) / colBand) % 2 : -1;
  const applies = [row === 0, row === 1, col === 0, col === 1, firstCol, lastCol, firstRow, lastRow,
    firstRow && firstCol, firstRow && lastCol, lastRow && firstCol, lastRow && lastCol];
  let value = whole;
  for (let i = 0; i < tableFillOrder.length; i++) if (applies[i]) {
    const fill = style.regions[tableFillOrder[i]];
    value = fill?.cell ?? fill?.table ?? value;
  }
  return value;
}
