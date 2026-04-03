import { FitAddon } from '@xterm/addon-fit'
import { Terminal } from '@xterm/xterm'
import { useEffect, useLayoutEffect, useRef } from 'react'
import { useBridge, useBridgeSession } from '../bridge/useBridge.ts'

interface TerminalViewportProps {
	sessionId: string
	cols: number
	rows: number
	fontSize: number
	onSizeChange: (cols: number, rows: number) => void
}

export function TerminalViewport({
	sessionId,
	cols,
	rows,
	fontSize,
	onSizeChange,
}: TerminalViewportProps) {
	const bridge = useBridge()
	const session = useBridgeSession(sessionId)
	const containerRef = useRef<HTMLDivElement | null>(null)
	const terminalRef = useRef<Terminal | null>(null)
	const fitAddonRef = useRef<FitAddon | null>(null)
	const lastBufferRef = useRef('')
	const lastBufferVersionRef = useRef(0)
	const lastSizeRef = useRef({ cols, rows })
	const onSizeChangeRef = useRef(onSizeChange)
	const suppressedInputWritersRef = useRef(0)

	onSizeChangeRef.current = onSizeChange

	useLayoutEffect(() => {
		if (!containerRef.current) {
			return
		}

		const terminal = new Terminal({
			cursorBlink: true,
			cols,
			rows,
			allowTransparency: false,
			scrollback: 5000,
			fontFamily:
				'"JetBrains Mono", "Fira Code", "IBM Plex Mono", "SFMono-Regular", "Menlo", "Monaco", "Consolas", monospace',
			fontSize,
			lineHeight: 1.35,
			theme: {
				background: '#1a1a2e',
				foreground: '#e2e8f0',
				cursor: '#93c5fd',
				cursorAccent: '#1a1a2e',
				selectionBackground: '#334155',
				black: '#0f172a',
				red: '#f87171',
				green: '#4ade80',
				yellow: '#fbbf24',
				blue: '#60a5fa',
				magenta: '#c084fc',
				cyan: '#22d3ee',
				white: '#e2e8f0',
				brightBlack: '#475569',
				brightRed: '#fca5a5',
				brightGreen: '#86efac',
				brightYellow: '#fcd34d',
				brightBlue: '#93c5fd',
				brightMagenta: '#d8b4fe',
				brightCyan: '#67e8f9',
				brightWhite: '#f8fafc',
			},
		})
		const fitAddon = new FitAddon()

		terminal.loadAddon(fitAddon)
		terminal.open(containerRef.current)
		fitAddon.fit()

		terminalRef.current = terminal
		fitAddonRef.current = fitAddon

		const syncSize = () => {
			const nextCols = terminal.cols
			const nextRows = terminal.rows
			if (lastSizeRef.current.cols === nextCols && lastSizeRef.current.rows === nextRows) {
				return
			}

			lastSizeRef.current = { cols: nextCols, rows: nextRows }
			onSizeChangeRef.current(nextCols, nextRows)
		}

		const resizeObserver = new ResizeObserver(() => {
			fitAddon.fit()
			syncSize()
		})

		resizeObserver.observe(containerRef.current)

		const dataSubscription = terminal.onData((data) => {
			if (suppressedInputWritersRef.current > 0) {
				return
			}

			void bridge.sendInput(sessionId, data).catch((error) => {
				console.error('Failed to send terminal input', error)
			})
		})

		syncSize()

		return () => {
			dataSubscription.dispose()
			resizeObserver.disconnect()
			fitAddon.dispose()
			terminal.dispose()
			terminalRef.current = null
			fitAddonRef.current = null
			lastBufferRef.current = ''
			lastBufferVersionRef.current = 0
			suppressedInputWritersRef.current = 0
		}
	}, [bridge, fontSize, sessionId])

	useEffect(() => {
		const terminal = terminalRef.current
		const nextBuffer = session?.buffer ?? ''
		const nextBufferVersion = session?.bufferVersion ?? 0

		if (!terminal) {
			return
		}

		if (
			nextBuffer === lastBufferRef.current &&
			nextBufferVersion === lastBufferVersionRef.current
		) {
			return
		}

		const writeReplay = (data: string) => {
			if (data.length === 0) {
				return
			}

			suppressedInputWritersRef.current += 1
			terminal.write(data, () => {
				suppressedInputWritersRef.current = Math.max(0, suppressedInputWritersRef.current - 1)
			})
		}

		if (
			nextBufferVersion !== lastBufferVersionRef.current ||
			!nextBuffer.startsWith(lastBufferRef.current)
		) {
			terminal.reset()
			if (nextBuffer.length > 0) {
				writeReplay(nextBuffer)
			}
			lastBufferRef.current = nextBuffer
			lastBufferVersionRef.current = nextBufferVersion
			return
		}

		const chunk = nextBuffer.slice(lastBufferRef.current.length)
		if (chunk.length > 0) {
			terminal.write(chunk)
		}
		lastBufferRef.current = nextBuffer
		lastBufferVersionRef.current = nextBufferVersion
	}, [session?.buffer, session?.bufferVersion])

	return <div className="ks-terminal-viewport" ref={containerRef} />
}
