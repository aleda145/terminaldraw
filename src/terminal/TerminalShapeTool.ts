import { BaseBoxShapeTool } from '@tldraw/editor'

export class TerminalShapeTool extends BaseBoxShapeTool {
	static override id = 'terminal'
	static override initial = 'idle'

	override shapeType = 'terminal' as const
}
