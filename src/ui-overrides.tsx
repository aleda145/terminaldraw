import { Terminal } from 'lucide-react'
import {
	DefaultToolbar,
	DefaultToolbarContent,
	type DefaultToolbarProps,
	TldrawUiMenuToolItem,
	type TLComponents,
	type TLUiOverrides,
	useIsToolSelected,
	useTools,
} from 'tldraw'

const terminalToolIcon = (
	<div className="ks-terminal-tool-icon">
		<Terminal strokeWidth={2.2} />
	</div>
)

function TerminalToolbarItem() {
	const tools = useTools()
	const isSelected = useIsToolSelected(tools.terminal)

	return <TldrawUiMenuToolItem toolId="terminal" isSelected={isSelected} />
}

function Toolbar(props: DefaultToolbarProps) {
	return (
		<DefaultToolbar {...props}>
			<TerminalToolbarItem />
			<DefaultToolbarContent />
		</DefaultToolbar>
	)
}

export const uiOverrides: TLUiOverrides = {
	tools(editor, tools) {
		tools.terminal = {
			id: 'terminal',
			icon: terminalToolIcon,
			label: 'tool.terminal',
			onSelect: () => {
				editor.setCurrentTool('terminal')
			},
		}

		return tools
	},
	translations: {
		en: {
			'tool.terminal': 'Terminal',
		},
	},
}

export const uiComponents: TLComponents = {
	Toolbar,
}
