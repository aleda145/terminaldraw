import { FitAddon } from '@xterm/addon-fit'
import { Terminal } from '@xterm/xterm'
import { useEffect, useLayoutEffect, useRef } from 'react'
import { useBridge, useBridgeSession } from '../bridge/useBridge.ts'

interface TerminalViewportProps {
	sessionId: string
	cols: number
	rows: number
	onSizeChange: (cols: number, rows: number) => void
}

export function TerminalViewport({ sessionId, cols, rows, onSizeChange }: TerminalViewportProps) {
	const bridge = useBridge()
	const session = useBridgeSession(sessionId)
	const containerRef = useRef<HTMLDivElement | null>(null)
	const terminalRef = useRef<Terminal | null>(null)
	const fitAddonRef = useRef<FitAddon | null>(null)
	const lastBufferRef = useRef('')
	const lastSizeRef = useRef({ cols, rows })
	const onSizeChangeRef = useRef(onSizeChange)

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
				'"Berkeley Mono", "IBM Plex Mono", "SFMono-Regular", "Menlo", "Monaco", "Consolas", monospace',
			fontSize: 13,
			lineHeight: 1.2,
			theme: {
				background: '#111111',
				foreground: '#f6f3eb',
				cursor: '#f6f3eb',
				cursorAccent: '#111111',
				selectionBackground: '#2f2a24',
				black: '#111111',
				red: '#ff6f61',
				green: '#67c587',
				yellow: '#f2c14e',
				blue: '#5da9e9',
				magenta: '#e07be0',
				cyan: '#6dd3ce',
				white: '#f6f3eb',
				brightBlack: '#3a3a3a',
				brightRed: '#ff8a75',
				brightGreen: '#8be0a6',
				brightYellow: '#f7d67a',
				brightBlue: '#7fbcff',
				brightMagenta: '#f0a7f0',
				brightCyan: '#8fe3dd',
				brightWhite: '#fffdf8',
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
		}
	}, [bridge, sessionId])

	useEffect(() => {
		const terminal = terminalRef.current
		const nextBuffer = session?.buffer ?? ''

		if (!terminal) {
			return
		}

		if (nextBuffer === lastBufferRef.current) {
			return
		}

		if (!nextBuffer.startsWith(lastBufferRef.current)) {
			terminal.reset()
			if (nextBuffer.length > 0) {
				terminal.write(nextBuffer)
			}
			lastBufferRef.current = nextBuffer
			return
		}

		const chunk = nextBuffer.slice(lastBufferRef.current.length)
		if (chunk.length > 0) {
			terminal.write(chunk)
		}
		lastBufferRef.current = nextBuffer
	}, [session?.buffer])

	return <div className="ks-terminal-viewport" ref={containerRef} />
}
