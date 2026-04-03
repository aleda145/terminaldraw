import {
	createContext,
	useEffect,
	useMemo,
	useRef,
	type PropsWithChildren,
	type ReactNode,
} from 'react'
import {
	DEFAULT_BRIDGE_HOST,
	DEFAULT_BRIDGE_PORT,
	type BridgeEvent,
	type CreateSessionRequest,
	type CreateSessionResponse,
	type ResizeSessionRequest,
	type SessionListResponse,
	type SessionSummary,
	type SendInputRequest,
	type TerminateSessionRequest,
} from '../../shared/bridge-protocol.ts'

export interface BridgeConnectionState {
	status: 'connecting' | 'ready' | 'error'
	hydrated: boolean
	message: string | null
}

export interface BridgeSessionSnapshot {
	summary: SessionSummary
	buffer: string
	bufferVersion: number
}

export interface BridgeContextValue {
	createSession(request?: CreateSessionRequest): Promise<SessionSummary>
	sendInput(sessionId: string, data: string): Promise<void>
	resizeSession(sessionId: string, cols: number, rows: number): Promise<SessionSummary>
	terminateSession(sessionId: string, request?: TerminateSessionRequest): Promise<void>
	subscribeSession(sessionId: string, listener: () => void): () => void
	getSessionSnapshot(sessionId: string): BridgeSessionSnapshot | null
	subscribeConnection(listener: () => void): () => void
	getConnectionSnapshot(): BridgeConnectionState
}

const MAX_BUFFER_CHARS = 1_000_000

export const BridgeContext = createContext<BridgeContextValue | null>(null)

function getBridgeBaseUrl() {
	const port = import.meta.env.VITE_BRIDGE_PORT || `${DEFAULT_BRIDGE_PORT}`
	return `http://${DEFAULT_BRIDGE_HOST}:${port}`
}

function getBridgeWebSocketUrl() {
	const port = import.meta.env.VITE_BRIDGE_PORT || `${DEFAULT_BRIDGE_PORT}`
	const token = import.meta.env.VITE_BRIDGE_TOKEN || ''
	return `ws://${DEFAULT_BRIDGE_HOST}:${port}/events?token=${encodeURIComponent(token)}`
}

function getBridgeHeaders() {
	return {
		Authorization: `Bearer ${import.meta.env.VITE_BRIDGE_TOKEN || ''}`,
		'Content-Type': 'application/json',
	}
}

function createEmptyConnectionState(): BridgeConnectionState {
	return {
		status: 'connecting',
		hydrated: false,
		message: null,
	}
}

function readErrorMessage(error: unknown) {
	if (error instanceof Error) {
		return error.message
	}

	return 'Unknown bridge error.'
}

