import { randomBytes } from 'node:crypto'
import { spawn } from 'node:child_process'
import net from 'node:net'

const bridgePort = '4317'
const uiPort = '5173'
const bridgeToken = randomBytes(24).toString('hex')
const npmCommand = process.platform === 'win32' ? 'npm.cmd' : 'npm'
const host = '127.0.0.1'

const bridgeEnv = {
	...process.env,
	TERMINALDRAW_BRIDGE_HOST: host,
	TERMINALDRAW_BRIDGE_PORT: bridgePort,
	TERMINALDRAW_UI_ORIGIN: `http://${host}:${uiPort}`,
	TERMINALDRAW_BRIDGE_TOKEN: bridgeToken,
}

const uiEnv = {
	...process.env,
	VITE_BRIDGE_PORT: bridgePort,
	VITE_BRIDGE_TOKEN: bridgeToken,
}

function isPortInUse(port, hostname) {
	return new Promise((resolve) => {
		const socket = net.createConnection({
			host: hostname,
			port: Number(port),
		})

		socket.once('connect', () => {
			socket.destroy()
			resolve(true)
		})

		socket.once('error', () => {
			resolve(false)
		})
	})
}

function failForBusyPort(port, name) {
	console.error(
		`[terminaldraw] ${name} port ${port} is already in use on ${host}. Kill the stale process first, for example: pkill -f 'bridge/server.ts'`
	)
	process.exit(1)
}

let shuttingDown = false
let bridge = null
let ui = null

function shutdown(code = 0) {
	if (shuttingDown) {
		return
	}

	shuttingDown = true
	if (bridge) {
		bridge.kill('SIGTERM')
	}
	if (ui) {
		ui.kill('SIGTERM')
	}
	process.exit(code)
}

const bridgePortBusy = await isPortInUse(bridgePort, host)
if (bridgePortBusy) {
	failForBusyPort(bridgePort, 'Bridge')
}

const uiPortBusy = await isPortInUse(uiPort, host)
if (uiPortBusy) {
	failForBusyPort(uiPort, 'UI')
}

bridge = spawn(npmCommand, ['run', 'dev:bridge'], {
	env: bridgeEnv,
	stdio: 'inherit',
})

ui = spawn(npmCommand, ['run', 'dev:ui'], {
	env: uiEnv,
	stdio: 'inherit',
})

bridge.on('exit', (code) => {
	if (!shuttingDown) {
		shutdown(code ?? 1)
	}
})

ui.on('exit', (code) => {
	if (!shuttingDown) {
		shutdown(code ?? 1)
	}
})

process.on('SIGINT', () => shutdown(0))
process.on('SIGTERM', () => shutdown(0))
