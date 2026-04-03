import {
	StateNode,
	TLStateNodeConstructor,
	maybeSnapToGrid,
	type TLPointerEventInfo,
} from '@tldraw/editor'
import { createTerminalShapeRecord } from '../app/createTerminalShape.ts'

class Idle extends StateNode {
	static override id = 'idle'

	override onPointerDown(info: TLPointerEventInfo) {
		if (info.target !== 'canvas') {
			return
		}

		this.parent.transition('pointing', info)
	}

	override onEnter() {
		this.editor.setCursor({ type: 'cross', rotation: 0 })
	}

	override onCancel() {
		this.editor.setCurrentTool('select')
	}
}

class Pointing extends StateNode {
	static override id = 'pointing'

	override onPointerUp() {
		this.complete()
	}

	override onCancel() {
		this.cancel()
	}

	override onComplete() {
		this.complete()
	}

	override onInterrupt() {
		this.cancel()
	}

	private complete() {
		const point = maybeSnapToGrid(this.editor.inputs.getOriginPagePoint(), this.editor)
		const shapeId = createTerminalShapeRecord(this.editor, undefined, {
			center: point,
		})

		this.editor.select(shapeId)

		if (this.editor.getInstanceState().isToolLocked) {
			this.parent.transition('idle')
		} else {
			this.editor.setCurrentTool('select.idle')
		}
	}

	private cancel() {
		this.parent.transition('idle')
	}
}

export class TerminalShapeTool extends StateNode {
	static override id = 'terminal'
	static override initial = 'idle'
	static override children(): TLStateNodeConstructor[] {
		return [Idle, Pointing]
	}
}
