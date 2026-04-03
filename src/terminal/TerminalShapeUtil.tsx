import {
	BaseBoxShapeUtil,
	HTMLContainer,
	type Editor,
	type TLResizeInfo,
	resizeBox,
} from 'tldraw'
import { useEffect, type PointerEvent as ReactPointerEvent } from 'react'
import { useBridge, useBridgeConnection, useBridgeSession } from '../bridge/useBridge.ts'
import { respawnTerminalShape, spawnTerminalSessionForShape } from '../app/createTerminalShape.ts'
import { TerminalViewport } from './TerminalViewport.tsx'
import { terminalShapeMigrations } from './terminal-shape-migrations.ts'
import { terminalShapeProps } from './terminal-shape-props.ts'
import type { TerminalShape } from './terminal-shape-types.ts'

export class TerminalShapeUtil extends BaseBoxShapeUtil<TerminalShape> {
	static override type = 'terminal' as const
	static override props = terminalShapeProps
	static override migrations = terminalShapeMigrations

	override canEdit() {
		return false
	}

	override canResize() {
		return true
	}

	override isAspectRatioLocked() {
		return false
	}

	override onResize(shape: TerminalShape, info: TLResizeInfo<TerminalShape>) {
		return resizeBox(shape, info, {
			minWidth: 360,
			minHeight: 220,
		})
	}

	getDefaultProps(): TerminalShape['props'] {
		return {
			sessionId: null,
			title: 'shell',
			cwd: '',
			status: 'creating',
			cols: 96,
			rows: 28,
			w: 720,
			h: 420,
		}
	}

	component(shape: TerminalShape) {
		return <TerminalShapeComponent editor={this.editor} shape={shape} />
	}

	indicator(shape: TerminalShape) {
		return <rect width={shape.props.w} height={shape.props.h} rx={10} ry={10} />
	}
}

function getEffectiveStatus(shape: TerminalShape, hasSession: boolean, bridgeHydrated: boolean) {
	if (hasSession) {
		return 'running'
	}

	if (shape.props.sessionId && bridgeHydrated) {
		return 'error'
	}

	return shape.props.status
}

function TerminalShapeComponent({ editor, shape }: { editor: Editor; shape: TerminalShape }) {
	const bridge = useBridge()
	const connection = useBridgeConnection()
	const session = useBridgeSession(shape.props.sessionId)
	const liveSummary = session?.summary
	const status = liveSummary?.status ?? getEffectiveStatus(shape, !!liveSummary, connection.hydrated)
	const title = liveSummary?.title ?? shape.props.title
	const cwd = liveSummary?.cwd ?? shape.props.cwd
	const canRespawn = status === 'error' || status === 'exited'
	const statusLabel =
		status === 'running'
			? 'connected'
			: status === 'creating'
				? 'starting'
				: status === 'error'
					? 'disconnected'
					: 'exited'

	useEffect(() => {
		if (shape.props.sessionId || shape.props.status !== 'creating') {
			return
		}

		void spawnTerminalSessionForShape(editor, bridge, shape.id).catch((error) => {
			console.error('Failed to spawn session for terminal shape', error)
		})
	}, [bridge, editor, shape.id, shape.props.sessionId, shape.props.status])

	const handleBodyPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
		editor.select(shape.id)
		event.stopPropagation()
	}

	const handleTerminate = () => {
		if (!shape.props.sessionId) {
			return
		}

		void bridge
			.terminateSession(shape.props.sessionId, {
				shapeId: shape.id,
				reason: 'kill_button',
			})
			.catch((error) => {
			console.error('Failed to terminate session', error)
			})
	}

	const handleRespawn = () => {
		const current = editor.getShape<TerminalShape>(shape.id)
		if (!current) {
			return
		}

		void respawnTerminalShape(editor, bridge, current).catch((error) => {
			console.error('Failed to respawn session', error)
		})
	}

	const handleResize = (cols: number, rows: number) => {
		if (cols === shape.props.cols && rows === shape.props.rows) {
			return
		}

		editor.updateShape<TerminalShape>({
			id: shape.id,
			type: 'terminal',
			props: {
				cols,
				rows,
			},
		})

		if (!shape.props.sessionId) {
			return
		}

		void bridge.resizeSession(shape.props.sessionId, cols, rows).catch((error) => {
			console.error('Failed to resize session', error)
		})
	}

	return (
		<HTMLContainer
			id={shape.id}
			className="ks-terminal-shell"
			style={{
				width: shape.props.w,
				height: shape.props.h,
			}}
		>
			<div className="ks-terminal-frame">
				<div className="ks-terminal-header">
					<div className={`ks-terminal-status ks-terminal-status-${status}`} />
					<div className="ks-terminal-heading">
						<div className="ks-terminal-title">
							{title || 'terminal'}
							<span className="ks-terminal-title-separator"> — </span>
							<span className="ks-terminal-title-status">{statusLabel}</span>
						</div>
						<div className="ks-terminal-cwd">{cwd || 'spawning local shell'}</div>
					</div>
					<div className="ks-terminal-actions">
						{canRespawn ? (
							<button
								className="ks-terminal-button"
								onClick={handleRespawn}
								onPointerDown={(event) => event.stopPropagation()}
								type="button"
							>
								Respawn
							</button>
						) : null}
						{shape.props.sessionId ? (
							<button
								className="ks-terminal-button ks-terminal-button-danger"
								onClick={handleTerminate}
								onPointerDown={(event) => event.stopPropagation()}
								type="button"
							>
								Kill
							</button>
						) : null}
					</div>
				</div>
				<div className="ks-terminal-body" onPointerDown={handleBodyPointerDown}>
					{shape.props.sessionId && session ? (
						<TerminalViewport
							sessionId={shape.props.sessionId}
							cols={liveSummary?.cols ?? shape.props.cols}
							rows={liveSummary?.rows ?? shape.props.rows}
							onSizeChange={handleResize}
						/>
					) : (
						<div className="ks-terminal-empty">
							<p>
								{status === 'creating'
									? 'Spawning a local PTY session…'
									: status === 'error'
										? 'This session is unavailable. The localhost bridge may have restarted.'
										: 'This shell has exited.'}
							</p>
							{connection.message ? <p>{connection.message}</p> : null}
						</div>
					)}
				</div>
			</div>
		</HTMLContainer>
	)
}
