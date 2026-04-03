import type { Editor } from 'tldraw'
import type { CreateSessionRequest, SessionSummary } from '../../shared/bridge-protocol.ts'
import type { BridgeContextValue } from '../bridge/BridgeProvider.tsx'
import type { TerminalShape } from '../terminal/terminal-shape-types.ts'

type TerminalBridgeClient = Pick<BridgeContextValue, 'createSession' | 'terminateSession'>
const pendingSessionCreations = new Set<TerminalShape['id']>()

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

export async function spawnTerminalSessionForShape(
	editor: Editor,
	bridge: TerminalBridgeClient,
	shapeId: TerminalShape['id']
) {
	const shape = editor.getShape<TerminalShape>(shapeId)

	if (!shape || shape.props.sessionId || shape.props.status !== 'creating') {
		return
	}

	if (pendingSessionCreations.has(shapeId)) {
		return
	}

	pendingSessionCreations.add(shapeId)

	try {
		const session = await bridge.createSession({
			...getCreateRequestFromShape(shape),
			shapeId,
		})
		const current = editor.getShape<TerminalShape>(shapeId)

		if (!current || current.props.sessionId || current.props.status !== 'creating') {
			await bridge.terminateSession(session.id, {
				shapeId,
				reason: 'orphan_cleanup',
			}).catch((error) => {
				console.warn('Failed to terminate orphaned terminal session', error)
			})
			return
		}

		applySessionToShape(editor, shapeId, session)
	} catch (error) {
		if (editor.getShape<TerminalShape>(shapeId)) {
			applyErrorToShape(editor, shapeId)
		}
		throw error
	} finally {
		pendingSessionCreations.delete(shapeId)
	}
}

export async function respawnTerminalShape(
	editor: Editor,
	bridge: TerminalBridgeClient,
	shape: TerminalShape
) {
	if (shape.props.sessionId) {
		try {
			await bridge.terminateSession(shape.props.sessionId, {
				shapeId: shape.id,
				reason: 'respawn',
			})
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
		await spawnTerminalSessionForShape(editor, bridge, shape.id)
	} catch (error) {
		applyErrorToShape(editor, shape.id)
		throw error
	}
}
