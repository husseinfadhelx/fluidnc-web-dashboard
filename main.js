import { FluidNCAPI } from './fluidnc_api.js';

const api = new FluidNCAPI();
let telemetryChart;
const chartData = { spindle: [], feed: [] };
const maxChartPoints = 50;
let currentStorageTab = 'sd';

document.addEventListener('DOMContentLoaded', () => {
    setupNavigation();
    setupJogging();
    setupSpindle();
    setupTerminal();
    setupGlobalActions();
    setupFileEditor();
    setupStorageTabs();
    setupNetworkManager();
    setupConnectionUI();
    setupCamera();
    initChart();
    setInterval(updateUI, 50);
});

// ─── Navigation ────────────────────────────────────────────────────────────
function setupNavigation() {
    const navItems = document.querySelectorAll('.nav-item');
    const views = document.querySelectorAll('.view');
    navItems.forEach(item => {
        item.addEventListener('click', () => {
            navItems.forEach(n => n.classList.remove('active'));
            views.forEach(v => v.classList.remove('active-view'));
            item.classList.add('active');
            document.getElementById(item.dataset.view)?.classList.add('active-view');
        });
    });
}

// ─── Connection UI + Saved Devices ────────────────────────────────────────
function setupConnectionUI() {
    const btnConnect  = document.getElementById('btnConnectWs');
    const btnDisconn  = document.getElementById('btnDisconnect');
    const btnSave     = document.getElementById('btnSaveDevice');
    const wsIpInput   = document.getElementById('wsIpInput');
    const dot         = document.getElementById('connectionDot');
    const txt         = document.getElementById('connectionText');
    const toggle      = document.getElementById('savedDevicesToggle');
    const listEl      = document.getElementById('savedDevicesList');

    // Load last IP
    const lastIp = localStorage.getItem('cncLastIp') || '';
    if (lastIp) wsIpInput.value = lastIp;

    // Saved devices expand/collapse
    let expanded = true;
    toggle?.addEventListener('click', () => {
        expanded = !expanded;
        listEl.style.display = expanded ? '' : 'none';
        toggle.querySelector('.chevron').style.transform = expanded ? '' : 'rotate(-90deg)';
    });

    renderSavedDevices();

    api.onStateChange = (state) => {
        if (state === 'Connected') {
            dot.className = 'status-dot connected';
            txt.textContent = `${wsIpInput.value}`;
            logToTerminal(`Connected to FluidNC @ ${wsIpInput.value}`, 'sys');
            localStorage.setItem('cncLastIp', wsIpInput.value);
        } else {
            dot.className = 'status-dot disconnected';
            txt.textContent = state === 'Error' ? 'Error' : 'Disconnected';
            if (state !== 'Disconnected') logToTerminal(`Connection ${state}`, 'err');
        }
    };

    api.onMessage = (msg) => logToTerminal(msg, 'rx');

    btnConnect?.addEventListener('click', () => {
        const ip = wsIpInput.value.trim();
        if (!ip) return;
        txt.textContent = 'Connecting...';
        dot.className = 'status-dot';
        api.connect(ip);
    });

    btnDisconn?.addEventListener('click', () => { api.disconnect(); });

    btnSave?.addEventListener('click', () => {
        const ip = wsIpInput.value.trim();
        const name = prompt('Name for this device:', ip);
        if (!name) return;
        const saved = getSavedDevices();
        if (!saved.find(d => d.ip === ip)) {
            saved.push({ name, ip });
            localStorage.setItem('cncSavedDevices', JSON.stringify(saved));
            renderSavedDevices();
            logToTerminal(`Device saved: ${name} (${ip})`, 'sys');
        }
    });
}

function getSavedDevices() {
    try { return JSON.parse(localStorage.getItem('cncSavedDevices')) || []; }
    catch { return []; }
}

