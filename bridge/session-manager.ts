import { randomUUID } from 'node:crypto'
import { execFile as execFileCallback } from 'node:child_process'
import { readlink } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename } from 'node:path'
import { promisify } from 'node:util'
import * as pty from 'node-pty'
import type {
	BridgeEvent,
	CreateSessionRequest,
	SessionSummary,
	SessionStatus,
	TerminateSessionRequest,
} from '../shared/bridge-protocol.ts'

const DEFAULT_COLS = 96
const DEFAULT_ROWS = 28
const MIN_COLS = 20
const MIN_ROWS = 8
const MAX_BACKLOG_CHARS = 1_000_000
const CWD_POLL_INTERVAL_MS = 400

const execFile = promisify(execFileCallback)

type SessionListener = (event: BridgeEvent) => void

interface PtySession {
	pty: pty.IPty
	summary: SessionSummary
	backlog: string
	cwdPollTimer: ReturnType<typeof setInterval> | null
	isPollingCwd: boolean
	shapeId: string | null
	ttyPath: string | null
	closeReason: string | null
}

function getSpawnEnv() {
	return Object.fromEntries(
		Object.entries(process.env).filter((entry): entry is [string, string] => typeof entry[1] === 'string')
	)
}

function clampSize(value: number | undefined, fallback: number, minimum: number) {
	if (typeof value !== 'number' || !Number.isFinite(value)) {
		return fallback
	}

	return Math.max(minimum, Math.round(value))
}

function getDefaultCwd() {
	return process.env.PWD || process.cwd() || homedir()
}

function resolveShell() {
	const preferredShell = process.env.SHELL?.trim()
	if (preferredShell) {
		return preferredShell
	}

	return process.platform === 'darwin' ? '/bin/zsh' : '/bin/bash'
}

function createSummary(
	id: string,
	title: string,
	cwd: string,
	status: SessionStatus,
	cols: number,
	rows: number,
	exitCode: number | null
): SessionSummary {
	return {
		id,
		title,
		cwd,
		status,
		cols,
		rows,
		exitCode,
	}
}

function defaultTitle(cwd: string) {
	const trimmed = cwd.trim()
	if (!trimmed) {
		return 'shell'
	}

	return basename(trimmed) || trimmed
}

async function readLinuxCwd(pid: number) {
	return await readlink(`/proc/${pid}/cwd`)
}

async function readDarwinCwd(pid: number) {
	const { stdout } = await execFile('lsof', ['-a', '-d', 'cwd', '-p', `${pid}`, '-Fn'])
	const cwdLine = stdout
		.split('\n')
		.map((line) => line.trim())
		.find((line) => line.startsWith('n'))

	return cwdLine ? cwdLine.slice(1) : null
}

async function readPtyCwd(pid: number) {
	if (!Number.isInteger(pid) || pid <= 0) {
		return null
	}

	try {
		if (process.platform === 'linux') {
			return await readLinuxCwd(pid)
		}

		if (process.platform === 'darwin') {
			return await readDarwinCwd(pid)
		}
	} catch (error) {
		if (!(error instanceof Error) || !('code' in error) || error.code !== 'ENOENT') {
			console.warn(`Failed to read cwd for PTY pid ${pid}`, error)
		}
	}

	return null
}

function getTtyPath(child: pty.IPty) {
	const unixPty = child as pty.IPty & { ptsName?: string }
	return typeof unixPty.ptsName === 'string' && unixPty.ptsName.length > 0 ? unixPty.ptsName : null
}

function formatSessionLog(session: PtySession) {
	return [
		`shape=${session.shapeId ?? 'unknown'}`,
		`session=${session.summary.id}`,
		`pid=${session.pty.pid}`,
		`tty=${session.ttyPath ?? 'unknown'}`,
		`cwd=${session.summary.cwd}`,
	].join(' ')
}

export class SessionManager {
	private readonly sessions = new Map<string, PtySession>()
	private readonly listeners = new Set<SessionListener>()

	listSessions(): SessionSummary[] {
		return [...this.sessions.values()].map(({ summary }) => ({ ...summary }))
	}

	getSnapshotEvents(): BridgeEvent[] {
		return [...this.sessions.values()].map(({ summary, backlog }) => ({
			type: 'session.snapshot',
			session: { ...summary },
			backlog,
		}))
	}

	subscribe(listener: SessionListener) {
		this.listeners.add(listener)
		return () => {
			this.listeners.delete(listener)
		}
	}

