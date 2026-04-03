import type { TLShape } from 'tldraw'
import type { SessionStatus } from '../../shared/bridge-protocol.ts'

export interface TerminalShapeProps {
	sessionId: string | null
	title: string
	cwd: string
	status: SessionStatus
	cols: number
	rows: number
	fontSize: number
	w: number
	h: number
}

declare module '@tldraw/tlschema' {
	export interface TLGlobalShapePropsMap {
		terminal: TerminalShapeProps
	}
}

export type TerminalShape = TLShape<'terminal'>