function renderSavedDevices() {
    const list = document.getElementById('savedDevicesList');
    if (!list) return;
    const devices = getSavedDevices();
    if (devices.length === 0) {
        list.innerHTML = '<div style="color:var(--text-secondary); font-size:11px; padding:4px 0;">No saved devices</div>';
        return;
    }
    list.innerHTML = devices.map((d, i) => `
        <div class="saved-device-item">
            <button class="saved-device-btn" data-ip="${d.ip}" title="${d.ip}">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="12" height="12"><circle cx="12" cy="12" r="10"/><polyline points="10 15 15 12 10 9"/></svg>
                ${d.name}
                <span class="device-ip">${d.ip}</span>
            </button>
            <button class="saved-device-del" data-idx="${i}" title="Remove">✕</button>
        </div>
    `).join('');

    list.querySelectorAll('.saved-device-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const ip = btn.dataset.ip;
            document.getElementById('wsIpInput').value = ip;
            document.getElementById('connectionText').textContent = 'Connecting...';
            document.getElementById('connectionDot').className = 'status-dot';
            api.connect(ip);
        });
    });

    list.querySelectorAll('.saved-device-del').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const devices = getSavedDevices();
            devices.splice(parseInt(btn.dataset.idx), 1);
            localStorage.setItem('cncSavedDevices', JSON.stringify(devices));
            renderSavedDevices();
        });
    });
}

// ─── UI Update Loop ─────────────────────────────────────────────────────
function updateUI() {
    const status = api.getStatus();
    const stateDot  = document.querySelector('.state-dot');
    const stateText = document.querySelector('.state-text');
    const color = status.state === 'Run' ? 'var(--status-run)' : status.state === 'Alarm' ? 'var(--status-alarm)' : 'var(--status-idle)';
    stateDot.style.background = color;
    stateDot.style.boxShadow  = `0 0 15px ${color}`;
    stateText.textContent = status.state;
    stateText.style.color = color;

    document.getElementById('wpos-x').textContent = status.wpos.x.toFixed(3);
    document.getElementById('wpos-y').textContent = status.wpos.y.toFixed(3);
    document.getElementById('wpos-z').textContent = status.wpos.z.toFixed(3);
    document.getElementById('mpos-x').textContent = status.mpos.x.toFixed(3);
    document.getElementById('mpos-y').textContent = status.mpos.y.toFixed(3);
    document.getElementById('mpos-z').textContent = status.mpos.z.toFixed(3);

    // 3D isometric view
    const scaleX = 160 / 440, scaleY = 160 / 350, scaleZ = 40 / 60;
    const gantry   = document.getElementById('gantryY');
    const carriage = document.getElementById('carriageX');
    const spindle  = document.getElementById('spindleZ');
    if (gantry && carriage && spindle) {
        gantry.style.transform   = `translateY(${-(Math.abs(status.mpos.y) * scaleY)}px)`;
        carriage.style.transform = `translateX(${Math.abs(status.mpos.x) * scaleX}px)`;
        spindle.style.transform  = `translate(-50%, -50%) translateZ(${Math.abs(status.mpos.z) * scaleZ * -1 + 20}px)`;
    }

    if (telemetryChart) {
        chartData.spindle.push(status.fs.s);
        chartData.feed.push(status.fs.f);
        if (chartData.spindle.length > maxChartPoints) { chartData.spindle.shift(); chartData.feed.shift(); }
        drawChart();
    }
}

// ─── Chart ──────────────────────────────────────────────────────────────
function initChart() {
    const canvas = document.getElementById('telemetryChart');
    if (!canvas) return;
    canvas.style.width = '100%'; canvas.style.height = '100%';
    const rect = canvas.getBoundingClientRect();
    canvas.width  = rect.width  * window.devicePixelRatio;
    canvas.height = rect.height * window.devicePixelRatio;
    telemetryChart = canvas.getContext('2d');
    telemetryChart.scale(window.devicePixelRatio, window.devicePixelRatio);
    if (chartData.spindle.length === 0) {
        for (let i = 0; i < maxChartPoints; i++) { chartData.spindle.push(0); chartData.feed.push(0); }
    }
}

