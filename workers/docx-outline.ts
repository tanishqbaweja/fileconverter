import { openZipEntryStream, type ZipEntry } from "./archive-conversion";
import { assertXmlCharacters, decodeXmlEntities, parseEndElement, parseStartElement, readMarkupTokens, type DocxRuntime } from "./docx-conversion";
import { parseDocxColor, parseDocxShading, readDocxColors, type DocxColor, type DocxShading } from "./docx-colors";
import { cascadeTableFill, isTableFillRegion, tableBandSize, type TableStyleFill } from "./docx-table-style";

const WORD = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const RELS = "http://schemas.openxmlformats.org/package/2006/relationships";
const XML = "http://www.w3.org/XML/1998/namespace";
const PART_RELATIONSHIPS = new Map(["styles", "theme", "settings"].map(type =>
  ["http://schemas.openxmlformats.org/officeDocument/2006/relationships/" + type, type]));
const METADATA_BYTES = 1048576, MAX_STYLES = 1024, MAX_CHAIN = 64;
export type Element = { name: string; local: string; uri: string; attributes: Map<string, string>; parent?: Element;
  namespaces: Map<string, string>; namespaceChars: number; depth: number };
export type DocxEmphasis = { bold: boolean; italic: boolean; underline: boolean; strike: boolean };
export type DocxRunVertical = "baseline" | "superscript" | "subscript";
const highlights = {
  black: "#000000", blue: "#0000ff", cyan: "#00ffff", green: "#00ff00", magenta: "#ff00ff", red: "#ff0000",
  yellow: "#ffff00", white: "#ffffff", darkBlue: "#000080", darkCyan: "#008080", darkGreen: "#008000",
  darkMagenta: "#800080", darkRed: "#800000", darkYellow: "#808000", darkGray: "#808080", lightGray: "#c0c0c0",
  none: "none",
} as const;
export type DocxHighlight = (typeof highlights)[keyof typeof highlights];
type ParagraphAlignment = "start" | "end" | "center" | "justify" | "unsupported";
type CssAlignment = "left" | "right" | "center" | "justify";
export type DocxParagraphLayout = { alignment?: ParagraphAlignment; bidi?: boolean; shading?: DocxShading };
type RunFormatting = { color?: DocxColor; vertical?: DocxRunVertical; highlight?: DocxHighlight; shading?: DocxShading };
type Style = RunFormatting & { type: string; base?: string; outline?: number; emphasis: Partial<DocxEmphasis>; numbering?: { numId?: number }; layout?: DocxParagraphLayout; table?: TableStyleFill };
type Resolved = RunFormatting & { outline: number | undefined; levels: number; toggleMask: number; underline?: boolean; numId?: number; layout: DocxParagraphLayout };
export type DocxOutlineModel = { definitionCount: number; outline(styleId?: string): number | undefined;
  numbering(styleId?: string): { numId?: number; styleIds: readonly string[] };
  alignment(styleId?: string, direct?: DocxParagraphLayout): CssAlignment | undefined;
  paragraphShading(styleId?: string, direct?: DocxParagraphLayout): string | undefined;
  cellShading(value?: DocxShading): string | undefined;
  tableStyle(styleId?: string): TableStyleFill | undefined;
  color(paragraphStyleId?: string, characterStyleId?: string, direct?: DocxColor): string | undefined;
  highlight(paragraphStyleId?: string, characterStyleId?: string, direct?: DocxHighlight): Exclude<DocxHighlight, "none"> | undefined;
  shading(paragraphStyleId?: string, characterStyleId?: string, direct?: DocxShading): string | undefined;
  vertical(paragraphStyleId?: string, characterStyleId?: string, direct?: DocxRunVertical): DocxRunVertical | undefined;
  emphasis(paragraphStyleId?: string, characterStyleId?: string, direct?: Partial<DocxEmphasis>): DocxEmphasis };

