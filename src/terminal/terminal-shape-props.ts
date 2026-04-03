import { T, type RecordProps } from 'tldraw'
import type { TerminalShape } from './terminal-shape-types.ts'

export const terminalShapeProps: RecordProps<TerminalShape> = {
	sessionId: T.string.nullable(),
	title: T.string,
	cwd: T.string,
	status: T.literalEnum('creating', 'running', 'exited', 'error'),
	cols: T.number,
	rows: T.number,
	fontSize: T.number,
	w: T.number,
	h: T.number,
}