function drawChart() {
    const canvas = document.getElementById('telemetryChart');
    if (!canvas) return;
    const ctx = telemetryChart;
    const rect = canvas.getBoundingClientRect();
    const w = rect.width, h = rect.height;
    ctx.clearRect(0, 0, w, h);
    let maxY = Math.max(...chartData.feed, ...chartData.spindle, 1000) * 1.1;
    ctx.strokeStyle = 'rgba(255,255,255,0.05)'; ctx.fillStyle = 'rgba(255,255,255,0.3)';
    ctx.font = '10px "JetBrains Mono", monospace'; ctx.lineWidth = 1; ctx.beginPath();
    for (let i = 1; i < 4; i++) { const y = h * (i / 4); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.fillText(Math.round(maxY - maxY * (i/4)), 5, y - 5); }
    ctx.stroke();
    const drawLine = (data, color) => {
        ctx.beginPath(); ctx.strokeStyle = color; ctx.lineWidth = 2;
        const stepX = w / (maxChartPoints - 1);
        data.forEach((v, i) => { const x = i * stepX, y = h - ((v / maxY) * (h - 10) + 5); i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); });
        ctx.stroke();
    };
    drawLine(chartData.feed, '#00f2fe');
    drawLine(chartData.spindle, '#a855f7');
}

window.addEventListener('resize', initChart);

// ─── Jogging ────────────────────────────────────────────────────────────
let currentStep = 10;
function setupJogging() {
    document.querySelectorAll('.seg-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            document.querySelectorAll('.seg-btn').forEach(b => b.classList.remove('active'));
            e.target.classList.add('active');
            currentStep = parseFloat(e.target.dataset.val);
        });
    });
    const feedSlider = document.getElementById('feedRateSlider');
    const feedVal    = document.getElementById('feedRateVal');
    feedSlider.addEventListener('input', (e) => { feedVal.textContent = e.target.value; });

    document.querySelectorAll('.d-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const axis = e.currentTarget.dataset.axis;
            const dir  = parseFloat(e.currentTarget.dataset.dir);
            const feed = feedSlider.value;
            const gcode = `$J=G91 G21 ${axis}${currentStep * dir} F${feed}`;
            api.sendGcode(gcode);
            logToTerminal(`Jog: ${gcode}`, 'sent');
        });
    });

    document.getElementById('btnHomeAll')?.addEventListener('click',  () => { api.sendGcode('$H'); logToTerminal('Home All ($H)', 'sent'); });
    document.getElementById('btnZeroAll')?.addEventListener('click',  () => { api.sendGcode('G10 L20 P1 X0 Y0 Z0'); logToTerminal('Zeroed WPos', 'sent'); });
    document.getElementById('btnGoZero')?.addEventListener('click',   () => { api.sendGcode('G90 G0 X0 Y0'); logToTerminal('Go To Zero XY', 'sent'); });
    document.getElementById('btnProbe')?.addEventListener('click',    () => { api.sendGcode('G38.2 Z-20 F100'); logToTerminal('Probe Z', 'sent'); });
}

// ─── Spindle ─────────────────────────────────────────────────────────────
function setupSpindle() {
    const speedSlider = document.getElementById('spindleSpeedSlider');
    const speedVal    = document.getElementById('spindleSpeedVal');
    const ring        = document.getElementById('spindleGaugeRing');
    const text        = document.getElementById('spindleStatusText');
    speedSlider.addEventListener('input', (e) => { speedVal.textContent = e.target.value; });

    document.getElementById('btnSpindleCW')?.addEventListener('click', () => {
        api.sendGcode(`M3 S${speedSlider.value}`);
        logToTerminal(`Spindle CW S${speedSlider.value}`, 'sent');
        ring.classList.add('active'); text.textContent = speedSlider.value; text.style.color = '#00f2fe';
    });
    document.getElementById('btnSpindleCCW')?.addEventListener('click', () => {
        api.sendGcode(`M4 S${speedSlider.value}`);
        logToTerminal(`Spindle CCW S${speedSlider.value}`, 'sent');
        ring.classList.add('active'); text.textContent = speedSlider.value; text.style.color = '#00f2fe';
    });
    document.getElementById('btnSpindleStop')?.addEventListener('click', () => {
        api.sendGcode('M5'); logToTerminal('Spindle Stop', 'sent');
        ring.classList.remove('active'); text.textContent = 'OFF'; text.style.color = 'var(--text-secondary)';
    });
    document.getElementById('btnCoolantToggle')?.addEventListener('click', () => {
        api.sendGcode('M8'); logToTerminal('Coolant M8', 'sent');
    });
}

