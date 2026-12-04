import { createMcpHandler } from '@modelcontextprotocol/server'
import { createMcpServer } from './server.js'

export function createMcpHttpHandler() {
  return createMcpHandler(createMcpServer, { responseMode: 'json', maxRequestBodySize: 1024 * 1024 })
}