export function docxEmphasisKey(local: string | null): keyof DocxEmphasis | undefined {
  switch (local) { case "b": return "bold"; case "i": return "italic"; case "u": return "underline"; case "strike": return "strike"; }
}
export function parseDocxEmphasisValue(local: string, value: string | undefined): boolean {
  if (local === "u") {
    if (value !== undefined && !["none", "single", "words", "double", "thick", "dotted", "dottedHeavy", "dash", "dashedHeavy",
      "dashLong", "dashLongHeavy", "dotDash", "dashDotHeavy", "dotDotDash", "dashDotDotHeavy", "wave", "wavyHeavy", "wavyDouble"].includes(value))
      throw new Error("DOCX underline has an unsupported or invalid pattern.");
    return value !== "none";
  }
  if (value !== undefined && !["0", "1", "true", "false", "on", "off"].includes(value)) throw new Error("DOCX emphasis has an invalid on/off value.");
  return value === undefined || !["0", "false", "off"].includes(value);
}
const toggleMask = (value: Partial<DocxEmphasis>) => (value.bold ? 1 : 0) | (value.italic ? 2 : 0) | (value.strike ? 8 : 0);

export function parseDocxHighlight(value?: string): DocxHighlight {
  if (value === undefined || !Object.hasOwn(highlights, value)) throw new Error("DOCX run highlighting requires a recognized Word palette value.");
  return highlights[value as keyof typeof highlights];
}

export function parseDocxRunVertical(value?: string): DocxRunVertical {
  if (value === "baseline" || value === "superscript" || value === "subscript") return value;
  throw new Error("DOCX run vertical alignment must be baseline, superscript or subscript.");
}

export function parseDocxOutlineLevel(value: string | undefined): number {
  if (value === undefined || !/^\+?\d{1,3}$/.test(value) || Number(value) > 9)
    throw new Error("DOCX outline level must be an integer from0 through9.");
  return Number(value);
}

export function applyDocxParagraphLayoutProperty(
  layout: DocxParagraphLayout, local: "jc" | "bidi", value: string | undefined,
): void {
  if (local === "bidi") {
    if (layout.bidi !== undefined) throw new Error("DOCX paragraph repeats its layout direction.");
    if (value !== undefined && !["0", "1", "on", "off", "true", "false"].includes(value))
      throw new Error("DOCX paragraph layout direction has an invalid on/off value.");
    layout.bidi = value === undefined || ["1", "on", "true"].includes(value);
    return;
  }
  if (layout.alignment !== undefined) throw new Error("DOCX paragraph repeats its alignment.");
  // Transitional left/right are aliases for leading/trailing respectively.
  switch (value) {
    case "left": case "start": layout.alignment = "start"; return;
    case "right": case "end": layout.alignment = "end"; return;
    case "center": layout.alignment = "center"; return;
    case "both": layout.alignment = "justify"; return;
    case "mediumKashida": case "highKashida": case "lowKashida": case "distribute":
    case "thaiDistribute": case "numTab": layout.alignment = "unsupported"; return;
    default: throw new Error("DOCX paragraph alignment value is invalid.");
  }
}

const attribute = (element: Element, name: string, uri = WORD) => element.attributes.get(uri + "\0" + name);
const word = (element: Element | undefined, name: string) => element?.uri === WORD && element.local === name;
const identifier = (value: string | undefined) => {
  if (!value || value.length > 256) throw new Error("DOCX style identifiers require1 through256 characters.");
  return value;
};