export function BridgeProvider({ children }: PropsWithChildren): ReactNode {
	const sessionsRef = useRef(new Map<string, BridgeSessionSnapshot>())
	const sessionListenersRef = useRef(new Map<string, Set<() => void>>())
	const connectionRef = useRef<BridgeConnectionState>(createEmptyConnectionState())
	const connectionListenersRef = useRef(new Set<() => void>())
	const reconnectTimerRef = useRef<number | null>(null)
	const websocketRef = useRef<WebSocket | null>(null)

	const notifyConnection = () => {
		for (const listener of connectionListenersRef.current) {
			listener()
		}
	}

	const notifySession = (sessionId: string) => {
		const listeners = sessionListenersRef.current.get(sessionId)
		if (!listeners) {
			return
		}

		for (const listener of listeners) {
			listener()
		}
	}

	const replaceSessionList = (sessions: SessionSummary[]) => {
		const nextIds = new Set(sessions.map((session) => session.id))

		for (const existingId of [...sessionsRef.current.keys()]) {
			if (!nextIds.has(existingId)) {
				sessionsRef.current.delete(existingId)
				notifySession(existingId)
			}
		}

		for (const session of sessions) {
			const previous = sessionsRef.current.get(session.id)
			sessionsRef.current.set(session.id, {
				summary: session,
				buffer: previous?.buffer ?? '',
				bufferVersion: previous?.bufferVersion ?? 0,
			})
			notifySession(session.id)
		}
	}

	const updateSession = (
		session: SessionSummary,
		options?: {
			replaceBuffer?: string
			appendChunk?: string
		}
	) => {
		const previous = sessionsRef.current.get(session.id)
		let buffer = previous?.buffer ?? ''

		if (typeof options?.replaceBuffer === 'string') {
			buffer = options.replaceBuffer.slice(-MAX_BUFFER_CHARS)
		}

		const previousVersion = previous?.bufferVersion ?? 0
		const bufferVersion =
			typeof options?.replaceBuffer === 'string' ? previousVersion + 1 : previousVersion

		if (typeof options?.appendChunk === 'string' && options.appendChunk.length > 0) {
			buffer = `${buffer}${options.appendChunk}`.slice(-MAX_BUFFER_CHARS)
		}

		sessionsRef.current.set(session.id, {
			summary: session,
			buffer,
			bufferVersion,
		})
		notifySession(session.id)
	}

	const applyEvent = (event: BridgeEvent) => {
		switch (event.type) {
			case 'session.created':
				updateSession(event.session)
				return
			case 'session.snapshot':
				updateSession(event.session, { replaceBuffer: event.backlog })
				return
			case 'session.output': {
				const previous = sessionsRef.current.get(event.sessionId)
				if (!previous) {
					return
				}

				updateSession(previous.summary, { appendChunk: event.chunk })
				return
			}
			case 'session.state':
			case 'session.exit':
				updateSession(event.session)
				return
			case 'session.error': {
				const previous = sessionsRef.current.get(event.sessionId)
				if (!previous) {
					return
				}

				updateSession({
					...previous.summary,
					status: 'error',
				})
			}
		}
	}

	const fetchJson = async <T,>(path: string, init?: RequestInit): Promise<T> => {
		const response = await fetch(`${getBridgeBaseUrl()}${path}`, {
			...init,
			headers: {
				...getBridgeHeaders(),
				...(init?.headers ?? {}),
			},
		})

		if (!response.ok) {
			const errorText = await response.text()
			throw new Error(errorText || `Bridge request failed with status ${response.status}`)
		}

		if (response.status === 204) {
			return undefined as T
		}

		return (await response.json()) as T
	}

	useEffect(() => {
		let disposed = false

		const scheduleReconnect = () => {
			if (disposed || reconnectTimerRef.current !== null) {
				return
			}

			reconnectTimerRef.current = window.setTimeout(() => {
				reconnectTimerRef.current = null
				void connect()
			}, 1000)
		}

		const connectWebSocket = () => {
			const socket = new WebSocket(getBridgeWebSocketUrl())
			websocketRef.current = socket

			socket.addEventListener('open', () => {
				connectionRef.current = {
					status: 'ready',
					hydrated: connectionRef.current.hydrated,
					message: null,
				}
				notifyConnection()
			})

			socket.addEventListener('message', (message) => {
				try {
					const payload = JSON.parse(message.data) as BridgeEvent
					applyEvent(payload)
				} catch (error) {
					console.error('Failed to parse bridge event', error)
				}
			})

			socket.addEventListener('close', () => {
				if (disposed) {
					return
				}

				connectionRef.current = {
					status: 'error',
					hydrated: connectionRef.current.hydrated,
					message: 'Bridge disconnected.',
				}
				notifyConnection()
				scheduleReconnect()
			})

			socket.addEventListener('error', () => {
				if (disposed) {
					return
				}

				connectionRef.current = {
					status: 'error',
					hydrated: connectionRef.current.hydrated,
					message: 'Bridge connection failed.',
				}
				notifyConnection()
			})
		}

		const connect = async () => {
			connectionRef.current = {
				status: 'connecting',
				hydrated: connectionRef.current.hydrated,
				message: null,
			}
			notifyConnection()

			try {
				const payload = await fetchJson<SessionListResponse>('/sessions')
				if (disposed) {
					return
				}

				replaceSessionList(payload.sessions)
				connectionRef.current = {
					status: 'connecting',
					hydrated: true,
					message: null,
				}
				notifyConnection()
				connectWebSocket()
			} catch (error) {
				if (disposed) {
					return
				}

				connectionRef.current = {
					status: 'error',
					hydrated: false,
					message: readErrorMessage(error),
				}
				notifyConnection()
				scheduleReconnect()
			}
		}

		void connect()

		return () => {
			disposed = true

			if (reconnectTimerRef.current !== null) {
				window.clearTimeout(reconnectTimerRef.current)
				reconnectTimerRef.current = null
			}

			if (websocketRef.current) {
				websocketRef.current.close()
				websocketRef.current = null
			}
		}
	}, [])

	const value = useMemo<BridgeContextValue>(() => {
		return {
			async createSession(request = {}) {
				const payload = await fetchJson<CreateSessionResponse>('/sessions', {
					method: 'POST',
					body: JSON.stringify(request),
				})
				updateSession(payload.session)
				return payload.session
			},
			async sendInput(sessionId: string, data: string) {
				const body: SendInputRequest = { data }
				await fetchJson<void>(`/sessions/${sessionId}/input`, {
					method: 'POST',
					body: JSON.stringify(body),
				})
			},
			async resizeSession(sessionId: string, cols: number, rows: number) {
				const body: ResizeSessionRequest = { cols, rows }
				const payload = await fetchJson<CreateSessionResponse>(`/sessions/${sessionId}/resize`, {
					method: 'POST',
					body: JSON.stringify(body),
				})
				updateSession(payload.session)
				return payload.session
			},
			async terminateSession(sessionId: string, request: TerminateSessionRequest = {}) {
				const payload = await fetchJson<CreateSessionResponse>(`/sessions/${sessionId}/terminate`, {
					method: 'POST',
					body: JSON.stringify(request),
				})
				updateSession(payload.session)
			},
			subscribeSession(sessionId: string, listener: () => void) {
				let listeners = sessionListenersRef.current.get(sessionId)
				if (!listeners) {
					listeners = new Set()
					sessionListenersRef.current.set(sessionId, listeners)
				}
				listeners.add(listener)

				return () => {
					const existing = sessionListenersRef.current.get(sessionId)
					if (!existing) {
						return
					}

					existing.delete(listener)
					if (existing.size === 0) {
						sessionListenersRef.current.delete(sessionId)
					}
				}
			},
			getSessionSnapshot(sessionId: string) {
				return sessionsRef.current.get(sessionId) ?? null
			},
			subscribeConnection(listener: () => void) {
				connectionListenersRef.current.add(listener)
				return () => {
					connectionListenersRef.current.delete(listener)
				}
			},
			getConnectionSnapshot() {
				return connectionRef.current
			},
		}
	}, [])

	return <BridgeContext.Provider value={value}>{children}</BridgeContext.Provider>
}
