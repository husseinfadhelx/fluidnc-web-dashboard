# HS-CNC: a web dashboard for FluidNC machines

[العربية](README.ar.md)

A browser control panel for CNC machines running [FluidNC](https://github.com/bdring/FluidNC) on an ESP32. No install on the machine: open the page, type the controller's IP and connect.

![Dashboard: live position, jog, spindle and telemetry](docs/screenshots/dashboard.webp)

![Console with live status reports and macros](docs/screenshots/console.webp)

<sub>Screenshots of the real app with a simulated FluidNC controller (demo data).</sub>

- Live machine and work position (X, Y, Z), feed and spindle, over the FluidNC WebSocket
- Jog, home ($H), cycle start and feed hold, G-code file upload, and a G-code terminal
- Saved machines and IP cameras, with a live camera feed beside the controls
- Scan and set the controller's Wi-Fi from the dashboard (FluidNC `[ESP100]` / `[ESP101]` commands)

`fluidnc_api.js` is a small standalone class that wraps the FluidNC WebSocket and HTTP command API, so you can reuse it in your own page.

## Run

```bash
npm install
npm run dev      # local development
npm run build    # static files in dist/, serve them from any web server
```

Your browser must be on the same network as the controller.

## Author

Hussein Fadhel Ahmed, control and automation engineer, Basra, Iraq. [husseinfadhel.com](https://husseinfadhel.com) · MIT licence.
