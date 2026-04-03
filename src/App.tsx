import { useEffect, useState } from 'react'
import { Tldraw, type Editor } from 'tldraw'
import { BridgeProvider } from './bridge/BridgeProvider.tsx'
import { useBridge } from './bridge/useBridge.ts'
import { TerminalShapeTool } from './terminal/TerminalShapeTool.ts'
import { TerminalShapeUtil } from './terminal/TerminalShapeUtil.tsx'
import type { TerminalShape } from './terminal/terminal-shape-types.ts'
import { uiComponents, uiOverrides } from './ui-overrides.tsx'

const shapeUtils = [TerminalShapeUtil]
const tools = [TerminalShapeTool]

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

			void bridge
				.terminateSession(terminal.props.sessionId, {
					shapeId: terminal.id,
					reason: 'shape_deleted',
				})
				.catch((error) => {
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
			<Tldraw
				components={uiComponents}
				overrides={uiOverrides}
				persistenceKey="kavla-swarm-canvas"
				shapeUtils={shapeUtils}
				tools={tools}
				onMount={setEditor}
			/>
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
