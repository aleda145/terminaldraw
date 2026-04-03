import { createShapePropsMigrationIds, createShapePropsMigrationSequence } from 'tldraw'

const versions = createShapePropsMigrationIds('terminal', {
	AddFontSize: 1,
})

export const terminalShapeMigrations = createShapePropsMigrationSequence({
	sequence: [
		{
			id: versions.AddFontSize,
			up(props) {
				props.fontSize = 12
			},
			down(props) {
				delete props.fontSize
			},
		},
	],
})