	createSession(request: CreateSessionRequest = {}) {
		const id = randomUUID()
		const cwd = request.cwd?.trim() || getDefaultCwd()
		const cols = clampSize(request.cols, DEFAULT_COLS, MIN_COLS)
		const rows = clampSize(request.rows, DEFAULT_ROWS, MIN_ROWS)
		const title = request.title?.trim() || defaultTitle(cwd)
		const shell = resolveShell()

		try {
			const child = pty.spawn(shell, [], {
				name: 'xterm-256color',
				cwd,
				env: getSpawnEnv(),
				cols,
				rows,
			})

			const session: PtySession = {
				pty: child,
				summary: createSummary(id, title, cwd, 'running', cols, rows, null),
				backlog: '',
				cwdPollTimer: null,
				isPollingCwd: false,
				shapeId: request.shapeId?.trim() || null,
				ttyPath: getTtyPath(child),
				closeReason: null,
			}

			child.onData((chunk) => {
				const existing = this.sessions.get(id)
				if (!existing) {
					return
				}

				existing.backlog = `${existing.backlog}${chunk}`.slice(-MAX_BACKLOG_CHARS)
				this.emit({
					type: 'session.output',
					sessionId: id,
					chunk,
				})
			})

			child.onExit(({ exitCode }) => {
				const existing = this.sessions.get(id)
				if (!existing) {
					return
				}

				this.stopTrackingCwd(existing)

				existing.summary = {
					...existing.summary,
					status: 'exited',
					exitCode,
				}

				this.emit({
					type: 'session.exit',
					session: { ...existing.summary },
				})

				console.info(
					`[terminaldraw bridge] terminal closed ${formatSessionLog(existing)} exitCode=${exitCode} reason=${existing.closeReason ?? 'process_exit'}`
				)
			})

			this.sessions.set(id, session)
			this.startTrackingCwd(id, session)
			console.info(`[terminaldraw bridge] terminal opened ${formatSessionLog(session)}`)
			this.emit({
				type: 'session.created',
				session: { ...session.summary },
			})

			return { ...session.summary }
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error)
			this.emit({
				type: 'session.error',
				sessionId: id,
				message,
			})
			throw error
		}
	}

	sendInput(sessionId: string, data: string) {
		const session = this.requireSession(sessionId)
		if (session.summary.status !== 'running') {
			throw new Error('Cannot send input to a non-running session.')
		}

		session.pty.write(data)
	}

	resizeSession(sessionId: string, cols: number, rows: number) {
		const session = this.requireSession(sessionId)
		const nextCols = clampSize(cols, session.summary.cols, MIN_COLS)
		const nextRows = clampSize(rows, session.summary.rows, MIN_ROWS)

		if (session.summary.cols === nextCols && session.summary.rows === nextRows) {
			return { ...session.summary }
		}

		session.summary = {
			...session.summary,
			cols: nextCols,
			rows: nextRows,
		}

		if (session.summary.status === 'running') {
			session.pty.resize(nextCols, nextRows)
		}

		this.emit({
			type: 'session.state',
			session: { ...session.summary },
		})

		return { ...session.summary }
	}

	terminateSession(sessionId: string, request: TerminateSessionRequest = {}) {
		const session = this.requireSession(sessionId)
		const shapeId = request.shapeId?.trim()
		if (shapeId) {
			session.shapeId = shapeId
		}

		session.closeReason = request.reason?.trim() || 'terminate_request'

		if (session.summary.status === 'running') {
			console.info(
				`[terminaldraw bridge] terminal closing ${formatSessionLog(session)} reason=${session.closeReason}`
			)
			session.pty.kill()
		}

		return { ...session.summary }
	}

	destroyAll() {
		for (const session of this.sessions.values()) {
			this.stopTrackingCwd(session)
			try {
				session.pty.kill()
			} catch (error) {
				console.error('Failed to kill PTY session', error)
			}
		}
	}

	private requireSession(sessionId: string) {
		const session = this.sessions.get(sessionId)
		if (!session) {
			throw new Error(`Unknown session: ${sessionId}`)
		}

		return session
	}

	private emit(event: BridgeEvent) {
		for (const listener of this.listeners) {
			listener(event)
		}
	}

	private startTrackingCwd(sessionId: string, session: PtySession) {
		const poll = async () => {
			const current = this.sessions.get(sessionId)
			if (!current || current.summary.status !== 'running' || current.isPollingCwd) {
				return
			}

			current.isPollingCwd = true

			try {
				const cwd = await readPtyCwd(current.pty.pid)
				if (!cwd || cwd === current.summary.cwd) {
					return
				}

				current.summary = {
					...current.summary,
					cwd,
				}

				this.emit({
					type: 'session.state',
					session: { ...current.summary },
				})
			} finally {
				current.isPollingCwd = false
			}
		}

		session.cwdPollTimer = setInterval(() => {
			void poll()
		}, CWD_POLL_INTERVAL_MS)

		void poll()
	}

	private stopTrackingCwd(session: PtySession) {
		if (session.cwdPollTimer === null) {
			return
		}

		clearInterval(session.cwdPollTimer)
		session.cwdPollTimer = null
	}
}
