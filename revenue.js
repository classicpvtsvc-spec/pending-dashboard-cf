/**
 * REVENUE REPORT MODULE (popup only - nothing is added to the dashboard page itself)
 *
 *  Top-bar "Revenue Report" button (Admin, and Managers who have the Monthly Branch Target access).
 *  Current month  : the Repair Revenue + Counter Sale data that is already saved online for the Monthly Target dashboard.
 *  Previous year  : the user attaches the same-month Repair Revenue and Counter Sale files in the popup (used in this browser only, never uploaded).
 *  Result         : one Excel file with the sheets  BRANCH WISE DAILY, BRAND WISE DAILY, DAILY SALES&COLL, DAILY PARTS SALE DATA,
 *                   REPAIR REVENUE, Counter Sale Report, lookup  (Branch / Brand / Parts sheets use live Excel formulas over the two data sheets; DAILY SALES&COLL holds the values only).
 *
 *  Rule: Counter Sale credit lines (minus value) that carry an invoice date BEFORE the report month are counted on the 1st day of the month.
 *
 * Uses from target.js (read only): repairRows, counterRows, mtReadTable, mtBuildRows.   Uses from app.js: currentUser, hasPerm.
 * The .xlsx file is written by this file itself (no extra library, nothing is loaded from the internet).
 */
