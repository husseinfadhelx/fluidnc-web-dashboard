export class FluidNCAPI {
    constructor() {
        this.status = {
            state: 'Offline',
            mpos: { x: 0, y: 0, z: 0 },
            wpos: { x: 0, y: 0, z: 0 },
            fs: { f: 0, s: 0 }
        };
        this.ip = null;
        this.onMessage = null;
        this.onStateChange = null;
        this.ws = null;
        this.pollInterval = null;
    }

    // ─── WebSocket / Status ────────────────────────────────────────────────
    connect(ip) {
        this.ip = ip;
        if (this.ws) this.ws.close();
        const wsUrl = `ws://${ip}/`;
        console.log(`[FluidNC API] Connecting to ${wsUrl}...`);
        try {
            this.ws = new WebSocket(wsUrl);
        } catch(e) {
            console.error('WebSocket creation error:', e);
            if (this.onStateChange) this.onStateChange('Error');
            return;
        }

        this.ws.onopen = () => {
            this.status.state = 'Idle';
            if (this.onStateChange) this.onStateChange('Connected');
            this.pollInterval = setInterval(() => this.sendGcode('?'), 200);
        };

        this.ws.onclose = () => {
            this.status.state = 'Offline';
            if (this.onStateChange) this.onStateChange('Disconnected');
            if (this.pollInterval) clearInterval(this.pollInterval);
        };

        this.ws.onerror = () => {
            this.status.state = 'Offline';
            if (this.onStateChange) this.onStateChange('Error');
        };

        this.ws.onmessage = async (event) => {
            let data = event.data;
            if (data instanceof Blob) data = await data.text();
            else if (data instanceof ArrayBuffer) data = new TextDecoder().decode(data);
            if (typeof data !== 'string') return;
            if (this.onMessage) this.onMessage(data.trim());
            if (data.startsWith('<')) this.parseStatusReport(data);
        };
    }

    disconnect() {
        if (this.ws) this.ws.close();
        if (this.pollInterval) clearInterval(this.pollInterval);
    }

    parseStatusReport(data) {
        const stateMatch = data.match(/<([a-zA-Z]+)\|/);
        if (stateMatch) this.status.state = stateMatch[1];

        const mposMatch = data.match(/MPos:([\-\d.]+),([\-\d.]+),([\-\d.]+)/);
        if (mposMatch) {
            this.status.mpos = { x: parseFloat(mposMatch[1]), y: parseFloat(mposMatch[2]), z: parseFloat(mposMatch[3]) };
            this.status.wpos = { ...this.status.mpos };
        }

        const wposMatch = data.match(/WPos:([\-\d.]+),([\-\d.]+),([\-\d.]+)/);
        if (wposMatch) this.status.wpos = { x: parseFloat(wposMatch[1]), y: parseFloat(wposMatch[2]), z: parseFloat(wposMatch[3]) };

        const fsMatch = data.match(/FS:([\d.]+),([\d.]+)/);
        if (fsMatch) { this.status.fs.f = parseFloat(fsMatch[1]); this.status.fs.s = parseFloat(fsMatch[2]); }
        else {
            const fMatch = data.match(/F:([\d.]+)/);
            if (fMatch) this.status.fs.f = parseFloat(fMatch[1]);
        }
    }

    getStatus() { return this.status; }

    isConnected() { return this.ws && this.ws.readyState === WebSocket.OPEN; }

    sendGcode(gcode) {
        if (this.isConnected()) {
            this.ws.send(gcode.length === 1 ? gcode : gcode + '\n');
        }
    }

    // ─── HTTP REST Commands ────────────────────────────────────────────────
    async httpGet(path) {
        if (!this.ip) throw new Error('Not connected');
        const res = await fetch(`http://${this.ip}${path}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res;
    }

    async httpPost(path, body, contentType = 'application/x-www-form-urlencoded') {
        if (!this.ip) throw new Error('Not connected');
        const res = await fetch(`http://${this.ip}${path}`, {
            method: 'POST',
            headers: { 'Content-Type': contentType },
            body
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res;
    }

    // ─── Machine Commands ──────────────────────────────────────────────────
    reset() { this.sendGcode('\x18'); }        // Ctrl+X soft reset
    feedHold() { this.sendGcode('!'); }
    cycleStart() { this.sendGcode('~'); }
    unlock() { this.sendGcode('$X'); }

    // ─── WiFi Scan ────────────────────────────────────────────────────────
    async scanWifi() {
        try {
            const res = await this.httpGet('/command?commandText=%24ScanResults');
            const text = await res.text();
            // Parse FluidNC scan output: lines like "SSID|RSSI|Security"
            const lines = text.trim().split('\n').filter(l => l.includes('|') || l.trim().length > 0);
            return lines.map(l => {
                const parts = l.split('|');
                return { ssid: parts[0]?.trim(), rssi: parts[1]?.trim(), secure: parts[2]?.trim() };
            }).filter(n => n.ssid && n.ssid.length > 0);
        } catch(e) {
            // Fallback: try ESP3D-style scan
            try {
                const res = await this.httpGet('/command?commandText=SCAN');
                const text = await res.text();
                return text.trim().split('\n').map(l => ({ ssid: l.trim(), rssi: '', secure: '' })).filter(n => n.ssid);
            } catch { return []; }
        }
    }

    // ─── File Management ──────────────────────────────────────────────────
    async listFiles(path = '/') {
        try {
            // FluidNC uses ESP3D-style file list endpoint
            const res = await this.httpGet(`/files?path=${encodeURIComponent(path)}&action=list`);
            const json = await res.json();
            // json.files = [{ name, size, ... }]
            return json.files || json || [];
        } catch(e) {
            // Try alternative endpoint
            try {
                const res = await this.httpGet(`/sdfiles?path=${encodeURIComponent(path)}`);
                const json = await res.json();
                return json.files || [];
            } catch { return []; }
        }
    }

    async listFlashFiles() {
        try {
            const res = await this.httpGet('/files?path=/&action=list');
            const json = await res.json();
            return json.files || [];
        } catch(e) {
            return [];
        }
    }

    async deleteFile(filename, storage = 'flash') {
        const path = storage === 'sd' ? `/sdfiles?path=/${filename}&action=delete`
                                       : `/files?path=/${filename}&action=delete`;
        await this.httpGet(path);
    }

    async readFile(filename) {
        const res = await this.httpGet(`/${filename}`);
        return await res.text();
    }

    async uploadFile(filename, content, storage = 'flash') {
        const formData = new FormData();
        const blob = new Blob([content], { type: 'text/plain' });
        formData.append('file', blob, filename);
        formData.append('path', '/');

        const endpoint = storage === 'sd' ? '/sdfiles' : '/files';
        const res = await fetch(`http://${this.ip}${endpoint}`, {
            method: 'POST',
            body: formData
        });
        if (!res.ok) throw new Error(`Upload failed: HTTP ${res.status}`);
        return res;
    }

    async uploadBinaryFile(file, storage = 'flash') {
        const formData = new FormData();
        formData.append('file', file, file.name);
        formData.append('path', '/');

        const endpoint = storage === 'sd' ? '/sdfiles' : '/files';
        const res = await fetch(`http://${this.ip}${endpoint}`, {
            method: 'POST',
            body: formData
        });
        if (!res.ok) throw new Error(`Upload failed: HTTP ${res.status}`);
        return res;
    }

    async runFile(filename) {
        // FluidNC: send the file as a gcode command stream
        const res = await this.httpGet(`/command?commandText=${encodeURIComponent('[ESP220]' + filename)}`);
        return res;
    }

    // ─── WiFi Settings ────────────────────────────────────────────────────
    async getWifiStatus() {
        try {
            const res = await this.httpGet('/command?commandText=%5BESP111%5D');
            return await res.text();
        } catch { return null; }
    }

    async setWifiCredentials(ssid, password) {
        // FluidNC uses ESP3D commands
        await this.httpGet(`/command?commandText=${encodeURIComponent('[ESP100]' + ssid)}`);
        await this.httpGet(`/command?commandText=${encodeURIComponent('[ESP101]' + password)}`);
    }

    async restartWifi() {
        await this.httpGet('/command?commandText=%5BESP444%5DRESET');
    }

    async getSystemInfo() {
        try {
            const res = await this.httpGet('/command?commandText=%5BESP800%5D');
            return await res.text();
        } catch { return null; }
    }
}
