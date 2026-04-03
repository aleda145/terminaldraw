/// <reference types="vite/client" />

interface ImportMetaEnv {
	readonly VITE_BRIDGE_PORT?: string
	readonly VITE_BRIDGE_TOKEN?: string
}

interface ImportMeta {
	readonly env: ImportMetaEnv
}
