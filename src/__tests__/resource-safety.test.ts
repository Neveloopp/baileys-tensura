import * as http from 'http'
import { DEFAULT_CONNECTION_CONFIG, MAX_KEEP_ALIVE_INTERVAL_MS } from '../Defaults'
import { getHttpStream } from '../Utils/messages-media'

describe('resource safety defaults', () => {
	it('uses bounded keep-alive and query timeouts', () => {
		expect(DEFAULT_CONNECTION_CONFIG.keepAliveIntervalMs).toBeLessThanOrEqual(MAX_KEEP_ALIVE_INTERVAL_MS)
		expect(DEFAULT_CONNECTION_CONFIG.defaultQueryTimeoutMs).toBeLessThanOrEqual(25_000)
		expect(DEFAULT_CONNECTION_CONFIG.connectTimeoutMs).toBeLessThanOrEqual(15_000)
	})

	it('avoids full-history sync and excessive transaction retries by default', () => {
		expect(DEFAULT_CONNECTION_CONFIG.syncFullHistory).toBe(false)
		expect(DEFAULT_CONNECTION_CONFIG.transactionOpts.maxCommitRetries).toBeLessThanOrEqual(5)
		expect(DEFAULT_CONNECTION_CONFIG.transactionOpts.delayBetweenTriesMs).toBeLessThanOrEqual(500)
	})
})

describe('getHttpStream timeouts', () => {
	it('aborts when a server never sends response headers', async () => {
		const server = http.createServer(() => {
			// Intentionally never respond.
		})

		await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
		const address = server.address()
		if (!address || typeof address === 'string') {
			throw new Error('failed to bind test server')
		}

		try {
			const url = `http://127.0.0.1:${address.port}/stall`
			await expect(getHttpStream(url, { timeoutMs: 50, idleTimeoutMs: 1_000 })).rejects.toBeDefined()
		} finally {
			server.closeAllConnections()
			await new Promise<void>(resolve => server.close(() => resolve()))
		}
	}, 10_000)

	it('aborts when an established response stops sending data', async () => {
		const server = http.createServer((_req, res) => {
			res.writeHead(200, { 'Content-Type': 'application/octet-stream' })
			res.write(Buffer.alloc(16))
			// Keep the connection open without ending the response.
		})

		await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
		const address = server.address()
		if (!address || typeof address === 'string') {
			throw new Error('failed to bind test server')
		}

		let stream: Awaited<ReturnType<typeof getHttpStream>> | undefined
		try {
			const url = `http://127.0.0.1:${address.port}/stall-body`
			stream = await getHttpStream(url, { timeoutMs: 1_000, idleTimeoutMs: 100 })

			await expect(
				new Promise<void>((resolve, reject) => {
					stream!.on('data', () => undefined)
					stream!.on('end', resolve)
					stream!.on('error', reject)
				})
			).rejects.toBeDefined()
		} finally {
			stream?.destroy()
			server.closeAllConnections()
			await new Promise<void>(resolve => server.close(() => resolve()))
		}
	}, 10_000)
})
