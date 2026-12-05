/**
 * REVENUE REPORT MODULE (popup only - nothing is added to the dashboard page itself)
 *
 *  Top-bar "Revenue Report" button (Admin, and Managers who have the Monthly Branch Target access).
 *  Current month  : the Repair Revenue + Counter Sale data that is already saved online for the Monthly Target dashboard.
 *  Previous year  : the user attaches the same-month Repair Revenue and Counter Sale files in the popup (used in this browser only, never uploaded).
 *  Result         : one Excel file with the sheets  BRANCH WISE DAILY, BRAND WISE DAILY, DAILY SALES&COLL, DAILY PARTS SALE DATA,
 *                   REPAIR REVENUE, Counter Sale Report, lookup  (the summary sheets use live Excel formulas over the two data sheets).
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
    const BRAND_LOOKUP = [    // Brand Code, Brand Name, Lookup (group used by the Brand wise sheets)
        [1, 'LG', 'LG'], [2, 'LAKES ', 'Others'], [3, 'TANGO ', 'Others'], [17, 'Philips', 'Others'], [18, 'Others', 'Others'],
        [19, 'GALANZ ', 'Others'], [20, 'TANNUR', 'Others'], [21, 'MAGIC ', 'Others'], [22, 'AQUARIA', 'Others'], [23, 'SMEG', 'Others'],
        [24, 'COWAY', 'Others'], [25, 'TOOLS', 'Others'], [26, 'OCEAN', 'Others'], [27, 'CENTURY', 'Others'], [28, 'AUX', 'AUX'],
        [29, 'EDDY', 'Others'], [30, 'TCL', 'Others'], [31, 'RHEEM', 'RHEEM'], [32, 'HISENSE', 'HISENSE'], [33, 'Samsung', 'SAMSUNG'],
        [34, 'Xiaomi', 'XIAOMI']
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
    const brandByCode = {};  BRAND_LOOKUP.forEach(b => { brandByCode[String(b[0])] = { name: b[1], group: b[2] }; });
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
            const br = r.b !== undefined && r.b !== null && r.b !== '' ? brandByCode[String(r.b)] : null;
            out.push({
                date: r.date, amt: +r.amt || 0, code: String(r.code), brCode: r.b == null ? '' : String(r.b), wcode: r.w || '',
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
            const br = r.b !== undefined && r.b !== null && r.b !== '' ? brandByCode[String(r.b)] : null;
            const amt = +r.amt || 0;
            const cost = r.cost === undefined || r.cost === null ? 0 : +r.cost || 0;
            out.push({
                date: date, amt: amt, cost: cost, code: String(r.code), brCode: r.b == null ? '' : String(r.b),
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
            this.rows.get(r).set(c, { v: value, s: this.book.styles.get(style || {}) });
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
            return ws;
        };
        dailyKeySheet('BRANCH WISE DAILY', 'Branch wise Daily Sales & Collection ', BRANCH_ROWS, 'branch');
        dailyKeySheet('BRAND WISE DAILY', 'Brand wise Daily Sales & Collection ', BRAND_ROWS, 'brand');

        /* ---- DAILY SALES&COLL ---- */
        {
            const ws = book.addSheet('DAILY SALES&COLL', { grid: true, freeze: 'C9', widths: { A: 3, B: 11, C: 13.9, D: 15.7, E: 15.7, F: 15.7, G: 15.7, H: 15.7, I: 15.7, J: 9, K: 15.7, L: 9 } });
            ws.heights[2] = 24; ws.heights[6] = 20; ws.heights[7] = 20; ws.heights[8] = 24.75;
            for (let r = 2; r <= 5; r++) for (let c = 3; c <= 12; c++) ws.style(r, c, T(28));
            ws.set(2, 3, 'All Regions Daily Sales & Collection ', T(28)); ws.merge('C2:H5');
            ws.set(2, 9, 'Increase/(Decrease)', T(28)); ws.merge('I2:L5');
            const H = (r, c, t, fillC) => ws.set(r, c, t, { font: { sz: 14, b: true, color: C.navy }, fill: fillC, border: bd('thin'), al: { h: 'center', v: 'center', wrap: true } });
            H(6, 3, 'Date'); H(7, 3, null); ws.merge('C6:C7');
            H(6, 4, 'Total Sales', C.lightBlue); H(6, 5, null, C.lightBlue); ws.merge('D6:E6');
            H(6, 6, 'Cash Collection (Inc. VAT)', C.lightBlue); H(6, 7, null, C.lightBlue); ws.merge('F6:G6');
            H(6, 8, 'Collection Exc. VAT (C.Y.)', C.lightBlue); H(7, 8, null, C.lightBlue); ws.merge('H6:H7');
            H(6, 9, 'Sales Difference', C.lightBlue); H(6, 10, null, C.lightBlue); ws.merge('I6:J6');
            H(6, 11, 'Collection Difference', C.lightBlue); H(6, 12, null, C.lightBlue); ws.merge('K6:L6');
            ['Previous Yr', 'Current Yr', 'Previous Yr', 'Current Yr'].forEach((t, i) => H(7, 4 + i, t, C.lightBlue));
            ['AMT', '%', 'AMT', '%'].forEach((t, i) => H(7, 9 + i, t, C.lightBlue));

            const days = dim(m.y, m.mo), r1 = 9, rN = 8 + days;
            let tD = 0, tE = 0, tF = 0, tG = 0;
            const dayRows = [];
            const repDay = m.curDate.startsWith(m.ym) ? +m.curDate.slice(8, 10) : days;     // like the original sheet: figures only up to the report date (month-to-date, like for like)
            const dateCell0 = { font: { sz: 12 }, nf: 'd-mmm', border: bd('thin'), al: { h: 'center' } };
            for (let d = repDay + 1; d <= days; d++) {
                ws.set(r1 + d - 1, 2, D(serial(`${m.y - 1}-${pad(m.mo)}-${pad(d)}`)), dateCell0);
                ws.set(r1 + d - 1, 3, D(serial(`${m.ym}-${pad(d)}`)), dateCell0);
            }
            for (let d = 1; d <= Math.min(repDay, days); d++) {
                const cd = `${m.ym}-${pad(d)}`, pd = `${m.y - 1}-${pad(m.mo)}-${pad(d)}`;
                const Dd = sales(m.prev, pd, null), E = sales(m.cur, cd, null), F = coll(m.prev, pd, null), G = coll(m.cur, cd, null);
                tD += Dd; tE += E; tF += F; tG += G;
                dayRows.push({ r: r1 + d - 1, cd: cd, pd: pd, D: Dd, E: E, F: F, G: G });
            }
            const dateCell = { font: { sz: 12 }, nf: 'd-mmm', border: bd('thin'), al: { h: 'center' } };
            const redOnNeg = body('0%', 11, C.navy);
            dayRows.forEach(x => {
                const r = x.r;
                ws.set(r, 2, D(serial(x.pd)), dateCell); ws.set(r, 3, D(serial(x.cd)), dateCell);
                ws.set(r, 4, { f: `SUMIF(${RR}!$F:$F,B${r},${RR}!$L:$L)+SUMIFS(${CS}!$K:$K,${CS}!$G:$G,B${r},${CS}!$H:$H,"<>100")`, v: x.D }, body('#,##0'));
                ws.set(r, 5, { f: `SUMIF(${RR}!$F:$F,C${r},${RR}!$L:$L)+SUMIFS(${CS}!$K:$K,${CS}!$G:$G,C${r},${CS}!$H:$H,"<>100")`, v: x.E }, body('#,##0'));
                ws.set(r, 6, { f: `SUMIFS(${RR}!$L:$L,${RR}!$F:$F,B${r},${RR}!$A:$A,"*COLL*")+SUMIFS(${CS}!$K:$K,${CS}!$G:$G,B${r},${CS}!$H:$H,"<>100")`, v: x.F }, body('#,##0'));
                ws.set(r, 7, { f: `SUMIFS(${RR}!$L:$L,${RR}!$F:$F,C${r},${RR}!$A:$A,"*COLL*")+SUMIFS(${CS}!$K:$K,${CS}!$G:$G,C${r},${CS}!$H:$H,"<>100")`, v: x.G }, body('#,##0'));
                ws.set(r, 8, { f: `G${r}/1.15`, v: x.G / 1.15 }, body('#,##0'));
                ws.set(r, 9, { f: `E${r}-D${r}`, v: x.E - x.D }, body('#,##0'));
                ws.set(r, 10, { f: `IFERROR(I${r}/D${r},0)`, v: x.D ? (x.E - x.D) / x.D : 0 }, redOnNeg);
                ws.set(r, 11, { f: `G${r}-F${r}`, v: x.G - x.F }, body('#,##0'));
                ws.set(r, 12, { f: `IFERROR(K${r}/F${r},0)`, v: x.F ? (x.G - x.F) / x.F : 0 }, redOnNeg);
            });
            ws.set(8, 2, 'Prvs Date');
            ws.set(8, 3, 'TOTAL-' + MON[m.mo - 1].toUpperCase(), total('General', 14));
            [['D', 4, tD], ['E', 5, tE], ['F', 6, tF], ['G', 7, tG], ['H', 8, tG / 1.15]].forEach(a => ws.set(8, a[1], { f: `SUM(${a[0]}${r1}:${a[0]}${rN})`, v: a[2] }, total('#,##0', 14)));
            ws.set(8, 9, { f: 'E8-D8', v: tE - tD }, total('#,##0', 14));
            ws.set(8, 10, { f: 'IFERROR(I8/D8,0)', v: tD ? (tE - tD) / tD : 0 }, total('0%', 14));
            ws.set(8, 11, { f: 'G8-F8', v: tG - tF }, total('#,##0', 14));
            ws.set(8, 12, { f: 'IFERROR(K8/F8,0)', v: tF ? (tG - tF) / tF : 0 }, total('0%', 14));
            ws.cf.push(`I8:L${rN}`);
        }

        /* ---- DAILY PARTS SALE DATA ---- */
        {
            const ws = book.addSheet('DAILY PARTS SALE DATA', { grid: false, freeze: 'A4', widths: { A: 14, B: 19, C: 14.4, D: 13.6, E: 17.3 } });
            ws.heights[1] = 27; ws.heights[2] = 32.25;
            const brand = m.partsBrand;
            ws.set(1, 1, 'Brand', { font: { sz: 11 }, fill: C.blue1, border: bd('thin'), al: { h: 'center', v: 'center' } });
            ws.set(1, 2, brand, { font: { sz: 11, b: true }, fill: C.blue1, border: bd('thick'), al: { h: 'center', v: 'center' } });
            ws.dv.push({ ref: 'B1', list: '"' + BRAND_ROWS.join(',') + '"' });
            ws.set(2, 1, { f: 'B1', v: brand }, { font: { sz: 22, b: true, color: C.white }, fill: C.title, al: { h: 'right', v: 'center' } });
            ws.style(2, 2, { fill: C.title }); ws.merge('A2:B2');
            ws.set(2, 3, 'Daily Parts Sale Data', { font: { sz: 22, color: C.white }, fill: C.title, al: { h: 'left', v: 'center' } });
            ws.style(2, 4, { fill: C.title }); ws.style(2, 5, { fill: C.title }); ws.merge('C2:E2');
            ['Date', 'Selling Price', 'Part Cost', 'Profit', 'Margin'].forEach((t, i) => ws.set(3, 1 + i, t, { font: { sz: 11, b: true }, border: bd('thin'), al: { h: 'center' } }));
            const days = dim(m.y, m.mo);
            for (let d = 1; d <= days; d++) {
                const r = 3 + d, cd = `${m.ym}-${pad(d)}`;
                const sp = partsSum(m.cur, cd, brand, 'amt'), pc = partsSum(m.cur, cd, brand, 'cost');
                ws.set(r, 1, D(serial(cd)), { font: { sz: 12 }, nf: 'd-mmm', border: bd('thin'), al: { h: 'center' } });
                ws.set(r, 2, { f: `SUMIFS(${CS}!$K:$K,${CS}!$G:$G,$A${r},${CS}!$C:$C,$B$1,${CS}!$H:$H,"<>100")`, v: sp }, body('#,##0'));
                ws.set(r, 3, { f: `SUMIFS(${CS}!$L:$L,${CS}!$G:$G,$A${r},${CS}!$C:$C,$B$1,${CS}!$H:$H,"<>100")`, v: pc }, body('#,##0'));
                ws.set(r, 4, { f: `B${r}-C${r}`, v: sp - pc }, body('#,##0'));
                ws.set(r, 5, { f: `IF(B${r}=0,"0",D${r}/B${r})`, v: sp === 0 ? '0' : (sp - pc) / sp }, body('0%'));
            }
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
            ['Brand Code', 'Brand Name', 'Lookup'].forEach((t, i) => ws.set(1, 5 + i, t, hs));
            BRAND_LOOKUP.forEach((b, i) => { ws.set(2 + i, 5, b[0]); ws.set(2 + i, 6, b[1]); ws.set(2 + i, 7, b[2]); });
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
     * opt: { ym:'YYYY-MM', curDate:'YYYY-MM-DD', partsBrand }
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
            partsBrand: BRAND_ROWS.indexOf(opt.partsBrand) >= 0 ? opt.partsBrand : 'SAMSUNG',
            curRep: curRep, prevRep: prevRep, curCnt: curC.rows, prevCnt: prevC.rows,
            cur: indexSide(curRep, curC.rows), prev: indexSide(prevRep, prevC.rows),
            creditN: curC.creditN, creditAmt: curC.creditAmt, prevCreditN: prevC.creditN
        };
    }

    async function buildReportBytes(cur, prev, opt) {
        const model = buildModel(cur, prev, opt);
        return { bytes: await buildBook(model).bytes(), model: model };
    }

    /** Summary numbers for the on-screen message (same figures as the TOTAL row of the Branch wise sheet). */
    function summarize(model) {
        return {
            prevSales: sales(model.prev, model.prevDate, null), curSales: sales(model.cur, model.curDate, null),
            prevColl: coll(model.prev, model.prevDate, null), curColl: coll(model.cur, model.curDate, null)
        };
    }

    const api = { buildModel: buildModel, buildReportBytes: buildReportBytes, summarize: summarize, prevYearDay: prevYearDay, prevYearMonth: prevYearMonth, _crc32: crc32 };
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
    const allowed = () => { try { return !!user() && (user().role === 'Admin' || user().role === 'Manager') && typeof hasPerm === 'function' && hasPerm('monthTarget'); } catch (e) { return false; } };
    const curRows = () => ({
        repair: (typeof repairRows !== 'undefined' && repairRows) || [],
        counter: (typeof counterRows !== 'undefined' && counterRows) || []
    });

    const st = { ym: '', date: '', prev: { repair: null, counter: null }, busy: false };

    function maxDate(rows) { let d = ''; rows.forEach(r => { if (r.date > d) d = r.date; }); return d; }

    function defaults() {
        const c = curRows();
        const d = [maxDate(c.repair), maxDate(c.counter)].sort().pop();
        st.ym = d ? monthOf(d) : '';
        st.date = d || '';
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
        render();
        m.style.display = 'flex';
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
            const p = st.prev[k];
            if (!p) return '<span class="rv-st">No file attached</span>';
            if (p.error) return `<span class="rv-st err">⚠ ${esc(p.error)}</span>`;
            return `<span class="rv-st ok">✓ ${esc(p.name)} - ${fmt(p.inMonth)} lines in ${esc(monthLabel(pym))}` + (p.other ? ` <span class="rv-dim">(${fmt(p.other)} other-date lines ignored)</span>` : '') + '</span>';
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
                <h4>2. Previous year - same month <b>${esc(pym ? monthLabel(pym) : '')}</b> <span class="rv-dim">(used here only, not uploaded)</span></h4>
                <div class="rv-attach">
                    <div class="rv-attach-row"><span class="rv-lbl">Repair Revenue file</span><input type="file" id="rv-prev-repair" accept=".xlsx,.xls,.csv,.txt,.tsv">${status('repair')}</div>
                    <div class="rv-attach-row"><span class="rv-lbl">Counter Sale file</span><input type="file" id="rv-prev-counter" accept=".xlsx,.xls,.csv,.txt,.tsv">${status('counter')}</div>
                </div>
                <div class="rv-hint">Same files as the current month: a column heading row with INVOICE_DT, BRANCH_CD, BRAND_CD and WARRANTY_CODE + INVOICE_AMT (Repair) or NET_PRICE + AVG_PRICE (Counter Sale).</div>
            </div>
            <div class="rv-actions">
                <button type="button" class="ot-btn primary" id="rv-go">Generate Excel Report</button>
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
        $('rv-go').addEventListener('click', generate);
        refreshGo();
    }

    function refreshGo() {
        const info = curInfo(), ok = info.rep.length + info.cnt.length > 0 && st.prev.repair && !st.prev.repair.error && st.prev.counter && !st.prev.counter.error && !st.busy;
        const b = $('rv-go'); if (b) b.disabled = !ok;
    }

    async function attach(kind, file) {
        if (!file) return;
        const pym = prevYearMonth(st.ym);
        try {
            if (typeof mtReadTable !== 'function' || typeof mtBuildRows !== 'function') throw new Error('Monthly Target module is not loaded');
            const rows = mtBuildRows(kind, await mtReadTable(file));
            const inMonth = rows.filter(r => monthOf(r.date) === pym || (kind === 'counter' && r.amt < 0 && r.date < pym + '-01')).length;
            if (!inMonth) throw new Error(`no lines dated ${monthLabel(pym)} were found in this file`);
            st.prev[kind] = { name: file.name, rows: rows, inMonth: inMonth, other: rows.length - inMonth };
        } catch (err) {
            st.prev[kind] = { name: file.name, error: `${file.name}: ${err.message}` };
        }
        const keep = { repair: st.prev.repair, counter: st.prev.counter };
        render();
        st.prev = keep;
    }

    async function generate() {
        const msg = $('rv-msg'), btn = $('rv-go');
        if (!st.ym || !st.prev.repair || !st.prev.counter) return;
        st.busy = true; btn.disabled = true; msg.className = 'rv-msg'; msg.textContent = 'Preparing the Excel file...';
        try {
            await new Promise(r => setTimeout(r, 30));                    // let the message paint
            const c = curRows();
            const res = await buildReportBytes(c, { repair: st.prev.repair.rows, counter: st.prev.counter.rows },
                { ym: st.ym, curDate: st.date });
            const name = `Revenue_Report_${MON[+st.ym.slice(5, 7) - 1]}_${st.ym.slice(0, 4)}.xlsx`;
            const blob = new Blob([res.bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob); a.download = name;
            document.body.appendChild(a); a.click(); a.remove();
            setTimeout(() => URL.revokeObjectURL(a.href), 20000);
            const s = summarize(res.model);
            msg.className = 'rv-msg ok';
            msg.textContent = `✓ ${name} downloaded. ${fmtDay(res.model.curDate)}: sales ${fmt(s.curSales)} vs ${fmt(s.prevSales)} (${fmtDay(res.model.prevDate)}).`;
        } catch (err) {
            console.error(err);
            msg.className = 'rv-msg err'; msg.textContent = '⚠ The report could not be created: ' + err.message;
        }
        st.busy = false; refreshGo();
    }

    function syncButton() {
        const b = $('btn-revenue');
        if (b) b.style.display = allowed() ? '' : 'none';
        if (!user()) closeRevenue();
    }

    function init() {
        const b = $('btn-revenue');
        if (b) b.addEventListener('click', openRevenue);
        syncButton();
        const app = $('app-container');
        if (app) new MutationObserver(syncButton).observe(app, { attributes: true, attributeFilter: ['style'] });
        const nm = $('user-display-name');
        if (nm) new MutationObserver(syncButton).observe(nm, { childList: true, characterData: true, subtree: true });
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