// Fixed-size optional metadata only. The main Word document remains streamed;
// no DOM, complete-file buffer, external fetch or cross-job style cache.
export async function readDocxOutlineModel(runtime: DocxRuntime, entries: ReadonlyMap<string, ZipEntry>): Promise<DocxOutlineModel> {
  const relationships = entries.get("word/_rels/document.xml.rels");
  const parts = new Map<string, string>();
  if (relationships) for await (const element of metadataElements(runtime, relationships, RELS, "Relationships")) {
    if (element.uri !== RELS || element.local !== "Relationship" || element.depth !== 2) continue;
    const kind = PART_RELATIONSHIPS.get(attribute(element, "Type", "") ?? "");
    if (!kind) continue;
    if (parts.has(kind)) throw new Error(`DOCX has ambiguous multiple ${kind} relationships.`);
    const target = attribute(element, "Target", "");
    if (attribute(element, "TargetMode", "") === "External" || !target || target.length > 2048 ||
        /[\\\u0000]/.test(target) || /^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith("//"))
      throw new Error(`DOCX ${kind} must reference a bounded internal package part.`);
    const resolved = new URL(target, "https://within.invalid/word/document.xml");
    if (resolved.origin !== "https://within.invalid" || resolved.search || resolved.hash)
      throw new Error(`DOCX ${kind} relationship is not an internal package part.`);
    let part: string;
    try { part = decodeURIComponent(resolved.pathname).slice(1); }
    catch { throw new Error(`DOCX ${kind} relationship has invalid URI encoding.`); }
    if (!part || part.split("/").some(part => !part || part === "." || part === "..") || /[\\\u0000]/.test(part))
      throw new Error(`DOCX ${kind} relationship has an unsafe part path.`);
    parts.set(kind, part);
  }
  const stylePart = parts.get("styles");
  const styles = new Map<string, Style>(), defaults: Partial<DocxEmphasis> = {};
  let defaultStyle: string | undefined, defaultTableStyle: string | undefined, documentOutline: number | undefined, defaultNumbering: { numId?: number } | undefined;
  const defaultRun: RunFormatting = {};
  const defaultLayout: DocxParagraphLayout = {};
  if (stylePart !== undefined) {
    const entry = entries.get(stylePart);
    if (!entry || entry.directory) throw new Error("DOCX referenced styles part is missing.");
    let current: { element: Element; value: Style } | undefined;
    for await (const element of metadataElements(runtime, entry, WORD, "styles")) {
      if (word(element, "style") && element.depth === 2) {
        if (styles.size >= MAX_STYLES) throw new Error("DOCX styles exceed the1024-definition safety limit.");
        const id = identifier(attribute(element, "styleId")), type = attribute(element, "type") ?? "paragraph";
        if (styles.has(id)) throw new Error("DOCX contains duplicate style identifiers.");
        const value: Style = { type, emphasis: {} }; styles.set(id, value); current = { element, value };
        const isDefault = attribute(element, "default");
        if (type === "paragraph" && ["1", "true", "on"].includes(isDefault ?? "")) {
          if (defaultStyle !== undefined) throw new Error("DOCX has ambiguous default paragraph styles.");
          defaultStyle = id;
        }
        if (type === "table" && ["1", "true", "on"].includes(isDefault ?? "")) {
          if (defaultTableStyle !== undefined) throw new Error("DOCX has ambiguous default table styles.");
          defaultTableStyle = id;
        }
      } else if (current && element.parent === current.element && word(element, "basedOn")) {
        if (current.value.base !== undefined) throw new Error("DOCX style repeats its base reference.");
        current.value.base = identifier(attribute(element, "val"));
      } else if (current?.value.type === "table" && element.uri === WORD &&
          (word(element.parent, "tblPr") || word(element.parent, "tcPr"))) {
        const owner = element.parent?.parent, direct = owner === current.element;
        const region = word(owner, "tblStylePr") && owner?.parent === current.element ? attribute(owner, "type") : undefined;
        if (element.local === "shd" && (direct || isTableFillRegion(region))) {
          const style = current.value.table ??= {};
          const fill = isTableFillRegion(region) ? (style.regions ??= {})[region] ??= {} : style.whole ??= {};
          const field = word(element.parent, "tcPr") ? "cell" : "table";
          if (fill[field] !== undefined) throw new Error("DOCX table style repeats shading in the same scope.");
          fill[field] = parseDocxShading(name => attribute(element, name));
        } else if (direct && word(element.parent, "tblPr") &&
          (element.local === "tblStyleRowBandSize" || element.local === "tblStyleColBandSize")) {
          const style = current.value.table ??= {}, field = element.local === "tblStyleRowBandSize" ? "rowBand" : "colBand";
          if (style[field] !== undefined) throw new Error("DOCX table style repeats a band size.");
          style[field] = tableBandSize(attribute(element, "val"));
        }
      } else if (word(element, "numPr") && word(element.parent, "pPr")) {
        if (current && element.parent?.parent === current.element && current.value.type === "paragraph") {
          if (current.value.numbering) throw new Error("DOCX paragraph style repeats numbering properties.");
          current.value.numbering = {};
        } else if (word(element.parent?.parent, "pPrDefault") && word(element.parent?.parent?.parent, "docDefaults")) {
          if (defaultNumbering) throw new Error("DOCX defaults repeat numbering properties.");
          defaultNumbering = {};
        }
      } else if (word(element, "numId") && word(element.parent, "numPr") && word(element.parent?.parent, "pPr")) {
        const properties = current && element.parent?.parent?.parent === current.element && current.value.type === "paragraph"
          ? current.value.numbering : word(element.parent?.parent?.parent, "pPrDefault") &&
            word(element.parent?.parent?.parent?.parent, "docDefaults") ? defaultNumbering : undefined;
        if (properties) {
          const val = attribute(element, "val");
          if (properties.numId !== undefined || val === undefined || !/^\+?\d{1,10}$/.test(val) || Number(val) > 2147483647)
            throw new Error("DOCX style numbering identifier is invalid or repeated.");
          properties.numId = Number(val);
        }
        // ilvl inside a paragraph style is intentionally ignored: Word uses
        // the associated abstract level's pStyle, not that style's ilvl.
      } else if (word(element.parent, "rPr")) {
        const key = element.uri === WORD ? docxEmphasisKey(element.local) : undefined;
        let properties: Partial<DocxEmphasis> | undefined;
        let runOwner: typeof defaultRun | undefined;
        if (current && element.parent?.parent === current.element && ["paragraph", "character"].includes(current.value.type)) {
          properties = current.value.emphasis; runOwner = current.value;
        } else if (word(element.parent?.parent, "rPrDefault") && word(element.parent?.parent?.parent, "docDefaults") && element.parent?.parent?.parent?.depth === 2) {
          properties = defaults; runOwner = defaultRun;
        }
        if (runOwner && word(element, "color")) {
          if (runOwner.color !== undefined) throw new Error("DOCX style/defaults repeats a run color.");
          runOwner.color = parseDocxColor(name => attribute(element, name));
        }
        if (runOwner && word(element, "vertAlign")) {
          if (runOwner.vertical !== undefined) throw new Error("DOCX style/defaults repeats run vertical alignment.");
          runOwner.vertical = parseDocxRunVertical(attribute(element, "val"));
        }
        if (runOwner && word(element, "highlight")) {
          if (runOwner.highlight !== undefined) throw new Error("DOCX style/defaults repeats run highlighting.");
          runOwner.highlight = parseDocxHighlight(attribute(element, "val"));
        }
        if (runOwner && word(element, "shd")) {
          if (runOwner.shading !== undefined) throw new Error("DOCX style/defaults repeats run shading.");
          runOwner.shading = parseDocxShading(name => attribute(element, name));
        }
        if (key && properties) {
          if (properties[key] !== undefined) throw new Error("DOCX style/defaults repeats a supported run property.");
          properties[key] = parseDocxEmphasisValue(element.local, attribute(element, "val"));
        }
      } else if ((element.local === "jc" || element.local === "bidi" || element.local === "shd") && element.uri === WORD && word(element.parent, "pPr")) {
        let layout: DocxParagraphLayout | undefined;
        if (current && element.parent?.parent === current.element && current.value.type === "paragraph") {
          layout = current.value.layout ??= {};
        } else if (word(element.parent?.parent, "pPrDefault") && word(element.parent?.parent?.parent, "docDefaults") &&
            element.parent?.parent?.parent?.depth === 2) {
          layout = defaultLayout;
        }
        if (layout && element.local === "shd") {
          if (layout.shading !== undefined) throw new Error("DOCX style/defaults repeats paragraph shading.");
          layout.shading = parseDocxShading(name => attribute(element, name));
        } else if (layout && element.local !== "shd") applyDocxParagraphLayoutProperty(layout, element.local, attribute(element, "val"));
      } else if (word(element, "outlineLvl") && word(element.parent, "pPr")) {
        if (current && element.parent?.parent === current.element) {
          if (current.value.outline !== undefined) throw new Error("DOCX style repeats its outline level.");
          current.value.outline = parseDocxOutlineLevel(attribute(element, "val"));
        } else if (word(element.parent?.parent, "pPrDefault") && word(element.parent?.parent?.parent, "docDefaults")) {
          if (documentOutline !== undefined) throw new Error("DOCX document defaults repeat their outline level.");
          documentOutline = parseDocxOutlineLevel(attribute(element, "val"));
        }
      }
    }
  }
  const resolved = new Map<string, Resolved>(), visiting = new Set<string>();
  const resolve = (id: string, depth = 0): Resolved | undefined => {
    runtime.assertActive();
    if (depth >= MAX_CHAIN || visiting.has(id)) throw new Error("DOCX style inheritance is cyclic or exceeds64 levels.");
    if (resolved.has(id)) return resolved.get(id)!;
    const style = styles.get(id); if (!style || !["paragraph", "character"].includes(style.type)) return undefined;
    visiting.add(id);
    const parent = style.base ? styles.get(style.base) : undefined;
    const inherited = parent?.type === style.type ? resolve(style.base!, depth + 1) : undefined;
    const levels = 1 + (inherited?.levels ?? 0);
    if (levels > MAX_CHAIN) throw new Error("DOCX style inheritance is cyclic or exceeds64 levels.");
    const value: Resolved = { outline: style.outline ?? inherited?.outline, levels,
      toggleMask: (inherited?.toggleMask ?? 0) ^ toggleMask(style.emphasis), underline: style.emphasis.underline ?? inherited?.underline,
      numId: style.numbering?.numId ?? inherited?.numId, color: style.color ?? inherited?.color,
      vertical: style.vertical ?? inherited?.vertical, highlight: style.highlight ?? inherited?.highlight,
      shading: style.shading ?? inherited?.shading,
      layout: { alignment: style.layout?.alignment ?? inherited?.layout.alignment,
        bidi: style.layout?.bidi ?? inherited?.layout.bidi, shading: style.layout?.shading ?? inherited?.layout.shading } };
    visiting.delete(id); resolved.set(id, value); return value;
  };
  for (const [id, style] of styles) if (["paragraph", "character"].includes(style.type)) resolve(id);
  let missingWarning = false, missingCharacterWarning = false, unsupportedAlignmentWarned = false, shadingWarned = false;
  const resolvedTables = new Map<string, { value: TableStyleFill; levels: number }>(), visitingTables = new Set<string>();
  const resolveTable = (id?: string): { value: TableStyleFill; levels: number } | undefined => {
    runtime.assertActive();
    if (id === undefined) return undefined;
    if (visitingTables.size >= MAX_CHAIN || visitingTables.has(id)) throw new Error("DOCX table style inheritance is cyclic or exceeds64 levels.");
    const cached = resolvedTables.get(id); if (cached) return cached;
    const style = styles.get(id); if (style?.type !== "table") return undefined;
    visitingTables.add(id);
    const inherited = resolveTable(style.base), levels = (inherited?.levels ?? 0) + 1;
    if (levels > MAX_CHAIN) throw new Error("DOCX table style inheritance is cyclic or exceeds64 levels.");
    const resolved = { value: cascadeTableFill(inherited?.value, style.table), levels };
    visitingTables.delete(id); resolvedTables.set(id, resolved);
    return resolved;
  };
  let missingTableWarning = false;
  const paragraphStyle = (id?: string) => {
    if (id !== undefined && styles.get(id)?.type !== "paragraph") {
      if (!missingWarning) { runtime.warn("A referenced paragraph style is missing or has another type; default paragraph outline is used."); missingWarning = true; }
      id = undefined;
    }
    return resolved.get(id ?? defaultStyle ?? "");
  };
  const resolveColor = await readDocxColors(runtime, entries, parts.get("theme"), parts.get("settings"), metadataElements);
  const resolveShading = (value?: DocxShading) => {
    if (value === "unsupported" && !shadingWarned) {
      runtime.warn("Some patterned or malformed DOCX shading was omitted instead of approximated.");
      shadingWarned = true;
    }
    return value && typeof value !== "string" ? resolveColor(value, true) : undefined;
  };
  return { definitionCount: styles.size, outline: id => paragraphStyle(id)?.outline ?? documentOutline,
    cellShading: resolveShading,
    tableStyle(id) {
      const selected = resolveTable(id ?? defaultTableStyle);
      if (id !== undefined && !selected && !missingTableWarning) {
        runtime.warn("A referenced DOCX table style is missing or has another type; its conditions were not inferred.");
        missingTableWarning = true;
      }
      return selected?.value.whole || selected?.value.regions ? selected.value : undefined;
    },
    alignment(id, direct) {
      const inherited = paragraphStyle(id)?.layout;
      const bidi = direct?.bidi ?? inherited?.bidi ?? defaultLayout.bidi;
      const alignment = direct?.alignment ?? inherited?.alignment ?? defaultLayout.alignment;
      if (alignment === "center" || alignment === "justify") return alignment;
      if (alignment === "end") return bidi ? "left" : "right";
      if (alignment === "start") return bidi ? "right" : "left";
      if (alignment === "unsupported" && !unsupportedAlignmentWarned) {
        runtime.warn("Some DOCX paragraph spacing and alignment modes have no equivalent here. Those paragraphs use leading-edge alignment.");
        unsupportedAlignmentWarned = true;
      }
      // Keep Word's layout flag separate from HTML text direction: w:bidi
      // alone does not change the ordering of text within a Word paragraph.
      return bidi ? "right" : undefined;
    },
    color(paragraphId, characterId, direct) {
      return resolveColor(direct ??
        (characterId !== undefined && styles.get(characterId)?.type === "character" ? resolved.get(characterId)?.color : undefined) ??
        paragraphStyle(paragraphId)?.color ?? defaultRun.color);
    },
    paragraphShading(id, direct) {
      return resolveShading(direct?.shading ?? paragraphStyle(id)?.layout.shading ?? defaultLayout.shading);
    },
    vertical(paragraphId, characterId, direct) {
      return direct ?? (characterId !== undefined && styles.get(characterId)?.type === "character"
        ? resolved.get(characterId)?.vertical : undefined) ?? paragraphStyle(paragraphId)?.vertical ?? defaultRun.vertical;
    },
    highlight(paragraphId, characterId, direct) {
      const value = direct ?? (characterId !== undefined && styles.get(characterId)?.type === "character"
        ? resolved.get(characterId)?.highlight : undefined) ?? paragraphStyle(paragraphId)?.highlight ?? defaultRun.highlight;
      return value === "none" ? undefined : value;
    },
    shading(paragraphId, characterId, direct) {
      const value = direct ?? (characterId !== undefined && styles.get(characterId)?.type === "character"
        ? resolved.get(characterId)?.shading : undefined) ?? paragraphStyle(paragraphId)?.shading ?? defaultRun.shading;
      return resolveShading(value);
    },
    numbering(id) {
      const resolvedStyle = paragraphStyle(id), styleIds: string[] = [];
      let currentId = id !== undefined && styles.get(id)?.type === "paragraph" ? id : defaultStyle;
      while (currentId !== undefined && styles.get(currentId)?.type === "paragraph") {
        if (styleIds.length >= MAX_CHAIN) throw new Error("DOCX numbering style chain exceeds64levels.");
        styleIds.push(currentId); currentId = styles.get(currentId)?.base;
      }
      return { numId: resolvedStyle?.numId ?? defaultNumbering?.numId, styleIds };
    },
    emphasis(paragraphId, characterId, direct = {}) {
      const paragraph = paragraphStyle(paragraphId);
      if (characterId !== undefined && styles.get(characterId)?.type !== "character") {
        if (!missingCharacterWarning) { runtime.warn("A referenced character style is missing or has another type; no character style is applied."); missingCharacterWarning = true; }
        characterId = undefined;
      }
      const character = characterId !== undefined ? resolved.get(characterId) : undefined;
      const mask = toggleMask(defaults) ^ (paragraph?.toggleMask ?? 0) ^ (character?.toggleMask ?? 0);
      return { bold: Boolean(mask & 1), italic: Boolean(mask & 2), strike: Boolean(mask & 8),
        underline: character?.underline ?? paragraph?.underline ?? defaults.underline ?? false, ...direct };
    } };
}

