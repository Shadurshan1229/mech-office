import JSZip from "jszip";

/** Slides are measured in EMU: 914400 in an inch. This one is 16:9, 13.33 by 7.5 inches, like PowerPoint's. */
const WIDTH = 12192000;
const HEIGHT = 6858000;
const EDGE = 838200;
const INNER = WIDTH - 2 * EDGE;

const NS =
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const TREE = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';

type Box = [x: number, y: number, width: number, height: number];
type Holder = { type: string; idx?: number; name: string; prompt: string; box?: Box; size?: number; anchor?: "t" | "ctr" | "b"; muted?: boolean };

const TITLE_BOX: Box = [EDGE, 457200, INNER, 1143000];
const BODY_BOX: Box = [EDGE, 1828800, INNER, 4343400];
const HALF = (INNER - 304800) / 2;

/** A place on a layout that a slide fills. */
function holder(h: Holder, id: number): string {
  const place = h.box ? `<a:xfrm><a:off x="${h.box[0]}" y="${h.box[1]}"/><a:ext cx="${h.box[2]}" cy="${h.box[3]}"/></a:xfrm>` : "";
  const color = h.muted ? '<a:solidFill><a:schemeClr val="tx2"/></a:solidFill>' : "";
  const plain = h.type === "subTitle" || (h.type === "body" && h.size !== undefined);
  const style = h.size ? `<a:lstStyle><a:lvl1pPr${plain ? ' marL="0" indent="0"' : ""}>${plain ? "<a:buNone/>" : ""}<a:defRPr sz="${h.size * 100}">${color}</a:defRPr></a:lvl1pPr></a:lstStyle>` : "<a:lstStyle/>";
  const kind = `type="${h.type}"${h.idx === undefined ? "" : ` idx="${h.idx}"`}`;
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${h.name}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph ${kind}/></p:nvPr></p:nvSpPr><p:spPr>${place}</p:spPr><p:txBody><a:bodyPr${h.anchor ? ` anchor="${h.anchor}"` : ""}><a:normAutofit/></a:bodyPr>${style}<a:p><a:r><a:rPr lang="en-US"/><a:t>${h.prompt}</a:t></a:r></a:p></p:txBody></p:sp>`;
}

const title: Holder = { type: "title", name: "Title", prompt: "Click to add a title" };
const text = (idx: number, name: string, box?: Box): Holder => ({ type: "body", idx, name, prompt: "Click to add text", box });

const LAYOUTS: { name: string; type: string; holders: Holder[] }[] = [
  {
    name: "Title slide",
    type: "title",
    holders: [
      { type: "ctrTitle", name: "Title", prompt: "Click to add a title", box: [EDGE, 1524000, INNER, 2133600], size: 60, anchor: "b" },
      { type: "subTitle", idx: 1, name: "Subtitle", prompt: "Click to add a subtitle", box: [EDGE, 3886200, INNER, 1143000], size: 24, muted: true },
    ],
  },
  { name: "Title and text", type: "obj", holders: [title, text(1, "Text")] },
  {
    name: "Section",
    type: "secHead",
    holders: [
      { ...title, box: [EDGE, 1905000, INNER, 1905000], size: 48, anchor: "b" },
      { ...text(1, "Text", [EDGE, 3962400, INNER, 1143000]), size: 20, muted: true },
    ],
  },
  { name: "Two columns", type: "twoObj", holders: [title, text(1, "Left", [EDGE, BODY_BOX[1], HALF, BODY_BOX[3]]), text(2, "Right", [EDGE + HALF + 304800, BODY_BOX[1], HALF, BODY_BOX[3]])] },
  { name: "Title only", type: "titleOnly", holders: [title] },
  { name: "Blank", type: "blank", holders: [] },
];

const rels = (list: [type: string, target: string][]): string =>
  `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list
    .map(([type, target], i) => `<Relationship Id="rId${i + 1}" Type="${REL}/${type}" Target="${target}"/>`)
    .join("")}</Relationships>`;

const layoutXml = (l: (typeof LAYOUTS)[number]): string =>
  `${HEAD}<p:sldLayout ${NS} type="${l.type}" preserve="1"><p:cSld name="${l.name}"><p:spTree>${TREE}${l.holders.map((h, i) => holder(h, i + 2)).join("")}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`;

const LEVELS = [28, 24, 20, 18, 18];

function masterXml(): string {
  const level = (size: number, i: number) =>
    `<a:lvl${i + 1}pPr marL="${228600 + i * 457200}" indent="-228600" algn="l"><a:lnSpc><a:spcPct val="100000"/></a:lnSpc><a:spcBef><a:spcPts val="${i === 0 ? 1000 : 500}"/></a:spcBef><a:buFont typeface="Arial"/><a:buChar char="&#8226;"/><a:defRPr sz="${size * 100}"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/><a:cs typeface="+mn-cs"/></a:defRPr></a:lvl${i + 1}pPr>`;
  const ids = LAYOUTS.map((_, i) => `<p:sldLayoutId id="${2147483649 + i}" r:id="rId${i + 1}"/>`).join("");
  return `${HEAD}<p:sldMaster ${NS}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree>${TREE}${holder({ ...title, box: TITLE_BOX, anchor: "ctr" }, 2)}${holder(text(1, "Text", BODY_BOX), 3)}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst>${ids}</p:sldLayoutIdLst><p:txStyles><p:titleStyle><a:lvl1pPr algn="l"><a:lnSpc><a:spcPct val="90000"/></a:lnSpc><a:spcBef><a:spcPct val="0"/></a:spcBef><a:buNone/><a:defRPr sz="4000" b="1"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mj-lt"/><a:ea typeface="+mj-ea"/><a:cs typeface="+mj-cs"/></a:defRPr></a:lvl1pPr></p:titleStyle><p:bodyStyle>${LEVELS.map(level).join("")}</p:bodyStyle><p:otherStyle><a:defPPr><a:defRPr lang="en-US"/></a:defPPr><a:lvl1pPr marL="0" algn="l"><a:defRPr sz="1800"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/><a:cs typeface="+mn-cs"/></a:defRPr></a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>`;
}

