import { useEffect, useState } from 'react'
import { Tldraw, type Editor } from 'tldraw'
import { createTerminalShape } from './app/createTerminalShape.ts'
import { BridgeProvider } from './bridge/BridgeProvider.tsx'
import { useBridge, useBridgeConnection } from './bridge/useBridge.ts'
import { TerminalShapeUtil } from './terminal/TerminalShapeUtil.tsx'
import type { TerminalShape } from './terminal/terminal-shape-types.ts'

const shapeUtils = [TerminalShapeUtil]

function CanvasOverlay({ editor }: { editor: Editor }) {
	const bridge = useBridge()
	const connection = useBridgeConnection()
	const [creating, setCreating] = useState(false)

	return (
		<div className="ks-overlay">
			<button
				className="ks-primary-button"
				disabled={creating}
				onClick={async () => {
					setCreating(true)
					try {
						await createTerminalShape(editor, bridge)
					} catch (error) {
						console.error('Failed to create terminal', error)
					} finally {
						setCreating(false)
					}
				}}
				type="button"
			>
				{creating ? 'Spawning shell…' : 'New terminal'}
			</button>
			<div className={`ks-bridge-badge ks-bridge-badge-${connection.status}`}>
				<span className="ks-bridge-dot" />
				<span>
					{connection.status === 'ready'
						? 'Bridge online'
						: connection.status === 'connecting'
							? 'Bridge connecting'
							: 'Bridge offline'}
				</span>
			</div>
		</div>
	)
}

function SessionCleanup({ editor }: { editor: Editor }) {
	const bridge = useBridge()

	useEffect(() => {
		return editor.sideEffects.registerAfterDeleteHandler('shape', (record) => {
			if (record.type !== 'terminal') {
				return
			}

			const terminal = record as TerminalShape
			if (!terminal.props.sessionId) {
				return
			}

			void bridge.terminateSession(terminal.props.sessionId).catch((error) => {
				console.warn('Failed to terminate deleted terminal session', error)
			})
		})
	}, [bridge, editor])

	return null
}

function CanvasApp() {
	const [editor, setEditor] = useState<Editor | null>(null)

	return (
		<div className="ks-app-shell">
			<Tldraw persistenceKey="kavla-swarm-canvas" shapeUtils={shapeUtils} onMount={setEditor} />
			{editor ? <CanvasOverlay editor={editor} /> : null}
			{editor ? <SessionCleanup editor={editor} /> : null}
		</div>
	)
}

function App() {
	return (
		<BridgeProvider>
			<CanvasApp />
		</BridgeProvider>
	)
}

export default App