// Stream namespace-aware start elements only; parents are bounded by XML depth.
// Closing names, expanded attribute uniqueness, entities and the root are still
// validated even in ignored metadata, so foreign namespaces cannot spoof styles.
export async function* metadataElements(runtime: DocxRuntime, entry: ZipEntry, rootUri: string, rootName: string): AsyncGenerator<Element> {
  if (entry.directory || entry.uncompressedSize > METADATA_BYTES) throw new Error("DOCX optional metadata exceeds the1MiB safety limit.");
  const stack: Element[] = []; let rootSeen = false, rootClosed = false, bindings = 0, namespaceChars = 0;
  for await (const token of readMarkupTokens(await openZipEntryStream(runtime, entry), runtime, "DOCX metadata")) {
    runtime.assertActive();
    if (token.kind === "text") {
      assertXmlCharacters(token.cdata ? token.value : decodeXmlEntities(token.value, "DOCX metadata"), "DOCX metadata");
      if (!stack.length && token.value.trim()) throw new Error("DOCX metadata text is outside its root.");
      continue;
    }
    if (token.kind === "end") {
      const previous = stack.pop();
      if (!previous || previous.name !== parseEndElement(token.value, "DOCX metadata")) throw new Error("DOCX metadata elements are mismatched.");
      bindings -= previous.namespaces.size; namespaceChars -= previous.namespaceChars;
      if (!stack.length) rootClosed = true;
      continue;
    }
    if (rootClosed) throw new Error("DOCX metadata contains multiple roots.");
    const parsed = parseStartElement(token.value, "DOCX metadata"), namespaces = new Map<string, string>(); let chars = 0;
    for (const item of parsed.attributes) if (item.name === "xmlns" || item.name.startsWith("xmlns:")) {
      const prefix = item.name === "xmlns" ? "" : item.name.slice(6);
      if (prefix.includes(":") || prefix === "xmlns" || (prefix === "xml" && item.value !== XML) || (prefix && !item.value))
        throw new Error("DOCX metadata namespace declaration is invalid.");
      namespaces.set(prefix, item.value); chars += prefix.length + item.value.length;
    }
    bindings += namespaces.size; namespaceChars += chars;
    if (bindings > 512 || namespaceChars > 65536 || stack.length >= 256) throw new Error("DOCX metadata namespace/depth safety limit exceeded.");
    const qualify = (name: string, attribute = false) => {
      const parts = name.split(":"); if (parts.length > 2 || parts.some(part => !part)) throw new Error("DOCX metadata qualified name is invalid.");
      const prefix = parts.length === 2 ? parts[0] : "", local = parts.at(-1)!;
      if (prefix === "xml") return { uri: XML, local };
      if (!prefix && attribute) return { uri: "", local };
      let uri = namespaces.get(prefix);
      for (let n = stack.length - 1; uri === undefined && n >= 0; n--) uri = stack[n].namespaces.get(prefix);
      if (prefix && uri === undefined) throw new Error("DOCX metadata namespace prefix is undeclared.");
      return { uri: uri ?? "", local };
    };
    const element: Element = { ...qualify(parsed.name), name: parsed.name, attributes: new Map(), namespaces,
      namespaceChars: chars, parent: stack.at(-1), depth: stack.length + 1 };
    for (const item of parsed.attributes) if (item.name !== "xmlns" && !item.name.startsWith("xmlns:")) {
      const name = qualify(item.name, true), key = name.uri + "\0" + name.local;
      if (element.attributes.has(key)) throw new Error("DOCX metadata repeats an expanded attribute.");
      element.attributes.set(key, item.value);
    }
    if (!rootSeen) {
      if (element.uri !== rootUri || element.local !== rootName) throw new Error("DOCX optional metadata has the wrong root namespace or type.");
      rootSeen = true;
    }
    yield element;
    if (parsed.selfClosing) { bindings -= namespaces.size; namespaceChars -= chars; if (!stack.length) rootClosed = true; }
    else stack.push(element);
  }
  if (!rootSeen || !rootClosed || stack.length) throw new Error("DOCX optional metadata root is incomplete.");
}