/** Colours of a new presentation (Figma 77:1029). They are part of the document, not of the app. */
const COLORS: [name: string, rgb: string][] = [
  ["dk1", "1C1917"], ["lt1", "FFFFFF"], ["dk2", "78716C"], ["lt2", "FAF3F0"],
  ["accent1", "FF5C27"], ["accent2", "1C1917"], ["accent3", "2ECC71"], ["accent4", "3B8FD9"], ["accent5", "8F817A"], ["accent6", "B8370C"],
  ["hlink", "B8370C"], ["folHlink", "78716C"],
];

function themeXml(): string {
  const fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
  const font = '<a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/>';
  const line = (w: number) => `<a:ln w="${w}" cap="flat" cmpd="sng" algn="ctr">${fill}<a:prstDash val="solid"/></a:ln>`;
  const effect = "<a:effectStyle><a:effectLst/></a:effectStyle>";
  return `${HEAD}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="MECH"><a:themeElements><a:clrScheme name="MECH">${COLORS.map(([n, c]) => `<a:${n}><a:srgbClr val="${c}"/></a:${n}>`).join("")}</a:clrScheme><a:fontScheme name="MECH"><a:majorFont>${font}</a:majorFont><a:minorFont>${font}</a:minorFont></a:fontScheme><a:fmtScheme name="MECH"><a:fillStyleLst>${fill.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${line(6350)}${line(12700)}${line(19050)}</a:lnStyleLst><a:effectStyleLst>${effect.repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${fill.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;
}

/** The first slide: the places of the title layout, still empty. */
function slideXml(): string {
  const places = LAYOUTS[0]!.holders
    .map(
      (h, i) =>
        `<p:sp><p:nvSpPr><p:cNvPr id="${i + 2}" name="${h.name}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="${h.type}"${h.idx === undefined ? "" : ` idx="${h.idx}"`}/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="en-US"/></a:p></p:txBody></p:sp>`,
    )
    .join("");
  return `${HEAD}<p:sld ${NS}><p:cSld><p:spTree>${TREE}${places}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
}

/** An empty presentation with one title slide and six layouts. */
export async function blankDeck(): Promise<Uint8Array> {
  const zip = new JSZip();
  const main = "application/vnd.openxmlformats-officedocument.presentationml";
  const parts: [path: string, type: string][] = [
    ["/ppt/presentation.xml", `${main}.presentation.main+xml`],
    ["/ppt/slideMasters/slideMaster1.xml", `${main}.slideMaster+xml`],
    ...LAYOUTS.map((_, i): [string, string] => [`/ppt/slideLayouts/slideLayout${i + 1}.xml`, `${main}.slideLayout+xml`]),
    ["/ppt/slides/slide1.xml", `${main}.slide+xml`],
    ["/ppt/theme/theme1.xml", "application/vnd.openxmlformats-officedocument.theme+xml"],
  ];
  zip.file(
    "[Content_Types].xml",
    `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${parts.map(([p, t]) => `<Override PartName="${p}" ContentType="${t}"/>`).join("")}</Types>`,
  );
  zip.file("_rels/.rels", rels([["officeDocument", "ppt/presentation.xml"]]));
  zip.file(
    "ppt/presentation.xml",
    `${HEAD}<p:presentation ${NS} saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst><p:sldId id="256" r:id="rId2"/></p:sldIdLst><p:sldSz cx="${WIDTH}" cy="${HEIGHT}"/><p:notesSz cx="${HEIGHT}" cy="9144000"/></p:presentation>`,
  );
  zip.file("ppt/_rels/presentation.xml.rels", rels([["slideMaster", "slideMasters/slideMaster1.xml"], ["slide", "slides/slide1.xml"], ["theme", "theme/theme1.xml"]]));
  zip.file("ppt/slideMasters/slideMaster1.xml", masterXml());
  zip.file("ppt/slideMasters/_rels/slideMaster1.xml.rels", rels([...LAYOUTS.map((_, i): [string, string] => ["slideLayout", `../slideLayouts/slideLayout${i + 1}.xml`]), ["theme", "../theme/theme1.xml"]]));
  LAYOUTS.forEach((l, i) => {
    zip.file(`ppt/slideLayouts/slideLayout${i + 1}.xml`, layoutXml(l));
    zip.file(`ppt/slideLayouts/_rels/slideLayout${i + 1}.xml.rels`, rels([["slideMaster", "../slideMasters/slideMaster1.xml"]]));
  });
  zip.file("ppt/slides/slide1.xml", slideXml());
  zip.file("ppt/slides/_rels/slide1.xml.rels", rels([["slideLayout", "../slideLayouts/slideLayout1.xml"]]));
  zip.file("ppt/theme/theme1.xml", themeXml());
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}
