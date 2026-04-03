export const DEFAULT_BRIDGE_HOST = '127.0.0.1'
export const DEFAULT_BRIDGE_PORT = 4317
export const DEFAULT_UI_ORIGIN = 'http://127.0.0.1:5173'

export type SessionStatus = 'creating' | 'running' | 'exited' | 'error'

export interface CreateSessionRequest {
	cwd?: string
	title?: string
	cols?: number
	rows?: number
	shapeId?: string
}

export interface SessionSummary {
	id: string
	title: string
	cwd: string
	status: SessionStatus
	cols: number
	rows: number
	exitCode: number | null
}

export interface SessionListResponse {
	sessions: SessionSummary[]
}

export interface CreateSessionResponse {
	session: SessionSummary
}

export interface SendInputRequest {
	data: string
}

export interface ResizeSessionRequest {
	cols: number
	rows: number
}

export interface TerminateSessionRequest {
	shapeId?: string
	reason?: string
}

export interface ErrorResponse {
	error: string
}

export type BridgeEvent =
	| {
			type: 'session.created'
			session: SessionSummary
	  }
	| {
			type: 'session.snapshot'
			session: SessionSummary
			backlog: string
	  }
	| {
			type: 'session.output'
			sessionId: string
			chunk: string
	  }
	| {
			type: 'session.state'
			session: SessionSummary
	  }
	| {
			type: 'session.exit'
			session: SessionSummary
	  }
	| {
			type: 'session.error'
			sessionId: string
			message: string
	  }