(function () {
    'use strict';

    const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const pad = n => String(n).padStart(2, '0');

    /* ==========================================================================
       LOOKUP TABLES (same content as the "lookup" sheet of the report)
       ========================================================================== */
    const BRANCH_LOOKUP = [   // Branch CD -> Branch Name
        [100, 'Khumra'], [9340, 'Jeddah'], [9341, 'Tabuke'], [9343, 'Makkah'], [9344, 'Khamis'], [9345, 'Jizan'], [9347, 'Yanbu'],
        [9348, 'Madinah'], [9353, 'Taif'], [9540, 'Riyadh'], [9550, 'Qassim'], [9740, 'Khobar'], [9741, 'Hassa'], [9743, 'Al Kharj'],
        [9745, 'Khobar'], [9742, 'Khobar']
    ];
    const BRAND_LOOKUP = [    // Brand Code, Brand Name (any other code is "Others")
        [1, 'LG'], [2, 'Others'], [3, 'Others'], [17, 'Others'], [18, 'Others'], [19, 'Others'], [20, 'Others'], [21, 'Others'],
        [22, 'Others'], [23, 'Others'], [24, 'Others'], [25, 'Others'], [26, 'Others'], [27, 'Others'], [28, 'AUX'], [29, 'Others'],
        [30, 'Others'], [31, 'RHEEM'], [32, 'HISENSE'], [33, 'SAMSUNG'], [34, 'XIAOMI']
    ];
    const WARRANTY_LOOKUP = [ // Warranty code, Warranty type, Sales category (-> "Warranty" column), Main category (-> "INCO" column)
        ['AW', 'Aux Warranty', 'Bank-T', 'COLL'], ['v', 'Customer Damaged & NAR', 'OW', 'COLL'], ['K', 'Dealer Warranty', 'SVC-W', 'S&C'],
        ['EW', 'Extra Warranty', 'OFFSET', 'S&C'], ['HW', 'Hisense Warranty', 'Bank-T', 'COLL'], ['I', 'In Warranty', 'SVC-W', 'S&C'],
        ['O', 'Out Of Warranty', 'OW', 'COLL'], ['Q', 'PRO-AV WARRANTY', 'SVC-W', 'S&C'], ['R', 'Retail Extended Warranty', 'SVC-W', 'S&C'],
        ['RW', 'Rheem Warranty', 'Bank-T', 'COLL'], ['SE', 'SAMSUNG EXTENDED WARRANTY', 'OW', 'COLL'], ['sw', 'Samsung Warranty', 'OFFSET', 'S&C'],
        ['A', 'Service Warranty', 'SVC-W', 'S&C'], ['XW', 'Xiaomi Warranty', 'Bank-T', 'COLL'], ['CP', 'Closed by phone', 'SVC-W', 'S&C'],
        ['x', 'disposal after 3 months', 'SVC-W', 'S&C']
    ];
    const BRANCH_ROWS = ['Al Kharj', 'Hassa', 'Jeddah', 'Jizan', 'Khamis', 'Khobar', 'Madinah', 'Makkah', 'Qassim', 'Riyadh', 'Tabuke', 'Taif', 'Yanbu'];
    const BRAND_ROWS = ['LG', 'SAMSUNG', 'HISENSE', 'AUX', 'RHEEM', 'XIAOMI', 'Others'];

    const branchByCode = {}; BRANCH_LOOKUP.forEach(b => { branchByCode[String(b[0])] = b[1]; });
    const brandByCode = {};  BRAND_LOOKUP.forEach(b => { brandByCode[String(b[0])] = { name: b[1], group: b[1] }; });
    /** BRAND_CD as a plain number text: "01", "1.0", " 1 " or a code with hidden characters all become "1". Text that has no digits is returned as it is. */
    const brandKey = v => {
        const t = String(v === undefined || v === null ? '' : v).replace(/[\u200B-\u200F\u202A-\u202E\uFEFF\u00A0]/g, ' ').trim();
        const m = /^\D*(\d+)(?:\.0*)?\D*$/.exec(t);
        return m ? String(parseInt(m[1], 10)) : t;
    };
    const brandByName = {}; BRAND_LOOKUP.forEach(b => { brandByName[b[1].toLowerCase()] = b[1]; });
    /** Brand name of a BRAND_CD: the table above; a code that is not listed is counted under Others; no code = no brand. */
    const brandOf = v => {
        const k = brandKey(v);
        if (k === '') return null;
        const hit = brandByCode[k];
        if (hit) return hit;
        const nm = brandByName[k.toLowerCase()];               // the sheet already holds the brand name instead of the code
        return nm ? { name: nm, group: nm } : { name: 'Others', group: 'Others' };
    };
    const warrByCode = {};   WARRANTY_LOOKUP.forEach(w => { warrByCode[w[0].toUpperCase()] = { type: w[1], cat: w[2], main: w[3] }; });

    /* ==========================================================================
       DATES
       ========================================================================== */
    const dim = (y, m) => new Date(y, m, 0).getDate();
    const serial = iso => { const p = iso.split('-'); return Math.round((Date.UTC(+p[0], +p[1] - 1, +p[2]) - Date.UTC(1899, 11, 30)) / 86400000); };
    const monthOf = iso => iso.slice(0, 7);
    const fmtDay = iso => { const p = iso.split('-'); return `${p[2]}-${MON[+p[1] - 1]}-${p[0]}`; };
    const monthLabel = ym => `${MON[+ym.slice(5, 7) - 1]} ${ym.slice(0, 4)}`;
    const prevYearMonth = ym => `${+ym.slice(0, 4) - 1}-${ym.slice(5, 7)}`;
    /** same day one year earlier (29-Feb -> 28-Feb) */
    function prevYearDay(iso) {
        const y = +iso.slice(0, 4) - 1, m = +iso.slice(5, 7), d = Math.min(+iso.slice(8, 10), dim(y, m));
        return `${y}-${pad(m)}-${pad(d)}`;
    }

    /* ==========================================================================
       DATA PREPARATION
       ========================================================================== */
    /** Repair rows of one month, with the same look-ups the report sheet does. */
    function prepRepair(rows, ym) {
        const out = [];
        (rows || []).forEach(r => {
            if (!r || !r.date || monthOf(r.date) !== ym) return;
            const w = warrByCode[String(r.w || '').toUpperCase()] || null;
            const br = brandOf(r.b);
            out.push({
                date: r.date, amt: +r.amt || 0, code: String(r.code), brCode: r.b == null ? '' : brandKey(r.b), wcode: r.w || '',
                wtype: r.wt || (w ? w.type : ''),
                inco: w ? w.main : '', cat: w ? w.cat : '',
                branch: branchByCode[String(r.code)] || '',
                brand: br ? br.name : '', group: br ? br.group : '',
                invDate: r.date
            });
        });
        return out;
    }

    /** Counter rows of one month. A credit (minus) line with an invoice date before the month is counted on the 1st day of the month. */
    function prepCounter(rows, ym) {
        const first = ym + '-01';
        const out = []; let creditN = 0, creditAmt = 0;
        (rows || []).forEach(r => {
            if (!r || !r.date) return;
            let date = r.date;
            if (r.date < first && (+r.amt || 0) < 0) { date = first; creditN++; creditAmt += +r.amt; }
            else if (monthOf(r.date) !== ym) return;
            const br = brandOf(r.b);
            const amt = +r.amt || 0;
            const cost = r.cost === undefined || r.cost === null ? 0 : +r.cost || 0;
            out.push({
                date: date, amt: amt, cost: cost, code: String(r.code), brCode: r.b == null ? '' : brandKey(r.b),
                branch: branchByCode[String(r.code)] || '', brand: br ? br.name : '', group: br ? br.group : '',
                margin: cost < 0 ? 0 : amt - cost, invDate: r.date
            });
        });
        return { rows: out, creditN: creditN, creditAmt: creditAmt };
    }

    const eq = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();     // SUMIFS compares text without case

    /** Pre-sorts one side (repair + counter of one month) by date so the cached values below are quick. */
    function indexSide(rep, cnt) {
        const rd = new Map(), cd = new Map();
        rep.forEach(r => { if (!rd.has(r.date)) rd.set(r.date, []); rd.get(r.date).push(r); });
        cnt.forEach(c => { if (!cd.has(c.date)) cd.set(c.date, []); cd.get(c.date).push(c); });
        return { rd: rd, cd: cd };
    }
    /** Total sales of a day (every repair invoice + counter sale, branch code 100 left out) - same as the SUMIFS formulas. */
    function sales(ix, date, f) {
        let t = 0;
        (ix.rd.get(date) || []).forEach(r => { if (!f || f.rep(r)) t += r.amt; });
        (ix.cd.get(date) || []).forEach(c => { if (c.code !== '100' && (!f || f.cnt(c))) t += c.amt; });
        return t;
    }
    /** Cash collection of a day (repair lines whose INCO is COLL + every counter sale). */
    function coll(ix, date, f) {
        let t = 0;
        (ix.rd.get(date) || []).forEach(r => { if (r.inco.indexOf('COLL') >= 0 && (!f || f.rep(r))) t += r.amt; });
        (ix.cd.get(date) || []).forEach(c => { if (c.code !== '100' && (!f || f.cnt(c))) t += c.amt; });
        return t;
    }
    function partsSum(ix, date, group, key) {
        let t = 0;
        (ix.cd.get(date) || []).forEach(c => { if (c.code !== '100' && eq(c.group, group)) t += c[key]; });
        return t;
    }

    /* ==========================================================================
       MINIMAL .XLSX WRITER (styles, merged cells, formulas with cached values, drop-down list, conditional format)
       ========================================================================== */
    const xmlEsc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
    const colName = n => { let s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
    const colNum = s => s.split('').reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0);
    const addr = (r, c) => colName(c) + r;
    const BUILTIN_NF = { 'General': 0, '0%': 9, '#,##0': 3, '0.00': 2 };

    class Styles {
        constructor() {
            this.fonts = []; this.fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
            this.borders = []; this.nfs = []; this.xfs = []; this.map = new Map(); this.dxfs = [];
            this.get({});                                   // style 0 = default
        }
        idx(arr, xml) { const i = arr.indexOf(xml); if (i >= 0) return i; arr.push(xml); return arr.length - 1; }
        get(spec) {
            const key = JSON.stringify(spec);
            if (this.map.has(key)) return this.map.get(key);
            const f = spec.font || {};
            const fontXml = '<font>' + (f.b ? '<b/>' : '') + `<sz val="${f.sz || 11}"/>` + `<color rgb="FF${f.color || '000000'}"/>` + `<name val="${f.name || 'Aptos Narrow'}"/><family val="2"/></font>`;
            const fillId = spec.fill ? this.idx(this.fills, `<fill><patternFill patternType="solid"><fgColor rgb="FF${spec.fill}"/><bgColor indexed="64"/></patternFill></fill>`) : 0;
            const b = spec.border || {};
            const side = (n, st) => st ? `<${n} style="${st}"><color rgb="FF000000"/></${n}>` : `<${n}/>`;
            const borderXml = '<border>' + side('left', b.l) + side('right', b.r) + side('top', b.t) + side('bottom', b.b) + '<diagonal/></border>';
            let nfId = 0;
            if (spec.nf && spec.nf !== 'General') {
                if (BUILTIN_NF[spec.nf] !== undefined) nfId = BUILTIN_NF[spec.nf];
                else { let i = this.nfs.indexOf(spec.nf); if (i < 0) { this.nfs.push(spec.nf); i = this.nfs.length - 1; } nfId = 164 + i; }
            }
            const a = spec.al || {};
            const alXml = (a.h || a.v || a.wrap) ? `<alignment${a.h ? ` horizontal="${a.h}"` : ''}${a.v ? ` vertical="${a.v}"` : ''}${a.wrap ? ' wrapText="1"' : ''}/>` : '';
            const xf = `<xf numFmtId="${nfId}" fontId="${this.idx(this.fonts, fontXml)}" fillId="${fillId}" borderId="${this.idx(this.borders, borderXml)}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"${alXml ? ' applyAlignment="1">' + alXml + '</xf>' : '/>'}`;
            this.xfs.push(xf);
            const id = this.xfs.length - 1;
            this.map.set(key, id);
            return id;
        }
        xml() {
            return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
                (this.nfs.length ? `<numFmts count="${this.nfs.length}">${this.nfs.map((n, i) => `<numFmt numFmtId="${164 + i}" formatCode="${xmlEsc(n)}"/>`).join('')}</numFmts>` : '') +
                `<fonts count="${this.fonts.length}">${this.fonts.join('')}</fonts>` +
                `<fills count="${this.fills.length}">${this.fills.join('')}</fills>` +
                `<borders count="${this.borders.length}">${this.borders.join('')}</borders>` +
                '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
                `<cellXfs count="${this.xfs.length}">${this.xfs.join('')}</cellXfs>` +
                '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
                '<dxfs count="1"><dxf><font><color rgb="FFFF0000"/></font></dxf></dxfs></styleSheet>';
        }
    }

    class Sheet {
        constructor(book, name, opt) {
            this.book = book; this.name = name; this.opt = opt || {};
            this.rows = new Map(); this.merges = []; this.heights = {}; this.cf = []; this.dv = [];
        }
        /** value: number | string | Date-serial via {d:serial} | {f:'formula', v:cached}  ;  style: spec for Styles.get */
        set(r, c, value, style) {
            if (!this.rows.has(r)) this.rows.set(r, new Map());
            this.rows.get(r).set(c, { v: value, s: this.book.styles.get(style || {}), spec: style || {} });
        }
        style(r, c, style) { this.set(r, c, null, style); }
        merge(ref) { this.merges.push(ref); }
        xml() {
            const sst = this.book.sst, o = this.opt;
            let maxR = 1, maxC = 1;
            this.rows.forEach((cols, r) => { maxR = Math.max(maxR, r); cols.forEach((_, c) => { maxC = Math.max(maxC, c); }); });
            let x = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">';
            if (o.tab) x += `<sheetPr><tabColor rgb="FF${o.tab}"/></sheetPr>`;
            x += `<dimension ref="A1:${addr(maxR, maxC)}"/>`;
            x += `<sheetViews><sheetView${o.grid === false ? ' showGridLines="0"' : ''}${o.first ? ' tabSelected="1"' : ''} workbookViewId="0">`;
            if (o.freeze) {
                const m = /^([A-Z]+)(\d+)$/.exec(o.freeze), xs = colNum(m[1]) - 1, ys = +m[2] - 1;
                x += `<pane${xs ? ` xSplit="${xs}"` : ''}${ys ? ` ySplit="${ys}"` : ''} topLeftCell="${o.freeze}" activePane="${xs && ys ? 'bottomRight' : (ys ? 'bottomLeft' : 'topRight')}" state="frozen"/>`;
            }
            x += '</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>';
            if (o.widths) {
                x += '<cols>' + Object.keys(o.widths).sort((a, b) => colNum(a) - colNum(b)).map(k => `<col min="${colNum(k)}" max="${colNum(k)}" width="${o.widths[k]}" customWidth="1"/>`).join('') + '</cols>';
            }
            x += '<sheetData>';
            const rowNums = Array.from(new Set(Array.from(this.rows.keys()).concat(Object.keys(this.heights).map(Number)))).sort((a, b) => a - b);
            rowNums.forEach(r => {
                const h = this.heights[r];
                x += `<row r="${r}"${h ? ` ht="${h}" customHeight="1"` : ''}>`;
                const cols = this.rows.get(r);
                if (cols) Array.from(cols.keys()).sort((a, b) => a - b).forEach(c => {
                    const cell = cols.get(c), v = cell.v, ref = addr(r, c);
                    if (v === null || v === undefined || v === '') x += `<c r="${ref}" s="${cell.s}"/>`;
                    else if (typeof v === 'number') x += isFinite(v) ? `<c r="${ref}" s="${cell.s}"><v>${v}</v></c>` : `<c r="${ref}" s="${cell.s}"/>`;
                    else if (typeof v === 'string') x += `<c r="${ref}" s="${cell.s}" t="s"><v>${sst.add(v)}</v></c>`;
                    else if (v.d !== undefined) x += `<c r="${ref}" s="${cell.s}"><v>${v.d}</v></c>`;
                    else if (v.f !== undefined) {
                        const f = xmlEsc(String(v.f).replace(/^=/, ''));
                        if (typeof v.v === 'string') x += `<c r="${ref}" s="${cell.s}" t="str"><f>${f}</f><v>${xmlEsc(v.v)}</v></c>`;
                        else x += `<c r="${ref}" s="${cell.s}"><f>${f}</f>${v.v === undefined || v.v === null ? '' : `<v>${v.v}</v>`}</c>`;
                    } else x += `<c r="${ref}" s="${cell.s}"/>`;
                });
                x += '</row>';
            });
            x += '</sheetData>';
            if (this.merges.length) x += `<mergeCells count="${this.merges.length}">${this.merges.map(m => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>`;
            this.cf.forEach((ref, i) => { x += `<conditionalFormatting sqref="${ref}"><cfRule type="cellIs" dxfId="0" priority="${i + 1}" operator="lessThan"><formula>0</formula></cfRule></conditionalFormatting>`; });
            if (this.dv.length) x += `<dataValidations count="${this.dv.length}">${this.dv.map(d => `<dataValidation type="list" allowBlank="1" showInputMessage="1" showErrorMessage="1" sqref="${d.ref}"><formula1>${xmlEsc(d.list)}</formula1></dataValidation>`).join('')}</dataValidations>`;
            x += '<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/></worksheet>';
            return x;
        }
    }

    class Book {
        constructor() {
            this.styles = new Styles(); this.sheets = [];
            const list = [], map = new Map();
            this.sst = { add: s => { if (!map.has(s)) { map.set(s, list.length); list.push(s); } return map.get(s); }, list: list };
        }
        addSheet(name, opt) { const s = new Sheet(this, name, Object.assign({ first: this.sheets.length === 0 }, opt)); this.sheets.push(s); return s; }
        async bytes() {
            const enc = new TextEncoder();
            const files = [];
            const sheetXml = this.sheets.map(s => s.xml());        // builds the shared strings + styles first
            files.push(['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
                this.sheets.map((s, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') +
                '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>']);
            files.push(['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>']);
            files.push(['xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView xWindow="0" yWindow="0" windowWidth="28800" windowHeight="15000" activeTab="0"/></bookViews><sheets>' +
                this.sheets.map((s, i) => `<sheet name="${xmlEsc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') + '</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>']);
            files.push(['xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
                this.sheets.map((s, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') +
                `<Relationship Id="rId${this.sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId${this.sheets.length + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>`]);
            files.push(['xl/styles.xml', this.styles.xml()]);
            files.push(['xl/sharedStrings.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${this.sst.list.length}" uniqueCount="${this.sst.list.length}">${this.sst.list.map(s => `<si><t xml:space="preserve">${xmlEsc(s)}</t></si>`).join('')}</sst>`]);
            sheetXml.forEach((x, i) => files.push([`xl/worksheets/sheet${i + 1}.xml`, x]));
            return zip(files.map(f => ({ name: f[0], data: enc.encode(f[1]) })));
        }
    }

    /* ---- zip (deflate when the browser can, otherwise stored) ---- */
    const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
    function crc32(u8) { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
    async function deflateRaw(u8) {
        if (typeof CompressionStream === 'undefined') return null;
        try {
            const cs = new CompressionStream('deflate-raw'), w = cs.writable.getWriter();
            w.write(u8); w.close();
            return new Uint8Array(await new Response(cs.readable).arrayBuffer());
        } catch (e) { return null; }
    }
    async function zip(entries) {
        const enc = new TextEncoder(), parts = [], central = [];
        let offset = 0;
        const now = new Date();
        const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
        const dosDate = ((Math.max(now.getFullYear(), 1980) - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
        for (const e of entries) {
            const name = enc.encode(e.name), crc = crc32(e.data);
            let comp = await deflateRaw(e.data), method = 8;
            if (!comp || comp.length >= e.data.length) { comp = e.data; method = 0; }
            const lh = new DataView(new ArrayBuffer(30));
            lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, method, true);
            lh.setUint16(10, dosTime, true); lh.setUint16(12, dosDate, true); lh.setUint32(14, crc, true);
            lh.setUint32(18, comp.length, true); lh.setUint32(22, e.data.length, true); lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
            parts.push(new Uint8Array(lh.buffer), name, comp);
            const ch = new DataView(new ArrayBuffer(46));
            ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, method, true);
            ch.setUint16(12, dosTime, true); ch.setUint16(14, dosDate, true); ch.setUint32(16, crc, true);
            ch.setUint32(20, comp.length, true); ch.setUint32(24, e.data.length, true); ch.setUint16(28, name.length, true);
            ch.setUint32(42, offset, true);
            central.push(new Uint8Array(ch.buffer), name);
            offset += 30 + name.length + comp.length;
        }
        let csize = 0; central.forEach(p => { csize += p.length; });
        const end = new DataView(new ArrayBuffer(22));
        end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true);
        end.setUint32(12, csize, true); end.setUint32(16, offset, true);
        const all = parts.concat(central, [new Uint8Array(end.buffer)]);
        let total = 0; all.forEach(p => { total += p.length; });
        const out = new Uint8Array(total); let o = 0;
        all.forEach(p => { out.set(p, o); o += p.length; });
        return out;
    }

    /* ==========================================================================
       REPORT SHEETS
       ========================================================================== */
    const C = { title: '47D45A', lightGreen: 'D9F2D0', lightBlue: 'DCEAF7', navy: '215F9A', grey: 'F2F2F2', yellow: 'FFFF00', white: 'FFFFFF', black: '000000', blue1: 'C1E5F5' };
    const RR = "'REPAIR REVENUE'", CS = "'Counter Sale Report'";

    function buildBook(m) {
        const book = new Book();
        const T = (sz, extra) => Object.assign({ font: { sz: sz, b: true, color: C.white }, fill: C.title, al: { h: 'center', v: 'center' } }, extra);
        const bd = (st) => ({ l: st, r: st, t: st, b: st });
        const hdr = (fillC, sz) => ({ font: { sz: sz || 12, b: true, color: C.navy }, fill: fillC, border: bd('thin'), al: { h: 'center', v: 'center', wrap: true } });
        const body = (nf, sz, color) => ({ font: { sz: sz || 11, color: color || C.black }, nf: nf, border: bd('thin'), al: { h: 'center' } });
        const total = (nf, sz) => ({ font: { sz: sz || 12, b: true, color: C.navy }, fill: C.lightGreen, nf: nf, border: bd('thin'), al: { h: 'center', v: 'center' } });
        const D = s => ({ d: s });
        const mFirst = m.ym + '-01';
        const prevDate = m.prevDate, curDate = m.curDate;

        /* ---- shared by BRANCH WISE and BRAND WISE ---- */
        const dailyKeySheet = (name, title, items, which) => {
            const ws = book.addSheet(name, { grid: true, widths: { A: 16, B: 13, C: 13, D: 15, E: 15, F: 15, G: 13, H: 9, I: 13, J: 9, K: 4, L: 14, M: 13 } });
            ws.heights[1] = 42; ws.heights[2] = 24; ws.heights[3] = 20;
            ws.set(1, 1, title, T(20)); for (let c = 2; c <= 6; c++) ws.style(1, c, T(20)); ws.merge('A1:F1');
            ws.set(1, 7, 'Increase/(Decrease)', T(20)); for (let c = 8; c <= 10; c++) ws.style(1, c, T(20)); ws.merge('G1:J1');
            ws.set(2, 1, 'Date', hdr(C.lightGreen));
            ws.set(2, 2, 'Total Sales', hdr(C.lightBlue)); ws.style(2, 3, hdr(C.lightBlue)); ws.merge('B2:C2');
            ws.set(2, 4, 'Cash Collection (Inc. VAT)', hdr(C.lightBlue)); ws.style(2, 5, hdr(C.lightBlue)); ws.merge('D2:E2');
            ws.set(2, 6, 'Collection Exc. VAT (C.Y.)', hdr(C.grey)); ws.style(3, 6, hdr(C.grey)); ws.merge('F2:F3');
            ws.set(2, 7, 'Sales Difference', hdr(C.lightBlue)); ws.style(2, 8, hdr(C.lightBlue)); ws.merge('G2:H2');
            ws.set(2, 9, 'Collection Difference', hdr(C.lightBlue)); ws.style(2, 10, hdr(C.lightBlue)); ws.merge('I2:J2');
            ws.set(2, 12, 'Previous date'); ws.set(2, 13, D(serial(prevDate)), { font: { sz: 12, b: true }, fill: C.lightGreen, nf: 'mm-dd-yy', border: bd('medium'), al: { h: 'center' } });
            ws.set(3, 12, 'Current Date'); ws.set(3, 13, D(serial(curDate)), { font: { sz: 12, b: true }, fill: C.yellow, nf: 'mm-dd-yy', border: bd('medium'), al: { h: 'center' } });
            const yel = nf => ({ font: { sz: 12, b: true, color: C.black }, fill: nf === 'd-mmm' ? C.yellow : undefined, nf: nf, border: bd('thin'), al: { h: 'center' } });
            ws.set(3, 1, { f: 'M2', v: serial(prevDate) }, yel('d-mmm'));
            ws.set(3, 2, { f: 'M2', v: serial(prevDate) }, { font: { sz: 12, b: true, color: '501649' }, nf: 'yyyy', border: bd('thin'), al: { h: 'center' } });
            ws.set(3, 3, { f: 'M3', v: serial(curDate) }, { font: { sz: 12, b: true, color: '501649' }, nf: 'yyyy', border: bd('thin'), al: { h: 'center' } });
            ws.set(3, 4, { f: 'M2', v: serial(prevDate) }, { font: { sz: 12, b: true, color: '501649' }, nf: 'yyyy', border: bd('thin'), al: { h: 'center' } });
            ws.set(3, 5, { f: 'M3', v: serial(curDate) }, { font: { sz: 12, b: true, color: '501649' }, nf: 'yyyy', border: bd('thin'), al: { h: 'center' } });
            ['AMT', '%', 'AMT', '%'].forEach((t, i) => ws.set(3, 7 + i, t, { font: { sz: 12, b: true, color: C.navy }, border: bd('thin'), al: { h: 'center' } }));

            const first = 5, last = 4 + items.length;
            const crit = r => which === 'branch'
                ? { rep: `${RR}!$D:$D,$A${r}`, cnt: `${CS}!$B:$B,$A${r}` }
                : { rep: `${RR}!$C:$C,$A${r}`, cnt: `${CS}!$C:$C,$A${r}` };
            const fml = (r, dateCell, collOnly) => {
                const k = crit(r);
                return `SUMIFS(${RR}!$L:$L,${RR}!$F:$F,${dateCell}${collOnly ? `,${RR}!$A:$A,"*COLL*"` : ''},${k.rep})+SUMIFS(${CS}!$K:$K,${CS}!$G:$G,${dateCell},${CS}!$H:$H,"<>100",${k.cnt})`;
            };
            const filt = name => which === 'branch'
                ? { rep: r => eq(r.branch, name), cnt: c => eq(c.branch, name) }
                : { rep: r => eq(r.group, name), cnt: c => eq(c.group, name) };

            let sB = 0, sC = 0, sD = 0, sE = 0, sF = 0;
            items.forEach((name, i) => {
                const r = first + i, f = filt(name);
                const B = sales(m.prev, prevDate, f), Cc = sales(m.cur, curDate, f), Dd = coll(m.prev, prevDate, f), E = coll(m.cur, curDate, f), F = E / 1.15;
                sB += B; sC += Cc; sD += Dd; sE += E; sF += F;
                ws.set(r, 1, name, body('General'));
                ws.set(r, 2, { f: fml(r, '$M$2', false), v: B }, body('#,##0'));
                ws.set(r, 3, { f: fml(r, '$M$3', false), v: Cc }, body('#,##0'));
                ws.set(r, 4, { f: fml(r, '$M$2', true), v: Dd }, body('#,##0'));
                ws.set(r, 5, { f: fml(r, '$M$3', true), v: E }, body('#,##0'));
                ws.set(r, 6, { f: `E${r}/1.15`, v: F }, body('#,##0'));
                ws.set(r, 7, { f: `C${r}-B${r}`, v: Cc - B }, body('#,##0'));
                ws.set(r, 8, { f: `IFERROR(G${r}/B${r},1)`, v: B ? (Cc - B) / B : 1 }, body('0%'));
                ws.set(r, 9, { f: `E${r}-D${r}`, v: E - Dd }, body('#,##0'));
                ws.set(r, 10, { f: `IFERROR(I${r}/D${r},1)`, v: Dd ? (E - Dd) / Dd : 1 }, body('0%'));
            });
            ws.set(4, 1, 'TOTAL', total('General'));
            [['B', 2, sB], ['C', 3, sC], ['D', 4, sD], ['E', 5, sE], ['F', 6, sF]].forEach(a => ws.set(4, a[1], { f: `SUM(${a[0]}${first}:${a[0]}${last})`, v: a[2] }, total('#,##0')));
            ws.set(4, 7, { f: 'C4-B4', v: sC - sB }, total('#,##0'));
            ws.set(4, 8, { f: 'IFERROR(G4/B4,0)', v: sB ? (sC - sB) / sB : 0 }, total('0%'));
            ws.set(4, 9, { f: 'E4-D4', v: sE - sD }, total('#,##0'));
            ws.set(4, 10, { f: 'IFERROR(I4/D4,0)', v: sD ? (sE - sD) / sD : 0 }, total('0%'));
            ws.cf.push(`G4:J${last}`);
            ws.pic = [last, 10];
            return ws;
        };
        dailyKeySheet('BRANCH WISE DAILY', 'Branch wise Daily Sales & Collection ', BRANCH_ROWS, 'branch');
        dailyKeySheet('BRAND WISE DAILY', 'Brand wise Daily Sales & Collection ', BRAND_ROWS, 'brand');

        /* ---- DAILY SALES&COLL (values only, Previous Yr / Current Yr side by side, only the dates up to the report date; same look as BRANCH WISE DAILY) ---- */
        {
            const ws = book.addSheet('DAILY SALES&COLL', { grid: true, freeze: 'A5', widths: { A: 16, B: 14, C: 14, D: 15, E: 15, F: 15, G: 13, H: 9, I: 13, J: 9 } });
            ws.heights[1] = 42; ws.heights[2] = 24; ws.heights[3] = 20;
            ws.set(1, 1, 'All Regions Daily Sales & Collection ', T(20)); for (let c = 2; c <= 6; c++) ws.style(1, c, T(20)); ws.merge('A1:F1');
            ws.set(1, 7, 'Increase/(Decrease)', T(20)); for (let c = 8; c <= 10; c++) ws.style(1, c, T(20)); ws.merge('G1:J1');
            ws.set(2, 1, 'Date', hdr(C.lightGreen)); ws.style(3, 1, hdr(C.lightGreen)); ws.merge('A2:A3');
            ws.set(2, 2, 'Total Sales', hdr(C.lightBlue)); ws.style(2, 3, hdr(C.lightBlue)); ws.merge('B2:C2');
            ws.set(2, 4, 'Cash Collection (Inc. VAT)', hdr(C.lightBlue)); ws.style(2, 5, hdr(C.lightBlue)); ws.merge('D2:E2');
            ws.set(2, 6, 'Collection Exc. VAT (C.Y.)', hdr(C.grey)); ws.style(3, 6, hdr(C.grey)); ws.merge('F2:F3');
            ws.set(2, 7, 'Sales Difference', hdr(C.lightBlue)); ws.style(2, 8, hdr(C.lightBlue)); ws.merge('G2:H2');
            ws.set(2, 9, 'Collection Difference', hdr(C.lightBlue)); ws.style(2, 10, hdr(C.lightBlue)); ws.merge('I2:J2');
            ['Previous Yr', 'Current Yr', 'Previous Yr', 'Current Yr'].forEach((t, i) => ws.set(3, 2 + i, t, { font: { sz: 12, b: true, color: C.navy }, fill: C.lightBlue, border: bd('thin'), al: { h: 'center' } }));
            ['AMT', '%', 'AMT', '%'].forEach((t, i) => ws.set(3, 7 + i, t, { font: { sz: 12, b: true, color: C.navy }, border: bd('thin'), al: { h: 'center' } }));

            const days = dim(m.y, m.mo);
            const repDay = m.curDate.startsWith(m.ym) ? Math.min(+m.curDate.slice(8, 10), days) : days;
            const dateCell = { font: { sz: 11 }, nf: 'd-mmm', border: bd('thin'), al: { h: 'center' } };
            let tD = 0, tE = 0, tF = 0, tG = 0;
            for (let d = 1; d <= repDay; d++) {
                const cd = `${m.ym}-${pad(d)}`, pd = `${m.y - 1}-${pad(m.mo)}-${pad(d)}`, r = 4 + d;
                const Dd = sales(m.prev, pd, null), E = sales(m.cur, cd, null), F = coll(m.prev, pd, null), G = coll(m.cur, cd, null);
                tD += Dd; tE += E; tF += F; tG += G;
                ws.set(r, 1, D(serial(cd)), dateCell);
                ws.set(r, 2, Dd, body('#,##0')); ws.set(r, 3, E, body('#,##0')); ws.set(r, 4, F, body('#,##0')); ws.set(r, 5, G, body('#,##0'));
                ws.set(r, 6, G / 1.15, body('#,##0'));
                ws.set(r, 7, E - Dd, body('#,##0')); ws.set(r, 8, Dd ? (E - Dd) / Dd : 0, body('0%'));
                ws.set(r, 9, G - F, body('#,##0')); ws.set(r, 10, F ? (G - F) / F : 0, body('0%'));
            }
            ws.set(4, 1, 'TOTAL-' + MON[m.mo - 1].toUpperCase(), total('General'));
            ws.set(4, 2, tD, total('#,##0')); ws.set(4, 3, tE, total('#,##0')); ws.set(4, 4, tF, total('#,##0')); ws.set(4, 5, tG, total('#,##0'));
            ws.set(4, 6, tG / 1.15, total('#,##0'));
            ws.set(4, 7, tE - tD, total('#,##0')); ws.set(4, 8, tD ? (tE - tD) / tD : 0, total('0%'));
            ws.set(4, 9, tG - tF, total('#,##0')); ws.set(4, 10, tF ? (tG - tF) / tF : 0, total('0%'));
            ws.cf.push(`G4:J${4 + repDay}`);
            ws.pic = [4 + repDay, 10];
        }

        /* ---- DAILY PARTS SALE DATA: SAMSUNG and LG side by side, same formulas, brand name picks the values ---- */
        {
            const ws = book.addSheet('DAILY PARTS SALE DATA', { grid: false, freeze: 'A4', widths: { A: 12, B: 16, C: 13, D: 13, E: 13, F: 3, G: 12, H: 16, I: 13, J: 13, K: 13 } });
            ws.heights[1] = 36; ws.heights[2] = 32.25;
            ws.set(1, 1, 'DAILY PARTS SALE DATA', { font: { sz: 26, b: true, color: C.white }, fill: '2E7D32', al: { h: 'center', v: 'center' } });
            for (let c = 2; c <= 11; c++) ws.style(1, c, { fill: '2E7D32' });
            ws.merge('A1:K1');
            const mdays = dim(m.y, m.mo);
            const days = m.curDate.startsWith(m.ym) ? Math.min(+m.curDate.slice(8, 10), mdays) : mdays;     // only the dates up to the report date
            ws.pic = [3 + days, 11];
            m.partsBrands.forEach((brand, k) => {
                const c0 = 1 + k * 6, L = n => colName(c0 + n);
                const brandCell = `$${L(0)}$2`;
                ws.set(2, c0, brand, { font: { sz: 22, b: true, color: C.white }, fill: C.title, al: { h: 'center', v: 'center' } });
                for (let n = 1; n <= 4; n++) ws.style(2, c0 + n, { fill: C.title });
                ws.merge(`${L(0)}2:${L(4)}2`);
                ['Date', 'Selling Price', 'Part Cost', 'Profit', 'Margin'].forEach((t, i) => ws.set(3, c0 + i, t, { font: { sz: 11, b: true }, border: bd('thin'), al: { h: 'center' } }));
                for (let d = 1; d <= days; d++) {
                    const r = 3 + d, cd = `${m.ym}-${pad(d)}`;
                    const sp = partsSum(m.cur, cd, brand, 'amt'), pc = partsSum(m.cur, cd, brand, 'cost');
                    ws.set(r, c0, D(serial(cd)), { font: { sz: 12 }, nf: 'd-mmm', border: bd('thin'), al: { h: 'center' } });
                    ws.set(r, c0 + 1, { f: `SUMIFS(${CS}!$K:$K,${CS}!$G:$G,$${L(0)}${r},${CS}!$C:$C,${brandCell},${CS}!$H:$H,"<>100")`, v: sp }, body('#,##0'));
                    ws.set(r, c0 + 2, { f: `SUMIFS(${CS}!$L:$L,${CS}!$G:$G,$${L(0)}${r},${CS}!$C:$C,${brandCell},${CS}!$H:$H,"<>100")`, v: pc }, body('#,##0'));
                    ws.set(r, c0 + 3, { f: `${L(1)}${r}-${L(2)}${r}`, v: sp - pc }, body('#,##0'));
                    ws.set(r, c0 + 4, { f: `IF(${L(1)}${r}=0,"0",${L(3)}${r}/${L(1)}${r})`, v: sp === 0 ? '0' : (sp - pc) / sp }, body('0%'));
                }
            });
        }

        /* ---- REPAIR REVENUE (data) ---- */
        {
            const heads = ['INCO', 'Warranty', 'Brand', 'BranCH', 'Month', 'Date', 'BRANCH_CD', 'BRAND_CD', 'WARRANTY_CODE', 'WARRANTY_TYPE', 'INVOICE_DT', 'INVOICE_AMT', 'PERIOD'];
            const ws = book.addSheet('REPAIR REVENUE', { freeze: 'A2', widths: { A: 8, B: 10, C: 11, D: 11, E: 8, F: 11, G: 11, H: 10, I: 15, J: 28, K: 12, L: 14, M: 13 } });
            const hs = { font: { sz: 11, b: true, color: C.white }, fill: '2E7D32', al: { h: 'center' } };
            heads.forEach((t, i) => ws.set(1, i + 1, t, hs));
            const ds = { nf: 'dd-mmm-yy' }, ns = { nf: '#,##0.000' };
            let r = 2;
            [['Previous Yr', m.prevRep], ['Current Yr', m.curRep]].forEach(pr => pr[1].forEach(x => {
                ws.set(r, 1, x.inco); ws.set(r, 2, x.cat); ws.set(r, 3, x.brand); ws.set(r, 4, x.branch);
                ws.set(r, 5, MON[+x.date.slice(5, 7) - 1]); ws.set(r, 6, { d: 0, v: serial(x.date) }.v, ds);
                const cd = +x.code; ws.set(r, 7, isNaN(cd) ? x.code : cd);
                const bc = +x.brCode; ws.set(r, 8, x.brCode === '' ? null : (isNaN(bc) ? x.brCode : bc));
                ws.set(r, 9, x.wcode); ws.set(r, 10, x.wtype); ws.set(r, 11, +x.date.replace(/-/g, ''));
                ws.set(r, 12, x.amt, ns); ws.set(r, 13, pr[0]);
                r++;
            }));
        }

        /* ---- Counter Sale Report (data) ---- */
        {
            const heads = ['INC', 'Branch', 'Brand', 'Month', 'Margin', 'Margin %', 'Date', 'BRANCH_CD', 'BRAND_CD', 'INVOICE_DT', 'NET_PRICE', 'AVG_PRICE', 'PERIOD'];
            const ws = book.addSheet('Counter Sale Report', { freeze: 'A2', widths: { A: 8, B: 11, C: 11, D: 8, E: 11, F: 10, G: 11, H: 11, I: 10, J: 12, K: 13, L: 13, M: 13 } });
            const hs = { font: { sz: 11, b: true, color: C.white }, fill: '2E7D32', al: { h: 'center' } };
            heads.forEach((t, i) => ws.set(1, i + 1, t, hs));
            const ds = { nf: 'dd-mmm-yy' }, ns = { nf: '#,##0.000' };
            let r = 2;
            [['Previous Yr', m.prevCnt], ['Current Yr', m.curCnt]].forEach(pr => pr[1].forEach(x => {
                ws.set(r, 1, 'COLL'); ws.set(r, 2, x.branch); ws.set(r, 3, x.group); ws.set(r, 4, MON[+x.date.slice(5, 7) - 1]);
                ws.set(r, 5, x.margin, ns); ws.set(r, 6, x.amt ? x.margin / x.amt : 0, { nf: '0%' });
                ws.set(r, 7, serial(x.date), ds);
                const cd = +x.code; ws.set(r, 8, isNaN(cd) ? x.code : cd);
                const bc = +x.brCode; ws.set(r, 9, x.brCode === '' ? null : (isNaN(bc) ? x.brCode : bc));
                ws.set(r, 10, +x.invDate.replace(/-/g, '')); ws.set(r, 11, x.amt, ns); ws.set(r, 12, x.cost, ns); ws.set(r, 13, pr[0]);
                r++;
            }));
        }

        /* ---- lookup ---- */
        {
            const ws = book.addSheet('lookup', { widths: { A: 12, B: 14, E: 12, F: 14, G: 12, J: 16, K: 30, L: 15, M: 14 } });
            const hs = { font: { sz: 11, b: true }, fill: C.lightGreen, al: { h: 'center' } };
            ['Branch CD', 'Branch Name'].forEach((t, i) => ws.set(1, 1 + i, t, hs));
            BRANCH_LOOKUP.forEach((b, i) => { ws.set(2 + i, 1, b[0]); ws.set(2 + i, 2, b[1]); });
            ['Brand Code', 'Brand Name'].forEach((t, i) => ws.set(1, 5 + i, t, hs));
            BRAND_LOOKUP.forEach((b, i) => { ws.set(2 + i, 5, b[0]); ws.set(2 + i, 6, b[1]); });
            ['WARRANTY_CODE', 'WARRANTY_TYPE', 'Sales Category', 'Main Catogory'].forEach((t, i) => ws.set(1, 10 + i, t, hs));
            WARRANTY_LOOKUP.forEach((w, i) => { ws.set(2 + i, 10, w[0]); ws.set(2 + i, 11, w[1]); ws.set(2 + i, 12, w[2]); ws.set(2 + i, 13, w[3]); });
        }
        return book;
    }

    /* ==========================================================================
       MODEL + PUBLIC FUNCTIONS
       ========================================================================== */
    /**
     * cur / prev: { repair: rows[], counter: rows[] } in the dashboard's row format ({date, code, w, wt, b, amt, cost}).
     * opt: { ym:'YYYY-MM', curDate:'YYYY-MM-DD' }
     */
    function buildModel(cur, prev, opt) {
        const ym = opt.ym, pym = prevYearMonth(ym);
        const curRep = prepRepair(cur.repair, ym), prevRep = prepRepair(prev.repair, pym);
        const curC = prepCounter(cur.counter, ym), prevC = prepCounter(prev.counter, pym);
        let curDate = opt.curDate;
        if (!curDate) {
            curDate = ym + '-01';
            curRep.concat(curC.rows).forEach(r => { if (r.date > curDate) curDate = r.date; });
        }
        const y = +ym.slice(0, 4), mo = +ym.slice(5, 7);
        // order: by date (stable) so the data sheets read like the original report
        const byDate = (a, b) => a.date < b.date ? -1 : (a.date > b.date ? 1 : 0);
        [curRep, prevRep, curC.rows, prevC.rows].forEach(a => a.sort(byDate));
        return {
            ym: ym, y: y, mo: mo, curDate: curDate, prevDate: prevYearDay(curDate),
            partsBrands: ['SAMSUNG', 'LG'],
            curRep: curRep, prevRep: prevRep, curCnt: curC.rows, prevCnt: prevC.rows,
            cur: indexSide(curRep, curC.rows), prev: indexSide(prevRep, prevC.rows),
            creditN: curC.creditN, creditAmt: curC.creditAmt, prevCreditN: prevC.creditN
        };
    }

    async function buildReportBytes(cur, prev, opt) {
        const model = buildModel(cur, prev, opt);
        const book = buildBook(model);
        return { bytes: await book.bytes(), model: model, book: book };
    }

    /** Summary numbers for the on-screen message (same figures as the TOTAL row of the Branch wise sheet). */
    function summarize(model) {
        return {
            prevSales: sales(model.prev, model.prevDate, null), curSales: sales(model.cur, model.curDate, null),
            prevColl: coll(model.prev, model.prevDate, null), curColl: coll(model.cur, model.curDate, null)
        };
    }

    /* ==========================================================================
       SHEET -> PICTURE (for the e-mail). Draws the cells of a sheet on a canvas with the same fills, fonts, borders and number formats.
       ========================================================================== */
    function fmtCell(v, nf) {
        if (v === null || v === undefined || v === '') return '';
        if (typeof v === 'string') return v;
        if (typeof v !== 'number') return String(v);
        const dt = () => new Date(Date.UTC(1899, 11, 30) + v * 86400000);
        switch (nf) {
            case '#,##0': { const r = Math.round(Math.abs(v)); return (v < 0 && r !== 0 ? '-' : '') + r.toLocaleString('en-US'); }
            case '0%': { const r = Math.round(v * 100); return r + '%'; }
            case 'd-mmm': return dt().getUTCDate() + '-' + MON[dt().getUTCMonth()];
            case 'yyyy': return String(dt().getUTCFullYear());
            case 'mm-dd-yy': return pad(dt().getUTCMonth() + 1) + '-' + pad(dt().getUTCDate()) + '-' + String(dt().getUTCFullYear()).slice(2);
            case 'dd-mmm-yy': return pad(dt().getUTCDate()) + '-' + MON[dt().getUTCMonth()] + '-' + String(dt().getUTCFullYear()).slice(2);
            default: return String(v);
        }
    }
    function cellValue(c) {
        const v = c.v;
        if (v && typeof v === 'object') return v.f !== undefined ? v.v : (v.d !== undefined ? v.d : null);
        return v;
    }
    /** Draws rows 1..nRows, columns A..nCols of the sheet and returns { base64, width, height } (PNG, 2x sharp). */
    function renderSheetPng(ws, nRows, nCols) {
        const SC = 2, widths = ws.opt.widths || {};
        const colW = c => Math.round((widths[colName(c)] || 8.43) * 7 + 5);
        const rowH = r => Math.round((ws.heights[r] || 15) * 96 / 72);
        const xs = [0], ys = [0];
        for (let c = 1; c <= nCols; c++) xs.push(xs[c - 1] + colW(c));
        for (let r = 1; r <= nRows; r++) ys.push(ys[r - 1] + rowH(r));
        const W = xs[nCols], H = ys[nRows];
        const cv = document.createElement('canvas');
        cv.width = W * SC; cv.height = H * SC;
        const g = cv.getContext('2d');
        g.scale(SC, SC);
        g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H);
        // merged areas: anchor -> rectangle, other cells of a merge are skipped
        const anchors = {}, covered = new Set();
        ws.merges.forEach(ref => {
            const m = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(ref);
            const a = { c1: colNum(m[1]), r1: +m[2], c2: colNum(m[3]), r2: +m[4] };
            anchors[addr(a.r1, a.c1)] = a;
            for (let r = a.r1; r <= a.r2; r++) for (let c = a.c1; c <= a.c2; c++) if (!(r === a.r1 && c === a.c1)) covered.add(addr(r, c));
        });
        const negRed = new Set();
        ws.cf.forEach(ref => {
            const m = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(ref);
            for (let r = +m[2]; r <= +m[4]; r++) for (let c = colNum(m[1]); c <= colNum(m[3]); c++) negRed.add(addr(r, c));
        });
        const cells = [];
        for (let r = 1; r <= nRows; r++) for (let c = 1; c <= nCols; c++) {
            const a = addr(r, c);
            if (covered.has(a)) continue;
            const cell = ws.rows.get(r) && ws.rows.get(r).get(c);
            const mg = anchors[a] || { c1: c, r1: r, c2: c, r2: r };
            if (!cell && !anchors[a]) continue;
            const spec = (cell && cell.spec) || {};
            cells.push({ a: a, cell: cell, spec: spec, x: xs[mg.c1 - 1], y: ys[mg.r1 - 1], w: xs[Math.min(mg.c2, nCols)] - xs[mg.c1 - 1], h: ys[Math.min(mg.r2, nRows)] - ys[mg.r1 - 1] });
        }
        cells.forEach(k => { if (k.spec.fill) { g.fillStyle = '#' + k.spec.fill; g.fillRect(k.x, k.y, k.w, k.h); } });
        cells.forEach(k => {
            if (!k.cell) return;
            const val = cellValue(k.cell), f = k.spec.font || {}, al = k.spec.al || {};
            const text = fmtCell(val, k.spec.nf);
            if (!text) return;
            const px = (f.sz || 11) * 96 / 72;
            g.font = `${f.b ? 'bold ' : ''}${px}px Calibri, Carlito, "Segoe UI", Arial, sans-serif`;
            g.fillStyle = (negRed.has(k.a) && typeof val === 'number' && val < 0) ? '#FF0000' : '#' + (f.color || '000000');
            g.textBaseline = 'middle';
            const h = al.h || (typeof val === 'number' ? 'right' : 'left');
            const maxW = k.w - 6;
            let lines = [text];
            if (al.wrap && g.measureText(text).width > maxW) {
                lines = []; let cur = '';
                text.split(' ').forEach(wd => { const t = cur ? cur + ' ' + wd : wd; if (g.measureText(t).width > maxW && cur) { lines.push(cur); cur = wd; } else cur = t; });
                if (cur) lines.push(cur);
            }
            const lh = px * 1.2, top = k.y + k.h / 2 - (lines.length * lh) / 2 + lh / 2;
            lines.forEach((ln, i) => {
                let x = k.x + 3; g.textAlign = 'left';
                if (h === 'center') { x = k.x + k.w / 2; g.textAlign = 'center'; }
                else if (h === 'right') { x = k.x + k.w - 3; g.textAlign = 'right'; }
                g.fillText(ln, x, top + i * lh);
            });
        });
        cells.forEach(k => {
            const b = k.spec.border; if (!b) return;
            const line = (st, x1, y1, x2, y2) => { if (!st) return; g.lineWidth = st === 'thick' ? 3 : (st === 'medium' ? 2 : 1); g.strokeStyle = '#000'; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); };
            line(b.t, k.x, k.y, k.x + k.w, k.y); line(b.b, k.x, k.y + k.h, k.x + k.w, k.y + k.h);
            line(b.l, k.x, k.y, k.x, k.y + k.h); line(b.r, k.x + k.w, k.y, k.x + k.w, k.y + k.h);
        });
        return { base64: cv.toDataURL('image/png').split(',')[1], width: W, height: H };
    }

    const api = { buildModel: buildModel, buildReportBytes: buildReportBytes, summarize: summarize, prevYearDay: prevYearDay, prevYearMonth: prevYearMonth, _crc32: crc32, _fmtCell: fmtCell, _xl: { Book: Book } };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (typeof document === 'undefined') return;
    window.RevenueReport = api;

    /* ==========================================================================
       POPUP
       ========================================================================== */
    const $ = id => document.getElementById(id);
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const fmt = n => Number(n).toLocaleString('en-US', { maximumFractionDigits: 0 });
    const user = () => (typeof currentUser !== 'undefined' ? currentUser : null);
    const isAdminUser = () => !!user() && user().role === 'Admin';
    const allowed = () => { try { return !!user() && typeof hasPerm === 'function' && hasPerm('revenue'); } catch (e) { return false; } };
    const canEmail = () => { try { return !!user() && typeof hasPerm === 'function' && hasPerm('email'); } catch (e) { return false; } };
    const curRows = () => ({
        repair: (typeof repairRows !== 'undefined' && repairRows) || [],
        counter: (typeof counterRows !== 'undefined' && counterRows) || []
    });
    const API = (typeof CLOUD_API !== 'undefined' ? CLOUD_API : '/api/data');
    const KIND_LABEL = { repair: 'Repair Revenue', counter: 'Counter Sale' };

    // prev = file attached in this popup session, saved = previous-year data kept online (until another file replaces it)
    const st = { ym: '', date: '', prev: { repair: null, counter: null }, saved: { repair: null, counter: null }, savedLoaded: false, busy: false };

    function maxDate(rows) { let d = ''; rows.forEach(r => { if (r.date > d) d = r.date; }); return d; }

    function defaults() {
        const c = curRows();
        const d = [maxDate(c.repair), maxDate(c.counter)].sort().pop();
        st.ym = d ? monthOf(d) : '';
        st.date = d || '';
    }

    /** The previous-year data that will be used for a file: the one attached now, else the one saved online when it is for the right month. */
    function eff(kind) {
        const p = st.prev[kind];
        if (p) return p.error ? null : p;
        const s = st.saved[kind];
        return s && st.ym && s.ym === prevYearMonth(st.ym) ? s : null;
    }

    /** Only the lines that are needed are kept online: the month's lines (+ Counter credits dated before it); no names, no other columns. */
    function keepRows(kind, rows, pym) {
        return rows.filter(r => monthOf(r.date) === pym || (kind === 'counter' && r.amt < 0 && r.date < pym + '-01'))
                   .map(r => Object.assign({}, r, { wt: '' }));
    }

    async function loadSaved() {
        try {
            if (typeof mtReadTable !== 'function' || typeof mtBuildRows !== 'function') return;
            const info = await (await fetch(API, { cache: 'no-store' })).json();
            for (const kind of ['repair', 'counter']) {
                const meta = info && info['prev' + kind];
                if (!meta) { st.saved[kind] = null; continue; }
                const res = await fetch(`${API}?type=prev${kind}`, { cache: 'no-store' });
                if (!res.ok) { st.saved[kind] = null; continue; }
                const file = new File([await res.arrayBuffer()], meta.fileName || `prev${kind}.txt`);
                const rows = mtBuildRows(kind, await mtReadTable(file));
                const m = /(\d{4}-\d{2})/.exec(meta.fileName || '');
                st.saved[kind] = { name: meta.fileName, rows: rows, inMonth: rows.length, other: 0, ym: m ? m[1] : '', meta: meta, saved: true };
            }
        } catch (e) { console.warn('Saved previous-year data could not be read:', e); }
        st.savedLoaded = true;
        if ($('rv-body') && $('rv-modal').style.display !== 'none') render();
    }

    async function savePrev(kind) {
        const p = st.prev[kind], pym = prevYearMonth(st.ym);
        if (!user() || user().role !== 'Admin') return 'Used for this session only (only the Admin can save it online).';
        if (typeof mtCompactFile !== 'function' || typeof getAdminUploadKey !== 'function') return 'Not saved online.';
        const rows = keepRows(kind, p.rows, pym);
        const file = mtCompactFile(kind, rows, `PrevYear_${kind}_${pym}`);
        let key = getAdminUploadKey(false);
        if (!key) return 'Not saved online (no Admin Upload Key entered) - used for this session only.';
        for (let attempt = 0; attempt < 2; attempt++) {
            const res = await fetch(`${API}?type=prev${kind}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/octet-stream', 'x-admin-key': key, 'x-file-name': encodeURIComponent(file.name), 'x-uploaded-by': encodeURIComponent(typeof displayName === 'function' ? displayName(user()) : 'Admin') },
                body: file
            });
            if (res.status === 401) {
                try { sessionStorage.removeItem(typeof CLOUD_KEY_STORAGE !== 'undefined' ? CLOUD_KEY_STORAGE : 'dashboard_admin_upload_key'); } catch (e) { /* ignore */ }
                key = getAdminUploadKey(true);
                if (!key) return 'Not saved online (no Admin Upload Key entered) - used for this session only.';
                continue;
            }
            if (!res.ok) { let msg = 'Server error ' + res.status; try { msg = (await res.json()).error || msg; } catch (e) { /* ignore */ } return 'Not saved online: ' + msg; }
            const out = await res.json();
            st.saved[kind] = { name: file.name, rows: rows, inMonth: rows.length, other: 0, ym: pym, meta: out.meta, saved: true };
            return 'Saved online (kept until another file is attached).';
        }
        return 'Not saved online.';
    }

    function ensureModal() {
        let m = $('rv-modal');
        if (m) return m;
        m = document.createElement('div');
        m.id = 'rv-modal';
        m.className = 'modal-overlay rv-overlay';
        m.style.display = 'none';
        m.innerHTML = `
            <div class="modal-card rv-card" role="dialog" aria-modal="true" aria-labelledby="rv-title">
                <div class="modal-header">
                    <h3 id="rv-title">Revenue Report</h3>
                    <button type="button" class="btn-close" id="rv-close" aria-label="Close">&times;</button>
                </div>
                <div class="modal-body rv-body" id="rv-body"></div>
            </div>`;
        document.body.appendChild(m);
        $('rv-close').addEventListener('click', closeRevenue);
        document.addEventListener('keydown', e => { if (e.key === 'Escape' && m.style.display !== 'none') closeRevenue(); });
        return m;
    }
    function closeRevenue() { const m = $('rv-modal'); if (m) m.style.display = 'none'; }

    function openRevenue() {
        if (!allowed()) return;
        const m = ensureModal();
        defaults();
        st.prev = { repair: null, counter: null };
        st.savedLoaded = false;
        render();
        m.style.display = 'flex';
        loadSaved();
    }

    function curInfo() {
        const c = curRows();
        const rep = c.repair.filter(r => st.ym && monthOf(r.date) === st.ym);
        const cnt = c.counter.filter(r => st.ym && (monthOf(r.date) === st.ym || (r.date < st.ym + '-01' && r.amt < 0)));
        const credit = prepCounter(c.counter, st.ym || '0000-00');
        return { rep: rep, cnt: cnt, creditN: credit.creditN, creditAmt: credit.creditAmt,
                 noBrand: c.repair.length > 0 && c.repair.every(r => r.b === null || r.b === undefined),
                 noCost: c.counter.length > 0 && c.counter.every(r => r.cost === null || r.cost === undefined) };
    }

    function render() {
        const body = $('rv-body');
        const info = curInfo();
        const pym = st.ym ? prevYearMonth(st.ym) : '';
        let cur = '';
        if (!curRows().repair.length && !curRows().counter.length) {
            cur = '<div class="rv-note err">The current month Repair Revenue and Counter Sale data is not loaded. It is the data uploaded for the Monthly Branch Target dashboard (Admin uploads it there).</div>';
        } else {
            cur = `<div class="rv-line">Repair Revenue: <b>${fmt(info.rep.length)}</b> lines in ${esc(st.ym ? monthLabel(st.ym) : '-')}</div>` +
                  `<div class="rv-line">Counter Sale: <b>${fmt(info.cnt.length)}</b> lines in ${esc(st.ym ? monthLabel(st.ym) : '-')}</div>`;
            if (info.creditN) cur += `<div class="rv-note info">ℹ ${info.creditN} Counter Sale credit line(s) (total ${fmt(info.creditAmt)}) have an invoice date before ${esc(monthLabel(st.ym))}; they are counted on 1-${esc(MON[+st.ym.slice(5, 7) - 1])}.</div>`;
            if (info.noBrand) cur += '<div class="rv-note err">⚠ BRAND_CD is not in the saved Repair Revenue file, so the Brand wise sheet will not include repair revenue. Ask the Admin to upload the Repair Revenue file again (Monthly Target upload).</div>';
            if (info.noCost) cur += '<div class="rv-note err">⚠ AVG_PRICE is not in the saved Counter Sale file, so Part Cost / Profit in the Daily Parts Sale sheet will be zero. Ask the Admin to upload the Counter Sale file again (Monthly Target upload).</div>';
        }
        const status = k => {
            const p = st.prev[k], s = st.saved[k];
            if (p) {
                if (p.error) return `<span class="rv-st err">⚠ ${esc(p.error)}</span>`;
                return `<span class="rv-st ok">✓ ${esc(p.name)} - ${fmt(p.inMonth)} lines in ${esc(monthLabel(pym))}` + (p.other ? ` <span class="rv-dim">(${fmt(p.other)} other-date lines ignored)</span>` : '') + '</span>' +
                       (p.saveNote ? `<span class="rv-st ${/^Saved/.test(p.saveNote) ? 'ok' : ''}">${esc(p.saveNote)}</span>` : '');
            }
            if (s && s.ym === pym) {
                const when = s.meta && s.meta.uploadedAt ? new Date(s.meta.uploadedAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '';
                return `<span class="rv-st ok">✓ Saved online: ${esc(monthLabel(pym))} - ${fmt(s.inMonth)} lines${s.meta && s.meta.uploadedBy ? ' (' + esc(s.meta.uploadedBy) + (when ? ', ' + esc(when) : '') + ')' : ''}</span><span class="rv-st">Attach a file only to replace it.</span>`;
            }
            if (s) return `<span class="rv-st err">The saved file is for ${esc(s.ym ? monthLabel(s.ym) : 'another month')}; attach the ${esc(monthLabel(pym))} file.</span>`;
            return st.savedLoaded ? '<span class="rv-st">No file saved yet - attach the file</span>' : '<span class="rv-st">Checking the saved file...</span>';
        };
        body.innerHTML = `
            <div class="rv-sec">
                <h4>1. Current month <span class="rv-dim">(saved online for the Monthly Target dashboard)</span></h4>
                ${cur}
                <div class="rv-row">
                    <label class="rv-field"><span>Report month</span><input type="month" id="rv-month" value="${esc(st.ym)}"></label>
                    <label class="rv-field"><span>Report date (the Branch / Brand wise sheets)</span><input type="date" id="rv-date" value="${esc(st.date)}" min="${esc(st.ym ? st.ym + '-01' : '')}" max="${esc(st.ym ? st.ym + '-' + pad(dim(+st.ym.slice(0, 4), +st.ym.slice(5, 7))) : '')}"></label>
                </div>
            </div>
            <div class="rv-sec">
                <h4>2. Previous year - same month <b>${esc(pym ? monthLabel(pym) : '')}</b> <span class="rv-dim">(saved online until another file is attached)</span></h4>
                <div class="rv-attach">
                    <div class="rv-attach-row"><span class="rv-lbl">Repair Revenue file</span><input type="file" id="rv-prev-repair" accept=".xlsx,.xls,.csv,.txt,.tsv">${status('repair')}</div>
                    <div class="rv-attach-row"><span class="rv-lbl">Counter Sale file</span><input type="file" id="rv-prev-counter" accept=".xlsx,.xls,.csv,.txt,.tsv">${status('counter')}</div>
                </div>
                <div class="rv-hint">Same files as the current month: a column heading row with INVOICE_DT, BRANCH_CD, BRAND_CD and WARRANTY_CODE + INVOICE_AMT (Repair) or NET_PRICE + AVG_PRICE (Counter Sale). Only the date, branch, brand, warranty code, amount and part cost of that month are saved online.</div>
            </div>
            <div class="rv-actions">
                <button type="button" class="ot-btn primary" id="rv-go">Generate Excel Report</button>
                ${canEmail() ? '<button type="button" class="ot-btn" id="rv-email">✉ Email</button>' : ''}
                <span class="rv-msg" id="rv-msg"></span>
            </div>`;
        $('rv-month').addEventListener('change', e => {
            const v = e.target.value;
            if (!/^\d{4}-\d{2}$/.test(v)) return;
            st.ym = v;
            const c = curRows();
            const inM = c.repair.concat(c.counter).filter(r => monthOf(r.date) === v).map(r => r.date).sort().pop();
            st.date = inM || (v + '-01');
            st.prev = { repair: null, counter: null };
            render();
        });
        $('rv-date').addEventListener('change', e => { if (e.target.value) st.date = e.target.value; });
        $('rv-prev-repair').addEventListener('change', e => attach('repair', e.target.files[0]));
        $('rv-prev-counter').addEventListener('change', e => attach('counter', e.target.files[0]));
        $('rv-go').addEventListener('click', () => produce(false));
        if ($('rv-email')) $('rv-email').addEventListener('click', () => produce(true));
        refreshGo();
    }

    function refreshGo() {
        const info = curInfo(), ok = info.rep.length + info.cnt.length > 0 && eff('repair') && eff('counter') && !st.busy;
        ['rv-go', 'rv-email'].forEach(id => { const b = $(id); if (b) b.disabled = !ok; });
    }

    async function attach(kind, file) {
        if (!file) return;
        const pym = prevYearMonth(st.ym);
        try {
            if (typeof mtReadTable !== 'function' || typeof mtBuildRows !== 'function') throw new Error('Monthly Target module is not loaded');
            const rows = mtBuildRows(kind, await mtReadTable(file));
            const inMonth = rows.filter(r => monthOf(r.date) === pym || (kind === 'counter' && r.amt < 0 && r.date < pym + '-01')).length;
            if (!inMonth) throw new Error(`no lines dated ${monthLabel(pym)} were found in this file`);
            st.prev[kind] = { name: file.name, rows: rows, inMonth: inMonth, other: rows.length - inMonth, ym: pym };
            render();
            st.prev[kind].saveNote = 'Saving online...';
            render();
            try { st.prev[kind].saveNote = await savePrev(kind); } catch (e) { st.prev[kind].saveNote = 'Not saved online: ' + e.message; }
        } catch (err) {
            st.prev[kind] = { name: file.name, error: `${file.name}: ${err.message}` };
        }
        render();
    }

    /** Builds the report (and, for the e-mail, the pictures) and either downloads the Excel file or creates the Outlook draft. */
    async function produce(asEmail) {
        const msg = $('rv-msg');
        if (!st.ym || !eff('repair') || !eff('counter') || (asEmail && !canEmail())) return;
        st.busy = true; refreshGo(); msg.className = 'rv-msg'; msg.textContent = asEmail ? 'Creating the email...' : 'Preparing the Excel file...';
        try {
            await new Promise(r => setTimeout(r, 30));                    // let the message paint
            const res = await buildReportBytes(curRows(), { repair: eff('repair').rows, counter: eff('counter').rows }, { ym: st.ym, curDate: st.date });
            if (!asEmail) {
                const name = `Revenue_Report_${MON[+st.ym.slice(5, 7) - 1]}_${st.ym.slice(0, 4)}.xlsx`;
                saveBlob(new Blob([res.bytes], { type: XLSX_MIME }), name);
                const s = summarize(res.model);
                msg.className = 'rv-msg ok';
                msg.textContent = `✓ ${name} downloaded. ${fmtDay(res.model.curDate)}: sales ${fmt(s.curSales)} vs ${fmt(s.prevSales)} (${fmtDay(res.model.prevDate)}).`;
            } else {
                const eml = buildEmail(res);
                const fname = eml.attachName.replace(/\.xlsx$/, '') + '.eml';
                saveBlob(eml.blob, fname);
                msg.className = 'rv-msg ok';
                msg.textContent = `✓ Email created (${eml.images} pictures + Excel attached). Open the downloaded file "${fname}": it opens in Outlook, ready to send. Review it and press Send.`;
            }
        } catch (err) {
            console.error(err);
            msg.className = 'rv-msg err'; msg.textContent = '⚠ The ' + (asEmail ? 'email' : 'report') + ' could not be created: ' + err.message;
        }
        st.busy = false; refreshGo();
    }

    const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    function saveBlob(blob, name) {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob); a.download = name;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    }

    /* ==========================================================================
       E-MAIL (Outlook draft .eml, like the dashboard's Email button): text + the 4 sheets as pictures in the body + the Excel file attached
       ========================================================================== */
    const MAIL_TO = '"Mansoor Chemban" <mansoorchemban@classicpvt.com>, "asif sabir" <asifsabir@classicpvt.com>';
    const MAIL_CC = '"Hani Mumtaz" <hani.mumtaz@classicpvt.com>';
    const MAIL_SHEETS = ['DAILY SALES&COLL', 'BRANCH WISE DAILY', 'BRAND WISE DAILY', 'DAILY PARTS SALE DATA'];
    const FULL_MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

    function buildEmail(res) {
        const CRLF = '\r\n', stamp = Date.now().toString(16);
        const b64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
        const wrap76 = s => s.replace(/(.{76})/g, '$1' + CRLF);
        const utf8b64 = str => b64(new TextEncoder().encode(str));
        const m = res.model;
        const now = new Date();
        const tag = MON[now.getMonth()].toUpperCase() + '-' + now.getDate();          // e.g. DEC-6 (the day the email is created)
        const subject = 'Sales and parts Revenue Report_' + tag;
        const attachName = subject + '.xlsx';
        const until = m.curDate.slice(8, 10) + '/' + m.curDate.slice(5, 7) + '/' + m.curDate.slice(0, 4);

        const images = MAIL_SHEETS.map(n => {
            const ws = res.book.sheets.find(x => x.name === n);
            return renderSheetPng(ws, ws.pic[0], ws.pic[1]);
        });
        const font = 'font-family:Cambria,Georgia,serif;font-size:12pt;color:#000000;';
        const name = typeof displayName === 'function' && user() ? displayName(user()) : '';
        const html = '<html><head><meta charset="UTF-8"></head><body>' +
            `<p style="${font}margin:0 0 12px 0;">Dear Mansoor,</p>` +
            `<p style="${font}margin:0 0 12px 0;">Please find the Daily Sales &amp; Collection Report updated for the month ${FULL_MONTH[m.mo - 1]} (Until ${until})</p>` +
            images.map((im, i) => `<p style="${font}margin:0 0 14px 0;"><img src="cid:rev-img-${i}@classic" width="${Math.min(im.width, 960)}" style="width:${Math.min(im.width, 960)}px;max-width:100%;height:auto;"></p>`).join('') +
            `<p style="${font}margin:18px 0 0 0;">Best Regards,${name ? '<br>' + esc(name) : ''}</p>` +
            '</body></html>';

        const bMixed = '----=_RevMixed_' + stamp, bRel = '----=_RevRel_' + stamp;
        const lines = [
            `To: ${MAIL_TO}`, `Cc: ${MAIL_CC}`, `Subject: =?UTF-8?B?${utf8b64(subject)}?=`, 'X-Unsent: 1', 'MIME-Version: 1.0',
            `Content-Type: multipart/mixed; boundary="${bMixed}"`, '',
            `--${bMixed}`, `Content-Type: multipart/related; type="text/html"; boundary="${bRel}"`, '',
            `--${bRel}`, 'Content-Type: text/html; charset="UTF-8"', 'Content-Transfer-Encoding: base64', '', wrap76(utf8b64(html))
        ];
        images.forEach((im, i) => lines.push(`--${bRel}`, `Content-Type: image/png; name="${MAIL_SHEETS[i].replace(/[^A-Za-z0-9]+/g, '_')}.png"`, 'Content-Transfer-Encoding: base64',
            `Content-ID: <rev-img-${i}@classic>`, `Content-Disposition: inline; filename="${MAIL_SHEETS[i].replace(/[^A-Za-z0-9]+/g, '_')}.png"`, '', wrap76(im.base64)));
        lines.push(`--${bRel}--`, '',
            `--${bMixed}`, `Content-Type: ${XLSX_MIME}; name="${attachName}"`, 'Content-Transfer-Encoding: base64',
            `Content-Disposition: attachment; filename="${attachName}"`, '', wrap76(b64(res.bytes)), `--${bMixed}--`, '');
        return { blob: new Blob([lines.join(CRLF)], { type: 'message/rfc822' }), attachName: attachName, images: images.length, subject: subject };
    }
    api.buildEmail = buildEmail;

    function syncButton() {
        const b = $('btn-revenue'), a = $('btn-revenue-admin');
        if (b) b.style.display = allowed() && !isAdminUser() ? '' : 'none';   // top bar: other users; Admin uses the Admin menu
        if (a) a.style.display = allowed() && isAdminUser() ? '' : 'none';
        if (!user()) closeRevenue();
    }

    function init() {
        const b = $('btn-revenue');
        if (b) b.addEventListener('click', openRevenue);
        const ab = $('btn-revenue-admin');
        if (ab) ab.addEventListener('click', openRevenue);
        syncButton();
        const app = $('app-container');
        if (app) new MutationObserver(syncButton).observe(app, { attributes: true, attributeFilter: ['style'] });
        const nm = $('user-display-name');
        if (nm) new MutationObserver(syncButton).observe(nm, { childList: true, characterData: true, subtree: true });
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
