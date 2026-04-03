import { randomBytes } from 'node:crypto'
import { spawn } from 'node:child_process'

const bridgePort = '4317'
const uiPort = '5173'
const bridgeToken = randomBytes(24).toString('hex')
const npmCommand = process.platform === 'win32' ? 'npm.cmd' : 'npm'

const bridgeEnv = {
	...process.env,
	KAVLA_SWARM_BRIDGE_HOST: '127.0.0.1',
	KAVLA_SWARM_BRIDGE_PORT: bridgePort,
	KAVLA_SWARM_UI_ORIGIN: `http://127.0.0.1:${uiPort}`,
	KAVLA_SWARM_BRIDGE_TOKEN: bridgeToken,
}

const uiEnv = {
	...process.env,
	VITE_BRIDGE_PORT: bridgePort,
	VITE_BRIDGE_TOKEN: bridgeToken,
}

const bridge = spawn(npmCommand, ['run', 'dev:bridge'], {
	env: bridgeEnv,
	stdio: 'inherit',
})

const ui = spawn(npmCommand, ['run', 'dev:ui'], {
	env: uiEnv,
	stdio: 'inherit',
})

let shuttingDown = false

function shutdown(code = 0) {
	if (shuttingDown) {
		return
	}

	shuttingDown = true
	bridge.kill('SIGTERM')
	ui.kill('SIGTERM')
	process.exit(code)
}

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
