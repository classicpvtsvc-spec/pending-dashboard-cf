/* ==========================================================================
   TECH. ASSESSMENT MODULE (popup)
   - Admin: Month + Year selection, Upload (saved online per month), view, Excel export.
   - Other users: Month + Year selection (default = latest month uploaded), view, Excel export. Supervisors see only their own branch.
   Stored online as the type "assess" (JSON: months -> { headers, fmts, rows, ... }).
   ========================================================================== */
(function () {
    'use strict';
    if (typeof document === 'undefined') return;
    const $ = id => document.getElementById(id);
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const user = () => (typeof currentUser !== 'undefined' ? currentUser : null);
    const isAdmin = () => !!user() && user().role === 'Admin';
    const API = () => (typeof CLOUD_API !== 'undefined' ? CLOUD_API : '/api/data');
    const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    const THRESHOLD = 18000;          // Collected Labor Amount at or above this is highlighted
    const FROZEN = 4;                 // first 4 columns stay fixed
    const FZ_W = [92, 74, 190, 84];   // widths (px) of the frozen columns

    const st = { months: {}, ym: '', branch: 'ALL', loaded: false, busy: false, msg: '', msgCls: '' };
    const pad = n => String(n).padStart(2, '0');
    const label = ym => MONTHS[+ym.slice(5, 7) - 1] + ' ' + ym.slice(0, 4);
    const sortedMonths = () => Object.keys(st.months).sort();

    async function loadAll() {
        st.loaded = false;
        try {
            const res = await fetch(`${API()}?type=assess`, { cache: 'no-store' });
            const j = res.ok ? JSON.parse(await res.text()) : null;
            st.months = (j && j.months && typeof j.months === 'object') ? j.months : {};
        } catch (e) { st.months = {}; }
        st.loaded = true;
    }

    /* ---------- the rows this user may see ---------- */
    function visibleRows(m) {
        if (!m) return [];
        const bi = m.branchCol || 0;
        if (user() && user().role === 'Supervisor') {
            const b = String(user().branch || '').trim().toLowerCase();
            return m.rows.filter(r => String(r[bi] == null ? '' : r[bi]).trim().toLowerCase() === b);
        }
        if (st.branch && st.branch !== 'ALL') {              // Admin / Manager branch filter
            const sel = st.branch.toLowerCase();
            return m.rows.filter(r => String(r[bi] == null ? '' : r[bi]).trim().toLowerCase() === sel);
        }
        return m.rows;
    }

    /* ---------- cell formatting ---------- */
    function fmtVal(v, nf) {
        if (v === null || v === undefined || v === '') return '';
        if (typeof v !== 'number') return String(v);
        if (nf === '#,##0') return Math.round(v).toLocaleString('en-US');
        if (nf === '0.0') return v.toFixed(1);
        if (nf === '0%') return Math.round(v * 100) + '%';
        return Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100);
    }
    const colWidth = (h, i, nf) => i < FROZEN ? FZ_W[i] : Math.max(nf === '0%' ? 74 : 72, Math.min(130, String(h).length * 7 + 14));

    /* ---------- popup ---------- */
    function ensureModal() {
        let m = $('as-modal');
        if (m) return m;
        m = document.createElement('div');
        m.id = 'as-modal'; m.className = 'modal-overlay as-overlay'; m.style.display = 'none';
        m.innerHTML = `
            <div class="modal-card as-card" role="dialog" aria-modal="true" aria-labelledby="as-title">
                <div class="modal-header">
                    <h3 id="as-title">Tech. Assessment</h3>
                    <button type="button" class="btn-close" id="as-close" aria-label="Close">&times;</button>
                </div>
                <div class="modal-body as-body" id="as-body"></div>
            </div>`;
        document.body.appendChild(m);
        $('as-close').addEventListener('click', closeAssess);
        document.addEventListener('keydown', e => { if (e.key === 'Escape' && m.style.display !== 'none') closeAssess(); });
        return m;
    }
    function closeAssess() { const m = $('as-modal'); if (m) m.style.display = 'none'; }

    async function openAssess() {
        if (!user()) return;
        const m = ensureModal();
        $('as-body').innerHTML = '<div class="as-empty">Loading...</div>';
        m.style.display = 'flex';
        st.msg = '';
        await loadAll();
        const ms = sortedMonths();
        const now = new Date();
        st.ym = ms.length ? ms[ms.length - 1] : now.getFullYear() + '-' + pad(now.getMonth() + 1);   // default: latest month with data
        render();
    }

    function yearList() {
        const ys = new Set(sortedMonths().map(k => +k.slice(0, 4)));
        const y = new Date().getFullYear();
        ys.add(y); ys.add(+st.ym.slice(0, 4));
        if (isAdmin()) { ys.add(y - 1); ys.add(y + 1); }
        return Array.from(ys).sort((a, b) => a - b);
    }

    /** Branch names present in a month (for the Admin / Manager filter). */
    function branchesOf(m) {
        if (!m) return [];
        const bi = m.branchCol || 0, set = new Set();
        m.rows.forEach(r => { const b = String(r[bi] == null ? '' : r[bi]).trim(); if (b) set.add(b); });
        return Array.from(set).sort((a, b) => a.localeCompare(b));
    }
    const canFilterBranch = () => !!user() && (user().role === 'Admin' || user().role === 'Manager');

    function render() {
        const body = $('as-body');
        if (!body) return;
        const m = st.months[st.ym];
        const branches = canFilterBranch() ? branchesOf(m) : [];
        if (st.branch !== 'ALL' && !branches.some(b => b.toLowerCase() === st.branch.toLowerCase())) st.branch = 'ALL';
        const rows = visibleRows(m);
        const y = +st.ym.slice(0, 4), mo = +st.ym.slice(5, 7);
        const when = m && m.uploadedAt ? new Date(m.uploadedAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '';
        let table = '';
        if (!st.loaded) table = '<div class="as-empty">Loading...</div>';
        else if (!m) table = `<div class="as-empty">No assessment data has been uploaded for ${esc(label(st.ym))}.</div>`;
        else if (!rows.length) table = `<div class="as-empty">No assessment rows for your branch in ${esc(label(st.ym))}.</div>`;
        else table = tableHtml(m, rows);
        body.innerHTML = `
            <div class="as-bar">
                <label class="as-field"><span>Month</span><select id="as-month">${MONTHS.map((n, i) => `<option value="${i + 1}"${i + 1 === mo ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
                <label class="as-field"><span>Year</span><select id="as-year">${yearList().map(v => `<option value="${v}"${v === y ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
                ${branches.length ? `<label class="as-field"><span>Branch</span><select id="as-branch"><option value="ALL">All branches</option>${branches.map(b => `<option value="${esc(b)}"${b.toLowerCase() === st.branch.toLowerCase() ? ' selected' : ''}>${esc(b)}</option>`).join('')}</select></label>` : ''}
                ${isAdmin() ? '<button type="button" class="as-btn primary" id="as-upload">⇪ Upload</button><input type="file" id="as-file" accept=".xlsx,.xls,.csv" style="display:none">' : ''}
                <button type="button" class="as-btn" id="as-export"${rows.length ? '' : ' disabled'}>⬇ Export Excel</button>
                <span class="as-msg ${st.msgCls}" id="as-msg">${esc(st.msg)}</span>
                <span class="as-info">${m ? `${rows.length} technician(s) &middot; ${esc(label(st.ym))}${m.uploadedBy ? ' &middot; uploaded by ' + esc(m.uploadedBy) + (when ? ', ' + esc(when) : '') : ''}` : ''}</span>
            </div>
            ${table}`;
        const go = () => { st.ym = $('as-year').value + '-' + pad(+$('as-month').value); st.msg = ''; render(); };
        $('as-month').addEventListener('change', go);
        $('as-year').addEventListener('change', go);
        $('as-export').addEventListener('click', exportExcel);
        if ($('as-branch')) $('as-branch').addEventListener('change', e => { st.branch = e.target.value; st.msg = ''; render(); });
        if (isAdmin()) {
            $('as-upload').addEventListener('click', () => $('as-file').click());
            $('as-file').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; if (f) uploadFile(f); });
        }
    }

    function tableHtml(m, rows) {
        const H = m.headers, F = m.fmts || [], ac = m.amtCol;
        let left = 0; const offs = [];
        for (let i = 0; i < FROZEN; i++) { offs.push(left); left += FZ_W[i]; }
        const widths = H.map((h, i) => colWidth(h, i, F[i]));
        const total = widths.reduce((a, b) => a + b, 0);
        const fz = i => i < FROZEN ? ` fz${i === FROZEN - 1 ? ' fz-last' : ''}" style="left:${offs[i]}px` : '';
        let h = `<div class="as-wrap"><table class="as-table" style="width:${total}px"><colgroup>${widths.map(w => `<col style="width:${w}px">`).join('')}</colgroup><thead><tr>`;
        H.forEach((t, i) => { h += `<th class="${i < FROZEN ? 'fz' + (i === FROZEN - 1 ? ' fz-last' : '') : ''}"${i < FROZEN ? ` style="left:${offs[i]}px"` : ''}>${esc(t)}</th>`; });
        h += '</tr></thead><tbody>';
        rows.forEach(r => {
            h += '<tr>';
            H.forEach((_, i) => {
                const v = r[i], isNum = typeof v === 'number';
                const cls = [];
                if (i < FROZEN) { cls.push('fz'); if (i === FROZEN - 1) cls.push('fz-last'); }
                if (i === 3 || i === 4) cls.push('ctr'); else if (isNum) cls.push('num'); else if (i !== 5 && String(v == null ? '' : v).length <= 3) cls.push('ctr');
                if (i === ac && isNum && v >= THRESHOLD) cls.push('as-hi');
                h += `<td class="${cls.join(' ')}"${i < FROZEN ? ` style="left:${offs[i]}px"` : ''}>${esc(fmtVal(v, F[i]))}</td>`;
            });
            h += '</tr>';
        });
        return h + '</tbody></table></div>';
    }

    /* ---------- Admin: read the Excel and save the month online ---------- */
    function setMsg(t, cls) { st.msg = t; st.msgCls = cls || ''; const el = $('as-msg'); if (el) { el.textContent = t; el.className = 'as-msg ' + (cls || ''); } }

    async function parseSheet(file) {
        if (typeof XLSX === 'undefined' || !XLSX.read) throw new Error('Excel reader is not loaded (check the internet connection)');
        const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellNF: true });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const grid = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' });
        let hr = grid.findIndex((r, i) => i < 15 && r.some(c => /^branch\s*name$/i.test(String(c).trim())));
        if (hr < 0) throw new Error('The heading row (Branch Name ...) was not found');
        const clean = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
        let n = grid[hr].length; while (n > 0 && clean(grid[hr][n - 1]) === '') n--;
        const headers = grid[hr].slice(0, n).map(clean);
        const bi = Math.max(0, headers.findIndex(h => /^branch\s*name$/i.test(h)));
        const ei = Math.max(0, headers.findIndex(h => /employee\s*name/i.test(h)));
        let ac = headers.findIndex(h => /collected\s*labou?r/i.test(h)); if (ac < 0) ac = 10;
        const rows = [];
        for (let r = hr + 1; r < grid.length; r++) {
            const g = grid[r];
            if (clean(g[bi]) === '' && clean(g[ei]) === '') continue;
            rows.push(headers.map((_, i) => {
                const v = g[i];
                if (typeof v === 'number') return Math.round(v * 1e6) / 1e6;
                return clean(v);
            }));
        }
        if (!rows.length) throw new Error('No data rows were found');
        // number formats, taken from the first data row of the sheet
        const fmts = headers.map((_, i) => {
            const c = ws[XLSX.utils.encode_cell({ r: hr + 1, c: i })], z = c && c.z ? String(c.z) : 'General';
            return /%/.test(z) ? '0%' : (/#,##0/.test(z) && !/\./.test(z) ? '#,##0' : (/^0\.0$/.test(z) ? '0.0' : 'General'));
        });
        return { headers: headers, fmts: fmts, rows: rows, branchCol: bi, amtCol: ac };
    }

    async function uploadFile(file) {
        if (!isAdmin() || st.busy) return;
        st.busy = true;
        const ym = st.ym;
        try {
            setMsg('Reading the file...');
            const p = await parseSheet(file);
            if (!confirm(`Save ${p.rows.length} technician rows as ${label(ym)}?${st.months[ym] ? '\n\nThe data already saved for this month will be replaced.' : ''}`)) { setMsg(''); st.busy = false; return; }
            setMsg('Saving online...');
            // fetch the latest saved data first, so other months are never lost
            await loadAll();
            st.months[ym] = Object.assign({}, p, { fileName: file.name, uploadedBy: typeof displayName === 'function' ? displayName(user()) : 'Admin', uploadedAt: new Date().toISOString() });
            const payload = new Blob([JSON.stringify({ v: 1, months: st.months })], { type: 'application/json' });
            if (typeof getAdminUploadKey !== 'function') throw new Error('Admin upload is not available');
            let key = getAdminUploadKey(false);
            if (!key) throw new Error('Admin Upload Key was not entered');
            for (let attempt = 0; attempt < 2; attempt++) {
                const res = await fetch(`${API()}?type=assess`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/octet-stream', 'x-admin-key': key, 'x-file-name': encodeURIComponent('assessment.json'), 'x-uploaded-by': encodeURIComponent(typeof displayName === 'function' ? displayName(user()) : 'Admin') },
                    body: payload
                });
                if (res.status === 401) {
                    try { sessionStorage.removeItem(typeof CLOUD_KEY_STORAGE !== 'undefined' ? CLOUD_KEY_STORAGE : 'dashboard_admin_upload_key'); } catch (e) { /* ignore */ }
                    key = getAdminUploadKey(true);
                    if (!key) throw new Error('Admin Upload Key was not entered');
                    continue;
                }
                if (!res.ok) { let msg = 'Server error ' + res.status; try { msg = (await res.json()).error || msg; } catch (e) { /* ignore */ } throw new Error(msg); }
                st.msg = `✓ ${label(ym)} saved online (${p.rows.length} rows). All users can view it now.`; st.msgCls = 'ok';
                st.busy = false; render(); return;
            }
            throw new Error('Not saved');
        } catch (err) {
            console.error(err);
            await loadAll();
            st.msg = '⚠ ' + err.message; st.msgCls = 'err';
            st.busy = false; render(); return;
        }
        st.busy = false;
    }

    /* ---------- Excel export (what this user sees, with the title row) ---------- */
    async function exportExcel() {
        const m = st.months[st.ym], rows = visibleRows(m);
        if (!m || !rows.length) return;
        try {
            const xl = window.RevenueReport && window.RevenueReport._xl;
            if (!xl) throw new Error('Excel writer is not loaded');
            const book = new xl.Book();
            const title = 'Technician assessment for the month ' + label(st.ym);
            const H = m.headers, F = m.fmts || [];
            const ws = book.addSheet('Assessment', { freeze: 'E3', widths: (() => { const w = {}; H.forEach((h, i) => { w[colLetter(i + 1)] = Math.max(i < FROZEN ? [13, 9, 26, 11][i] : 9, i < FROZEN ? 0 : Math.min(18, String(h).length + 3)); }); return w; })() });
            const bd = { l: 'thin', r: 'thin', t: 'thin', b: 'thin' };
            const T = { font: { b: true, sz: 16, color: 'FFFFFF' }, fill: '1F7A3E', al: { h: 'center', v: 'center' } };
            ws.set(1, 1, title, T);
            for (let c = 2; c <= H.length; c++) ws.style(1, c, T);
            ws.merge('A1:' + colLetter(H.length) + '1');
            ws.heights[1] = 28; ws.heights[2] = 32;
            H.forEach((h, i) => ws.set(2, i + 1, h, { font: { b: true, sz: 10 }, fill: 'B8D3EF', border: bd, al: { h: 'center', v: 'center', wrap: true } }));
            rows.forEach((r, ri) => {
                H.forEach((_, i) => {
                    const v = r[i], isNum = typeof v === 'number';
                    const hi = i === m.amtCol && isNum && v >= THRESHOLD;
                    const spec = { border: bd, font: { sz: 10, b: hi, color: hi ? '006100' : '000000' }, al: { h: isNum ? undefined : (String(v == null ? '' : v).length <= 3 ? 'center' : 'left') } };
                    if (hi) spec.fill = 'C6EFCE';
                    if (isNum && F[i] && F[i] !== 'General') spec.nf = F[i];
                    ws.set(3 + ri, i + 1, v === '' || v == null ? null : v, spec);
                });
            });
            const bytes = await book.bytes();
            const name = `Technician_Assessment_${MONTHS[+st.ym.slice(5, 7) - 1]}_${st.ym.slice(0, 4)}.xlsx`;
            const a = document.createElement('a');
            a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
            a.download = name; document.body.appendChild(a); a.click(); a.remove();
            setTimeout(() => URL.revokeObjectURL(a.href), 60000);
            setMsg('✓ ' + name + ' downloaded', 'ok');
        } catch (err) { console.error(err); setMsg('⚠ Export failed: ' + err.message, 'err'); }
    }
    function colLetter(n) { let s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; }

    /* ---------- buttons ---------- */
    function syncButtons() {
        const top = $('btn-assess'), adm = $('btn-assess-admin');
        if (top) top.style.display = user() && !isAdmin() ? '' : 'none';     // top bar: every user except Admin
        if (adm) adm.style.display = isAdmin() ? '' : 'none';                // Admin: under the Admin menu
        if (!user()) closeAssess();
    }
    function init() {
        const top = $('btn-assess'), adm = $('btn-assess-admin');
        if (top) top.addEventListener('click', openAssess);
        if (adm) adm.addEventListener('click', openAssess);
        syncButtons();
        const app = $('app-container');
        if (app) new MutationObserver(syncButtons).observe(app, { attributes: true, attributeFilter: ['style'] });
        const nm = $('user-display-name');
        if (nm) new MutationObserver(syncButtons).observe(nm, { childList: true, characterData: true, subtree: true });
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
    window.TechAssessment = { open: openAssess, _parse: parseSheet };
})();