// ─── Terminal ────────────────────────────────────────────────────────────
function setupTerminal() {
    const input = document.getElementById('gcodeInput');
    const btn   = document.getElementById('btnSendGcode');
    const send  = () => { const v = input.value.trim(); if (v) { logToTerminal(v, 'sent'); api.sendGcode(v); input.value = ''; } };
    btn?.addEventListener('click', send);
    input?.addEventListener('keypress', (e) => { if (e.key === 'Enter') send(); });

    document.getElementById('btnClearTerminal')?.addEventListener('click', () => { document.getElementById('terminalOutput').innerHTML = ''; });
    document.getElementById('btnSaveTerminal')?.addEventListener('click',  () => {
        const lines = Array.from(document.getElementById('terminalOutput').children).map(c => c.textContent).join('\n');
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([lines], { type: 'text/plain' }));
        a.download = `cnc_terminal_${Date.now()}.txt`; a.click();
    });
}

// ─── Global Actions (Unlock, Reset, Hold, Start) ─────────────────────────
function setupGlobalActions() {
    document.getElementById('btnUnlock')?.addEventListener('click',       () => { api.unlock(); logToTerminal('Unlock ($X)', 'sent'); });
    document.getElementById('btnReset')?.addEventListener('click',        () => { api.reset(); logToTerminal('Soft Reset (Ctrl+X)', 'err'); });
    document.getElementById('btnFeedHoldTop')?.addEventListener('click',  () => { api.feedHold(); logToTerminal('Feed Hold (!)', 'sent'); });
    document.getElementById('btnCycleStartTop')?.addEventListener('click',() => { api.cycleStart(); logToTerminal('Cycle Start (~)', 'sent'); });
    document.getElementById('btnFeedHold')?.addEventListener('click',     () => { api.feedHold(); logToTerminal('Feed Hold (!)', 'sent'); });
    document.getElementById('btnCycleStart')?.addEventListener('click',   () => { api.cycleStart(); logToTerminal('Cycle Start (~)', 'sent'); });
    document.getElementById('btnJobAbort')?.addEventListener('click',     () => { api.reset(); logToTerminal('Job Aborted (Reset)', 'err'); });
}

// ─── File Manager ────────────────────────────────────────────────────────
function setupStorageTabs() {
    const tabs = document.querySelectorAll('.storage-tab');
    tabs.forEach(tab => {
        tab.addEventListener('click', (e) => {
            tabs.forEach(t => t.classList.remove('active'));
            e.currentTarget.classList.add('active');
            currentStorageTab = e.currentTarget.dataset.storage;
            loadFiles(currentStorageTab);
        });
    });

    document.getElementById('btnRefreshFiles')?.addEventListener('click', () => { loadFiles(currentStorageTab); });

    // Upload
    document.getElementById('fileUploadInput')?.addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        if (!api.isConnected()) { alert('Not connected to FluidNC!'); return; }
        logToTerminal(`Uploading ${file.name}...`, 'sys');
        try {
            await api.uploadBinaryFile(file, currentStorageTab);
            logToTerminal(`✓ Uploaded: ${file.name}`, 'sys');
            loadFiles(currentStorageTab);
        } catch(err) {
            logToTerminal(`✗ Upload failed: ${err.message}`, 'err');
        }
        e.target.value = '';
    });

    loadFiles('sd');
}

