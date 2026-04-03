import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { URL } from 'node:url'
import { WebSocket, WebSocketServer } from 'ws'
import { SessionManager } from './session-manager.ts'
import {
	DEFAULT_BRIDGE_HOST,
	DEFAULT_BRIDGE_PORT,
	DEFAULT_UI_ORIGIN,
	type BridgeEvent,
	type CreateSessionRequest,
	type ErrorResponse,
	type ResizeSessionRequest,
	type SendInputRequest,
	type SessionListResponse,
	type TerminateSessionRequest,
} from '../shared/bridge-protocol.ts'

const bridgeHost = process.env.TERMINALDRAW_BRIDGE_HOST || DEFAULT_BRIDGE_HOST
const bridgePort = Number.parseInt(process.env.TERMINALDRAW_BRIDGE_PORT || `${DEFAULT_BRIDGE_PORT}`, 10)
const bridgeToken = process.env.TERMINALDRAW_BRIDGE_TOKEN
const uiOrigin = process.env.TERMINALDRAW_UI_ORIGIN || DEFAULT_UI_ORIGIN
const allowedOrigins = new Set([uiOrigin, 'http://127.0.0.1:5173', 'http://localhost:5173'])

if (!bridgeToken) {
	throw new Error('Missing TERMINALDRAW_BRIDGE_TOKEN.')
}

const sessionManager = new SessionManager()

function getCorsHeaders(request: IncomingMessage) {
	const origin = request.headers.origin
	if (typeof origin === 'string' && allowedOrigins.has(origin)) {
		return {
			'Access-Control-Allow-Origin': origin,
			'Access-Control-Allow-Headers': 'Authorization, Content-Type',
			'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
			'Access-Control-Allow-Credentials': 'true',
			Vary: 'Origin',
		}
	}

	return {}
}

function sendJson(response: ServerResponse, request: IncomingMessage, statusCode: number, payload: unknown) {
	const body = JSON.stringify(payload)
	response.writeHead(statusCode, {
		...getCorsHeaders(request),
		'Content-Type': 'application/json; charset=utf-8',
		'Content-Length': Buffer.byteLength(body),
		'Cache-Control': 'no-store',
	})
	response.end(body)
}

function sendEmpty(response: ServerResponse, request: IncomingMessage, statusCode: number) {
	response.writeHead(statusCode, {
		...getCorsHeaders(request),
		'Cache-Control': 'no-store',
	})
	response.end()
}

function sendError(
	response: ServerResponse,
	request: IncomingMessage,
	statusCode: number,
	error: string
) {
	sendJson(response, request, statusCode, { error } satisfies ErrorResponse)
}

async function readJson<T>(request: IncomingMessage): Promise<T> {
	const chunks: Buffer[] = []

	for await (const chunk of request) {
		chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
	}

	if (chunks.length === 0) {
		return {} as T
	}

	return JSON.parse(Buffer.concat(chunks).toString('utf8')) as T
}

function isAuthorizedRequest(request: IncomingMessage) {
	return request.headers.authorization === `Bearer ${bridgeToken}`
}

function isAuthorizedWebSocket(url: URL) {
	return url.searchParams.get('token') === bridgeToken
}

function isAllowedOrigin(request: IncomingMessage) {
	const origin = request.headers.origin
	return typeof origin === 'string' && allowedOrigins.has(origin)
}

function broadcast(wss: WebSocketServer, event: BridgeEvent) {
	const payload = JSON.stringify(event)
	for (const client of wss.clients) {
		if (client.readyState === WebSocket.OPEN) {
			client.send(payload)
		}
	}
}

const server = createServer(async (request, response) => {
	const url = new URL(request.url || '/', `http://${bridgeHost}:${bridgePort}`)

	if (url.pathname === '/health' && request.method === 'GET') {
		sendJson(response, request, 200, { ok: true })
		return
	}

	if (request.method === 'OPTIONS') {
		sendEmpty(response, request, 204)
		return
	}

	if (!isAllowedOrigin(request)) {
		sendError(response, request, 403, 'Origin not allowed.')
		return
	}

	if (!isAuthorizedRequest(request)) {
		sendError(response, request, 401, 'Unauthorized.')
		return
	}

	try {
		if (url.pathname === '/sessions' && request.method === 'GET') {
			sendJson(response, request, 200, {
				sessions: sessionManager.listSessions(),
			} satisfies SessionListResponse)
			return
		}

		if (url.pathname === '/sessions' && request.method === 'POST') {
			const body = await readJson<CreateSessionRequest>(request)
			const session = sessionManager.createSession(body)
			sendJson(response, request, 201, { session })
			return
		}

		const inputMatch = url.pathname.match(/^\/sessions\/([^/]+)\/input$/)
		if (inputMatch && request.method === 'POST') {
			const body = await readJson<SendInputRequest>(request)
			sessionManager.sendInput(inputMatch[1], body.data ?? '')
			sendEmpty(response, request, 204)
			return
		}

		const resizeMatch = url.pathname.match(/^\/sessions\/([^/]+)\/resize$/)
		if (resizeMatch && request.method === 'POST') {
			const body = await readJson<ResizeSessionRequest>(request)
			const session = sessionManager.resizeSession(resizeMatch[1], body.cols, body.rows)
			sendJson(response, request, 200, { session })
			return
		}

		const terminateMatch = url.pathname.match(/^\/sessions\/([^/]+)\/terminate$/)
		if (terminateMatch && request.method === 'POST') {
			const body = await readJson<TerminateSessionRequest>(request)
			const session = sessionManager.terminateSession(terminateMatch[1], body)
			sendJson(response, request, 200, { session })
			return
		}

		sendError(response, request, 404, 'Not found.')
	} catch (error) {
		const message = error instanceof Error ? error.message : 'Unknown bridge error.'
		sendError(response, request, message.startsWith('Unknown session:') ? 404 : 500, message)
	}
})

const wss = new WebSocketServer({ noServer: true })

sessionManager.subscribe((event) => {
	broadcast(wss, event)
})

server.on('upgrade', (request, socket, head) => {
	const url = new URL(request.url || '/', `http://${bridgeHost}:${bridgePort}`)

	if (url.pathname !== '/events') {
		socket.write('HTTP/1.1 404 Not Found\r\n\r\n')
		socket.destroy()
		return
	}

	if (!isAllowedOrigin(request)) {
		socket.write('HTTP/1.1 403 Forbidden\r\n\r\n')
		socket.destroy()
		return
	}

	if (!isAuthorizedWebSocket(url)) {
		socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n')
		socket.destroy()
		return
	}

	wss.handleUpgrade(request, socket, head, (ws) => {
		wss.emit('connection', ws, request)
	})
})

wss.on('connection', (socket) => {
	for (const event of sessionManager.getSnapshotEvents()) {
		socket.send(JSON.stringify(event))
	}
})

function shutdown() {
	sessionManager.destroyAll()
	wss.close(() => {
		server.close(() => {
			process.exit(0)
		})
	})
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)

server.listen(bridgePort, bridgeHost, () => {
	console.log(`terminaldraw bridge listening on http://${bridgeHost}:${bridgePort}`)
})
