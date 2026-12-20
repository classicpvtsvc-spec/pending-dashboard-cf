/* ==========================================================================
   PUSH NOTIFICATION MODULE
   - Admin ("PUSH NOTIFICATION" in the Admin menu): creates pop-up notifications (text and/or image), chooses the period,
     how many times a day each user sees it, and which users get it (default: everyone). Saved online as the type "notices".
   - Users: the pop-up appears automatically after login / refresh / re-open of the dashboard and closes only with the OK button.
   ========================================================================== */
(function () {
    'use strict';
    if (typeof document === 'undefined') return;
    const $ = id => document.getElementById(id);
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const user = () => (typeof currentUser !== 'undefined' ? currentUser : null);
    const isAdmin = () => !!user() && user().role === 'Admin';
    const API = () => (typeof CLOUD_API !== 'undefined' ? CLOUD_API : '/api/data');
    const MAX_ITEMS = 20, MAX_IMG = 1.5 * 1024 * 1024, MAX_JSON = 9 * 1024 * 1024;
    const pad = n => String(n).padStart(2, '0');
    const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
    const today = () => ymd(new Date());
    const newId = () => 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

    /* ---------- storage ---------- */
    async function loadItems() {
        try {
            const res = await fetch(`${API()}?type=notices`, { cache: 'no-store' });
            if (!res.ok) return [];
            const j = JSON.parse(await res.text());
            return Array.isArray(j.items) ? j.items : [];
        } catch (e) { return []; }
    }
    async function saveItems(items) {
        const payload = JSON.stringify({ v: 1, items: items });
        if (payload.length > MAX_JSON) throw new Error('Too much image data. Delete some old notifications first.');
        if (typeof getAdminUploadKey !== 'function') throw new Error('Admin upload is not available');
        let key = getAdminUploadKey(false);
        if (!key) throw new Error('Admin Upload Key was not entered');
        for (let attempt = 0; attempt < 2; attempt++) {
            const res = await fetch(`${API()}?type=notices`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/octet-stream', 'x-admin-key': key, 'x-file-name': encodeURIComponent('notices.json'), 'x-uploaded-by': encodeURIComponent(typeof displayName === 'function' ? displayName(user()) : 'Admin') },
                body: new Blob([payload], { type: 'application/json' })
            });
            if (res.status === 401) {
                try { sessionStorage.removeItem(typeof CLOUD_KEY_STORAGE !== 'undefined' ? CLOUD_KEY_STORAGE : 'dashboard_admin_upload_key'); } catch (e) { /* ignore */ }
                key = getAdminUploadKey(true);
                if (!key) throw new Error('Admin Upload Key was not entered');
                continue;
            }
            if (!res.ok) { let msg = 'Server error ' + res.status; try { msg = (await res.json()).error || msg; } catch (e) { /* ignore */ } throw new Error(msg); }
            return;
        }
        throw new Error('Not saved');
    }

    /* ==========================================================================
       USER SIDE: show the notifications
       ========================================================================== */
    const seenKey = (u, id) => `dash_notice_seen:${u}:${id}:${today()}`;
    const seenCount = (u, id) => { try { return parseInt(localStorage.getItem(seenKey(u, id)) || '0', 10) || 0; } catch (e) { return 0; } };
    const bumpSeen = (u, id) => { try { localStorage.setItem(seenKey(u, id), String(seenCount(u, id) + 1)); } catch (e) { /* ignore */ } };

    function due(n, uname) {
        if (n.active === false) return false;
        const t = today();
        if (n.start && t < n.start) return false;
        if (n.end && t > n.end) return false;
        if (Array.isArray(n.users) && !n.users.some(x => String(x).toLowerCase() === String(uname).toLowerCase())) return false;
        const per = +n.perDay || 0;                       // 0 = every time the dashboard opens
        return per === 0 || seenCount(uname, n.id) < per;
    }

    /** Largest font size (px) at which the text still fits its box without scrolling. */
    function fitText(box, max, min) {
        const span = box.firstElementChild;
        let lo = min, hi = max;
        const fits = s => { span.style.fontSize = s + 'px'; return span.scrollHeight <= box.clientHeight + 1 && span.scrollWidth <= box.clientWidth + 1; };
        if (fits(hi)) return;
        while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (fits(mid)) lo = mid; else hi = mid; }
        fits(lo);
    }

    /** Shows one notification; resolves when the user presses OK. preview = admin preview (not counted). */
    function showPopup(n, pos) {
        return new Promise(resolve => {
            const ov = document.createElement('div');
            ov.className = 'nt-popup-overlay'; ov.id = 'nt-popup';
            const hasImg = !!n.image, hasTxt = !!(n.text && n.text.trim());
            ov.innerHTML = `
                <div class="nt-popup" role="alertdialog" aria-modal="true" style="position:relative">
                    ${pos ? `<span class="nt-count">${esc(pos)}</span>` : ''}
                    <div class="nt-stage">
                        ${hasImg ? `<div class="nt-img-box${hasTxt ? '' : ' solo'}"><img alt="Notification"></div>` : ''}
                        ${hasTxt ? `<div class="nt-text ${hasImg ? 'sub' : 'only'}"><span></span></div>` : ''}
                    </div>
                    <div class="nt-foot"><button type="button" class="nt-ok" id="nt-ok">OK</button></div>
                </div>`;
            document.body.appendChild(ov);
            if (hasImg) ov.querySelector('img').src = n.image;
            const tb = ov.querySelector('.nt-text');
            if (tb) tb.firstElementChild.textContent = n.text;
            const fit = () => { if (tb) fitText(tb, hasImg ? 34 : 150, 12); };
            fit();
            const img = ov.querySelector('img');
            if (img) img.addEventListener('load', fit);
            window.addEventListener('resize', fit);
            // it can only be closed with the OK button (Esc and clicks outside do nothing)
            const block = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); } };
            document.addEventListener('keydown', block, true);
            $('nt-ok').addEventListener('click', () => {
                document.removeEventListener('keydown', block, true);
                window.removeEventListener('resize', fit);
                ov.remove();
                resolve();
            });
            setTimeout(() => { const b = $('nt-ok'); if (b) b.focus(); }, 50);
        });
    }

    let checkedFor = null, showing = false;
    let known = null;                  // id -> updatedAt of every notification already looked at in this session (null = first check not done yet)
    let selfSaveAt = 0, livePending = false;

    async function showList(uname, items) {
        showing = true;
        for (let i = 0; i < items.length; i++) {
            bumpSeen(uname, items[i].id);
            await showPopup(items[i], items.length > 1 ? `${i + 1} / ${items.length}` : '');
        }
        showing = false;
        if (livePending) { livePending = false; liveCheck(); }
    }
    async function checkNotices() {
        if (showing) return;
        const u = user();
        if (!u) { checkedFor = null; known = null; return; }
        const uname = u.username;
        if (checkedFor === uname) return;
        checkedFor = uname;
        const all = await loadItems();
        known = {}; all.forEach(n => { known[n.id] = n.updatedAt || ''; });
        const items = all.filter(n => due(n, uname));
        if (!items.length || !user() || user().username !== uname) return;
        await showList(uname, items);
    }

    /** The Admin published / changed a notification while this dashboard is open: show only what is new or edited (nothing is refreshed). */
    async function liveCheck() {
        const u = user();
        if (!u || known === null) return;                                // not logged in, or the first check on open is still running
        if (showing) { livePending = true; return; }                     // a popup is open: look again when it is closed
        if (Date.now() - selfSaveAt < 20000) return;                     // this is the Admin who just saved it
        const uname = u.username;
        const all = await loadItems();
        const fresh = all.filter(n => known[n.id] !== (n.updatedAt || ''));
        all.forEach(n => { known[n.id] = n.updatedAt || ''; });
        const items = fresh.filter(n => due(n, uname));
        if (!items.length || !user() || user().username !== uname || showing) return;
        await showList(uname, items);
    }
    window.addEventListener('dash-notices-changed', liveCheck);

    /* ==========================================================================
       ADMIN SIDE: PUSH NOTIFICATION editor
       ========================================================================== */
    const st = { items: [], editId: null, image: '', users: null, busy: false, msg: '', msgCls: '' };

    function allUsers() { try { return (typeof USERS !== 'undefined' ? USERS : []).map(u => ({ username: u.username, name: u.name || u.username, role: u.role })); } catch (e) { return []; } }

    function ensureAdminModal() {
        let m = $('nt-admin-modal');
        if (m) return m;
        m = document.createElement('div');
        m.id = 'nt-admin-modal'; m.className = 'modal-overlay nt-admin-overlay'; m.style.display = 'none';
        m.innerHTML = `
            <div class="modal-card nt-admin-card" role="dialog" aria-modal="true" aria-labelledby="nt-title">
                <div class="modal-header">
                    <h3 id="nt-title">PUSH NOTIFICATION</h3>
                    <button type="button" class="btn-close" id="nt-close" aria-label="Close">&times;</button>
                </div>
                <div class="modal-body nt-admin-body" id="nt-body"></div>
            </div>`;
        document.body.appendChild(m);
        $('nt-close').addEventListener('click', () => { m.style.display = 'none'; });
        document.addEventListener('keydown', e => { if (e.key === 'Escape' && m.style.display !== 'none' && !$('nt-popup')) m.style.display = 'none'; });
        return m;
    }

    async function openAdmin() {
        if (!isAdmin()) return;
        const m = ensureAdminModal();
        m.style.display = 'flex';
        $('nt-body').innerHTML = '<div class="nt-empty">Loading...</div>';
        st.items = await loadItems();
        startNew();
        render();
    }

    function startNew() {
        const d = new Date(), e = new Date(); e.setDate(e.getDate() + 6);
        st.editId = null; st.image = ''; st.users = allUsers().map(u => u.username);   // default: everybody
        st.form = { text: '', start: ymd(d), end: ymd(e), perDay: 1, active: true };
        st.msg = ''; st.msgCls = '';
    }
    function startEdit(id) {
        const n = st.items.find(x => x.id === id); if (!n) return;
        st.editId = id; st.image = n.image || '';
        const all = allUsers().map(u => u.username);
        st.users = Array.isArray(n.users) ? n.users.filter(x => all.includes(x)) : all.slice();
        st.form = { text: n.text || '', start: n.start || today(), end: n.end || today(), perDay: +n.perDay || 0, active: n.active !== false };
        st.msg = ''; st.msgCls = '';
    }
    function readForm() {
        const g = id => $(id);
        st.form = { text: g('nt-text').value, start: g('nt-start').value, end: g('nt-end').value, perDay: +g('nt-perday').value, active: g('nt-active').checked };
        st.users = Array.from(document.querySelectorAll('#nt-users input:checked')).map(i => i.value);
    }
    function setMsg(t, cls) { st.msg = t; st.msgCls = cls || ''; const el = $('nt-msg'); if (el) { el.textContent = t; el.className = 'nt-msg ' + (cls || ''); } }

    function render() {
        const f = st.form, users = allUsers();
        const list = st.items.length ? st.items.map(n => {
            const who = Array.isArray(n.users) ? `${n.users.length} user(s)` : 'all users';
            const per = +n.perDay ? `${n.perDay}x / day` : 'every open';
            return `<div class="nt-item${n.active === false ? ' off' : ''}">
                ${n.image ? `<img src="${n.image}" alt="">` : '<div class="nt-ph">💬</div>'}
                <div class="nt-mid"><div class="nt-t">${esc((n.text || '(image only)').split('\n')[0])}</div>
                <div class="nt-s">${esc(n.start || '')} → ${esc(n.end || '')} · ${esc(per)} · ${esc(who)}${n.active === false ? ' · OFF' : ''}</div></div>
                <button type="button" class="nt-btn small" data-act="edit" data-id="${esc(n.id)}">Edit</button>
                <button type="button" class="nt-btn small del" data-act="del" data-id="${esc(n.id)}">Delete</button>
            </div>`;
        }).join('') : '<div class="nt-empty">No notifications yet. Create the first one.</div>';
        $('nt-body').innerHTML = `
            <div class="nt-sec"><h4>Notifications <span style="font-weight:500;color:var(--text-muted);font-size:.78rem">(${st.items.length}/${MAX_ITEMS})</span></h4>
                <div class="nt-list">${list}</div>
                <div class="nt-actions"><button type="button" class="nt-btn" id="nt-new">+ New notification</button></div>
            </div>
            <div class="nt-sec"><h4>${st.editId ? 'Edit notification' : 'New notification'}</h4>
                <label class="nt-field"><span>Text (shown big; if there is also an image, it becomes the subtitle under the image)</span><textarea id="nt-text" maxlength="600">${esc(f.text)}</textarea></label>
                <div class="nt-field"><span>Image (PNG, JPG, GIF ... optional)</span>
                    <input type="file" id="nt-file" accept="image/*">
                    ${st.image ? `<img class="nt-imgprev" src="${st.image}" alt=""><div><button type="button" class="nt-btn small" id="nt-rmimg" style="margin-top:.4rem">Remove image</button></div>` : ''}
                </div>
                <div class="nt-row">
                    <label class="nt-field"><span>From date</span><input type="date" id="nt-start" value="${esc(f.start)}"></label>
                    <label class="nt-field"><span>To date</span><input type="date" id="nt-end" value="${esc(f.end)}"></label>
                    <label class="nt-field"><span>Times per day for each user</span><select id="nt-perday">${[[1, '1 time'], [2, '2 times'], [3, '3 times'], [5, '5 times'], [10, '10 times'], [0, 'Every refresh / re-open']].map(([v, l]) => `<option value="${v}"${f.perDay === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
                </div>
                <div class="nt-field"><span>Show to users <small>(${st.users.length} of ${users.length} selected)</small></span>
                    <div style="display:flex;gap:.5rem;margin-bottom:.3rem"><button type="button" class="nt-btn small" id="nt-all">Select all</button><button type="button" class="nt-btn small" id="nt-none">Select none</button></div>
                    <div class="nt-users" id="nt-users">${users.map(u => `<label><input type="checkbox" value="${esc(u.username)}"${st.users.includes(u.username) ? ' checked' : ''}> ${esc(u.name)} <small>${esc(u.role)}</small></label>`).join('')}</div>
                </div>
                <label class="nt-field" style="flex-direction:row;align-items:center;gap:6px"><input type="checkbox" id="nt-active"${f.active ? ' checked' : ''}> <span style="font-size:.82rem;color:inherit">Active (untick to stop showing it without deleting)</span></label>
                <div class="nt-actions">
                    <button type="button" class="nt-btn primary" id="nt-save"${st.busy ? ' disabled' : ''}>Save &amp; Publish</button>
                    <button type="button" class="nt-btn" id="nt-preview">Preview</button>
                    <span class="nt-msg ${st.msgCls}" id="nt-msg">${esc(st.msg)}</span>
                </div>
            </div>`;
        $('nt-new').addEventListener('click', () => { startNew(); render(); });
        $('nt-file').addEventListener('change', onFile);
        const rm = $('nt-rmimg'); if (rm) rm.addEventListener('click', () => { readForm(); st.image = ''; render(); });
        $('nt-all').addEventListener('click', () => { document.querySelectorAll('#nt-users input').forEach(i => { i.checked = true; }); readForm(); render(); });
        $('nt-none').addEventListener('click', () => { document.querySelectorAll('#nt-users input').forEach(i => { i.checked = false; }); readForm(); render(); });
        $('nt-users').addEventListener('change', () => { readForm(); const s = document.querySelector('.nt-field > span small'); if (s) s.textContent = `(${st.users.length} of ${users.length} selected)`; });
        $('nt-save').addEventListener('click', save);
        $('nt-preview').addEventListener('click', () => { readForm(); if (!st.form.text.trim() && !st.image) { setMsg('Write a text or add an image first.', 'err'); return; } showPopup({ text: st.form.text, image: st.image }, ''); });
        document.querySelectorAll('#nt-body [data-act]').forEach(b => b.addEventListener('click', () => {
            if (b.dataset.act === 'edit') { startEdit(b.dataset.id); render(); }
            else removeItem(b.dataset.id);
        }));
    }

    /* image -> data URL (PNG/JPG are resized to fit 1600 px; GIF is kept as it is to stay animated) */
    function fileToImage(file) {
        return new Promise((resolve, reject) => {
            const r = new FileReader();
            r.onerror = () => reject(new Error('The image could not be read'));
            r.onload = () => resolve(r.result);
            r.readAsDataURL(file);
        });
    }
    async function prepareImage(file) {
        if (!/^image\//.test(file.type)) throw new Error('Please choose an image file');
        const raw = await fileToImage(file);
        if (file.type === 'image/gif') {
            if (file.size > MAX_IMG) throw new Error(`This GIF is ${(file.size / 1048576).toFixed(1)} MB. The maximum is 1.5 MB; please use a smaller GIF.`);
            return raw;
        }
        const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('This image format could not be opened')); i.src = raw; });
        const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
        const w = Math.max(1, Math.round(img.naturalWidth * k)), h = Math.max(1, Math.round(img.naturalHeight * k));
        const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
        const g = cv.getContext('2d');
        let out = '';
        if (file.type === 'image/png' || file.type === 'image/webp') {
            g.drawImage(img, 0, 0, w, h);
            out = cv.toDataURL('image/png');                    // keeps transparency
            if (out.length <= MAX_IMG * 1.37) return out;
        }
        g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(img, 0, 0, w, h);
        for (const q of [0.88, 0.75, 0.6]) { out = cv.toDataURL('image/jpeg', q); if (out.length <= MAX_IMG * 1.37) return out; }
        throw new Error('This image is too large even after compression. Please use a smaller image.');
    }
    async function onFile(e) {
        const file = e.target.files[0]; if (!file) return;
        readForm();
        try { st.image = await prepareImage(file); render(); }
        catch (err) { render(); setMsg('⚠ ' + err.message, 'err'); }
    }

    async function save() {
        if (st.busy) return;
        readForm();
        const f = st.form;
        if (!f.text.trim() && !st.image) return setMsg('⚠ Write a text or add an image.', 'err');
        if (!f.start || !f.end || f.end < f.start) return setMsg('⚠ Choose a valid period (the To date cannot be before the From date).', 'err');
        if (!st.users.length) return setMsg('⚠ Select at least one user.', 'err');
        st.busy = true; setMsg('Saving online...');
        try {
            const latest = await loadItems();                  // newest list first, so nothing saved meanwhile is lost
            const all = allUsers().map(u => u.username);
            const item = { id: st.editId || newId(), text: f.text.trim(), image: st.image || '', start: f.start, end: f.end, perDay: f.perDay, users: st.users.length === all.length ? null : st.users.slice(), active: f.active, updatedAt: new Date().toISOString() };
            const idx = latest.findIndex(x => x.id === item.id);
            if (idx >= 0) latest[idx] = item; else { if (latest.length >= MAX_ITEMS) throw new Error(`Maximum ${MAX_ITEMS} notifications. Delete an old one first.`); latest.push(item); }
            selfSaveAt = Date.now();
            await saveItems(latest);
            selfSaveAt = Date.now();
            st.items = latest; st.editId = item.id;
            st.busy = false; render(); setMsg('✓ Published. Users who have the dashboard open see it now; the others see it when they open it.', 'ok');
        } catch (err) { st.busy = false; setMsg('⚠ ' + err.message, 'err'); const b = $('nt-save'); if (b) b.disabled = false; }
    }

    async function removeItem(id) {
        if (!confirm('Delete this notification?')) return;
        try {
            const latest = (await loadItems()).filter(x => x.id !== id);
            selfSaveAt = Date.now();
            await saveItems(latest);
            selfSaveAt = Date.now();
            st.items = latest;
            if (st.editId === id) startNew();
            render(); setMsg('✓ Deleted.', 'ok');
        } catch (err) { setMsg('⚠ ' + err.message, 'err'); }
    }

    /* ---------- wiring ---------- */
    function sync() {
        const b = $('btn-notice-admin');
        if (b) b.style.display = isAdmin() ? '' : 'none';
        if (!user()) { const m = $('nt-admin-modal'); if (m) m.style.display = 'none'; checkedFor = null; return; }
        const app = $('app-container');
        if (app && app.style.display !== 'none') checkNotices();
    }
    function init() {
        const b = $('btn-notice-admin');
        if (b) b.addEventListener('click', openAdmin);
        sync();
        const app = $('app-container');
        if (app) new MutationObserver(sync).observe(app, { attributes: true, attributeFilter: ['style'] });
        const nm = $('user-display-name');
        if (nm) new MutationObserver(sync).observe(nm, { childList: true, characterData: true, subtree: true });
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
    window.PushNotice = { _show: showPopup };
})();
