/* ==========================================================================
   TECHNICIANS PRODUCTIVITY table (shown under "Daily Closing - Tech Wise")
   Closed jobs / average per day / labor collected come from the CLOSURE data (current month only);
   the pending columns come from the PENDING data (same rules as the KPI cards).
   - Shows the current month (on the 1st of a month the previous month is shown).
   - The Admin's browser stores the month's table online (type "techprod"), so finished months stay available in the Year / Month filter.
   Uses globals of app.js: closureData, rawData, hasPendingPartStatus, hasAvailablePartStatus, avgDayWeight, currentUser, ...
   ========================================================================== */
(function () {
    'use strict';
    const $ = id => document.getElementById(id);
    const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    const pad = n => String(n).padStart(2, '0');
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const lc = s => String(s == null ? '' : s).trim().toLowerCase();
    const API = () => (typeof CLOUD_API !== 'undefined' ? CLOUD_API : '/api/data');
    const label = ym => MON[+ym.slice(5, 7) - 1] + ' ' + ym.slice(0, 4);
    const fmtInt = n => Math.round(n).toLocaleString('en-US');
    const fmtAvgV = v => (Number.isInteger(v) ? String(v) : v.toFixed(1));

    // ---- which month is "current": the 1st of a month still shows the previous (just finished) month
    function liveMonth() {
        const d = new Date();
        if (d.getDate() === 1) d.setMonth(d.getMonth() - 1, 1);
        return d.getFullYear() + '-' + pad(d.getMonth() + 1);
    }

    const state = { sel: '', store: { months: {} }, storeLoaded: false, loading: false, saveTimer: null, lastSavedSig: '' };

    /* ---------------- calculation ---------------- */
    /** Net labor of one closed job: the discount is deducted only when the job has no parts amount (blank / 0); OTHER_AMT is added for the listed warranty types (set in app.js). */
    function netLabor(c) {
        const labor = +c.labor || 0, disc = +c.disc || 0, part = +c.partAmt || 0;
        return ((disc > 0 && !(part > 0)) ? labor - disc : labor) + (+c.other || 0);   // + OTHER_AMT for Out Of / Samsung / Hisense / Xiaomi / AUX warranty
    }
    const weightOf = dates => {
        const list = Array.from(dates);
        const f = typeof avgDayWeight === 'function' ? avgDayWeight : () => 1;
        return list.reduce((s, d) => s + f(d), 0) || list.length;
    };

    /** Rows for every branch: [branch, name, code, closed, labor, pending, partsPending, exceptParts, partsAvailable] + the day weights per branch. */
    function compute(ym) {
        const C = (typeof closureData !== 'undefined' ? closureData : []).filter(c => String(c.date).slice(0, 7) === ym);
        const P = typeof rawData !== 'undefined' ? rawData : [];
        const rows = new Map();                       // key: branch|techKey
        const datesAll = new Set(), datesBy = {};
        C.forEach(c => {
            datesAll.add(c.date);
            const bk = lc(c.branch);
            (datesBy[bk] = datesBy[bk] || new Set()).add(c.date);
            const key = bk + '|' + lc(c.techKey);
            let r = rows.get(key);
            if (!r) { r = { branch: c.branch, name: c.tech, code: c.techKey && c.techKey !== c.tech ? c.techKey : '', closed: 0, labor: 0, pend: 0, pp: 0, ep: 0, pa: 0 }; rows.set(key, r); }
            r.closed++; r.labor += netLabor(c);
        });
        // pending jobs go to the technician (same branch + same name); pending-only technicians get their own row
        const byName = new Map();
        rows.forEach(r => { const k = lc(r.branch) + '|' + lc(r.name); const cur = byName.get(k); if (!cur || r.closed > cur.closed) byName.set(k, r); });
        P.forEach(p => {
            const tn = String(p.technician || '').trim();
            if (!tn || lc(tn) === 'unassigned') return;
            const k = lc(p.branch) + '|' + lc(tn);
            let r = byName.get(k);
            if (!r) { r = { branch: p.branch, name: tn, code: '', closed: 0, labor: 0, pend: 0, pp: 0, ep: 0, pa: 0 }; rows.set('p|' + k, r); byName.set(k, r); }
            r.pend++;
            if (hasPendingPartStatus(p)) r.pp++; else r.ep++;
            if (hasAvailablePartStatus(p)) r.pa++;
        });
        const dayW = { ALL: weightOf(datesAll) };
        Object.keys(datesBy).forEach(b => { dayW[b] = weightOf(datesBy[b]); });
        const last = C.reduce((m, c) => (c.date > m ? c.date : m), '');   // latest closing date of the month
        return { last: last, rows: Array.from(rows.values()).map(r => [r.branch, r.name, r.code, r.closed, Math.round(r.labor * 100) / 100, r.pend, r.pp, r.ep, r.pa]), dayW: dayW, hasClosure: C.length > 0 };
    }

    /* ---------------- who sees what ---------------- */
    function branchScope() {
        // Supervisors: own branch only. Admin / Manager: follow the page's Branch filter (All by default).
        if (typeof currentUser !== 'undefined' && currentUser && currentUser.role === 'Supervisor') return lc(currentUser.branch);
        const sel = $('branch-filter');
        return sel && sel.value !== 'ALL' ? lc(sel.value) : 'ALL';
    }
    function view(data) {
        const scope = branchScope();
        const rows = data.rows.filter(r => scope === 'ALL' || lc(r[0]) === scope);
        const w = data.dayW[scope] || (scope === 'ALL' ? data.dayW.ALL : 0) || 0;
        const out = rows.map(r => ({ branch: r[0], name: r[1], code: r[2], closed: r[3], avg: w ? r[3] / w : 0, labor: r[4], pend: r[5], pp: r[6], ep: r[7], pa: r[8] }));
        out.sort((a, b) => (b.avg - a.avg) || (b.labor - a.labor) || String(a.name).localeCompare(String(b.name)));   // highest Average close/day first
        const tot = out.reduce((t, r) => { t.closed += r.closed; t.labor += r.labor; t.pend += r.pend; t.pp += r.pp; t.ep += r.ep; t.pa += r.pa; return t; }, { closed: 0, labor: 0, pend: 0, pp: 0, ep: 0, pa: 0 });
        tot.avg = w ? tot.closed / w : 0;
        return { rows: out, tot: tot };
    }

    /* ---------------- cloud history ---------------- */
    async function loadStore() {
        if (state.loading || state.storeLoaded) return;
        state.loading = true;
        try {
            const res = await fetch(`${API()}?type=techprod`, { cache: 'no-store' });
            const j = res.ok ? JSON.parse(await res.text()) : null;
            state.store = { months: (j && j.months) || {} };
        } catch (e) { state.store = { months: {} }; }
        state.storeLoaded = true; state.loading = false;
        render();
    }
    /** Admin only: keep the current month's table online (silently; only when the Upload Key is already known in this session). */
    function scheduleSave() {
        if (typeof currentUser === 'undefined' || !currentUser || currentUser.role !== 'Admin') return;
        clearTimeout(state.saveTimer);
        state.saveTimer = setTimeout(saveSnapshot, 4000);
    }
    async function saveSnapshot() {
        try {
            if (!state.storeLoaded) { await loadStore(); }
            const ym = liveMonth(), data = compute(ym);
            if (!data.hasClosure) return;                                   // never replace a stored month with empty data
            const sig = JSON.stringify([data.rows, data.dayW, data.last]);
            const old = state.store.months[ym];
            if (sig === state.lastSavedSig || (old && JSON.stringify([old.rows, old.dayW, old.last]) === sig)) return;
            const key = sessionStorage.getItem(CLOUD_KEY_STORAGE);
            if (!key) return;                                               // no prompt: it is saved after the next upload / refresh with the key entered
            let latest = {};
            try { const r = await fetch(`${API()}?type=techprod`, { cache: 'no-store' }); if (r.ok) latest = (JSON.parse(await r.text()).months) || {}; } catch (e) { /* start fresh */ }
            latest[ym] = { rows: data.rows, dayW: data.dayW, last: data.last, savedAt: new Date().toISOString(), savedBy: typeof displayName === 'function' ? displayName(currentUser) : 'Admin' };
            const res = await fetch(`${API()}?type=techprod`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/octet-stream', 'x-admin-key': key, 'x-file-name': encodeURIComponent('techprod.json'), 'x-uploaded-by': encodeURIComponent(typeof displayName === 'function' ? displayName(currentUser) : 'Admin') },
                body: new Blob([JSON.stringify({ v: 1, months: latest })], { type: 'application/json' })
            });
            if (res.ok) { state.lastSavedSig = sig; state.store = { months: latest }; renderFilter(); }
        } catch (e) { console.warn('Technicians Productivity month could not be stored:', e); }
    }

    /* ---------------- rendering ---------------- */
    function months() {
        const set = new Set(Object.keys(state.store.months));
        set.add(liveMonth());
        return Array.from(set).sort();
    }
    function renderFilter() {
        const ys = $('tp-year'), ms = $('tp-month');
        if (!ys || !ms) return;
        const all = months();
        if (!state.sel || !all.includes(state.sel)) state.sel = liveMonth();
        const years = Array.from(new Set(all.map(m => m.slice(0, 4)))).sort();
        ys.innerHTML = years.map(y => `<option value="${y}"${y === state.sel.slice(0, 4) ? ' selected' : ''}>${y}</option>`).join('');
        ms.innerHTML = all.filter(m => m.startsWith(state.sel.slice(0, 4))).map(m => `<option value="${m}"${m === state.sel ? ' selected' : ''}>${MON[+m.slice(5, 7) - 1]}${m === liveMonth() ? ' (current)' : ''}</option>`).join('');
    }

    let current = null;      // what is on screen (for the export)
    function render() {
        const tbl = $('table-tech-productivity');
        if (!tbl) return;
        renderFilter();
        const live = liveMonth(), isLive = state.sel === live;
        let data = null, note = '', fromStore = false;
        if (isLive) {
            data = compute(live);
            if (!data.hasClosure && state.store.months[live]) { data = state.store.months[live]; fromStore = true; }
        } else {
            data = state.store.months[state.sel]; fromStore = true;
        }
        if (!data) {
            $('tp-month-label').textContent = '- ' + label(state.sel); tbl.innerHTML = ''; $('tp-note').textContent = 'No data stored for ' + label(state.sel) + '.'; $('tp-note').className = 'tp-note warn'; current = null; return; }
        const v = view(data);
        const until = data.last ? ' (until ' + data.last.slice(8, 10) + '/' + data.last.slice(5, 7) + '/' + data.last.slice(0, 4) + ')' : '';
        $('tp-month-label').textContent = '- ' + label(state.sel) + until;
        current = { ym: state.sel, v: v, until: until };
        if (fromStore) note = 'Saved month data' + (data.savedAt ? ' (stored ' + new Date(data.savedAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) + '). Pending columns are as stored at that time.' : '.');
        else if (typeof closureHasAmounts !== 'undefined' && !closureHasAmounts && data.hasClosure) note = 'The saved Closure file has no LABOR_AMT column: labor amounts show 0 until the Admin uploads the Closure file again.';
        $('tp-note').textContent = note; $('tp-note').className = 'tp-note' + (note.startsWith('The saved Closure') ? ' warn' : '');
        const clickable = !fromStore;      // pending numbers open the Detailed Job Overview (live data only)
        const cell = (n, r, metric, text) => {
            if (!clickable || !n) return `<td class="num">${n ? n : ''}</td>`;
            return `<td class="num clickable-cell" data-b="${esc(r.branch)}" data-t="${esc(r.name)}" data-m="${metric}" data-l="${esc(text + ': ' + r.name)}">${n}</td>`;
        };
        let h = '<thead><tr><th>Branch</th><th>Technician Name(ID)</th><th>Total Closed Jobs</th><th>Average close/day</th><th>Total Labor Amount Collected</th><th>Total In Hand pending Jobs</th><th>Parts Pending jobs</th><th>Pending Except Parts</th><th>Parts Available jobs</th></tr></thead><tbody>';
        v.rows.forEach(r => {
            h += `<tr><td>${esc(r.branch)}</td><td class="name">${esc(r.name)}${r.code ? ' (' + esc(r.code) + ')' : ''}</td><td class="num">${r.closed || ''}</td><td class="num">${r.closed ? fmtAvgV(r.avg) : ''}</td><td class="num${r.labor >= 18000 ? ' tp-hi' : ''}">${r.labor ? fmtInt(r.labor) : ''}</td>` +
                cell(r.pend, r, 'ALL', 'Pending Jobs') + cell(r.pp, r, 'PARTS_PEND', 'Parts Pending') + cell(r.ep, r, 'EXCEPT_PARTS', 'Pending Except Parts') + cell(r.pa, r, 'PARTS_AVAIL', 'Parts Available') + '</tr>';
        });
        if (v.rows.length) h += `<tr class="tp-total"><td colspan="2">Total</td><td class="num">${v.tot.closed}</td><td class="num">${fmtAvgV(v.tot.avg)}</td><td class="num">${fmtInt(v.tot.labor)}</td><td class="num">${v.tot.pend}</td><td class="num">${v.tot.pp}</td><td class="num">${v.tot.ep}</td><td class="num">${v.tot.pa}</td></tr>`;
        else h += '<tr><td colspan="9" class="ctr">No technician data for this month.</td></tr>';
        tbl.innerHTML = h + '</tbody>';
    }

    /* ---------------- Excel export ---------------- */
    function exportExcel() {
        if (!current || typeof XLSX === 'undefined') { alert('No data to export.'); return; }
        const v = current.v;
        const head = ['Branch', 'Technician Name(ID)', 'Total Closed Jobs', 'Average close/day', 'Total Labor Amount Collected', 'Total In Hand pending Jobs', 'Parts Pending jobs', 'Pending Except Parts', 'Parts Available jobs'];
        const aoa = [['TECHNICIANS PRODUCTIVITY - ' + label(current.ym) + (current.until || '')], [], head];
        v.rows.forEach(r => aoa.push([r.branch, r.name + (r.code ? ' (' + r.code + ')' : ''), r.closed, r.closed ? Math.round(r.avg * 10) / 10 : '', Math.round(r.labor * 100) / 100, r.pend, r.pp, r.ep, r.pa]));
        aoa.push(['Total', '', v.tot.closed, Math.round(v.tot.avg * 10) / 10, Math.round(v.tot.labor * 100) / 100, v.tot.pend, v.tot.pp, v.tot.ep, v.tot.pa]);
        const ws = XLSX.utils.aoa_to_sheet(aoa);
        ws['!cols'] = [{ wch: 14 }, { wch: 34 }, { wch: 12 }, { wch: 12 }, { wch: 16 }, { wch: 14 }, { wch: 12 }, { wch: 14 }, { wch: 14 }];
        ws['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 8 } }];
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Technicians Productivity');
        XLSX.writeFile(wb, `Technicians_Productivity_${MON[+current.ym.slice(5, 7) - 1]}_${current.ym.slice(0, 4)}.xlsx`);
    }

    /* ---------------- hooks ---------------- */
    window.renderTechProductivity = function () {
        if (!$('table-tech-productivity')) return;
        if (!state.storeLoaded) loadStore();
        render();
        scheduleSave();
    };
    function init() {
        const ys = $('tp-year'), ms = $('tp-month'), ex = $('tp-export');
        if (ys) ys.addEventListener('change', () => { const m = months().filter(x => x.startsWith(ys.value)); state.sel = m.includes(state.sel.replace(/^\d{4}/, ys.value)) ? state.sel.replace(/^\d{4}/, ys.value) : m[m.length - 1]; render(); });
        if (ms) ms.addEventListener('change', () => { state.sel = ms.value; render(); });
        if (ex) ex.addEventListener('click', exportExcel);
        const tb = $('table-tech-productivity');
        if (tb) tb.addEventListener('click', e => {      // pending numbers -> Detailed Job Overview
            const td = e.target.closest('td[data-m]');
            if (td && typeof filterDetailedTable === 'function') filterDetailedTable('TECH_PROD', td.dataset.l, { branch: td.dataset.b, tech: td.dataset.t, metric: td.dataset.m }, true);
        });
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
