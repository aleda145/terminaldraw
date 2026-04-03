import { useContext, useSyncExternalStore } from 'react'
import {
	BridgeContext,
	type BridgeConnectionState,
	type BridgeContextValue,
	type BridgeSessionSnapshot,
} from './BridgeProvider.tsx'

function useBridgeContext(): BridgeContextValue {
	const bridge = useContext(BridgeContext)
	if (!bridge) {
		throw new Error('Bridge hooks must be used inside BridgeProvider.')
	}

	return bridge
}

export function useBridge() {
	return useBridgeContext()
}

export function useBridgeConnection(): BridgeConnectionState {
	const bridge = useBridgeContext()

	return useSyncExternalStore(
		bridge.subscribeConnection,
		bridge.getConnectionSnapshot,
		bridge.getConnectionSnapshot
	)
}

export function useBridgeSession(sessionId: string | null): BridgeSessionSnapshot | null {
	const bridge = useBridgeContext()

	return useSyncExternalStore(
		(listener) => {
			if (!sessionId) {
				return () => undefined
			}

			return bridge.subscribeSession(sessionId, listener)
		},
		() => {
			if (!sessionId) {
				return null
			}

			return bridge.getSessionSnapshot(sessionId)
		},
		() => {
			if (!sessionId) {
				return null
			}

			return bridge.getSessionSnapshot(sessionId)
		}
	)
}