async function loadFiles(storage) {
    const tableBody = document.querySelector('.table-body');
    if (!tableBody) return;
    tableBody.innerHTML = '<div style="padding:20px; color:var(--text-secondary); text-align:center;">Loading...</div>';

    if (!api.isConnected()) {
        tableBody.innerHTML = '<div style="padding:20px; color:var(--text-secondary); text-align:center;">Not connected</div>';
        return;
    }

    try {
        const files = storage === 'flash' ? await api.listFlashFiles() : await api.listFiles('/');
        if (!files || files.length === 0) {
            tableBody.innerHTML = '<div style="padding:20px; color:var(--text-secondary); text-align:center;">No files found</div>';
            return;
        }

        tableBody.innerHTML = files.map(f => {
            const name = f.name || f;
            const size = f.size ? formatSize(f.size) : '—';
            const isGcode = /\.(nc|gcode|gc|ngc)$/i.test(name);
            const isText  = /\.(yaml|yml|txt|json|html|css|js)$/i.test(name);
            return `
                <div class="table-row">
                    <span class="col-name">${name}</span>
                    <span class="col-size">${size}</span>
                    <span class="col-actions">
                        ${isText ? `<button class="btn btn-outline btn-small btn-edit-file" data-file="${name}" data-storage="${storage}">Edit</button>` : ''}
                        ${isGcode ? `<button class="btn btn-solid btn-small btn-run-file" data-file="${name}">Run</button>` : ''}
                        <button class="btn btn-outline btn-small btn-del-file" data-file="${name}" data-storage="${storage}">Del</button>
                    </span>
                </div>`;
        }).join('');

        // Bind actions
        tableBody.querySelectorAll('.btn-edit-file').forEach(btn => {
            btn.addEventListener('click', () => openFileEditor(btn.dataset.file, btn.dataset.storage));
        });
        tableBody.querySelectorAll('.btn-run-file').forEach(btn => {
            btn.addEventListener('click', () => runGcodeFile(btn.dataset.file));
        });
        tableBody.querySelectorAll('.btn-del-file').forEach(btn => {
            btn.addEventListener('click', () => deleteFile(btn.dataset.file, btn.dataset.storage));
        });

    } catch(err) {
        tableBody.innerHTML = `<div style="padding:20px; color:var(--status-alarm); text-align:center;">Error: ${err.message}</div>`;
        logToTerminal(`File list error: ${err.message}`, 'err');
    }
}

