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
// ISO/IEC 29500-4's packed order differs from the cascade: NE/NW/SE/SW.
const conditionFlags = Object.freeze({ firstRow: 0x800, lastRow: 0x400, firstColumn: 0x200, lastColumn: 0x100,
  oddVBand: 0x080, evenVBand: 0x040, oddHBand: 0x020, evenHBand: 0x010,
  firstRowLastColumn: 0x008, firstRowFirstColumn: 0x004, lastRowLastColumn: 0x002, lastRowFirstColumn: 0x001 });
type Condition = keyof typeof conditionFlags;
export function isFirstStyledRow(look: number, conditions: number | undefined, positionMatch: boolean): boolean {
  return (look & lookFlags.firstRow) !== 0 &&
    (conditions === undefined ? positionMatch : (conditions & conditionFlags.firstRow) !== 0);
}

export function readTableConditionMask(attributes: Iterable<readonly [string, string]>): number {
  let named = false, seen = 0, mask = 0, legacy: string | undefined;
  for (const [name, value] of attributes) {
    if (name === "val") {
      if (legacy !== undefined) throw new Error("DOCX repeats the packed table condition mask.");
      legacy = value;
    } else if (Object.hasOwn(conditionFlags, name)) {
      const bit = conditionFlags[name as Condition];
      if (seen & bit) throw new Error("DOCX repeats a named table condition flag.");
      seen |= bit;
      named = true;
      if (tableOnOff(value)) mask |= bit;
    }
  }
  // Word ignores the transitional mask if any named flag is present.
  if (named || legacy === undefined) return mask;
  if (!/^[01]{12}$/.test(legacy)) throw new Error("DOCX table condition mask must contain exactly 12 binary digits.");
  return Number.parseInt(legacy, 2);
}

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
  gridWidth: number; rowBand?: number; colBand?: number; rowConditions?: number; cellConditions?: number;
}): DocxShading | undefined {
  const whole = style.whole?.cell ?? style.whole?.table;
  if (!style.regions) return whole;
  const has = (flag: keyof typeof lookFlags) => (table.look & lookFlags[flag]) !== 0;
  const explicit = (table.rowConditions ?? 0) | (table.cellConditions ?? 0);
  const matches = (flag: Condition, infer: boolean) => (explicit & conditionFlags[flag]) !== 0 || infer;
  const inferRow = table.rowConditions === undefined, inferCell = table.cellConditions === undefined;
  const firstRow = has("firstRow") && matches("firstRow", inferRow && table.firstRow);
  const lastRow = has("lastRow") && matches("lastRow", inferRow && table.lastRow);
  const firstCol = has("firstColumn") && matches("firstColumn", inferCell && table.column === 0);
  const lastCol = has("lastColumn") && matches("lastColumn", inferCell && table.gridWidth > 0 && table.column + table.span === table.gridWidth);
  const rowBand = table.rowBand ?? style.rowBand ?? 1, colBand = table.colBand ?? style.colBand ?? 1;
  const horizontal = !has("noHBand") && rowBand > 0, vertical = !has("noVBand") && colBand > 0;
  const row = horizontal && inferRow && !firstRow && !lastRow ? Math.floor(table.bandRow / rowBand) % 2 : -1;
  const col = vertical && inferCell && !firstCol && !lastCol ?
    Math.floor((table.column - (has("firstColumn") ? 1 : 0)) / colBand) % 2 : -1;
  const applies = [horizontal && matches("oddHBand", row === 0), horizontal && matches("evenHBand", row === 1),
    vertical && matches("oddVBand", col === 0), vertical && matches("evenVBand", col === 1), firstCol, lastCol, firstRow, lastRow,
    has("firstRow") && has("firstColumn") && matches("firstRowFirstColumn", inferCell && firstRow && firstCol),
    has("firstRow") && has("lastColumn") && matches("firstRowLastColumn", inferCell && firstRow && lastCol),
    has("lastRow") && has("firstColumn") && matches("lastRowFirstColumn", inferCell && lastRow && firstCol),
    has("lastRow") && has("lastColumn") && matches("lastRowLastColumn", inferCell && lastRow && lastCol)];
  let value = whole;
  for (let i = 0; i < tableFillOrder.length; i++) if (applies[i]) {
    const fill = style.regions[tableFillOrder[i]];
    value = fill?.cell ?? fill?.table ?? value;
  }
  return value;
}
