import { createShapeId, type Editor } from 'tldraw'
import type { CreateSessionRequest, SessionSummary } from '../../shared/bridge-protocol.ts'
import type { BridgeContextValue } from '../bridge/BridgeProvider.tsx'
import type { TerminalShape } from '../terminal/terminal-shape-types.ts'

const DEFAULT_WIDTH = 720
const DEFAULT_HEIGHT = 420
const DEFAULT_COLS = 96
const DEFAULT_ROWS = 28

type TerminalBridgeClient = Pick<BridgeContextValue, 'createSession' | 'terminateSession'>

function createTerminalShapeRecord(editor: Editor, shapeId = createShapeId()) {
	const viewport = editor.getViewportPageBounds()
	const x = viewport.center.x - DEFAULT_WIDTH / 2
	const y = viewport.center.y - DEFAULT_HEIGHT / 2

	editor.createShape<TerminalShape>({
		id: shapeId,
		type: 'terminal',
		x,
		y,
		props: {
			sessionId: null,
			title: 'shell',
			cwd: '',
			status: 'creating',
			cols: DEFAULT_COLS,
			rows: DEFAULT_ROWS,
			w: DEFAULT_WIDTH,
			h: DEFAULT_HEIGHT,
		},
	})

	editor.select(shapeId)
	return shapeId
}

function applySessionToShape(editor: Editor, shapeId: TerminalShape['id'], session: SessionSummary) {
	editor.updateShape<TerminalShape>({
		id: shapeId,
		type: 'terminal',
		props: {
			sessionId: session.id,
			title: session.title,
			cwd: session.cwd,
			status: session.status,
			cols: session.cols,
			rows: session.rows,
		},
	})
}

function applyErrorToShape(editor: Editor, shapeId: TerminalShape['id']) {
	editor.updateShape<TerminalShape>({
		id: shapeId,
		type: 'terminal',
		props: {
			status: 'error',
		},
	})
}

function getCreateRequestFromShape(shape: TerminalShape): CreateSessionRequest {
	return {
		cols: shape.props.cols,
		rows: shape.props.rows,
		title: shape.props.title,
	}
}

export async function createTerminalShape(editor: Editor, bridge: TerminalBridgeClient) {
	const shapeId = createTerminalShapeRecord(editor)

	try {
		const session = await bridge.createSession({
			cols: DEFAULT_COLS,
			rows: DEFAULT_ROWS,
		})
		applySessionToShape(editor, shapeId, session)
		return shapeId
	} catch (error) {
		applyErrorToShape(editor, shapeId)
		throw error
	}
}

export async function respawnTerminalShape(
	editor: Editor,
	bridge: TerminalBridgeClient,
	shape: TerminalShape
) {
	if (shape.props.sessionId) {
		try {
			await bridge.terminateSession(shape.props.sessionId)
		} catch (error) {
			console.warn('Failed to terminate old session before respawn', error)
		}
	}

	editor.updateShape<TerminalShape>({
		id: shape.id,
		type: 'terminal',
		props: {
			sessionId: null,
			status: 'creating',
			cwd: '',
		},
	})

	try {
		const session = await bridge.createSession(getCreateRequestFromShape(shape))
		applySessionToShape(editor, shape.id, session)
	} catch (error) {
		applyErrorToShape(editor, shape.id)
		throw error
	}
}