function formatSize(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

async function runGcodeFile(filename) {
    if (!api.isConnected()) { logToTerminal('Not connected!', 'err'); return; }
    if (!confirm(`Run ${filename}?`)) return;
    try {
        await api.runFile(filename);
        logToTerminal(`▶ Running: ${filename}`, 'sys');
    } catch(err) {
        logToTerminal(`✗ Run failed: ${err.message}`, 'err');
    }
}

async function deleteFile(filename, storage) {
    if (!api.isConnected()) { logToTerminal('Not connected!', 'err'); return; }
    if (!confirm(`Delete ${filename}?`)) return;
    try {
        await api.deleteFile(filename, storage);
        logToTerminal(`✓ Deleted: ${filename}`, 'sys');
        loadFiles(currentStorageTab);
    } catch(err) {
        logToTerminal(`✗ Delete failed: ${err.message}`, 'err');
    }
}

// ─── File Editor ─────────────────────────────────────────────────────────
let editingFile = null, editingStorage = null;

function setupFileEditor() {
    document.getElementById('btnCancelEdit')?.addEventListener('click', () => {
        document.getElementById('editorModal').style.display = 'none';
    });
    document.getElementById('btnSaveEdit')?.addEventListener('click', async () => {
        if (!editingFile) return;
        const content = document.getElementById('fileEditorArea').value;
        if (!api.isConnected()) { logToTerminal('Not connected!', 'err'); return; }
        logToTerminal(`Saving ${editingFile}...`, 'sys');
        try {
            await api.uploadFile(editingFile, content, editingStorage);
            logToTerminal(`✓ Saved: ${editingFile}`, 'sys');
            document.getElementById('editorModal').style.display = 'none';
        } catch(err) {
            logToTerminal(`✗ Save failed: ${err.message}`, 'err');
        }
    });
}

async function openFileEditor(filename, storage) {
    editingFile = filename;
    editingStorage = storage;
    document.getElementById('editorFileName').textContent = `Editing: ${filename}`;
    document.getElementById('fileEditorArea').value = 'Loading...';
    document.getElementById('editorModal').style.display = 'flex';
    if (!api.isConnected()) { document.getElementById('fileEditorArea').value = ''; return; }
    try {
        const content = await api.readFile(filename);
        document.getElementById('fileEditorArea').value = content;
    } catch(err) {
        document.getElementById('fileEditorArea').value = `; Could not load file: ${err.message}`;
    }
}

// ─── Network Manager ─────────────────────────────────────────────────────
function setupNetworkManager() {
    const btnScan   = document.getElementById('btnScanWifi');
    const wifiSel   = document.getElementById('wifiSelect');
    const btnSaveW  = document.getElementById('btnSaveWifi');
    const btnRstW   = document.getElementById('btnRestartWifi');
    const btnRefNet = document.getElementById('btnRefreshNetInfo');
    const ipDisplay = document.getElementById('currentIpDisplay');

    btnRefNet?.addEventListener('click', async () => {
        if (!api.isConnected()) { logToTerminal('Not connected!', 'err'); return; }
        const info = await api.getWifiStatus();
        if (info && ipDisplay) ipDisplay.textContent = info.trim();
        logToTerminal(`Net info: ${info}`, 'sys');
    });

    btnScan?.addEventListener('click', async () => {
        if (!api.isConnected()) { logToTerminal('Not connected — cannot scan WiFi!', 'err'); return; }
        btnScan.textContent = 'Scanning...';
        btnScan.disabled = true;
        logToTerminal('Scanning WiFi networks...', 'sys');
        try {
            // FluidNC: trigger a scan command then wait
            api.sendGcode('[ESP410]');
            await new Promise(r => setTimeout(r, 3000));
            const networks = await api.scanWifi();
            if (networks.length > 0) {
                wifiSel.innerHTML = networks.map(n => `<option value="${n.ssid}">${n.ssid} ${n.rssi ? `(${n.rssi} dBm)` : ''}</option>`).join('');
                logToTerminal(`WiFi scan: found ${networks.length} network(s).`, 'sys');
            } else {
                logToTerminal('No networks found (or scan not supported).', 'sys');
            }
        } catch(err) {
            logToTerminal(`Scan error: ${err.message}`, 'err');
        }
        btnScan.textContent = 'Scan';
        btnScan.disabled = false;
    });

    btnSaveW?.addEventListener('click', async () => {
        if (!api.isConnected()) { logToTerminal('Not connected!', 'err'); return; }
        const ssid = wifiSel.value;
        const pass = document.getElementById('wifiPassword')?.value;
        if (!ssid) { alert('Select a network first.'); return; }
        logToTerminal(`Saving WiFi: ${ssid}`, 'sys');
        try {
            await api.setWifiCredentials(ssid, pass);
            logToTerminal('✓ WiFi credentials saved. Reconnecting...', 'sys');
        } catch(err) { logToTerminal(`Error: ${err.message}`, 'err'); }
    });

    btnRstW?.addEventListener('click', async () => {
        if (!api.isConnected()) { logToTerminal('Not connected!', 'err'); return; }
        if (!confirm('Restart WiFi? You may lose connection.')) return;
        logToTerminal('Restarting WiFi...', 'sys');
        try { await api.restartWifi(); }
        catch(err) { logToTerminal(`Error: ${err.message}`, 'err'); }
    });
}

// ─── Camera (ESP32-CAM) ───────────────────────────────────────────────────
function setupCamera() {
    const camIpInput   = document.getElementById('camIpInput');
    const camPath      = document.getElementById('camStreamPath');
    const btnConn      = document.getElementById('btnConnectCam');
    const btnDisc      = document.getElementById('btnDisconnectCam');
    const btnSnap      = document.getElementById('btnCamSnapshot');
    const btnFull      = document.getElementById('btnCamFullscreen');
    const btnSaveCam   = document.getElementById('btnSaveCam');
    const feedImg      = document.getElementById('cameraFeed');
    const placeholder  = document.getElementById('cameraPlaceholder');
    const camDot       = document.getElementById('camStatusDot');
    const camTxt       = document.getElementById('camStatusText');

    // Load last camera
    const lastCam = localStorage.getItem('cncLastCamIp') || '';
    if (lastCam && camIpInput) camIpInput.value = lastCam;
    renderSavedCameras();

    btnConn?.addEventListener('click', () => {
        const ip   = camIpInput.value.trim();
        const path = camPath?.value.trim() || '/stream';
        if (!ip) return;
        const url = `http://${ip}${path}`;
        logToTerminal(`Camera: connecting to ${url}`, 'sys');
        feedImg.style.display = 'block';
        placeholder.style.display = 'none';
        feedImg.src = url;
        feedImg.onload  = () => { camDot.className = 'status-dot connected'; camTxt.textContent = ip; localStorage.setItem('cncLastCamIp', ip); };
        feedImg.onerror = () => { camDot.className = 'status-dot disconnected'; camTxt.textContent = 'Error'; logToTerminal('Camera connection failed.', 'err'); feedImg.style.display = 'none'; placeholder.style.display = 'flex'; };
    });

    btnDisc?.addEventListener('click', () => {
        if (feedImg) { feedImg.src = ''; feedImg.style.display = 'none'; }
        placeholder.style.display = 'flex';
        camDot.className = 'status-dot disconnected';
        camTxt.textContent = 'No camera';
    });

    btnSnap?.addEventListener('click', () => {
        const ip   = camIpInput.value.trim();
        const a    = document.createElement('a');
        a.href     = `http://${ip}/capture`;
        a.download = `snapshot_${Date.now()}.jpg`;
        a.target   = '_blank';
        a.click();
        logToTerminal('Snapshot requested.', 'sys');
    });

    btnFull?.addEventListener('click', () => {
        if (feedImg.requestFullscreen) feedImg.requestFullscreen();
    });

    btnSaveCam?.addEventListener('click', () => {
        const ip   = camIpInput.value.trim();
        const name = prompt('Camera name:', ip);
        if (!name) return;
        const saved = getSavedCameras();
        if (!saved.find(c => c.ip === ip)) {
            saved.push({ name, ip });
            localStorage.setItem('cncSavedCameras', JSON.stringify(saved));
            renderSavedCameras();
        }
    });
}

function getSavedCameras() {
    try { return JSON.parse(localStorage.getItem('cncSavedCameras')) || []; }
    catch { return []; }
}

function renderSavedCameras() {
    const list = document.getElementById('savedCamerasList');
    if (!list) return;
    const cams = getSavedCameras();
    if (cams.length === 0) { list.innerHTML = '<div style="color:var(--text-secondary); font-size:11px; padding:4px 0;">No saved cameras</div>'; return; }
    list.innerHTML = cams.map((c, i) => `
        <div class="saved-device-item">
            <button class="saved-device-btn" data-ip="${c.ip}">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="12" height="12"><path d="M23 7l-7 5 7 5V7z"/><rect x="1" y="5" width="15" height="14" rx="2" ry="2"/></svg>
                ${c.name} <span class="device-ip">${c.ip}</span>
            </button>
            <button class="saved-device-del" data-idx="${i}">✕</button>
        </div>`).join('');

    list.querySelectorAll('.saved-device-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            document.getElementById('camIpInput').value = btn.dataset.ip;
            document.getElementById('btnConnectCam').click();
        });
    });
    list.querySelectorAll('.saved-device-del').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const cams = getSavedCameras(); cams.splice(parseInt(btn.dataset.idx), 1);
            localStorage.setItem('cncSavedCameras', JSON.stringify(cams));
            renderSavedCameras();
        });
    });
}

// ─── Terminal Logger ──────────────────────────────────────────────────────
function logToTerminal(msg, type = 'log') {
    const term = document.getElementById('terminalOutput');
    const div  = document.createElement('div');
    div.className = `log ${type}`;
    div.textContent = `> ${msg}`;
    term.appendChild(div);
    term.scrollTop = term.scrollHeight;
}
